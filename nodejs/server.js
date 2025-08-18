// server.js
// ============================================================
// ロギング・ブートストラップ（最上部）
// ============================================================
const fs   = require('fs');
const path = require('path');
const util = require('util');

const LOG_DIR   = process.env.LOG_DIR   || path.join(__dirname, 'logs');
const LOG_LEVEL = (process.env.LOG_LEVEL || 'debug').toLowerCase(); // debug|info|warn|error
fs.mkdirSync(LOG_DIR, { recursive: true });
const logFile = path.join(LOG_DIR, `server-${new Date().toISOString().slice(0,10)}.log`);
const logStream = fs.createWriteStream(logFile, { flags: 'a' });

function ts() { return new Date().toISOString(); }
function toStr(v) {
  if (v instanceof Error) return v.stack || v.message;
  if (typeof v === 'string') return v;
  try {
    return JSON.stringify(v, (_k, val) =>
      (typeof val === 'string' && val.length > 800 ? val.slice(0, 800) + '…' : val)
    );
  } catch {
    return util.inspect(v, { depth: 3, maxArrayLength: 100 });
  }
}
function write(level, args) {
  const line = `[${ts()}] ${level.toUpperCase()} ${Array.from(args).map(toStr).join(' ')}\n`;
  try { logStream.write(line); } catch {}
  if (level === 'error') process.stderr.write(line); else process.stdout.write(line);
}
const logger = {
  debug: (...a) => (['debug'].includes(LOG_LEVEL) ? write('debug', a) : null),
  info:  (...a) => write('info',  a),
  warn:  (...a) => write('warn',  a),
  error: (...a) => write('error', a),
};
// console.* をミラー
console.log   = (...a) => logger.info(...a);
console.warn  = (...a) => logger.warn(...a);
console.error = (...a) => logger.error(...a);
console.debug = (...a) => logger.debug(...a);
// 例外も必ずログ
process.on('uncaughtException',  (err) => logger.error('uncaughtException',  err));
process.on('unhandledRejection', (err) => logger.error('unhandledRejection', err));


// ============================================================
// 依存関係
// ============================================================
const express = require('express');
const http = require('http');
const { WebSocketServer } = require('ws');
const { spawn } = require('child_process');
const electron = require('electron');

const PORT = 3000;


// ============================================================
// Express Server Setup
// ============================================================
const app = express();

// HTTP入出ログ
app.use((req, res, next) => {
  const start = process.hrtime.bigint();
  logger.info('HTTP >', { method: req.method, url: req.originalUrl });
  res.on('finish', () => {
    const tookMs = Math.round(Number(process.hrtime.bigint() - start) / 1e6);
    logger.info('HTTP <', { status: res.statusCode, method: req.method, url: req.originalUrl, ms: tookMs });
  });
  next();
});

app.use(express.json());
app.use(express.static(path.join(__dirname)));

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.post('/deliberate', async (req, res) => {
  const { agenda } = req.body || {};
  logger.info('API /deliberate body', { agenda });
  if (!agenda) {
    logger.warn('API /deliberate missing agenda');
    return res.status(400).send({ error: 'Agenda is required' });
  }
  res.status(202).send({ message: 'Deliberation started' });
  try {
    runMagiDeliberation(agenda);
  } catch (e) {
    logger.error('runMagiDeliberation immediate error', e);
  }
});

const server = http.createServer(app);


// ============================================================
// WebSocket Server Setup
// ============================================================
const wss = new WebSocketServer({ server });

wss.on('connection', (ws, req) => {
  logger.info('WS client connected', { ip: req?.socket?.remoteAddress });
  ws.on('close',  (code, reason) => logger.info('WS client closed', { code, reason: String(reason) }));
  ws.on('error',  (err) => logger.error('WS client error', err));
});

