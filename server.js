require('dotenv').config();
const express = require('express');
const http = require('http');
const path = require('path');
const { WebSocketServer } = require('ws');
const { spawn } = require('child_process');
const electron = require('electron');

// AI設定
const AI_CONFIG = {
  host: process.env.AI_HOST || 'localhost',
  port: process.env.AI_PORT || '1234',
  get url() {
    return `http://${this.host}:${this.port}/v1/chat/completions`;
  }
};

// 討論設定
const DELIBERATION_CONFIG = {
  timeout: parseInt(process.env.DELIBERATION_TIMEOUT) || 150000, // ミリ秒
  maxLoops: parseInt(process.env.MAX_DISCUSSION_LOOPS) || 6,
  minVoteCallers: parseInt(process.env.MIN_VOTE_CALLERS) || 2,
  responseDelay: parseInt(process.env.RESPONSE_DELAY) || 500,
  voteDelay: parseInt(process.env.VOTE_DELAY) || 400
};

// AI応答設定
const AI_RESPONSE_CONFIG = {
  decision: {
    temperature: parseFloat(process.env.DECISION_TEMPERATURE) || 0.5,
    maxTokens: parseInt(process.env.DECISION_MAX_TOKENS) || 20
  },
  discussion: {
    temperature: parseFloat(process.env.DISCUSSION_TEMPERATURE) || 0.7
  },
  vote: {
    temperature: parseFloat(process.env.VOTE_TEMPERATURE) || 0.1,
    maxTokens: parseInt(process.env.VOTE_MAX_TOKENS) || 5
  }
};

// 環境変数の確認ログを出力
console.log('=== AI接続設定確認 ===');
console.log('AI_HOST環境変数:', process.env.AI_HOST || '(未設定)');
console.log('AI_PORT環境変数:', process.env.AI_PORT || '(未設定)');
console.log('実際の接続先:', AI_CONFIG.url);
console.log('=====================');
console.log('=== 討論設定確認 ===');
console.log('タイムアウト:', DELIBERATION_CONFIG.timeout + 'ms');
console.log('最大ループ数:', DELIBERATION_CONFIG.maxLoops);
console.log('投票移行必要数:', DELIBERATION_CONFIG.minVoteCallers);
console.log('==================');

const PORT = 3000;

// --- Express Server Setup ---
const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname)));
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

// ====== ラン管理／緊急停止 ======
let activeRunId = 0;        // 進行中ランのID（0=なし）
let runSeq = 0;             // ランID採番
let abortRequested = false; // 緊急停止フラグ

app.post('/deliberate', async (req, res) => {
  const { agenda } = req.body;
  if (!agenda) return res.status(400).send({ error: 'Agenda is required' });
  // 新しいランを開始
  activeRunId = ++runSeq;
  abortRequested = false;
  res.status(202).send({ message: 'Deliberation started', runId: activeRunId });
  runMagiDeliberation(agenda, activeRunId).catch(err => {
    log('ERROR', 'runMagiDeliberation exception', { message: err?.message });
  });
});

// ★ 緊急停止：現在のランを中断
app.post('/abort', (req, res) => {
  abortRequested = true;
  // 以後のチェックで停止させる。念のため無効なIDへ飛ばす
  activeRunId = 0;
  log('INFO', 'ABORT requested');
  broadcast({ type: 'log', payload: '*** 緊急停止が要求されました。審議を中断します。' });
  res.json({ ok: true });
});

const server = http.createServer(app);

// --- WebSocket Server Setup ---
const wss = new WebSocketServer({ server });
let activeSocket = null;
wss.on('connection', (ws, req) => {
  log('INFO', 'WS client connected', { ip: req.socket.remoteAddress || '' });
  activeSocket = ws;
  ws.on('close', () => { activeSocket = null; log('INFO', 'WS client closed'); });
});

