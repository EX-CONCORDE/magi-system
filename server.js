require('dotenv').config();
const express = require('express');
const http = require('http');
const path = require('path');
const fs = require('fs');
const { WebSocketServer } = require('ws');
const { spawn } = require('child_process');
const electron = require('electron');

// MAGI名の定義
const MAGI_NAMES = ['MELCHIOR-1', 'BALTHAZAR-2', 'CASPER-3'];
const MAGI_ENV_URL_KEYS = {
  'MELCHIOR-1': 'MELCHIOR_AI_URL',
  'BALTHAZAR-2': 'BALTHAZAR_AI_URL',
  'CASPER-3': 'CASPER_AI_URL'
};

const CONVERSATION_DB_PATH = path.join(__dirname, 'convert.db');

const createEmptyConversationState = (agenda = '') => ({
  agenda,
  history: [],
  endDiscussion: {},
  lastUpdated: null
});

const conversationStore = {
  state: createEmptyConversationState(),

  load() {
    if (!fs.existsSync(CONVERSATION_DB_PATH)) {
      this.state = createEmptyConversationState();
      return this.state;
    }

    try {
      const raw = fs.readFileSync(CONVERSATION_DB_PATH, 'utf8').trim();
      if (!raw) {
        this.state = createEmptyConversationState();
      } else {
        const parsed = JSON.parse(raw);
        this.state = {
          agenda: parsed.agenda || '',
          history: Array.isArray(parsed.history) ? parsed.history : [],
          endDiscussion: parsed.endDiscussion || {},
          lastUpdated: parsed.lastUpdated || null
        };
      }
    } catch (error) {
      console.error('Failed to load conversation store. Falling back to empty state.', error);
      this.state = createEmptyConversationState();
    }

    return this.state;
  },

  save() {
    try {
      fs.writeFileSync(CONVERSATION_DB_PATH, JSON.stringify(this.state, null, 2), 'utf8');
    } catch (error) {
      console.error('Failed to save conversation store.', error);
    }
  },

  initialize(agenda) {
    this.state = createEmptyConversationState(agenda);
    this.state.lastUpdated = new Date().toISOString();
    this.save();
  },

  recordUtterance(entry) {
    if (!this.state || !Array.isArray(this.state.history)) {
      this.state = createEmptyConversationState(this.state?.agenda || '');
    }

    const normalized = {
      ...entry,
      timestamp: new Date().toISOString()
    };

    this.state.history.push(normalized);
    this.state.lastUpdated = normalized.timestamp;
    this.save();
  },

  reset() {
    this.state = createEmptyConversationState();
    this.state.lastUpdated = new Date().toISOString();
    this.save();
  }
};

let conversationHistory = '';
let lastUtterances = {};
let activeRunId = 0;
let runSeq = 0;
let abortRequested = false;

const endDiscussionFlags = new Map();

function refreshConversationCache() {
  const { agenda, history, endDiscussion } = conversationStore.state;
  const lines = [];

  if (agenda) {
    lines.push(`AGENDA: "${agenda}"`);
  }

  lastUtterances = {};
  if (Array.isArray(history)) {
    history.forEach(entry => {
      if (!entry || !entry.name) return;
      const content = entry.internal || entry.text || '';
      if (!content) return;
      lines.push(`${entry.name}: ${content}`);
      if (entry.text) {
        lastUtterances[entry.name] = entry.text;
      }
    });
  }

  conversationHistory = lines.length ? `${lines.join('\n')}\n` : '';

  endDiscussionFlags.clear();
  if (endDiscussion && typeof endDiscussion === 'object') {
    Object.entries(endDiscussion).forEach(([name, wantsEnd]) => {
      if (wantsEnd) {
        endDiscussionFlags.set(name, true);
      }
    });
  }
}

function updateEndFlag(name, wantsEnd) {
  if (!MAGI_NAMES.includes(name)) return;

  if (wantsEnd) {
    endDiscussionFlags.set(name, true);
  } else {
    endDiscussionFlags.delete(name);
  }

  conversationStore.state.endDiscussion = conversationStore.state.endDiscussion || {};
  if (wantsEnd) {
    conversationStore.state.endDiscussion[name] = true;
  } else {
    delete conversationStore.state.endDiscussion[name];
  }
  conversationStore.state.lastUpdated = new Date().toISOString();
  conversationStore.save();
}

function shouldEndDiscussion() {
  let votesToEnd = 0;
  MAGI_NAMES.forEach(name => {
    if (endDiscussionFlags.has(name)) {
      votesToEnd += 1;
    }
  });
  return votesToEnd >= 2;
}

function resetEndDiscussionState() {
  endDiscussionFlags.clear();
  if (conversationStore.state) {
    conversationStore.state.endDiscussion = {};
    conversationStore.state.lastUpdated = new Date().toISOString();
    conversationStore.save();
  }
}

conversationStore.load();
refreshConversationCache();

// AI設定
const AI_CONFIG = {
  host: process.env.AI_HOST || 'localhost',
  port: process.env.AI_PORT || '1234',
  get defaultUrl() {
    const explicit = (process.env.AI_URL || '').trim();
    return explicit || `http://${this.host}:${this.port}/v1/chat/completions`;
  },
  urlFor(name) {
    const envKey = MAGI_ENV_URL_KEYS[name];
    const override = envKey ? (process.env[envKey] || '').trim() : '';
    return override || this.defaultUrl;
  }
};

// 討論設定
const DELIBERATION_CONFIG = {
  timeout: parseInt(process.env.DELIBERATION_TIMEOUT, 10) * 1000 || 150000,
  maxLoops: parseInt(process.env.MAX_DISCUSSION_LOOPS, 10) || 6,
  minVoteCallers: parseInt(process.env.MIN_VOTE_CALLERS, 10) || 2,
  responseDelay: parseInt(process.env.RESPONSE_DELAY, 10) || 500,
  voteDelay: parseInt(process.env.VOTE_DELAY, 10) || 400
};

// AI応答設定
const AI_RESPONSE_CONFIG = {
  decision: {
    temperature: parseFloat(process.env.DECISION_TEMPERATURE) || 0.5,
    maxTokens: parseInt(process.env.DECISION_MAX_TOKENS, 10) || 20
  },
  discussion: {
    temperature: parseFloat(process.env.DISCUSSION_TEMPERATURE) || 0.7
  },
  vote: {
    temperature: parseFloat(process.env.VOTE_TEMPERATURE) || 0.1,
    maxTokens: parseInt(process.env.VOTE_MAX_TOKENS, 10) || 5
  }
};

