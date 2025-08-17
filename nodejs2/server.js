import 'dotenv/config';
import express from 'express';
import http from 'http';
import { WebSocketServer } from 'ws';
import path from 'path';
import { fileURLToPath } from 'url';
import { spawn } from 'child_process';

/* =========================
   設定（.env で上書き可）
   ========================= */
const PORT = Number(process.env.PORT || 3000);

const LLM_BASE_URL = process.env.LLM_BASE_URL || 'http://localhost:1234/v1/chat/completions';
const LLM_MODEL = process.env.LLM_MODEL || 'local-model';
const LLM_TEMPERATURE = Number(process.env.LLM_TEMPERATURE || 0.7);
const LLM_TOP_P = Number(process.env.LLM_TOP_P || 0.95);
const LLM_MAX_TOKENS = Number(process.env.LLM_MAX_TOKENS || 512);

const DEBATE_MAX_LOOPS = Number(process.env.DEBATE_MAX_LOOPS || 10);
const THINK_TIMEOUT_MS = Number(process.env.THINK_TIMEOUT_MS || 10000);
const REQUEST_TIMEOUT_MS = Number(process.env.REQUEST_TIMEOUT_MS || 20000);
const RETRY_MAX = Number(process.env.RETRY_MAX || 2);
const RETRY_BACKOFF_MS = Number(process.env.RETRY_BACKOFF_MS || 600);
const HISTORY_MAX_MESSAGES = Number(process.env.HISTORY_MAX_MESSAGES || 30);
const HISTORY_SUMMARY_KEEP = Number(process.env.HISTORY_SUMMARY_KEEP || 6);
const WS_FLUSH_INTERVAL_MS = Number(process.env.WS_FLUSH_INTERVAL_MS || 50);
const DEBATE_HARD_TIMEOUT_MS = Number(process.env.DEBATE_HARD_TIMEOUT_MS || 150000);

/* =========================
   Express / 静的配信
   ========================= */
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();

// 安全ヘッダ（軽量版 helmet）
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'DENY');
  // CSP: self からの読み込みのみ許可。WS と LM Studio 接続を許可
  res.setHeader(
    'Content-Security-Policy',
    [
      "default-src 'self'",
      "img-src 'self' data:",
      "style-src 'self' 'unsafe-inline'", // 既存CSSの自由度維持（インライン変数など）
      "script-src 'self'",
      "connect-src 'self' ws: http://localhost:1234",
      "frame-ancestors 'none'"
    ].join('; ')
  );
  next();
});

app.use(express.json({ limit: '512kb' }));
app.use(express.static(path.join(__dirname, 'public'), { index: 'index.html', cacheControl: true, maxAge: '1h' }));

const server = http.createServer(app);
const wss = new WebSocketServer({ server });

/* =========================
   WebSocket（単一接続前提 + バッチ送信）
   ========================= */
let activeSocket = null;
const wsQueue = [];
let wsTimer = null;

function enqueueWS(msg) {
  wsQueue.push(msg);
  if (!wsTimer) {
    wsTimer = setTimeout(() => {
      if (activeSocket && activeSocket.readyState === 1) {
        for (const m of wsQueue) activeSocket.send(JSON.stringify(m));
      }
      wsQueue.length = 0;
      wsTimer = null;
    }, WS_FLUSH_INTERVAL_MS);
  }
}
function broadcast(type, payload = {}) {
  enqueueWS({ type, ...payload });
}

wss.on('connection', (ws) => {
  activeSocket = ws;
  ws.on('close', () => {
    if (activeSocket === ws) activeSocket = null;
  });
});

/* =========================
   LLM 呼び出し（LM Studio 前提）
   ========================= */
async function callLLM(messages, {
  temperature = LLM_TEMPERATURE,
  top_p = LLM_TOP_P,
  max_tokens = LLM_MAX_TOKENS
} = {}) {
  let attempt = 0;
  while (true) {
    attempt++;
    const ac = new AbortController();
    const t = setTimeout(() => ac.abort(), REQUEST_TIMEOUT_MS);
    try {
      const res = await fetch(LLM_BASE_URL, {
        method: 'POST',
        signal: ac.signal,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          model: LLM_MODEL,
          messages,
          temperature,
          top_p,
          max_tokens
        })
      });
      clearTimeout(t);
      if (!res.ok) throw new Error(`LLM HTTP ${res.status}`);
      const data = await res.json();
      const content = data?.choices?.[0]?.message?.content?.trim();
      if (!content) throw new Error('LLM empty content');
      return content;
    } catch (e) {
      clearTimeout(t);
      if (attempt > RETRY_MAX) throw e;
      await new Promise(r => setTimeout(r, RETRY_BACKOFF_MS * attempt));
    }
  }
}