function broadcast(data) {
  if (activeSocket && activeSocket.readyState === activeSocket.OPEN) {
    activeSocket.send(JSON.stringify(data));
  }
}

// ===== ロガー（簡易） =====
function log(level, msg, meta) {
  const line = `[${new Date().toISOString()}] ${level} ${msg} ${meta ? JSON.stringify(meta) : ''}`;
  console.log(line);
}

// --- MAGI Deliberation Logic ---
const personalities = {
  'MELCHIOR-1': '科学者として、提示された議題をデータと論理のみに基づき、効率性と実現可能性を最優先して評価してください。感情的、倫理的な側面は分析から意図的に排除し、客観的な事実のみで結論を出してください。',
  'BALTHAZAR-2': '母親として、提示された議題が人間、特に弱者に与える影響を最優先に考慮してください。倫理、道徳、そして命の尊厳が、いかなる効率性や論理よりも重要です。少しでも懸念があれば、潜在的なリスクや苦痛を回避することを第一に、ためらわずに「否決」してください。',
  'CASPER-3': '一人の人間として、女として、また現実主義者として、提示された議題の現実的な落とし所や、社会全体に与える調和・不和を直感的に評価してください。論理や倫理だけでなく、人々の感情や「空気感」を読み取り、最終的に最も波風が立たない、あるいは現実的に受け入れられるであろう結論を出してください。時には、他の二者の意見とは全く異なる、大胆な第三の視点を持つこともあります。',
};

let conversationHistory = '';
let lastUtterances = {};

function aborted(myRunId) {
  return abortRequested || myRunId !== activeRunId;
}

