#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Magi-III (Web) × Gemini
- http://localhost:3000/
- 3人格×10ラウンド以上→各自の最終「可決/否決」→多数決
- UIをMagi画面に近似（黒+ネオオレンジ枠/青台形/中央 MAGI・01/結線/右上情報）
- 入力欄とSTART/トグルは緑枠の外（下側）
- 名前は各台形の中央、考え中は0.25s点灯/0.25s消灯で点滅
- 否決=赤、可決=青のまま
- メンテON: 開始不可+Debugにプロンプト抜粋と3人格の発話ログをライブ表示
- 429耐性: flash-8b→flash→pro フォールバック、retry_delay尊重、ローカル簡易人格で完走
"""

import os, json, time, re, threading, collections
from dataclasses import dataclass, field
from typing import List, Dict, Any
from flask import Flask, request, jsonify, render_template_string

# ===== Gemini SDK =====
# 公式SDK: google-generativeai（旧）を使用。環境により新SDK(google-genai)の導入が進行中ですが、
# 本ファイルは旧SDKで動作させています。 pip install google-generativeai
import google.generativeai as genai  # APIの使い方: ai.google.dev Quickstart 参照

API_KEY = os.getenv("GEMINI_API_KEY")
if not API_KEY:
    raise SystemExit("環境変数 GEMINI_API_KEY を設定してください。")
genai.configure(api_key=API_KEY)

# 軽い順に試す（429やDaily制限で詰まりにくい順）
MODEL_CANDIDATES = [
    os.getenv("GEMINI_MODEL") or "gemini-1.5-flash-8b",
    "gemini-1.5-flash",
    "gemini-1.5-pro",
]
RATE_LIMIT_PER_MIN = int(os.getenv("GEMINI_RATE_PER_MIN") or 10)
MAX_RETRIES = 3
BACKOFF_BASE = 1.6
PERDAY_PAT = re.compile(r"PerDay", re.I)

# ===== 人格定義（要望どおり日本語で明示） =====
@dataclass
class Persona:
    code: str   # MELCHIOR / BALTHASAR / CASPAR
    display: str
    role: str   # 行動原則（プロンプトに付与）

PERSONAS = [
    Persona(
        "MELCHIOR", "MELCHIOR・1",
        "あなたは『科学者としての人格のメルキオール』である。"
        "実験・データ・再現性・誤差と有意差・安全率・コスト便益を重視し、"
        "感情に流されず仮説検証とリスク最小化を最優先する。"
    ),
    Persona(
        "BALTHASAR", "BALTHASAR・2",
        "あなたは『母としての人格のバルタザール』である。"
        "安全・倫理・弱者保護・長期的幸福・公平性・コミュニティ調和を最優先し、"
        "危険や依存には慎重、代替案を提示して衝突を避ける。"
    ),
    Persona(
        "CASPAR", "CASPAR・3",
        "あなたは『女としての人格のカスパー』である。"
        "現実的でしたたかな交渉感覚、社会的評価、直感と経験知、"
        "利害関係者の心理/政治的コスト/タイミングを重視する。"
    ),
]

# ===== 状態 =====
@dataclass
class TurnMsg:
    persona: str
    text: str
    stance: str  # 可決/否決/保留/条件付き
    round: int

@dataclass
class CouncilState:
    running: bool = False
    proposal: str = ""
    round: int = 0
    total_rounds: int = 10
    messages: List[TurnMsg] = field(default_factory=list)
    final_votes: Dict[str, Dict[str, str]] = field(default_factory=dict)
    final_result: str = ""
    error: str = ""
    maintenance: bool = False
    inspection: bool = False
    thinking: Dict[str, bool] = field(default_factory=lambda: {p.code: False for p in PERSONAS})
    debug_log: collections.deque = field(default_factory=lambda: collections.deque(maxlen=600))
    transcript: collections.deque = field(default_factory=lambda: collections.deque(maxlen=600))
    api_times: collections.deque = field(default_factory=lambda: collections.deque(maxlen=120))
    last_model: str = ""
    banned_models: set = field(default_factory=set)

STATE = CouncilState()
LOCK = threading.Lock()

def log(msg: str):
    with LOCK:
        STATE.debug_log.append(f"[{time.strftime('%H:%M:%S')}] {msg}")

def tlog(line: str):
    with LOCK:
        STATE.transcript.append(f"[{time.strftime('%H:%M:%S')}] {line}")

# ===== ラウンド/最終プロンプト（JSON厳守） =====
ROUND_PROMPT = """{role}
審議中の提案: 「{proposal}」