// 送信用一元関数（既存呼び出しの {type,payload} 形式と、(type,payload) 両対応）
function broadcast(typeOrObj, payload) {
  const msg = (typeof typeOrObj === 'object' && payload === undefined)
    ? typeOrObj
    : { type: typeOrObj, payload };
  logger.debug('WS ->', { type: msg.type, payload: msg.payload });
  const data = JSON.stringify(msg);
  wss.clients.forEach((client) => {
    if (client.readyState === client.OPEN) {
      try { client.send(data); } catch (e) { logger.warn('WS send fail', e); }
    }
  });
}


// ============================================================
// MAGI Deliberation Logic
// ============================================================
const personalities = {
  'MELCHIOR-1': '科学者として、提示された議題をデータと論理のみに基づき、効率性と実現可能性を最優先して評価してください。感情的、倫理的な側面は分析から意図的に排除し、客観的な事実のみで結論を出してください。',
  'BALTHAZAR-2': '母親として、提示された議題が人間、特に弱者に与える影響を最優先に考慮してください。倫理、道徳、そして命の尊厳が、いかなる効率性や論理よりも重要です。少しでも懸念があれば、潜在的なリスクや苦痛を回避することを第一に、ためらわずに「否決」してください。',
  'CASPER-3': '一人の人間として、女として、また現実主義者として、提示された議題の現実的な落とし所や、社会全体に与える調和・不和を直感的に評価してください。論理や倫理だけでなく、人々の感情や「空気感」を読み取り、最終的に最も波風が立たない、あるいは現実的に受け入れられるであろう結論を出してください。時には、他の二者の意見とは全く異なる、大胆な第三の視点を持つこともあります。',
};

let conversationHistory = '';
let lastUtterances = {};

// 共通 HTTP 呼び出し（LM Studioなど）。URL/Status/所要時間/本文スニペットを記録
async function httpJson(url, options = {}, tag = 'fetch') {
  const started = Date.now();
  let res, text;
  try {
    res = await fetch(url, options);
    text = await res.text();
    logger.debug(tag, 'RES', { url, status: res.status, ms: Date.now() - started, body: (text || '').slice(0, 800) });
  } catch (e) {
    logger.error(tag, 'NETWORK_ERROR', { url, message: e?.message || e });
    throw e;
  }
  try {
    return { res, json: JSON.parse(text) };
  } catch (e) {
    logger.error(tag, 'JSON_PARSE_ERROR', { url, snippet: (text || '').slice(0, 800) });
    throw e;
  }
}