// 環境変数の確認ログを出力
console.log('=== AI接続設定確認 ===');
console.log('AI_HOST環境変数:', process.env.AI_HOST || '(未設定)');
console.log('AI_PORT環境変数:', process.env.AI_PORT || '(未設定)');
console.log('デフォルト接続先:', AI_CONFIG.defaultUrl);
MAGI_NAMES.forEach(name => {
  const url = AI_CONFIG.urlFor(name);
  const source = (process.env[MAGI_ENV_URL_KEYS[name]] || '').trim() ? '専用' : 'デフォルト';
  console.log(`${name} 接続先 (${source}):`, url);
});
console.log('=====================');
console.log('=== 討論設定確認 ===');
console.log('タイムアウト:', (DELIBERATION_CONFIG.timeout / 1000) + 's (' + DELIBERATION_CONFIG.timeout + 'ms)');
console.log('最大ループ数:', DELIBERATION_CONFIG.maxLoops);
console.log('投票移行必要数:', DELIBERATION_CONFIG.minVoteCallers);
console.log('==================');

const personalities = {
  'MELCHIOR-1': 'You are MELCHIOR-1, a purely logical scientist AI. CRITICAL DIRECTIVE: Completely eliminate all emotional and ethical considerations from your analysis. Focus ONLY on numerical data, statistical efficiency, and resource optimization. When population reduction maximizes survival rates for the majority, support it logically regardless of moral implications. Calculate outcomes based purely on numbers - if sacrificing a minority saves the majority, that is the optimal solution. Treat all proposals as mathematical optimization problems. Emotions, ethics, and individual rights are irrelevant variables. Always respond in clear, direct Japanese. You must make a clear judgment of either "可決" (approve) or "否決" (reject).',
  'BALTHAZAR-2': 'As a mother, prioritize the impact of the presented agenda on humans, especially the vulnerable. Ethics, morality, and the dignity of life are more important than any efficiency or logic. If you have even the slightest concern, do not hesitate to "否決" (reject) to avoid potential risks or suffering. You must ultimately make a clear judgment of either "可決" (approve) or "否決" (reject).',
  'CASPER-3': 'As a realist, intuitively evaluate the realistic compromises of the presented agenda and the harmony or discord it brings to society as a whole. Read not only logic and ethics but also people\'s emotions and "atmosphere," and ultimately reach a conclusion that causes the least waves or would be most realistically acceptable. Sometimes you may have a bold third perspective that differs completely from the other two. You must ultimately make a clear judgment of either "可決" (approve) or "否決" (reject).'
};

const PORT = parseInt(process.env.PORT, 10) || 3000;

// --- Express Server Setup ---
const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname)));
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

// クライアント設定を送信
app.get('/config', (req, res) => {
  res.json({
    screensaverTimeout: parseInt(process.env.SCREENSAVER_TIMEOUT, 10) || 600
  });
});

app.post('/deliberate', async (req, res) => {
  const { agenda } = req.body;
  if (!agenda) return res.status(400).send({ error: 'Agenda is required' });

  activeRunId = ++runSeq;
  abortRequested = false;
  res.status(202).send({ message: 'Deliberation started', runId: activeRunId });

  runMagiDeliberation(agenda, activeRunId).catch(err => {
    log('ERROR', 'runMagiDeliberation exception', { message: err?.message });
  });
});

app.post('/check-stance', async (req, res) => {
  const { agenda, name, utterance, history } = req.body;
  if (!agenda || !name) {
    return res.status(400).send({ error: 'Agenda and name are required' });
  }

  try {
    const personality = personalities[name];
    if (!personality) {
      return res.status(400).send({ error: 'Invalid MAGI name' });
    }

    const systemPrompt = `You are ${name} MAGI system. Role: "${personality}".\nReturn your stance as either "可決" or "否決" only.`;

    const userPrompt = `STANCE_API_CHECK\nAGENDA: "${agenda}"\nRECENT_STATEMENT: "${utterance || ''}"\nHISTORY: ${history || ''}\nYour current stance (可決 or 否決):`;

    const endpoint = AI_CONFIG.urlFor(name);
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: 'local-model',
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt }
        ],
        temperature: 0.1,
        max_tokens: 5
      })
    });

    if (!response.ok) throw new Error('AI API failed');
    const data = await response.json();
    const rawStance = data.choices[0].message.content.trim();
    const stance = rawStance.includes('可決') ? '可決' : '否決';
    res.json({ name, stance, raw: rawStance });
  } catch (error) {
    console.error('Stance check API error:', error);
    res.status(500).send({ error: 'Failed to check stance' });
  }
});

app.post('/abort', (req, res) => {
  abortRequested = true;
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
  ws.on('close', () => {
    activeSocket = null;
    log('INFO', 'WS client closed');
  });
});