これまでの討議要約:
{summary}

このラウンドの発言を出力。相手への簡潔な反論/賛同や代替案を述べ、最後に暫定スタンスを示す。

【出力はJSONのみ（厳守）】
{{
  "persona": "{code}",
  "utterance": "1～3文で簡潔に",
  "stance": "可決/否決/保留/条件付き"
}}
"""

FINAL_PROMPT = """{role}
提案: 「{proposal}」
以下は全{rounds}ラウンドの討議要約。あなたの最終結論を出力。

{summary}

【出力はJSONのみ（厳守）】
{{
  "persona": "{code}",
  "vote": "可決" または "否決",
  "reason": "70文字以内で端的に。条件があれば明記"
}}
"""

# ===== レート制御 =====
def _rate_limit_wait():
    with LOCK:
        now = time.time()
        STATE.api_times.append(now)
        while STATE.api_times and now - STATE.api_times[0] > 60:
            STATE.api_times.popleft()
        count = len(STATE.api_times)
    if count >= RATE_LIMIT_PER_MIN:
        wait = 60.0 - (now - STATE.api_times[0]) + 0.05
        if wait > 0:
            log(f"RateLimit wait {wait:.1f}s")
            time.sleep(wait)

# ===== Gemini呼び出し（フォールバック/ブラックリスト） =====
def gemini_json(prompt: str) -> Dict[str, Any]:
    last_err = None
    for model_name in MODEL_CANDIDATES:
        with LOCK:
            if model_name in STATE.banned_models:
                continue
        for attempt in range(MAX_RETRIES):
            try:
                _rate_limit_wait()
                model = genai.GenerativeModel(model_name)
                resp = model.generate_content(
                    prompt,
                    generation_config=genai.types.GenerationConfig(
                        temperature=0.45,
                        max_output_tokens=180,
                    ),
                )
                text = (resp.text or "").strip()
                s, e = text.find("{"), text.rfind("}")
                if s >= 0 and e >= 0:
                    text = text[s:e+1]
                obj = json.loads(text)
                with LOCK:
                    STATE.last_model = model_name
                return obj
            except Exception as e:
                last_err = e
                # 1日上限なら以降スキップ
                if PERDAY_PAT.search(str(e)):
                    with LOCK:
                        STATE.banned_models.add(model_name)
                    log(f"Ban model for today: {model_name}")
                    break
                # retry_delay が来たら尊重
                delay = getattr(getattr(e, "retry_delay", None), "seconds", None)
                if delay is None:
                    delay = min(8.0, (BACKOFF_BASE ** attempt))
                log(f"Gemini[{model_name}] retry {attempt+1}/{MAX_RETRIES} after {delay}s: {e}")
                time.sleep(delay)
    raise last_err

# ===== ローカル簡易人格（API失敗時の保険） =====
def local_round_fallback(code: str) -> Dict[str, str]:
    if code == "MELCHIOR":
        return {"utterance": "データ不足。小規模テストで効果検証を提案。", "stance": "条件付き"}
    if code == "BALTHASAR":
        return {"utterance": "安全と公平を担保できる仕組みなら賛成。", "stance": "条件付き"}
    return {"utterance": "合意形成を優先し、任意参加から段階導入を。", "stance": "保留"}

def local_final_fallback(code: str) -> Dict[str, str]:
    if code == "MELCHIOR":
        return {"vote": "可決", "reason": "試験導入で評価を条件"}
    if code == "BALTHASAR":
        return {"vote": "可決", "reason": "安全と公平が満たされること"}
    return {"vote": "否決", "reason": "自由原則の毀損懸念。任意運用を提案"}

# ===== 要約（軽量） =====
def summarize_history(msgs: List[TurnMsg], limit_chars: int = 420) -> str:
    lines = [f"[R{m.round} {m.persona}] {m.text}（{m.stance}）" for m in msgs[-60:]]
    s = "\n".join(lines)
    return s[-limit_chars:] if len(s) > limit_chars else (s or "(まだ発言なし)")

# ===== 討議本体 =====
def run_council(proposal: str, total_rounds: int):
    with LOCK:
        STATE.running = True
        STATE.proposal = proposal
        STATE.round = 0
        STATE.total_rounds = max(10, int(total_rounds))
        STATE.messages.clear()
        STATE.final_votes.clear()
        STATE.final_result = ""
        STATE.error = ""
        for p in PERSONAS: STATE.thinking[p.code] = False
    log(f"START proposal='{proposal[:70]}' rounds={STATE.total_rounds}")

    try:
        for r in range(1, STATE.total_rounds + 1):
            with LOCK:
                if STATE.maintenance or STATE.inspection:
                    log("Run aborted due to mode change.")
                    break
                STATE.round = r
                summary = summarize_history(STATE.messages)
            # 3人格順に
            for p in PERSONAS:
                with LOCK: STATE.thinking[p.code] = True
                prompt = ROUND_PROMPT.format(code=p.code, role=p.role, proposal=proposal, summary=summary)
                if STATE.maintenance:  # プロンプト抜粋も表示（内部思考ではなく入力内容）
                    log(f"Prompt[{p.code}]: {prompt[:160].replace(chr(10),' ')} …")
                try:
                    obj = gemini_json(prompt)
                    utter = obj.get("utterance", "").strip()
                    stance = obj.get("stance", "保留").strip()
                except Exception as e:
                    log(f"ROUND Fallback {p.code}: {e}")
                    fb = local_round_fallback(p.code)
                    utter, stance = fb["utterance"], fb["stance"]
                with LOCK:
                    STATE.messages.append(TurnMsg(p.code, utter, stance, r))
                    STATE.thinking[p.code] = False
                    tlog(f"R{r} {p.code}: {stance} | {utter}")
                    log(f"R{r} {p.code}: {stance} | {utter}")
            time.sleep(0.8)

        # 最終投票
        with LOCK:
            summary = summarize_history(STATE.messages, 1600)
        for p in PERSONAS:
            with LOCK: STATE.thinking[p.code] = True
            prompt = FINAL_PROMPT.format(code=p.code, role=p.role, proposal=proposal,
                                         summary=summary, rounds=STATE.total_rounds)
            if STATE.maintenance:
                log(f"FinalPrompt[{p.code}]: {prompt[:160].replace(chr(10),' ')} …")
            try:
                obj = gemini_json(prompt)
                vote = obj.get("vote", "否決")
                reason = obj.get("reason", "")[:120]
            except Exception as e:
                log(f"FINAL Fallback {p.code}: {e}")
                fb = local_final_fallback(p.code)
                vote, reason = fb["vote"], fb["reason"]
            with LOCK:
                STATE.final_votes[p.code] = {"vote": vote, "reason": reason}
                STATE.thinking[p.code] = False
                tlog(f"VOTE {p.code}: {vote}（{reason}）")
                log(f"VOTE {p.code}: {vote}（{reason}）")

        with LOCK:
            yes = sum(1 for v in STATE.final_votes.values() if v.get("vote") == "可決")
            STATE.final_result = "可決" if yes >= 2 else "否決"
            tlog(f"FINAL RESULT: {STATE.final_result}")
            log(f"FINAL RESULT: {STATE.final_result}")

    except Exception as e:
        with LOCK:
            STATE.error = str(e)
        log(f"ERROR: {e}")
    finally:
        with LOCK:
            STATE.running = False

# ===== Web =====
app = Flask(__name__)

HTML = r"""
<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<title>Magi-III Council</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
  /* === NGE Magi風テーマ === */
  :root { --neo:#ff8c00; --green:#2aff00; --blue:#4fb8ff; --red:#f04747; --bg:#000; --warn:#ff0; }
  html,body{margin:0;background:var(--bg);color:#eee;font-family:Meiryo,Segoe UI,Helvetica,Arial,sans-serif}
  .wrap{max-width:1280px;margin:10px auto;padding:0 12px}
  .outer{border:3px solid var(--green); padding:4px;}             /* 外周の緑ライン */
  .frame{position:relative;border:3px solid var(--neo);padding:10px;background:#070707}
  .inner{border:3px solid var(--neo);padding:10px;position:relative;background:#0b0b0b}
  .topbar{display:flex;justify-content:space-between;align-items:center;margin:2px 0 10px}
  .logoL{color:#b6ff00;font-size:13px}
  .logoR{color:#ffcc66;font-size:13px}
  .title{color:var(--neo);font-weight:900;font-size:38px;margin:6px 0 2px}
  .leftinfo{position:absolute;left:18px;top:110px;color:var(--neo);font-family:Consolas,monospace;font-size:20px;line-height:1.55}
  .rightpanel{position:absolute;right:18px;top:140px;color:#ff9966;text-align:left}
  .rightpanel .lbl{color:#ff5c42;font-weight:900}
  .statusBadge{position:absolute;right:18px;top:86px;border:3px solid var(--neo);color:var(--warn);padding:4px 8px;font-weight:900}
  .grid{display:grid;grid-template-columns:1fr 1fr;grid-template-rows:auto auto;gap:22px;margin-top:16px}
  .box{position:relative;min-height:220px}
  .plat{position:relative;background:var(--blue);height:100%;clip-path:polygon(5% 0%,95% 0%,85% 78%,15% 78%);} /* 基本台形 */
  .name{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);font-family:Consolas,monospace;font-weight:900;font-size:30px;color:#003c66;letter-spacing:1px;text-align:center}
  .content{position:absolute;left:10px;right:10px;bottom:8px;color:#002741;font-size:14px;white-space:pre-wrap}
  .magi{position:absolute;left:50%;top:66%;transform:translate(-50%,-50%);color:var(--neo);font-family:Consolas,monospace;font-size:40px;font-weight:900}
  .magiSub{position:absolute;left:50%;top:73%;transform:translateX(-50%);color:var(--neo);font-family:Consolas,monospace;font-size:16px}
  /* 3枚の形状を近似 */
  #BALTHASAR .plat{clip-path:polygon(7% 0%,93% 0%,86% 82%,14% 82%);}
  #CASPAR .plat{clip-path:polygon(7% 10%,97% 3%,97% 90%,7% 90%);}
  #MELCHIOR .plat{clip-path:polygon(3% 3%,93% 10%,93% 90%,3% 90%);} /* 常に青（否決時のみ赤化） */
  /* 結線 */
  .linkL,.linkR{position:absolute;width:80px;height:6px;background:var(--neo);top:60%;transform:translateY(-50%);}
  .linkL{left:36%; transform:skewX(-35deg);}
  .linkR{right:36%; transform:skewX(35deg);}
  .baseLine{position:absolute;left:14%;right:14%;bottom:16%;height:6px;background:var(--neo);}
  /* ステータス色：可決=青のまま、否決=赤 */
  .ng .plat{ background: var(--red) !important; }
  /* 考え中ブリンク（0.25s ON/0.25s OFF） */
  @keyframes blink { 0%{opacity:1} 50%{opacity:1} 50.01%{opacity:0} 100%{opacity:0} }
  .thinking .plat{ animation: blink .5s steps(1,start) infinite; }
  /* 下段のコントロール（緑枠の外側） */
  .ctrls{display:flex;gap:10px;align-items:center;margin:10px 0}
  textarea{width:100%;height:90px;border:1px solid #333;border-radius:6px;background:#050505;color:#eee;padding:8px}
  button{background:#111;color:#eee;border:1px solid #444;padding:6px 12px;border-radius:8px;cursor:pointer}
  button:hover{border-color:#888}
  label.switch{display:inline-flex;gap:6px;align-items:center}
  .panel{border:2px solid #333;background:#0a0a0a;border-radius:6px;padding:8px}
  .panel h4{margin:0 0 6px;color:#ffcc66}
  .mono{font-family:Consolas,monospace;white-space:pre-wrap;word-break:break-word}
  .cols{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:12px}
  .tiny{font-size:12px;color:#aaa}
</style>
</head>
<body>
<div class="wrap outer">
  <div class="frame">
    <div class="inner">
      <div class="topbar">
        <div class="logoL">Visual Audio System Control / NGE / MAGI HACK Theme</div>
        <div class="logoR">Re:Work ▸ ONLINE</div>
      </div>

      <div class="title">Current Operation</div>
      <div class="leftinfo">
        CODE : 672<br>
        FILE : &nbsp;&nbsp;MAGI_SYS<br>
        EXTENTION : 4096<br>
        EX_MODE : &nbsp;ERR<br>
        PRIORITY : &nbsp;S+
      </div>

      <div id="badge" class="statusBadge">待機中</div>

      <div class="rightpanel">
        <div class="lbl">EMERGENCY</div>
        <div>:STATUS</div>
        <div>:PROGRESS</div>
        <div>31%&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;:TOTAL</div>
        <div>00:39&nbsp;&nbsp;&nbsp;:REMAINING TIME</div>
      </div>

      <div class="grid" style="margin-top:16px">
        <div class="box" id="BALTHASAR" style="grid-column:1/3;min-height:260px">
          <div class="plat">
            <div class="name">BALTHASAR・2</div>
            <div class="content"></div>
          </div>
        </div>
        <div class="box" id="CASPAR">
          <div class="plat">
            <div class="name">CASPAR・3</div>
            <div class="content"></div>
          </div>
        </div>
        <div class="box" id="MELCHIOR">
          <div class="plat">
            <div class="name">MELCHIOR・1</div>
            <div class="content"></div>
          </div>
        </div>
      </div>

      <div class="linkL"></div><div class="linkR"></div><div class="baseLine"></div>
      <div class="magi">M A G I・01</div>
      <div class="magiSub">ORIGINAL</div>

      <div class="cols">
        <div class="panel">
          <h4>Debug</h4>
          <div id="cmd" class="mono tiny">—</div>
        </div>
        <div class="panel">
          <h4>Transcript (utterance / stance)</h4>
          <div id="trans" class="mono tiny">—</div>
        </div>
      </div>

      <div style="margin-top:8px;color:#ffcc66;font-weight:900">Final: <span id="final">—</span></div>
      <div class="tiny" id="votes"></div>
    </div>
  </div>

  <!-- 緑枠の外に配置 -->
  <div style="margin-top:8px;">
    <div class="ctrls">
      <button id="startBtn">START</button>
      <label class="switch"><input type="checkbox" id="maintenance"> Maintenance</label>
      <label class="switch"><input type="checkbox" id="inspection"> Periodic Check</label>
      <span id="info" class="tiny"></span>
    </div>
    <textarea id="proposal">新しく部室で掃除当番を決める。『自由に来て自由に過ごす部活』の掟と矛盾しないか？</textarea>
  </div>
</div>

<script>
async function post(url, body){
  const r = await fetch(url, {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body||{})});
  return r.json();
}
async function refresh(){
  const s = await (await fetch('/status')).json();

  // バッジ
  const badge = document.getElementById('badge');
  if(s.inspection) badge.textContent = '点検中';
  else if(s.maintenance) badge.textContent = 'メンテ中';
  else badge.textContent = s.running ? `審議中 R${s.round}/${s.total_rounds}` : (s.final_result ? '審了' : '待機中');

  // 入力/ボタンのロック
  const locked = !!(s.inspection || s.maintenance || s.running);
  document.getElementById('proposal').disabled = locked;
  document.getElementById('startBtn').disabled = locked;

  // スイッチ同期
  document.getElementById('maintenance').checked = s.maintenance;
  document.getElementById('inspection').checked = s.inspection;

  // 直近メッセージ
  const latest = {};
  for(const m of s.messages){ latest[m.persona]=m; }

  // パネル更新
  for(const id of ["BALTHASAR","CASPAR","MELCHIOR"]){
    const box = document.getElementById(id);
    const el  = box.querySelector('.content');
    let cls = 'box';
    if(s.final_votes && s.final_votes[id]){
      if(s.final_votes[id].vote === '否決') cls += ' ng';
    }else if(s.thinking && s.thinking[id]){
      cls += ' thinking';
    }
    const m = latest[id];
    el.textContent = m ? (`R${m.round}：${m.text}\n【暫定】${m.stance}`) : "—";
    box.className = cls;
  }

  // 最終
  const final = document.getElementById('final');
  const votes = document.getElementById('votes');
  if(s.final_result){
    final.textContent = s.final_result;
    votes.innerHTML = '';
    for(const [k,v] of Object.entries(s.final_votes||{})){
      const span = document.createElement('span');
      span.textContent = `${k}: ${v.vote}（${v.reason}） `;
      votes.appendChild(span);
    }
  }else{
    final.textContent = "—";
    votes.textContent = '';
  }

  // Debug/Transcript
  document.getElementById('cmd').textContent   = (s.debug||[]).join("\n") || "—";
  document.getElementById('trans').textContent = (s.transcript||[]).join("\n") || "—";
}

document.getElementById('startBtn').addEventListener('click', async ()=>{
  const text = document.getElementById('proposal').value.trim();
  const st = await (await fetch('/status')).json();
  if(st.inspection){ alert("定期検診モード中は開始できません。"); return; }
  if(st.maintenance){ alert("メンテナンスモード中は開始できません。"); return; }
  if(!text){ alert("提案を入力してください。"); return; }
  await post('/start', {proposal:text, rounds:10});
});
document.getElementById('maintenance').addEventListener('change', async (e)=>{
  await post('/mode', {maintenance:e.target.checked});
});
document.getElementById('inspection').addEventListener('change', async (e)=>{
  await post('/mode', {inspection:e.target.checked});
});

setInterval(refresh, 1000);
refresh();
</script>
</body>
</html>
"""

@app.route("/")
def index():
    return render_template_string(HTML)

@app.route("/mode", methods=["POST"])
def mode():
    data = request.get_json(force=True)
    with LOCK:
        if "maintenance" in data:
            STATE.maintenance = bool(data["maintenance"]); log(f"MODE maintenance={STATE.maintenance}")
        if "inspection" in data:
            STATE.inspection  = bool(data["inspection"]);  log(f"MODE inspection={STATE.inspection}")
    return jsonify({"ok": True})

@app.route("/start", methods=["POST"])
def start():
    data = request.get_json(force=True)
    proposal = (data.get("proposal") or "").strip()
    rounds = int(data.get("rounds") or 10)

    with LOCK:
        if STATE.running:     return jsonify({"ok": False, "error": "already running"}), 409
        if STATE.maintenance: return jsonify({"ok": False, "error": "maintenance"}), 423
        if STATE.inspection:  return jsonify({"ok": False, "error": "inspection"}), 423
    if not proposal:          return jsonify({"ok": False, "error": "empty"}), 400

    threading.Thread(target=run_council, args=(proposal, rounds), daemon=True).start()
    return jsonify({"ok": True})

@app.route("/status")
def status():
    with LOCK:
        payload = {
            "running": STATE.running,
            "proposal": STATE.proposal,
            "round": STATE.round,
            "total_rounds": STATE.total_rounds,
            "messages": [m.__dict__ for m in STATE.messages[-9:]],
            "final_votes": STATE.final_votes,
            "final_result": STATE.final_result,
            "error": STATE.error,
            "maintenance": STATE.maintenance,
            "inspection": STATE.inspection,
            "thinking": STATE.thinking,
            "debug": list(STATE.debug_log)[-160:],
            "transcript": list(STATE.transcript)[-160:],
            "last_model": STATE.last_model,
            "banned_models": list(STATE.banned_models),
        }
    return jsonify(payload)

def main():
    log("Server boot")
    app.run(host="0.0.0.0", port=3000, debug=False, threaded=True)

if __name__ == "__main__":
    main()