async function runMagiDeliberation(agenda, myRunId) {
  if (aborted(myRunId)) return;

  const startTime = Date.now();
  const timeLimit = DELIBERATION_CONFIG.timeout;

  conversationHistory = `議題: 「${agenda}」\n\n`;
  lastUtterances = {};
  broadcast({ type: 'log', payload: `議題受信: ${agenda}` });
  broadcast({ type: 'clear' });

  if (aborted(myRunId)) return;

  // ステップ1: 全員の初期意見陳述
  broadcast({ type: 'log', payload: `第1次討論: 初期意見陳述` });
  await runGroupDiscussion(agenda, `あなたの立場から最初の意見を簡潔に述べてください。`, myRunId);
  if (aborted(myRunId)) return;

  // ステップ2: 自律的ディベート・ループ
  let loopCount = 0;
  const maxLoops = DELIBERATION_CONFIG.maxLoops;

  while (!aborted(myRunId) && loopCount < maxLoops) {
    loopCount++;
    if (Date.now() - startTime > timeLimit) {
      broadcast({ type: 'log', payload: `時間制限のため最終投票に移行します...` });
      break;
    }

    // フェーズ1: 全員が次の行動を意思決定
    broadcast({ type: 'log', payload: `第${loopCount + 1}次討論: 各人格が思考中...` });
    broadcast({ type: 'status', payload: { thinking: ['MELCHIOR-1', 'BALTHAZAR-2', 'CASPER-3'] } });

    const decisions = await Promise.all(
      Object.keys(personalities).map(name => getMagiNextMove(name, personalities[name], agenda, conversationHistory))
    ).catch(() => []);
    broadcast({ type: 'status', payload: { thinking: [] } });
    if (aborted(myRunId)) return;

    const voteCallers = (decisions || []).filter(d => d && d.action === 'VOTE');
    if (voteCallers.length >= DELIBERATION_CONFIG.minVoteCallers || loopCount >= maxLoops) {
      broadcast({ type: 'log', payload: `${voteCallers.map(v=>v.name).join(', ')}による動議に基づき、最終投票へ移行...` });
      break;
    }

    // フェーズ2: 発言者を選び、発言を生成
    const speakerDecision =
      (decisions && decisions.find(d => d.action === 'REBUTTAL')) ||
      (decisions && decisions.find(d => d.action === 'QUESTION')) ||
      (decisions && decisions[Math.floor(Math.random() * decisions.length)]) || { name: 'MELCHIOR-1', action: 'STATEMENT', target: 'ALL' };

    const { name: speaker, action, target } = speakerDecision;
    let instruction = '';
    let thinkingGroup = [speaker];

    if (target && target !== 'ALL' && target !== speaker) {
      thinkingGroup.push(target);
      instruction = `あなたは「${target}に${action}する」と決めました。相手の最新の発言「${lastUtterances[target] || '（記録なし）'}」などを参考に、あなたの発言を生成してください。`;
    } else {
      instruction = `あなたは「全員に${action}する」と決めました。議論全体を踏まえ、あなたの発言を生成してください。`;
    }

    broadcast({ type: 'log', payload: `${speaker}が${target}に対して発言準備中...` });
    broadcast({ type: 'status', payload: { thinking: thinkingGroup } });

    if (aborted(myRunId)) return;

    const response = await getMagiResponse(speaker, personalities[speaker], agenda, instruction, conversationHistory);
    if (aborted(myRunId)) return;

    if (response.text) {
      conversationHistory += `${response.name}: ${response.text}\n`;
      lastUtterances[response.name] = response.text;
      broadcast({ type: 'discussion', payload: response });
    }
    broadcast({ type: 'status', payload: { thinking: [] } });
    await delay(DELIBERATION_CONFIG.responseDelay);
  }

  if (aborted(myRunId)) return;

  // ステップ3: 最終投票
  broadcast({ type: 'log', payload: '最終投票シーケンスに移行...' });
  const finalVotes = await Promise.all(Object.keys(personalities).map(name => getMagiFinalVote(name, personalities[name], agenda, conversationHistory)))
    .catch(() => []);
  if (aborted(myRunId)) return;

  (finalVotes || []).forEach(vote => vote && broadcast({ type: 'vote', payload: vote }));
  await delay(DELIBERATION_CONFIG.voteDelay);
  if (aborted(myRunId)) return;

  // 最終結論
  const approvedCount = (finalVotes || []).filter(v => v && v.vote === '可決').length;
  const finalDecision = approvedCount > 1 ? '可決' : '否決';
  broadcast({ type: 'log', payload: `最終結論: ${finalDecision}` });
  broadcast({ type: 'final_decision', payload: finalDecision });
}

// --- ヘルパー関数群 ---
async function runGroupDiscussion(agenda, instruction, myRunId) {
  broadcast({ type: 'status', payload: { thinking: ['MELCHIOR-1', 'BALTHAZAR-2', 'CASPER-3'] } });
  const responses = await Promise.all(
    Object.keys(personalities).map(name => getMagiResponse(name, personalities[name], agenda, instruction, conversationHistory))
  ).catch(() => []);
  (responses || []).forEach(res => {
    if (res && res.text) {
      conversationHistory += `${res.name}: ${res.text}\n`;
      lastUtterances[res.name] = res.text;
      broadcast({ type: 'discussion', payload: res });
    }
  });
  broadcast({ type: 'status', payload: { thinking: [] } });
  await delay(DELIBERATION_CONFIG.responseDelay);
}