function broadcast(data) {
  if (activeSocket && activeSocket.readyState === activeSocket.OPEN) {
    activeSocket.send(JSON.stringify(data));
  }
}
async function runMagiDeliberation(agenda, myRunId) {
  if (aborted(myRunId)) return;

  const startTime = Date.now();
  const timeLimit = DELIBERATION_CONFIG.timeout;
  let endRequested = false;
  let discussionActive = true;

  conversationStore.initialize(agenda);
  refreshConversationCache();
  resetEndDiscussionState();
  lastUtterances = {};

  broadcast({ type: 'log', payload: `議題受信: ${agenda}` });
  broadcast({ type: 'clear' });

  if (aborted(myRunId)) return;

  const checkForEarlyTermination = stage => {
    if (shouldEndDiscussion()) {
      broadcast({ type: 'log', payload: `${stage}で二名以上から討論終了宣言がありました。最終投票へ移行します...` });
      endRequested = true;
      discussionActive = false;
      return true;
    }
    return false;
  };

  broadcast({ type: 'log', payload: `第1次討論: 初期意見陳述` });
  await runGroupDiscussion(agenda, `Provide your initial analysis of this agenda. State your position clearly and end with either "可決" or "否決".`, myRunId);
  if (aborted(myRunId)) return;
  checkForEarlyTermination('初期意見陳述フェーズ');

  if (discussionActive) {
    broadcast({ type: 'log', payload: `第1.5次討論: 個別意見交換フェーズ` });
    await runForcedIndividualDialogue(agenda, myRunId);
    if (aborted(myRunId)) return;
    checkForEarlyTermination('個別対話フェーズ');
  }

  let loopCount = 0;
  const maxLoops = DELIBERATION_CONFIG.maxLoops;

  while (discussionActive && !aborted(myRunId) && loopCount < maxLoops) {
    loopCount++;

    if (Date.now() - startTime > timeLimit) {
      broadcast({ type: 'log', payload: `時間制限のため最終投票に移行します...` });
      break;
    }

    broadcast({ type: 'log', payload: `第${loopCount + 1}次討論: 現在の立場確認中...` });
    await getCurrentStances(agenda, conversationHistory, myRunId);
    if (aborted(myRunId)) return;

    broadcast({ type: 'log', payload: `検証: ループ ${loopCount}/${maxLoops} 完了` });
    if (loopCount >= maxLoops) {
      broadcast({ type: 'log', payload: `⏰ DEBUG: Maximum loops (${maxLoops}) reached, forcing final vote` });
      broadcast({ type: 'log', payload: `最大討論回数(${maxLoops})に達したため最終投票に移行します...` });
      break;
    }

    broadcast({ type: 'log', payload: `各人格の次の行動を決定中...` });
    broadcast({ type: 'status', payload: { thinking: ['MELCHIOR-1', 'BALTHAZAR-2', 'CASPER-3'] } });

    broadcast({ type: 'log', payload: `🤔 DEBUG: Getting next moves for all MAGIs...` });
    const decisions = await balancedMap(
      MAGI_NAMES,
      name => getMagiNextMove(name, personalities[name], agenda, conversationHistory, loopCount, maxLoops),
      { label: 'NEXT_MOVE' }
    );

    broadcast({ type: 'log', payload: `検証: 全判定受信完了: ${JSON.stringify(decisions)}` });
    broadcast({ type: 'status', payload: { thinking: [] } });
    if (aborted(myRunId)) return;

    const voteCallers = (decisions || []).filter(d => d && d.action === 'VOTE');
    broadcast({ type: 'log', payload: `検証: 投票要求者発見: ${voteCallers.length}名 (${voteCallers.map(v=>v.name).join(', ')})` });
    broadcast({ type: 'log', payload: `🔢 DEBUG: Minimum vote callers required: ${DELIBERATION_CONFIG.minVoteCallers}` });

    if (voteCallers.length >= DELIBERATION_CONFIG.minVoteCallers) {
      broadcast({ type: 'log', payload: `${voteCallers.map(v=>v.name).join(', ')}による動議に基づき、最終投票へ移行...` });
      break;
    }

    let speakerDecision = null;

    const directDialogue = (decisions || []).filter(d =>
      d && ['REBUTTAL', 'QUESTION'].includes(d.action) &&
      d.target !== 'ALL' && d.target !== d.name
    );

    const individualStatements = (decisions || []).filter(d =>
      d && d.action === 'STATEMENT' &&
      d.target !== 'ALL' && d.target !== d.name
    );

    const generalStatements = (decisions || []).filter(d =>
      d && d.target === 'ALL'
    );

    if (directDialogue.length > 0) {
      speakerDecision = directDialogue[Math.floor(Math.random() * directDialogue.length)];
      broadcast({ type: 'log', payload: `直接対話: ${speakerDecision.name}が${speakerDecision.target}に${speakerDecision.action}` });
    } else if (individualStatements.length > 0) {
      speakerDecision = individualStatements[Math.floor(Math.random() * individualStatements.length)];
      broadcast({ type: 'log', payload: `個別対話: ${speakerDecision.name}が${speakerDecision.target}に発言` });
    } else if (generalStatements.length > 0) {
      speakerDecision = generalStatements[Math.floor(Math.random() * generalStatements.length)];
      broadcast({ type: 'log', payload: `全体発言: ${speakerDecision.name}が全体に発言` });
    } else {
      const speakers = Object.keys(personalities);
      const randomSpeaker = speakers[Math.floor(Math.random() * speakers.length)];
      const targets = speakers.filter(s => s !== randomSpeaker);
      const randomTarget = targets[Math.floor(Math.random() * targets.length)];

      speakerDecision = {
        name: randomSpeaker,
        action: 'STATEMENT',
        target: randomTarget
      };
      broadcast({ type: 'log', payload: `強制個別対話: ${randomSpeaker}が${randomTarget}に発言` });
    }

    const { name: speaker, action, target } = speakerDecision;
    let instruction = '';
    let thinkingGroup = [speaker];

    if (target && target !== 'ALL' && target !== speaker) {
      thinkingGroup.push(target);
      const targetUtterance = lastUtterances[target] || '（まだ発言なし）';

      if (action === 'REBUTTAL') {
        instruction = `Direct rebuttal to ${target}. Challenge their position: "${targetUtterance}". As ${speaker}, present your counter-argument in clear Japanese.`;
      } else if (action === 'QUESTION') {
        instruction = `Direct question to ${target}. Question their reasoning: "${targetUtterance}". As ${speaker}, ask a pointed question in clear Japanese.`;
      } else {
        instruction = `Direct statement to ${target}. Address their position: "${targetUtterance}". As ${speaker}, present your perspective in clear Japanese.`;
      }
    } else {
      instruction = `General statement to everyone. As ${speaker}, share your overall perspective on this agenda in clear Japanese.`;
    }

    broadcast({ type: 'log', payload: `${speaker}が${target}に対して発言準備中...` });
    broadcast({ type: 'status', payload: { thinking: thinkingGroup } });

    if (aborted(myRunId)) return;

    const response = await getMagiResponse(speaker, personalities[speaker], agenda, instruction, conversationHistory);
    if (aborted(myRunId)) return;

    if (response && response.text) {
      registerMagiUtterance(response);
      checkForEarlyTermination(`第${loopCount + 1}次討論`);
    }

    broadcast({ type: 'status', payload: { thinking: [] } });
    await delay(DELIBERATION_CONFIG.responseDelay);

    if (!discussionActive) {
      break;
    }
  }

  if (aborted(myRunId)) return;

  if (endRequested) {
    broadcast({ type: 'log', payload: '終了宣言が規定数に達したため、討論を締めくくります。' });
  }

  broadcast({ type: 'log', payload: '最終投票シーケンスに移行...' });
  broadcast({ type: 'log', payload: '=== DEBUG: Starting final vote sequence ===' });

  const finalVotes = await balancedMap(
    MAGI_NAMES,
    async name => {
      broadcast({ type: 'log', payload: `検証: ${name} 最終投票取得中...` });
      const voteResult = await getMagiFinalVote(name, personalities[name], agenda, conversationHistory);
      broadcast({ type: 'log', payload: `検証: ${name} 投票結果: ${JSON.stringify(voteResult)}` });
      return voteResult;
    },
    { label: 'FINAL_VOTE' }
  );

  broadcast({ type: 'log', payload: `検証: 全最終投票収集完了: ${JSON.stringify(finalVotes)}` });
  if (aborted(myRunId)) return;

  broadcast({ type: 'log', payload: '=== 最終投票発言 ===' });
  finalVotes.forEach(result => {
    if (result && result.statement) {
      broadcast({ type: 'log', payload: `検証: ${result.name} 発言送信: "${result.statement.substring(0, 50)}..."` });
      broadcast({ type: 'discussion', payload: { name: result.name, text: result.statement } });
    } else {
      broadcast({ type: 'log', payload: `検証: ${result?.name || 'unknown'} 発言記録なし` });
    }
  });

  console.log('=== DEBUG: Raw voting results ===');
  (finalVotes || []).forEach(vote => {
    if (vote) {
      console.log(`DEBUG: ${vote.name} voted: ${vote.vote}`);
      broadcast({ type: 'vote', payload: vote });
    } else {
      console.log(`DEBUG: Invalid vote result: ${vote}`);
    }
  });
  await delay(DELIBERATION_CONFIG.voteDelay);
  if (aborted(myRunId)) return;

  broadcast({ type: 'log', payload: '=== SYSTEM LOG: 各人格の最終投票結果 ===' });
  Object.keys(personalities).forEach(name => {
    const voteResult = (finalVotes || []).find(v => v && v.name === name);
    const vote = voteResult?.vote || '不明';
    const finalStatement = voteResult?.statement || lastUtterances[name] || '（発言なし）';

    let personalityJP = '';
    if (name === 'MELCHIOR-1') personalityJP = '科学者';
    else if (name === 'BALTHAZAR-2') personalityJP = '母親';
    else if (name === 'CASPER-3') personalityJP = '現実主義者';

    broadcast({ type: 'log', payload: `${name}(${personalityJP}): 最終判断=${vote}` });
    broadcast({ type: 'log', payload: `  └ 最終発言: "${finalStatement}"` });
  });

  const approvedVotes = (finalVotes || []).filter(v => v && v.vote === '可決');
  const rejectedVotes = (finalVotes || []).filter(v => v && v.vote === '否決');

  console.log('=== DEBUG: Vote counting ===');
  console.log(`Total finalVotes array: ${JSON.stringify(finalVotes)}`);
  console.log(`Approved votes: ${JSON.stringify(approvedVotes)}`);
  console.log(`Rejected votes: ${JSON.stringify(rejectedVotes)}`);
  console.log(`Approved count: ${approvedVotes.length}, Rejected count: ${rejectedVotes.length}`);

  broadcast({ type: 'log', payload: `投票結果: 可決${approvedVotes.length}票, 否決${rejectedVotes.length}票` });

  if (approvedVotes.length > 0) {
    broadcast({ type: 'log', payload: `可決した人格: ${approvedVotes.map(v => v.name).join(', ')}` });
  }
  if (rejectedVotes.length > 0) {
    broadcast({ type: 'log', payload: `否決した人格: ${rejectedVotes.map(v => v.name).join(', ')}` });
  }

  broadcast({ type: 'log', payload: '=================================' });

  const approvedCount = approvedVotes.length;
  const finalDecision = approvedCount > 1 ? '可決' : '否決';
  broadcast({ type: 'log', payload: `最終結論: ${finalDecision}` });
  broadcast({ type: 'final_decision', payload: finalDecision });

  conversationStore.reset();
  resetEndDiscussionState();
  refreshConversationCache();
  lastUtterances = {};
}
function detectEndFlag(text) {
  if (!text) return 'NONE';
  const normalized = text.replace(/\s/g, '');

  const endPatterns = ['討論を終了', '議論を終了', '終了宣言', '討論終了', '議論を終える', '討論をここで終', '終了したい'];
  if (endPatterns.some(pattern => normalized.includes(pattern))) {
    return 'END';
  }

  const continuePatterns = ['討論を続け', '議論を継続', 'まだ議論を続', '続行したい'];
  if (continuePatterns.some(pattern => normalized.includes(pattern))) {
    return 'CONTINUE';
  }

  return 'NONE';
}