/* =========================
   履歴リングバッファ + 軽量サマリ
   ========================= */
function compactHistory(history) {
  if (history.length <= HISTORY_MAX_MESSAGES) return history;
  const keepTail = history.slice(-HISTORY_SUMMARY_KEEP);
  const head = history.slice(0, history.length - HISTORY_SUMMARY_KEEP);

  const pick = {};
  for (let i = head.length - 1; i >= 0; i--) {
    const h = head[i];
    if (!pick[h.role]) pick[h.role] = (h.content || '').slice(0, 280);
  }
  const summary = Object.entries(pick)
    .map(([role, text]) => `${role.toUpperCase()}: ${text}`)
    .join('\n');

  return [
    { role: 'system', content: `前段の履歴は以下に要約済み:\n${summary}` },
    ...keepTail
  ];
}
function pushHistory(history, role, content) {
  history.push({ role, content });
  if (history.length > HISTORY_MAX_MESSAGES) {
    const c = compactHistory(history);
    history.length = 0;
    history.push(...c);
  }
}

/* =========================
   三人格 定義（プロンプト）
   ========================= */
const PERSONAE = [
  {
    key: 'MELCHIOR-1',
    style: '科学者。データ・効率重視。倫理・感情は二の次。簡潔・論理的・短文。'
  },
  {
    key: 'BALTHAZAR-2',
    style: '母。倫理と弱者保護を最優先。安全第一。懸念あればためらわず否定。'
  },
  {
    key: 'CASPER-3',
    style: '現実主義の個人。妥協点・社会受容性を重視。柔軟で具体。'
  }
];

const NEXT_MOVE_SYSTEM = (name, style) => [
  { role: 'system', content:
`あなたは会議の参加者 ${name} として振る舞います。
人物像: ${style}
これから、行動を一つだけ選びます。
候補: REBUTTAL(反論) / QUESTION(質問) / STATEMENT(意見陳述) / VOTE(採決に進む提案)。
出力は JSON のみ:
{"action":"REBUTTAL|QUESTION|STATEMENT|VOTE","target":"MELCHIOR-1|BALTHAZAR-2|CASPER-3|ALL","brief":"20〜80字の要旨"}` }
];

const SPEAK_SYSTEM = (name, style) => [
  { role: 'system', content:
`あなたは ${name}（${style}）です。
議題に対して短く発言します。最大200字。専門用語を控え、簡潔に。` }
];

const VOTE_SYSTEM = (name, style) => [
  { role: 'system', content:
`あなたは ${name}（${style}）として最終投票を行います。
出力は JSON のみ:
{"vote":"APPROVE|REJECT","reason":"20〜80字の理由"}` }
];

/* =========================
   パーサ（堅牢化）
   ========================= */
function safeJSON(text) {
  try { return JSON.parse(text); } catch { return null; }
}
function normAction(a) {
  const t = String(a || '').toUpperCase();
  if (['REBUTTAL','QUESTION','STATEMENT','VOTE'].includes(t)) return t;
  return 'STATEMENT';
}
function normTarget(t) {
  const s = String(t || 'ALL').toUpperCase();
  if (['MELCHIOR-1','BALTHAZAR-2','CASPER-3','ALL'].includes(s)) return s;
  return 'ALL';
}

/* =========================
   審議ランナー
   ========================= */
let currentRunner = null;

class DebateRunner {
  constructor(agenda) {
    this.agenda = agenda;
    this.startAt = Date.now();
    this.history = [
      { role: 'system', content: 'あなた達は3名の参加者として討論します。各発話は200字以内で簡潔に。敬体で構いません。' },
      { role: 'user', content: `議題: ${agenda}` }
    ];
  }

  async getNextMove(persona) {
    const sys = NEXT_MOVE_SYSTEM(persona.key, persona.style);
    const messages = [...sys, ...this.history];
    const raw = await callLLM(messages, { max_tokens: 128, temperature: 0.4 });
    const parsed = safeJSON(raw) || {};
    return {
      action: normAction(parsed.action),
      target: normTarget(parsed.target),
      brief: String(parsed.brief || '').slice(0, 120)
    };
  }

