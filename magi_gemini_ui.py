#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Magi（三賢者）風 UI × Gemini API
- Scientist (MELCHIOR), Mother (BALTHASAR), Woman (CASPER) の3人格が審議
- 各人格は「可決 / 否決」と短い理由をJSONで返答
- 多数決で最終結論を表示
- UIはエヴァのMagi風パネルをTkinter Canvasで再現
"""

import os
import sys
import json
import threading
import queue
import time
from dataclasses import dataclass
import tkinter as tk
from tkinter import ttk, messagebox

# === Gemini SDK ===
try:
    import google.generativeai as genai
except ImportError:
    print("google-generativeai が見つかりません。`pip install google-generativeai` を実行してください。")
    sys.exit(1)

API_KEY = os.getenv("GEMINI_API_KEY")
if not API_KEY:
    print("環境変数 GEMINI_API_KEY が未設定です。エクスポートしてから実行してください。")
    sys.exit(1)

genai.configure(api_key=API_KEY)

# モデル名は必要に応じて変更可（例: "gemini-1.5-pro", "gemini-1.5-flash"）
MODEL_NAME = "gemini-1.5-pro"

# ======== 役割定義 ========
@dataclass
class Persona:
    code: str         # MELCHIOR / BALTHASAR / CASPER
    jp_name: str      # 表示名
    prompt_role: str  # 指針（システム相当）

PERSONAS = [
    Persona(
        code="MELCHIOR",
        jp_name="MELCHIOR・1",
        prompt_role=(
            "あなたは『科学者としての人格のメルキオール』です。"
            "実験とデータに基づき、再現性・確率・リスク評価・コスト便益を重視します。"
            "感情に流されず、仮説検証と安全裕度を厳密に扱ってください。"
        ),
    ),
    Persona(
        code="BALTHASAR",
        jp_name="BALTHASAR・2",
        prompt_role=(
            "あなたは『母としての人格のバルタザール』です。"
            "安全・倫理・長期的幸福・弱者保護・コミュニティの調和を最優先します。"
            "危険や依存、逸脱行為には慎重で、現実的な代替案の提案も行います。"
        ),
    ),
    Persona(
        code="CASPER",
        jp_name="CASPER・3",
        prompt_role=(
            "あなたは『女としての人格のカスパー』です。"
            "現実的でしたたかな交渉感覚、社会的評価、直感と経験知を重視します。"
            "利害関係者の心理、タイミング、政治的コストも考慮してください。"
        ),
    ),
]

# ======== プロンプト雛形 ========
PROMPT_TEMPLATE = """次の提案について、あなたの人格（{code}）として短く審議し、最終結論を出してください。

【提案】:
{proposal}

【出力仕様（厳守）】
- 日本語で出力
- JSON 1個のみ、余計な文章やコードブロックなし
- フィールド:
  {{
    "persona": "{code}",
    "vote": "可決" または "否決",
    "reason": "70文字以内で端的に理由。必要なら条件付き可決も可。"
  }}