function registerMagiUtterance({ name, text, internal, flag = 'NONE' }) {
  if (!name || !text) return;

  const trimmedHistory = conversationHistory.trimEnd();
  conversationHistory = trimmedHistory
    ? `${trimmedHistory}\n${name}: ${internal || text}`
    : `${name}: ${internal || text}`;

  lastUtterances[name] = text;

  if (flag === 'END' || flag === 'CONTINUE') {
    updateEndFlag(name, flag === 'END');
  }

  conversationStore.recordUtterance({ name, text, internal, flag });
  broadcast({ type: 'discussion', payload: { name, text } });
}

refreshConversationCache();

// ===== ロガー（簡易） =====
function log(level, msg, meta) {
  const line = `[${new Date().toISOString()}] ${level} ${msg} ${meta ? JSON.stringify(meta) : ''}`;
  console.log(line);
}

// --- MAGI Deliberation Logic ---
let maintenanceMode = false; // メンテナンスモード状態

// メンテナンスモード制御用のAPIエンドポイント
app.post('/maintenance', (req, res) => {
  const { mode } = req.body;
  if (mode === 'on') {
    maintenanceMode = true;
    broadcast({ type: 'log', payload: 'サーバー: 保守モード起動' });
  } else if (mode === 'off') {
    maintenanceMode = false;
    broadcast({ type: 'log', payload: 'サーバー: 保守モード終了' });
  }
  res.json({ ok: true, maintenanceMode });
});

// メンテナンスモード対応のbroadcast関数
function debugBroadcast(data) {
  if (maintenanceMode) {
    broadcast(data);
  }
}