async function getMagiNextMove(name, personality, agenda, history) {
  const systemPrompt = `あなたはマギシステムの一員、${name}です。役割は「${personality}」。`;
  const userPrompt = `現在の議題は「${agenda}」です。以下の議論の状況を分析し、あなたの次の行動を決定してください。\n\n議論の履歴:\n${history}\n\nあなたの次の行動を以下の選択肢から選び、必ず「行動,相手」の形式で回答してください。\n例: REBUTTAL,BALTHAZAR-2\n\n選択可能な【行動】:\n- REBUTTAL\n- QUESTION\n- STATEMENT\n- VOTE\n\n選択可能な【相手】:\n- MELCHIOR-1\n- BALTHAZAR-2\n- CASPER-3\n- ALL`;
  try {
    const response = await fetch(AI_CONFIG.url, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "local-model",
        messages: [{ role: "system", content: systemPrompt }, { role: "user", content: userPrompt }],
        temperature: AI_RESPONSE_CONFIG.decision.temperature, 
        max_tokens: AI_RESPONSE_CONFIG.decision.maxTokens,
      }),
    });
    if (!response.ok) throw new Error(`API request failed`);
    const data = await response.json();
    const [action, target] = data.choices[0].message.content.trim().replace(/\s/g, '').split(',');
    const validActions = ['REBUTTAL', 'QUESTION', 'STATEMENT', 'VOTE'];
    const validTargets = ['MELCHIOR-1', 'BALTHAZAR-2', 'CASPER-3', 'ALL'];
    if (validActions.includes(action) && validTargets.includes(target)) {
      return { name, action, target };
    }
    return { name, action: 'STATEMENT', target: 'ALL' };
  } catch (error) {
    console.error(`Error in getMagiNextMove for ${name}:`, error);
    return { name, action: 'STATEMENT', target: 'ALL' };
  }
}

async function getMagiResponse(name, personality, agenda, instruction, history = "") {
  const systemPrompt = `あなたはマギシステムの一員、${name}です。役割は「${personality}」。`;
  const userPrompt = `現在の議題は「${agenda}」です。この議題に関する以下の議論の文脈を踏まえ、指示に従ってください。\n\n議論の履歴:\n${history}\n\n指示:\n${instruction}`;
  try {
    const response = await fetch(AI_CONFIG.url, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "local-model",
        messages: [ { role: "system", content: systemPrompt }, { role: "user", content: userPrompt } ],
        temperature: AI_RESPONSE_CONFIG.discussion.temperature,
      }),
    });
    if (!response.ok) throw new Error(`API request failed`);
    const data = await response.json();
    const text = data.choices[0].message.content.trim();
    return { name, text };
  } catch (error) {
    console.error(`Error in getMagiResponse for ${name}:`, error);
    return { name, text: "異常発生: ローカルAIモデルとの通信に失敗しました。LMStudioでサーバーが起動しているか確認してください。" };
  }
}

async function getMagiFinalVote(name, personality, agenda, history) {
  const systemPrompt = `あなたはマギシステムの一員、${name}です。役割は「${personality}」。`;
  const userPrompt = `最終討論が終了しました。これまでの議論を踏まえ、あなたの最も重要な役割（${personality}）に基づいて「可決」または「否決」で一言回答してください。\n\n議題: 「${agenda}」\n\nあなたの最終判断 (可決/否決):`;
  try {
    const response = await fetch(AI_CONFIG.url, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "local-model",
        messages: [ { role: "system", content: systemPrompt }, { role: "user", content: userPrompt } ],
        temperature: AI_RESPONSE_CONFIG.vote.temperature, 
        max_tokens: AI_RESPONSE_CONFIG.vote.maxTokens,
      }),
    });
    if (!response.ok) throw new Error(`API request failed`);
    const data = await response.json();
    let vote = data.choices[0].message.content.trim().replace(/[."]/g, '');
    if (vote.includes('可決')) vote = '可決';
    else if (vote.includes('否決')) vote = '否決';
    else vote = '否決';
    return { name, vote };
  } catch (error) {
    console.error(`Error in getMagiFinalVote for ${name}:`, error);
    return { name, vote: "異常発生" };
  }
}
function delay(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }

// --- Server and Application Startup ---
server.listen(PORT, () => {
  console.log(`Server is listening on http://localhost:${PORT}`);
  console.log('Starting Electron app...');
  const electronProcess = spawn(electron, ['.'], { stdio: 'inherit' });
  electronProcess.on('close', (code) => {
    console.log(`Electron process exited with code ${code}`);
    process.exit();
  });
});