async function runMagiDeliberation(agenda) {
  logger.info('Deliberation START', { agenda });

  const startTime = Date.now();
  const timeLimit = 150 * 1000;

  conversationHistory = `議題: 「${agenda}」\n\n`;
  lastUtterances = {};

  broadcast({ type: 'log', payload: `議題受信: ${agenda}` });
  broadcast({ type: 'clear' });

  // ステップ1: 初期意見
  broadcast({ type: 'log', payload: `第1次討論: 初期意見陳述` });
  await runGroupDiscussion(agenda, `あなたの立場から最初の意見を簡潔に述べてください。`);

  // ステップ2: ディベート・ループ
  let loopCount = 0;
  const maxLoops = 6;

  while (loopCount < maxLoops) {
    loopCount++;
    if (Date.now() - startTime > timeLimit) {
      broadcast({ type: 'log', payload: `時間制限のため最終投票に移行します...` });
      break;
    }

    // フェーズ1: 次の行動決定
    broadcast({ type: 'log', payload: `第${loopCount + 1}次討論: 各人格が思考中...` });
    broadcast({ type: 'status', payload: { thinking: ['MELCHIOR-1', 'BALTHAZAR-2', 'CASPER-3'] } });

    const decisions = await Promise.all(
      Object.keys(personalities).map(name =>
        getMagiNextMove(name, personalities[name], agenda, conversationHistory)
      )
    ).catch(err => {
      logger.error('Promise.all decisions error', err);
      return [];
    });

    broadcast({ type: 'status', payload: { thinking: [] } });
    logger.debug('Decisions', decisions);

    // 投票動議チェック
    const voteCallers = decisions.filter(d => d && d.action === 'VOTE');
    if ((voteCallers.length >= 2) || loopCount >= maxLoops) {
      broadcast({ type: 'log', payload: `${voteCallers.map(v=>v.name).join(', ') || '（自動）'}による動議に基づき、最終投票へ移行...` });
      break;
    }

    // フェーズ2: 発言者選定
    const speakerDecision =
      decisions.find(d => d && d.action === 'REBUTTAL') ||
      decisions.find(d => d && d.action === 'QUESTION') ||
      decisions.filter(Boolean)[Math.floor(Math.random() * decisions.filter(Boolean).length)];

    const { name: speaker, action, target } = speakerDecision || { name: 'MELCHIOR-1', action: 'STATEMENT', target: 'ALL' };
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

    const response = await getMagiResponse(speaker, personalities[speaker], agenda, instruction, conversationHistory)
      .catch(err => { logger.error('getMagiResponse error (outer)', err); return { name: speaker, text: '' }; });

    if (response?.text) {
      conversationHistory += `${response.name}: ${response.text}\n`;
      lastUtterances[response.name] = response.text;
      broadcast({ type: 'discussion', payload: response });
    }
    broadcast({ type: 'status', payload: { thinking: [] } });
    await delay(1500);
  }

  // ステップ3: 最終投票
  broadcast({ type: 'log', payload: '最終投票シーケンスに移行...' });
  const finalVotes = await Promise.all(
    Object.keys(personalities).map(name => getMagiFinalVote(name, personalities[name], agenda, conversationHistory))
  ).catch(err => { logger.error('Promise.all finalVotes error', err); return []; });

  finalVotes.forEach(vote => broadcast({ type: 'vote', payload: vote }));
  await delay(1000);

  // 最終結論
  const approvedCount = finalVotes.filter(v => v && v.vote === '可決').length;
  const finalDecision = approvedCount > 1 ? '可決' : '否決';
  logger.info('Final Decision', { approvedCount, finalDecision });
  broadcast({ type: 'log', payload: `最終結論: ${finalDecision}` });
  broadcast({ type: 'final_decision', payload: finalDecision });
}

async function runGroupDiscussion(agenda, instruction) {
  broadcast({ type: 'status', payload: { thinking: ['MELCHIOR-1', 'BALTHAZAR-2', 'CASPER-3'] } });
  const responses = await Promise.all(
    Object.keys(personalities).map(name => getMagiResponse(name, personalities[name], agenda, instruction, conversationHistory))
  ).catch(err => { logger.error('Promise.all runGroupDiscussion error', err); return []; });

  responses.forEach(res => {
    if (res?.text) {
      conversationHistory += `${res.name}: ${res.text}\n`;
      lastUtterances[res.name] = res.text;
      broadcast({ type: 'discussion', payload: res });
    }
  });
  broadcast({ type: 'status', payload: { thinking: [] } });
  await delay(1500);
}

async function getMagiNextMove(name, personality, agenda, history) {
  const systemPrompt = `あなたはマギシステムの一員、${name}です。役割は「${personality}」。`;
  const userPrompt = `現在の議題は「${agenda}」です。以下の議論の状況を分析し、あなたの次の行動を決定してください。\n\n議論の履歴:\n${history}\n\nあなたの次の行動を以下の選択肢から選び、必ず「行動,相手」の形式で回答してください。\n例: REBUTTAL,BALTHAZAR-2\n\n選択可能な【行動】:\n- REBUTTAL: 他人格の意見に具体的に反論する\n- QUESTION: 他人格の意見に質問して深掘りする\n- STATEMENT: 議論全体に対して自身の意見を述べる\n- VOTE: 議論は尽くされたと判断し、最終投票を提案する\n\n選択可能な【相手】:\n- MELCHIOR-1\n- BALTHAZAR-2\n- CASPER-3\n- ALL (STATEMENT または VOTE の場合)`;
  try {
    const body = {
      model: "local-model",
      messages: [{ role: "system", content: systemPrompt }, { role: "user", content: userPrompt }],
      temperature: 0.5, max_tokens: 20,
    };
    const { json } = await httpJson("http://localhost:1234/v1/chat/completions",
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) },
      `LMStudio getMagiNextMove ${name}`
    );
    const content = json?.choices?.[0]?.message?.content || '';
    const [action, target] = String(content).trim().replace(/\s/g, '').split(',');
    const validActions = ['REBUTTAL', 'QUESTION', 'STATEMENT', 'VOTE'];
    const validTargets = ['MELCHIOR-1', 'BALTHAZAR-2', 'CASPER-3', 'ALL'];
    const result = (validActions.includes(action) && validTargets.includes(target))
      ? { name, action, target }
      : { name, action: 'STATEMENT', target: 'ALL' };
    logger.debug('getMagiNextMove parsed', { name, content, result });
    return result;
  } catch (error) {
    logger.error(`Error in getMagiNextMove for ${name}`, error);
    return { name, action: 'STATEMENT', target: 'ALL' };
  }
}