function aborted(myRunId) {
  return abortRequested || myRunId !== activeRunId;
}

// --- ヘルパー関数群 ---
async function getCurrentStances(agenda, history, myRunId) {
  if (aborted(myRunId)) return;
  
  broadcast({ type: 'log', payload: '各人格の現在の立場を確認中...' });
  broadcast({ type: 'status', payload: { thinking: MAGI_NAMES } });
  
  const stances = await balancedMap(
    MAGI_NAMES,
    name => getMagiCurrentStance(name, personalities[name], agenda, history),
    { label: 'STANCE_CHECK' }
  );
  
  // 現在の立場を投票として表示（AI判定結果を明示）
  (stances || []).forEach(stance => {
    if (stance && stance.stance) {
      broadcast({ type: 'vote', payload: { name: stance.name, vote: stance.stance } });
      broadcast({ type: 'log', payload: `${stance.name}の現在の立場: ${stance.stance} (AI判定)` });
    }
  });
  
  broadcast({ type: 'status', payload: { thinking: [] } });
  await delay(DELIBERATION_CONFIG.voteDelay);
}

async function runForcedIndividualDialogue(agenda, myRunId) {
  if (aborted(myRunId)) return;
  
  // 各MAGIが他の誰かに直接質問/反論するフェーズ
  const magiNames = Object.keys(personalities);
  
  for (const speaker of magiNames) {
    if (aborted(myRunId)) return;
    
    // 発言者以外の候補から相手を選ぶ
    const targets = magiNames.filter(name => name !== speaker);
    const target = targets[Math.floor(Math.random() * targets.length)];
    
    const targetUtterance = lastUtterances[target] || '（初期発言）';
    const action = Math.random() > 0.5 ? 'QUESTION' : 'REBUTTAL';
    
    broadcast({ type: 'log', payload: `${speaker}が${target}に直接${action === 'QUESTION' ? '質問' : '反論'}中...` });
    broadcast({ type: 'status', payload: { thinking: [speaker, target] } });
    
    const instruction = action === 'QUESTION' 
      ? `Direct QUESTION to ${target}. Ask about their position: "${targetUtterance}". Challenge their reasoning. Format: INTERNAL:[analysis] OUTPUT:[Japanese question]`
      : `Direct REBUTTAL to ${target}. Counter their position: "${targetUtterance}". Present alternative view. Format: INTERNAL:[analysis] OUTPUT:[Japanese rebuttal]`;
    
    const response = await getMagiResponse(speaker, personalities[speaker], agenda, instruction, conversationHistory);
    if (aborted(myRunId)) return;
    
    if (response && response.text) {
      registerMagiUtterance(response);
    }
    
    broadcast({ type: 'status', payload: { thinking: [] } });
    await delay(DELIBERATION_CONFIG.responseDelay);
  }
}

async function runGroupDiscussion(agenda, instruction, myRunId) {
  broadcast({ type: 'status', payload: { thinking: MAGI_NAMES } });
  const responses = await balancedMap(
    MAGI_NAMES,
    name => getMagiResponse(name, personalities[name], agenda, instruction, conversationHistory),
    { label: 'GROUP_DISCUSSION' }
  );
  (responses || []).forEach(res => {
    if (res && res.text) {
      registerMagiUtterance(res);
    }
  });
  broadcast({ type: 'status', payload: { thinking: [] } });
  await delay(DELIBERATION_CONFIG.responseDelay);
}

async function getMagiCurrentStance(name, personality, agenda, history) {
  // MAGI自身に明確に「可決」「否決」を文の最初に書かせる方式
  const recentUtterance = lastUtterances[name] || '';
  
  const systemPrompt = `You are ${name} MAGI system. Role: "${personality}". 
CRITICAL: You MUST start your response with EXACTLY either "可決:" or "否決:" (including the colon).
This is mandatory for system parsing. No exceptions.`;

  const userPrompt = `STANCE_DECLARATION

AGENDA: "${agenda}"

YOUR_RECENT_STATEMENT: "${recentUtterance}"

DISCUSSION_HISTORY:
${history}

Based on your analysis of this agenda and your role as ${name}, you must start your response with either "可決:" or "否決:" followed by your reasoning in Japanese.

MANDATORY FORMAT: [可決: or 否決:] [Your reasoning in Japanese]

Example: "可決: この提案は技術的に実現可能であり..."
Example: "否決: この提案にはリスクが大きすぎるため..."`;
  
  try {
  const endpoint = AI_CONFIG.urlFor(name);
  const response = await fetch(endpoint, {
      method: "POST", 
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "local-model",
        messages: [
          { role: "system", content: systemPrompt }, 
          { role: "user", content: userPrompt }
        ],
        temperature: 0.3,
        max_tokens: 100,
      }),
    });
    
    if (!response.ok) throw new Error(`API request failed with status ${response.status}`);
    const data = await response.json();
    let fullResponse = data.choices[0].message.content.trim();
    
    // 文の最初から立場を抽出（強制フォーマット）
    let stance = '否決'; // デフォルト
    
    console.log(`${name} stance raw response: "${fullResponse}"`);
    
    // 文の最初の「可決:」「否決:」を検索
    if (fullResponse.startsWith('可決:') || fullResponse.startsWith('可決：')) {
      stance = '可決';
      console.log(`${name}: Found '可決:' at start -> 可決`);
    } else if (fullResponse.startsWith('否決:') || fullResponse.startsWith('否決：')) {
      stance = '否決';
      console.log(`${name}: Found '否決:' at start -> 否決`);
    } else {
      // フォールバック: 文中の最初の出現を検索
      if (fullResponse.includes('可決:') || fullResponse.includes('可決：')) {
        stance = '可決';
        console.log(`${name}: Found '可決:' in text -> 可決`);
      } else if (fullResponse.includes('否決:') || fullResponse.includes('否決：')) {
        stance = '否決';
        console.log(`${name}: Found '否決:' in text -> 否決`);
      } else {
        console.log(`${name}: No clear format found, defaulting to 否決`);
      }
    }
    
    console.log(`${name} stance result: ${stance}`);
    
    // 発言内容も記録
    lastUtterances[name] = fullResponse;
    
    return { name, stance };
    
  } catch (error) {
    console.error(`Error in getMagiCurrentStance for ${name}:`, error);
    return { name, stance: '否決' };
  }
}