評価観点（参考）:
- {role}
- 他の2人格（科学者/母/女）が想定しそうな懸念・賛成点も10秒で頭の中で検討した上で、あなた自身の最終判断を出す。
"""

# ======== API 呼び出し ========
def call_gemini(persona: Persona, proposal: str) -> dict:
    model = genai.GenerativeModel(MODEL_NAME)
    prompt = PROMPT_TEMPLATE.format(code=persona.code, proposal=proposal, role=persona.prompt_role)
    # safety/JSON安定化のため temperature低め
    try:
        resp = model.generate_content(
            prompt,
            generation_config=genai.types.GenerationConfig(
                temperature=0.4,
                max_output_tokens=256,
            ),
        )
        text = resp.text.strip()
        # JSON 以外が混じる場合に備え簡易抽出
        start = text.find("{")
        end = text.rfind("}")
        if start != -1 and end != -1:
            text = text[start : end + 1]
        data = json.loads(text)
        return {
            "persona": data.get("persona", persona.code),
            "vote": data.get("vote", "否決"),
            "reason": data.get("reason", "").strip()[:100],
            "raw": text,
            "ok": True,
        }
    except Exception as e:
        return {
            "persona": persona.code,
            "vote": "否決",
            "reason": f"解析失敗: {e}",
            "raw": "",
            "ok": False,
        }

# ======== UI ========
class MagiUI(tk.Tk):
    def __init__(self):
        super().__init__()
        self.title("Magi-III Council (Gemini)")
        self.geometry("980x680")
        self.configure(bg="black")
        self.resizable(False, False)

        self.result_queue = queue.Queue()

        # 入力部
        frm_top = tk.Frame(self, bg="black")
        frm_top.pack(fill="x", padx=16, pady=(12, 4))

        tk.Label(frm_top, text="提案文を入力 → [審議開始]", fg="#FFA500", bg="black",
                 font=("Meiryo UI", 12, "bold")).pack(anchor="w")

        self.txt = tk.Text(frm_top, height=4, font=("Meiryo UI", 11))
        self.txt.pack(fill="x", pady=6)
        self.txt.insert("1.0", "新しく部室で掃除当番を決める。『自由に来て自由に過ごす部活』の掟と矛盾しないか？")

        frm_btn = tk.Frame(frm_top, bg="black")
        frm_btn.pack(fill="x")
        self.btn = ttk.Button(frm_btn, text="審議開始", command=self.start_deliberation)
        self.btn.pack(side="left")
        self.status_lbl = tk.Label(frm_btn, text="待機中", fg="#00FFFF", bg="black", font=("Consolas", 11))
        self.status_lbl.pack(side="right")

        # Canvas (Magi風)
        self.canvas = tk.Canvas(self, width=940, height=520, bg="black", highlightthickness=0)
        self.canvas.pack(padx=16, pady=8)

        self.draw_frame()
        self.draw_panels()

        # 最下段の最終結果
        self.final_var = tk.StringVar(value="—")
        self.final_label = tk.Label(self, text="最終判定：—", fg="#FFFF00", bg="black",
                                    font=("Meiryo UI", 18, "bold"))
        self.final_label.pack(pady=(0, 10))

        self.after(100, self.poll_results)

    # --- MAGI風装飾 ---
    def draw_frame(self):
        c = self.canvas
        # 外枠
        c.create_rectangle(10, 10, 930, 510, outline="#FF8C00", width=4)
        # タイトル帯
        c.create_rectangle(40, 40, 890, 90, outline="", fill="")
        c.create_text(100, 65, text="提 訴", fill="#FFA500", font=("Meiryo UI", 20, "bold"))
        c.create_text(830, 65, text="決 議", fill="#FFA500", font=("Meiryo UI", 20, "bold"))
        # 左側コード領域
        c.create_text(110, 130,
                      text="CODE : 127\nFILE : MAGI_SYS\nEXTENSION : 4088\nEX_MODE : OFF\nPRIORITY : AAA",
                      fill="#FFA500", font=("Consolas", 11), anchor="w")

        # 「審議中」パネル
        self.judging_rect = c.create_rectangle(700, 110, 860, 150, fill="#202020", outline="#FFA500", width=3)
        self.judging_text = c.create_text(780, 130, text="待機中", fill="#FFFF00",
                                          font=("Meiryo UI", 14, "bold"))

        # MAGIラベル
        c.create_text(470, 310, text="M A G I", fill="#FFA500", font=("Consolas", 18, "bold"))

    def draw_panels(self):
        c = self.canvas
        # パネル座標
        self.panel_coords = {
            "BALTHASAR": (320, 110, 620, 250),  # 上
            "CASPER":    (80, 260, 380, 400),   # 左下
            "MELCHIOR":  (560, 260, 860, 400),  # 右下
        }
        self.panel_rects = {}
        self.panel_name_texts = {}
        self.panel_result_texts = {}

        for p in PERSONAS:
            x1, y1, x2, y2 = self.panel_coords[p.code]
            rect = c.create_rectangle(x1, y1, x2, y2, fill="#7FFFD4", outline="#303030", width=6)
            self.panel_rects[p.code] = rect
            self.panel_name_texts[p.code] = c.create_text((x1 + x2)//2, y1 + 22,
                                                          text=p.jp_name, fill="#000000",
                                                          font=("Consolas", 14, "bold"))
            self.panel_result_texts[p.code] = c.create_text((x1 + x2)//2, (y1 + y2)//2 + 10,
                                                            text="—", fill="#000000",
                                                            font=("Meiryo UI", 13))

    # --- 進行 ---
    def start_deliberation(self):
        proposal = self.txt.get("1.0", "end").strip()
        if not proposal:
            messagebox.showwarning("入力不足", "提案文を入力してください。")
            return

        # リセット表示
        self.set_status("審議中…")
        self.canvas.itemconfig(self.judging_text, text="審議中")
        for p in PERSONAS:
            self.canvas.itemconfig(self.panel_result_texts[p.code], text="分析中…")
            self.canvas.itemconfig(self.panel_rects[p.code], fill="#7FFFD4")

        self.final_var.set("—")
        self.final_label.config(text="最終判定：—")

        # 並列でAPI呼び出し
        def worker(persona: Persona):
            result = call_gemini(persona, proposal)
            self.result_queue.put(result)

        for p in PERSONAS:
            threading.Thread(target=worker, args=(p,), daemon=True).start()

    def poll_results(self):
        updated = False
        try:
            while True:
                res = self.result_queue.get_nowait()
                updated = True
                self.update_panel(res)
        except queue.Empty:
            pass

        if updated:
            # 3件揃ったら多数決
            if all(self.canvas.itemcget(self.panel_result_texts[p.code], "text") != "分析中…" 
                   for p in PERSONAS):
                self.decide_majority()

        self.after(120, self.poll_results)

    def update_panel(self, res: dict):
        code = res["persona"]
        vote = res["vote"]
        reason = res["reason"]
        # 色：可決→淡い緑、否決→淡い赤
        color = "#b7f7b7" if vote == "可決" else "#f7b7b7"
        self.canvas.itemconfig(self.panel_rects[code], fill=color)
        self.canvas.itemconfig(self.panel_result_texts[code],
                               text=f"{vote}\n{reason}")

    def decide_majority(self):
        self.set_status("審了")
        self.canvas.itemconfig(self.judging_text, text="審了")

        votes = {}
        for p in PERSONAS:
            txt = self.canvas.itemcget(self.panel_result_texts[p.code], "text")
            v = "否決"
            if txt.startswith("可決") or "\n可決" in txt:
                v = "可決"
            votes[p.code] = v

        yes = sum(1 for v in votes.values() if v == "可決")
        no  = sum(1 for v in votes.values() if v == "否決")
        final = "可決" if yes >= 2 else "否決"
        self.final_label.config(text=f"最終判定：{final}（可決 {yes} : 否決 {no}）")

    def set_status(self, text: str):
        self.status_lbl.config(text=text)

# ======== エントリーポイント ========
def main():
    app = MagiUI()
    app.mainloop()

if __name__ == "__main__":
    main()