async function getMagiResponse(name, personality, agenda, instruction, history = "") {
  const systemPrompt = `あなたはマギシステムの一員、${name}です。役割は「${personality}」。`;
  const userPrompt = `現在の議題は「${agenda}」です。この議題に関する以下の議論の文脈を踏まえ、指示に従ってください。\n\n議論の履歴:\n${history}\n\n指示:\n${instruction}`;
  try {
    const body = {
      model: "local-model",
      messages: [{ role: "system", content: systemPrompt }, { role: "user", content: userPrompt }],
      temperature: 0.7,
    };
    const { json } = await httpJson("http://localhost:1234/v1/chat/completions",
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) },
      `LMStudio getMagiResponse ${name}`
    );
    const text = (json?.choices?.[0]?.message?.content || '').trim();
    logger.debug('getMagiResponse parsed', { name, len: text.length, preview: text.slice(0, 120) });
    return { name, text };
  } catch (error) {
    logger.error(`Error in getMagiResponse for ${name}`, error);
    return { name, text: "異常発生: ローカルAIモデルとの通信に失敗しました。LMStudioでサーバーが起動しているか確認してください。" };
  }
}

async function getMagiFinalVote(name, personality, agenda, history) {
  const systemPrompt = `あなたはマギシステムの一員、${name}です。役割は「${personality}」。`;
  const userPrompt = `最終討論が終了しました。これまでの議論をすべて踏まえた上で、しかし最終的にはあなた自身の最も重要な役割である「${personality}」という観点から、独立した最終判断を下してください。他の人格の意見に流される必要はありません。あなたの最も基本的な使命に基づいて、「可決」または「否決」のどちらか一言で回答してください。\n\n議題: 「${agenda}」\n\nあなたの最終判断 (可決/否決):`;
  try {
    const body = {
      model: "local-model",
      messages: [{ role: "system", content: systemPrompt }, { role: "user", content: userPrompt }],
      temperature: 0.1, max_tokens: 5,
    };
    const { json } = await httpJson("http://localhost:1234/v1/chat/completions",
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) },
      `LMStudio getMagiFinalVote ${name}`
    );
    let voteRaw = (json?.choices?.[0]?.message?.content || '').trim().replace(/[."]/g, '');
    let vote = /可決/.test(voteRaw) ? '可決' : (/否決/.test(voteRaw) ? '否決' : '否決');
    logger.debug('getMagiFinalVote parsed', { name, voteRaw, vote });
    return { name, vote };
  } catch (error) {
    logger.error(`Error in getMagiFinalVote for ${name}`, error);
    return { name, vote: "異常発生" };
  }
}

function delay(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }


// ============================================================
// Server and Application Startup
// ============================================================
logger.info('SERVER START', { port: PORT, node: process.version, cwd: process.cwd(), logFile });

server.listen(PORT, () => {
  logger.info('HTTP listening', { port: PORT });
  console.log('Starting Electron app...');
  const electronProcess = spawn(electron, ['.'], { stdio: 'inherit' });
  electronProcess.on('close', (code) => {
    console.log(`Electron process exited with code ${code}`);
    process.exit();
  });
});