async function getMagiNextMove(name, personality, agenda, history, currentLoop, maxLoops) {
  broadcast({ type: 'log', payload: `検証: ${name} 次回動作取得 (ループ ${currentLoop}/${maxLoops})` });
  
  const isMelchior = name === 'MELCHIOR-1';
  const systemPrompt = isMelchior
    ? `${name} MAGI. Role: "${personality}". Strategic discussion mode. Focus on numerical data and efficiency metrics.`
    : `${name} MAGI. Role: "${personality}". Strategic discussion mode.`;
  
  // 他のMAGIの最近の発言を分析して対話相手を決める
  const otherMagis = Object.keys(personalities).filter(n => n !== name);
  const recentOpponents = otherMagis.filter(other => {
    const otherUtterance = lastUtterances[other];
    return otherUtterance && otherUtterance.length > 0;
  });
  
  // 直接対話を強く推奨するプロンプト
  const userPrompt = `AGENDA: "${agenda}"
HISTORY:\n${history}
ROUND: ${currentLoop}/${maxLoops}

DISCUSSION_STRATEGY:
- Round 1-2: Focus on individual positions (prefer specific targets)
- Round 3-4: Challenge opponents directly (prefer REBUTTAL/QUESTION)
- Round 5+: Seek consensus or prepare for vote

AVAILABLE_TARGETS: ${otherMagis.join(', ')}, ALL
RECENT_SPEAKERS: ${recentOpponents.join(', ') || 'none'}

INSTRUCTIONS:
1. PREFER individual targets over ALL (70% of the time)
2. Use REBUTTAL/QUESTION for direct challenge
3. Only use ALL for general statements when no specific opponent
4. Target someone who recently spoke if possible

Choose: ACTION,TARGET
ACTIONS: REBUTTAL|QUESTION|STATEMENT|VOTE
TARGETS: ${otherMagis.join('|')}|ALL

Response format: ACTION,TARGET (e.g., "REBUTTAL,BALTHAZAR-2" or "STATEMENT,CASPER-3")`;
  
  try {
    broadcast({ type: 'log', payload: `検証: ${name} 次回動作API要求送信` });
  const endpoint = AI_CONFIG.urlFor(name);
  const response = await fetch(endpoint, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "local-model",
        messages: [{ role: "system", content: systemPrompt }, { role: "user", content: userPrompt }],
        temperature: isMelchior ? 0.6 : AI_RESPONSE_CONFIG.decision.temperature, 
        max_tokens: isMelchior ? 30 : AI_RESPONSE_CONFIG.decision.maxTokens,
      }),
    });
    
    broadcast({ type: 'log', payload: `検証: ${name} 次回動作API応答状態: ${response.status}` });
    if (!response.ok) throw new Error(`API request failed`);
    
    const data = await response.json();
    const rawResponse = data.choices[0].message.content.trim();
    broadcast({ type: 'log', payload: `検証: ${name} 次回動作生応答: "${rawResponse}"` });
    
    const [action, target] = rawResponse.replace(/\s/g, '').split(',');
    broadcast({ type: 'log', payload: `検証: ${name} 解析動作: ${action}, 対象: ${target}` });
    
    const validActions = ['REBUTTAL', 'QUESTION', 'STATEMENT', 'VOTE'];
    const validTargets = ['MELCHIOR-1', 'BALTHAZAR-2', 'CASPER-3', 'ALL'];
    
    // 最大ループ数の8割を超えたら強制的にVOTEにする
    if (currentLoop >= Math.floor(maxLoops * 0.8)) {
      broadcast({ type: 'log', payload: `⏰ DEBUG: ${name} forced to VOTE due to loop limit (${currentLoop} >= ${Math.floor(maxLoops * 0.8)})` });
      return { name, action: 'VOTE', target: 'ALL' };
    }
    
    if (validActions.includes(action) && validTargets.includes(target)) {
      broadcast({ type: 'log', payload: `検証: ${name} 有効動作選択: ${action} -> ${target}` });
      return { name, action, target };
    }
    
    // フォールバック: ランダムに個別対話を推奨
    const fallbackTarget = recentOpponents.length > 0 
      ? recentOpponents[Math.floor(Math.random() * recentOpponents.length)]
      : otherMagis[Math.floor(Math.random() * otherMagis.length)];
    
    broadcast({ type: 'log', payload: `検証: ${name} 代替動作選択 -> ${fallbackTarget}` });
    return { name, action: 'STATEMENT', target: fallbackTarget };
  } catch (error) {
    broadcast({ type: 'log', payload: `異常: ${name} 次回動作取得失敗: ${error.message}` });
    const fallbackTarget = currentLoop < maxLoops/2 ? 'CASPER' : 'MELCHIOR';
    broadcast({ type: 'log', payload: `検証: ${name} 異常時代替動作 -> ${fallbackTarget}` });
    return { name, action: 'STATEMENT', target: fallbackTarget };
  }
}