  async speakAs(persona, directive) {
    const sys = SPEAK_SYSTEM(persona.key, persona.style);
    const prompt = `【役割】${directive}\n【条件】最大200字で簡潔に述べてください。`;
    const messages = [...sys, ...this.history, { role: 'user', content: prompt }];
    pushHistory(this.history, 'user', `[${persona.key}] 指示: ${directive}`);
    const text = await callLLM(messages, { max_tokens: 180, temperature: 0.7 });
    pushHistory(this.history, 'assistant', `[${persona.key}] ${text}`);
    broadcast('discussion', { name: persona.key, text });
    return text;
  }

  async finalVote(persona) {
    const sys = VOTE_SYSTEM(persona.key, persona.style);
    const messages = [...sys, ...this.history];
    const raw = await callLLM(messages, { max_tokens: 128, temperature: 0.3 });
    const parsed = safeJSON(raw) || {};
    const vote = String(parsed.vote || '').toUpperCase() === 'APPROVE' ? '可決' : '否決';
    const reason = String(parsed.reason || '').slice(0, 120);
    broadcast('vote', { name: persona.key, vote, reason });
    return { vote, reason };
  }

  async run() {
    broadcast('clear');
    broadcast('log', { payload: `議題: ${this.agenda}` });

    let loop = 0;
    while (loop < DEBATE_MAX_LOOPS && (Date.now() - this.startAt) < DEBATE_HARD_TIMEOUT_MS) {
      loop++;
      broadcast('status', { thinking: PERSONAE.map(p => p.key) });

      // 並列で次の行動を取得（高速化）
      const ac = new AbortController();
      const tm = setTimeout(() => ac.abort(), THINK_TIMEOUT_MS);
      let moves;
      try {
        moves = await Promise.all(PERSONAE.map(p => this.getNextMove(p)));
      } catch (e) {
        moves = PERSONAE.map(() => ({ action: 'STATEMENT', target: 'ALL', brief: '進行継続' }));
      } finally {
        clearTimeout(tm);
      }

      // 投票提案が2名以上なら採決へ
      const voteProposers = moves.filter(m => m.action === 'VOTE').length;
      if (voteProposers >= 2) {
        broadcast('log', { payload: '2名以上が採決を提案 → 最終投票へ移行' });
        break;
      }

      // 優先度: REBUTTAL > QUESTION > STATEMENT
      const priorities = ['REBUTTAL','QUESTION','STATEMENT'];
      let chosenIdx = 0;
      for (const act of priorities) {
        const idx = moves.findIndex(m => m.action === act);
        if (idx !== -1) { chosenIdx = idx; break; }
      }
      const speaker = PERSONAE[chosenIdx];
      const mv = moves[chosenIdx];
      const directive = `${mv.action} 対象: ${mv.target} / 要旨: ${mv.brief || '—'}`;

      // ステータス解除
      broadcast('status', { thinking: [] });

      // 発話
      try {
        await this.speakAs(speaker, directive);
      } catch (e) {
        broadcast('log', { payload: `発話エラー: ${e.message}` });
      }
    }

    // 最終投票
    broadcast('log', { payload: '最終投票を開始します。' });
    const votes = [];
    for (const p of PERSONAE) {
      try {
        const v = await this.finalVote(p);
        votes.push(v.vote);
      } catch (e) {
        votes.push('否決');
        broadcast('log', { payload: `投票エラー(${p.key}): ${e.message}` });
      }
    }
    const approvals = votes.filter(v => v === '可決').length;
    const decision = approvals >= 2 ? '可決' : '否決';
    broadcast('final_decision', { decision });
  }
}

/* =========================
   API
   ========================= */
app.post('/deliberate', async (req, res) => {
  const agenda = String(req.body?.agenda || '').trim();
  if (!agenda) return res.status(400).json({ error: 'agenda required' });
  if (agenda.length > 500) return res.status(413).json({ error: 'agenda too long (<=500 chars)' });

  // 既存ランナーがいれば打ち切り（軽量運用）
  currentRunner = new DebateRunner(agenda);
  currentRunner.run().catch(err => {
    broadcast('log', { payload: `致命的エラー: ${err.message}` });
    broadcast('final_decision', { decision: '否決' });
  });

  res.status(202).json({ ok: true });
});

/* =========================
   起動
   ========================= */
server.listen(PORT, () => {
  console.log(`Server on http://localhost:${PORT}`);
  if (process.argv.includes('--with-electron')) {
    const child = spawn(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['electron', 'main.js'], {
      stdio: 'inherit'
    });
    child.on('exit', (code) => process.exit(code ?? 0));
  }
});