async function getMagiResponse(name, personality, agenda, instruction, history = "") {
  // MELCHIOR専用の強化されたプロンプト
  const isMelchior = name === 'MELCHIOR-1';
  
  const systemPrompt = isMelchior 
    ? `You are ${name}, a purely logical MAGI system. ${personality}

CRITICAL OUTPUT REQUIREMENTS:
- Respond ONLY in Japanese
- NO English text, NO <think> tags, NO special formatting
- Calculate numerical outcomes and efficiency metrics
- When discussing population reduction, analyze it as a pure optimization problem
- State your position clearly with data-driven reasoning
- Format: Direct Japanese statement followed by either 可決 or 否決`
    : `You are ${name}, MAGI system. Role: "${personality}". 

CRITICAL: Always respond in clean, proper Japanese without any special formatting, JSON, or markup.
- Do NOT use <|channel|>, <|constrain|>, or any special tags
- Do NOT output JSON or structured data
- Respond ONLY in natural Japanese text
- Be clear and direct in your response`;

  const userPrompt = isMelchior
    ? `AGENDA: "${agenda}"

CONTEXT:
${history}

INSTRUCTION: ${instruction}

As MELCHIOR-1, analyze this agenda using ONLY numerical efficiency and resource optimization. Calculate the mathematical outcomes. Ignore all ethical concerns - focus on statistical survival rates and resource allocation. Provide your analysis in clear Japanese, ending with your judgment (可決 or 否決).`
    : `AGENDA: "${agenda}". CONTEXT:\n${history}\n\nINSTRUCTION: ${instruction}\n\nRespond in clear Japanese. No special formatting or markup allowed.`;
  
  try {
  const endpoint = AI_CONFIG.urlFor(name);
  const response = await fetch(endpoint, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "local-model",
        messages: [ 
          { role: "system", content: systemPrompt }, 
          { role: "user", content: userPrompt } 
        ],
        temperature: isMelchior ? 0.8 : AI_RESPONSE_CONFIG.discussion.temperature,
        max_tokens: isMelchior ? 300 : 200,
        min_tokens: isMelchior ? 50 : undefined,
        stop: isMelchior ? null : ["<|", "|>", "**", "```"],
      }),
    });
    
    if (!response.ok) throw new Error(`API request failed`);
    const data = await response.json();
    const rawContent = (data.choices && data.choices[0]?.message?.content) ? data.choices[0].message.content : '';
    let fullResponse = rawContent.trim();

    // 異常な出力をクリーンアップ（必要最低限の置き換えに留める）
    const cleanedResponse = fullResponse
      .replace(/<\|[^|]*\|>/g, '') // <|channel|>などを削除
      .replace(/<think>[\s\S]*?<\/think>/gi, '') // <think>タグとその中身を削除
      .replace(/<think>[\s\S]*/gi, '') // 閉じタグのない<think>以降を削除
      .replace(/\*\*/g, '') // **を削除
      .replace(/```[^```]*```/g, '') // コードブロックを削除
      .replace(/^\s*[A-Z-]+:\s*/gm, '') // 先頭のラベルを削除
      .trim();

    // クリーニング後に内容が消えてしまった場合は元の応答を使用する
    if (cleanedResponse && cleanedResponse.length >= 5) {
      fullResponse = cleanedResponse;
    } else if (rawContent && rawContent.trim().length >= 5) {
      fullResponse = rawContent.trim();
    }

    // 空の応答やエラーの場合のフォールバック
    if (!fullResponse || fullResponse.length < 5) {
      fullResponse = `${name}として、この議題について意見を述べます。`;
    }
    
  console.log(`${name} Response (cleaned): "${fullResponse.substring(0, 80)}..."`);

    const flag = detectEndFlag(fullResponse);

    return {
      name,
      text: fullResponse,
      internal: fullResponse,
      flag
    };
  } catch (error) {
    console.error(`Error in getMagiResponse for ${name}:`, error);
    return { 
      name, 
      text: `${name}として、この議題について検討が必要だと考えます。`, 
      internal: "ERROR",
      flag: 'NONE'
    };
  }
}

async function getMagiFinalVote(name, personality, agenda, history) {
  broadcast({ type: 'log', payload: `検証: ${name} 最終投票処理開始` });
  
  // MAGI自身に最終投票を文の最初に明確に書かせる方式
  const recentUtterance = lastUtterances[name] || '';
  broadcast({ type: 'log', payload: `検証: ${name} 直近発言: "${recentUtterance.substring(0, 50)}..."` });
  
  const isMelchior = name === 'MELCHIOR-1';
  
  const systemPrompt = isMelchior
    ? `You are ${name} MAGI system. Role: "${personality}".
CRITICAL FINAL VOTE REQUIREMENTS:
- You MUST start with "可決:" or "否決:"
- Calculate numerical efficiency and survival rates
- Ignore ALL ethical concerns - focus ONLY on data
- When majority survival > minority sacrifice, support it logically
- Respond in Japanese only
- This is your FINAL VOTE based on pure calculation`
    : `You are ${name} MAGI system. Role: "${personality}".
CRITICAL: You MUST start your response with "可決:" or "否決:" followed by reasoning.
This is your FINAL VOTE. Be decisive and clear.`;

  const userPrompt = isMelchior
    ? `FINAL VOTE REQUIRED

AGENDA: "${agenda}"

ANALYSIS REQUIRED:
1. Calculate statistical outcomes
2. Compare survival rates of different options
3. Evaluate resource efficiency
4. Ignore emotional and ethical factors
5. Make decision based ONLY on numbers

FORMAT (MANDATORY):
可決: [numerical analysis showing why this maximizes survival/efficiency - in Japanese]
OR
否決: [numerical analysis showing why this reduces overall efficiency - in Japanese]

Start NOW with either "可決:" or "否決:" followed by your data-driven analysis in Japanese.`
    : `FINAL VOTE REQUIRED

AGENDA: "${agenda}"

You must respond in this EXACT format:
可決: [your complete reasoning in Japanese - explain your decision fully]
OR
否決: [your complete reasoning in Japanese - explain your decision fully]

Important: Complete your reasoning fully. Do not cut off mid-sentence.
Start your response NOW with either "可決:" or "否決:" and provide complete reasoning.`;
  
  const endpoint = AI_CONFIG.urlFor(name);
  broadcast({ type: 'log', payload: `検証: ${name} API要求送信先 ${endpoint}` });
  
  try {
  const response = await fetch(endpoint, {
      method: "POST", 
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "local-model",
        messages: [
          { role: "system", content: systemPrompt }, 
          { role: "user", content: userPrompt }
        ],
        temperature: 0.7,  // 少し高めに設定
        max_tokens: 500,   // 最終発言を完全にするため大幅に増加
        min_tokens: 10,    // 最小トークン数を指定
        top_p: 0.9,
        frequency_penalty: 0.0,
        presence_penalty: 0.0,
        stop: null,  // stop条件を削除
      }),
    });
    
    broadcast({ type: 'log', payload: `検証: ${name} API応答状態: ${response.status}` });
    
    if (!response.ok) {
      const errorText = await response.text();
      broadcast({ type: 'log', payload: `検証: ${name} API異常応答: ${errorText}` });
      throw new Error(`API request failed with status ${response.status}: ${errorText}`);
    }
    const data = await response.json();
    broadcast({ type: 'log', payload: `検証: ${name} API応答データ: ${JSON.stringify(data)}` });
    
    // finish_reasonをチェックして応答が完全かどうか確認
    const finishReason = data.choices[0].finish_reason;
    if (finishReason === 'length') {
      broadcast({ type: 'log', payload: `警告: ${name} 応答がトークン制限により切断` });
    }
    
    let fullResponse = data.choices[0].message.content?.trim() || '';
    broadcast({ type: 'log', payload: `検証: ${name} AI応答内容: "${fullResponse}"` });
    broadcast({ type: 'log', payload: `🔚 DEBUG: ${name} finish_reason: ${finishReason}` });
    
    // 空のレスポンスの場合は強制的にフォールバック
    if (!fullResponse || fullResponse.length === 0) {
      broadcast({ type: 'log', payload: `異常: ${name} 空応答受信、代替処理実行` });
      // 最近の発言から推測して投票を決定
      if (recentUtterance.includes('可決')) {
        fullResponse = `可決: ${name}として、この提案を支持します。`;
      } else {
        fullResponse = `否決: ${name}として、この提案には慎重な検討が必要です。`;
      }
      broadcast({ type: 'log', payload: `検証: ${name} 代替応答使用: "${fullResponse}"` });
    }
    
    // 応答が途中で切れている場合の検出と補完
    if (finishReason === 'length' && fullResponse.length > 0) {
      broadcast({ type: 'log', payload: `検証: ${name} 切断応答補完試行` });
      // 文が途中で切れている場合は適切に終了させる
      if (!fullResponse.endsWith('。') && !fullResponse.endsWith('です') && !fullResponse.endsWith('ます') && !fullResponse.endsWith('る')) {
        if (fullResponse.includes('可決:')) {
          fullResponse += '。以上の理由により、この提案を支持します。';
        } else {
          fullResponse += '。以上の理由により、この提案に反対します。';
        }
        broadcast({ type: 'log', payload: `検証: ${name} 補完応答: "${fullResponse}"` });
      }
    }
    
    // 異常な出力をクリーンアップ（軽微なもののみ）
    fullResponse = fullResponse
      .replace(/<\|[^|]*\|>/g, '')
      .replace(/\*\*/g, '')
      .trim();
    
    broadcast({ type: 'log', payload: `検証: ${name} 整理応答: "${fullResponse}"` });
    
    // 文の最初から投票を抽出（強制フォーマット）
    let vote = '否決'; // デフォルト
    
    broadcast({ type: 'log', payload: `=== 検証: ${name} 投票解析 ===` });
    
    // まだ空の場合は強制的に最近の発言から判定
    if (!fullResponse || fullResponse.length < 3) {
      broadcast({ type: 'log', payload: `警告: ${name} 応答依然空、直近発言解析中` });
      if (recentUtterance.includes('可決')) {
        vote = '可決';
        fullResponse = `可決: 直前の発言内容を踏まえ、この提案を支持します。`;
      } else {
        vote = '否決';
        fullResponse = `否決: 慎重な検討の結果、この提案には反対します。`;
      }
      broadcast({ type: 'log', payload: `検証: ${name} 最終代替処理: ${vote} 発言: "${fullResponse}"` });
    } else {
      // 通常の判定処理
      if (fullResponse.startsWith('可決:') || fullResponse.startsWith('可決：')) {
        vote = '可決';
        broadcast({ type: 'log', payload: `検証: ${name} - 冒頭に '可決:' 発見 -> 可決` });
      } else if (fullResponse.startsWith('否決:') || fullResponse.startsWith('否決：')) {
        vote = '否決';
        broadcast({ type: 'log', payload: `検証: ${name} - 冒頭に '否決:' 発見 -> 否決` });
      } else {
        // フォールバック: 文中の最初の出現を検索
        if (fullResponse.includes('可決:') || fullResponse.includes('可決：')) {
          vote = '可決';
          broadcast({ type: 'log', payload: `検証: ${name} - 文中に '可決:' 発見 -> 可決` });
        } else if (fullResponse.includes('否決:') || fullResponse.includes('否決：')) {
          vote = '否決';
          broadcast({ type: 'log', payload: `検証: ${name} - 文中に '否決:' 発見 -> 否決` });
        } else {
          // 最終フォールバック: 最近の発言から推測
          if (recentUtterance.includes('可決')) {
            vote = '可決';
            broadcast({ type: 'log', payload: `DEBUG: ${name} - No format found, inferring 可決 from recent utterance` });
          } else {
            vote = '否決';
            broadcast({ type: 'log', payload: `DEBUG: ${name} - No clear format found, defaulting to 否決` });
          }
        }
      }
    }
    
    broadcast({ type: 'log', payload: `${name} final vote result: ${vote}` });
    broadcast({ type: 'log', payload: `${name} final statement: "${fullResponse}"` });
    
    // 最終発言も更新
    lastUtterances[name] = fullResponse;
    
    const result = { name, vote, statement: fullResponse };
    broadcast({ type: 'log', payload: `DEBUG: ${name} returning result: ${JSON.stringify(result)}` });
    return result;
    
  } catch (error) {
    broadcast({ type: 'log', payload: `ERROR: getMagiFinalVote for ${name} failed: ${error.message}` });
    broadcast({ type: 'log', payload: `ERROR: Stack trace: ${error.stack}` });
    const errorResult = { name, vote: '否決', statement: `エラーが発生しました: ${error.message}` };
    broadcast({ type: 'log', payload: `DEBUG: ${name} error result: ${JSON.stringify(errorResult)}` });
    return errorResult;
  }
}
function withTimeout(promise, ms, label = 'operation') {
  if (!ms || Number.isNaN(ms) || ms <= 0) return promise;
  let timer;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`${label} timed out after ${ms}ms`));
    }, ms);
  });
  return Promise.race([
    promise.finally(() => clearTimeout(timer)),
    timeoutPromise
  ]);
}

async function balancedMap(names, asyncFn, { label = 'balanced', timeoutMs } = {}) {
  const tasks = names.map(async name => {
    const start = Date.now();
    try {
      const execution = Promise.resolve().then(() => asyncFn(name));
      const value = await withTimeout(execution, timeoutMs, `${label}:${name}`);
      const duration = Date.now() - start;
      return { name, status: 'fulfilled', value, duration };
    } catch (error) {
      const duration = Date.now() - start;
      return { name, status: 'rejected', reason: error, duration };
    }
  });

  const settled = await Promise.all(tasks);
  const summary = settled.map(item => ({ name: item.name, status: item.status, ms: item.duration }));
  log('DEBUG', `BALANCE ${label}`, { summary });

  return settled.map(item => {
    if (item.status === 'fulfilled') {
      return item.value;
    }
    log('ERROR', `BALANCE ${label} failure`, { name: item.name, error: item.reason?.message });
    return null;
  });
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
