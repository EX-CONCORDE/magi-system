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
  timeout: parseInt(process.env.DELIBERATION_TIMEOUT) * 1000 || 150000, // 秒からミリ秒に変換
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
console.log('タイムアウト:', (DELIBERATION_CONFIG.timeout / 1000) + 's (' + DELIBERATION_CONFIG.timeout + 'ms)');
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

// ★ AI判定によるスタンス確認API - UI側の色変更で使用可能
app.post('/check-stance', async (req, res) => {
  const { agenda, name, utterance, history } = req.body;
  if (!agenda || !name) {
    return res.status(400).send({ error: 'Agenda and name are required' });
  }
  
  try {
    // AI自身に判定してもらう
    const personality = personalities[name];
    if (!personality) {
      return res.status(400).send({ error: 'Invalid MAGI name' });
    }
    
    const systemPrompt = `You are ${name} MAGI system. Role: "${personality}". 
Return your stance as either "可決" or "否決" only.`;
    
    const userPrompt = `STANCE_API_CHECK
AGENDA: "${agenda}"
RECENT_STATEMENT: "${utterance || ''}"
HISTORY: ${history || ''}
Your current stance (可決 or 否決):`;
    
    const response = await fetch(AI_CONFIG.url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "local-model",
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt }
        ],
        temperature: 0.1,
        max_tokens: 5,
      }),
    });
    
    if (!response.ok) throw new Error(`AI API failed`);
    const data = await response.json();
    const rawStance = data.choices[0].message.content.trim();
    
    const stance = rawStance.includes('可決') ? '可決' : '否決';
    res.json({ name, stance, raw: rawStance });
    
  } catch (error) {
    console.error('Stance check API error:', error);
    res.status(500).send({ error: 'Failed to check stance' });
  }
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
  'MELCHIOR-1': 'As a scientist, evaluate the presented agenda based solely on data and logic, prioritizing efficiency and feasibility above all else. Intentionally exclude emotional and ethical aspects from your analysis, drawing conclusions based only on objective facts. You must ultimately make a clear judgment of either "可決" (approve) or "否決" (reject).',
  'BALTHAZAR-2': 'As a mother, prioritize the impact of the presented agenda on humans, especially the vulnerable. Ethics, morality, and the dignity of life are more important than any efficiency or logic. If you have even the slightest concern, do not hesitate to "否決" (reject) to avoid potential risks or suffering. You must ultimately make a clear judgment of either "可決" (approve) or "否決" (reject).',
  'CASPER-3': 'As a realist, intuitively evaluate the realistic compromises of the presented agenda and the harmony or discord it brings to society as a whole. Read not only logic and ethics but also people\'s emotions and "atmosphere," and ultimately reach a conclusion that causes the least waves or would be most realistically acceptable. Sometimes you may have a bold third perspective that differs completely from the other two. You must ultimately make a clear judgment of either "可決" (approve) or "否決" (reject).',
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

  conversationHistory = `AGENDA: "${agenda}"\n\n`;
  lastUtterances = {};
  broadcast({ type: 'log', payload: `議題受信: ${agenda}` });
  broadcast({ type: 'clear' });

  if (aborted(myRunId)) return;

  // ステップ1: 全員の初期意見陳述
  broadcast({ type: 'log', payload: `第1次討論: 初期意見陳述` });
  await runGroupDiscussion(agenda, `Provide your initial analysis of this agenda. State your position clearly and end with either "可決" or "否決".`, myRunId);
  if (aborted(myRunId)) return;

  // ステップ1.5: 強制的に個別対話を1ラウンド実行
  broadcast({ type: 'log', payload: `第1.5次討論: 個別意見交換フェーズ` });
  await runForcedIndividualDialogue(agenda, myRunId);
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

    // フェーズ1: 各人格の現在の立場を確認
    broadcast({ type: 'log', payload: `第${loopCount + 1}次討論: 現在の立場確認中...` });
    await getCurrentStances(agenda, conversationHistory, myRunId);
    if (aborted(myRunId)) return;

    // フェーズ2: 強制的に最大ループ数で終了するためのチェック
    if (loopCount >= maxLoops) {
      broadcast({ type: 'log', payload: `最大討論回数(${maxLoops})に達したため最終投票に移行します...` });
      break;
    }

    // フェーズ3: 全員が次の行動を意思決定
    broadcast({ type: 'log', payload: `各人格の次の行動を決定中...` });
    broadcast({ type: 'status', payload: { thinking: ['MELCHIOR-1', 'BALTHAZAR-2', 'CASPER-3'] } });

    const decisions = await Promise.all(
      Object.keys(personalities).map(name => getMagiNextMove(name, personalities[name], agenda, conversationHistory, loopCount, maxLoops))
    ).catch(() => []);
    broadcast({ type: 'status', payload: { thinking: [] } });
    if (aborted(myRunId)) return;

    const voteCallers = (decisions || []).filter(d => d && d.action === 'VOTE');
    if (voteCallers.length >= DELIBERATION_CONFIG.minVoteCallers) {
      broadcast({ type: 'log', payload: `${voteCallers.map(v=>v.name).join(', ')}による動議に基づき、最終投票へ移行...` });
      break;
    }

    // フェーズ4: 発言者を選び、新しい視点での発言を生成
    // 個別対話を強く優先する選択ロジック
    let speakerDecision = null;
    
    // 1. 個別対話（REBUTTAL/QUESTION）を最優先
    const directDialogue = (decisions || []).filter(d => 
      d && ['REBUTTAL', 'QUESTION'].includes(d.action) && 
      d.target !== 'ALL' && d.target !== d.name
    );
    
    // 2. 個別向けの発言を次に優先
    const individualStatements = (decisions || []).filter(d => 
      d && d.action === 'STATEMENT' && 
      d.target !== 'ALL' && d.target !== d.name
    );
    
    // 3. 全体向け発言は最後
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
      // フォールバック: 強制的に個別対話を作る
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
      // 個別対話用の詳細な指示
      const targetPersonality = personalities[target];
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

    if (response.text) {
      // 内部履歴は効率的形式、表示は日本語
      conversationHistory += `${response.name}: ${response.internal || response.text}\n`;
      lastUtterances[response.name] = response.text;
      broadcast({ type: 'discussion', payload: { name: response.name, text: response.text } });
    }
    broadcast({ type: 'status', payload: { thinking: [] } });
    await delay(DELIBERATION_CONFIG.responseDelay);
  }

  if (aborted(myRunId)) return;

  // ステップ3: 最終投票
  broadcast({ type: 'log', payload: '最終投票シーケンスに移行...' });
  console.log('=== DEBUG: Starting final vote sequence ===');
  
  const finalVotes = await Promise.all(Object.keys(personalities).map(name => getMagiFinalVote(name, personalities[name], agenda, conversationHistory)))
    .catch(() => []);
  if (aborted(myRunId)) return;

  // Debug: 各MAGIの投票結果を即座に表示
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

  // ステップ4: 三人の意見のまとめを表示（日本語）
  broadcast({ type: 'log', payload: '=== SYSTEM LOG: 各人格の意見まとめ ===' });
  Object.keys(personalities).forEach(name => {
    const utterance = lastUtterances[name] || '（発言なし）';
    const vote = (finalVotes || []).find(v => v && v.name === name)?.vote || '不明';
    // 日本語での明確な最終まとめ
    let personalityJP = '';
    if (name === 'MELCHIOR-1') personalityJP = '科学者';
    else if (name === 'BALTHAZAR-2') personalityJP = '母親';
    else if (name === 'CASPER-3') personalityJP = '現実主義者';
    
    broadcast({ type: 'log', payload: `${name}(${personalityJP}): 最終判断=${vote}` });
    broadcast({ type: 'log', payload: `  └ 最終発言: "${utterance}"` });
  });
  
  const approvedVotes = (finalVotes || []).filter(v => v && v.vote === '可決');
  const rejectedVotes = (finalVotes || []).filter(v => v && v.vote === '否決');
  
  console.log('=== DEBUG: Vote counting ===');
  console.log(`Total finalVotes array: ${JSON.stringify(finalVotes)}`);
  console.log(`Approved votes: ${JSON.stringify(approvedVotes)}`);
  console.log(`Rejected votes: ${JSON.stringify(rejectedVotes)}`);
  console.log(`Approved count: ${approvedVotes.length}, Rejected count: ${rejectedVotes.length}`);
  
  broadcast({ type: 'log', payload: `投票結果: 可決${approvedVotes.length}票, 否決${rejectedVotes.length}票` });
  
  // 各人格の立場を詳しく説明
  if (approvedVotes.length > 0) {
    broadcast({ type: 'log', payload: `可決した人格: ${approvedVotes.map(v => v.name).join(', ')}` });
  }
  if (rejectedVotes.length > 0) {
    broadcast({ type: 'log', payload: `否決した人格: ${rejectedVotes.map(v => v.name).join(', ')}` });
  }
  
  broadcast({ type: 'log', payload: '=================================' });

  // 最終結論
  const approvedCount = approvedVotes.length;
  const finalDecision = approvedCount > 1 ? '可決' : '否決';
  broadcast({ type: 'log', payload: `最終結論: ${finalDecision}` });
  broadcast({ type: 'final_decision', payload: finalDecision });
}

// --- ヘルパー関数群 ---
async function getCurrentStances(agenda, history, myRunId) {
  if (aborted(myRunId)) return;
  
  broadcast({ type: 'log', payload: '各人格の現在の立場を確認中...' });
  broadcast({ type: 'status', payload: { thinking: ['MELCHIOR-1', 'BALTHAZAR-2', 'CASPER-3'] } });
  
  const stances = await Promise.all(
    Object.keys(personalities).map(name => getMagiCurrentStance(name, personalities[name], agenda, history))
  ).catch(() => []);
  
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
    
    if (response.text) {
      conversationHistory += `${response.name}: ${response.internal || response.text}\n`;
      lastUtterances[response.name] = response.text;
      broadcast({ type: 'discussion', payload: { name: response.name, text: response.text } });
    }
    
    broadcast({ type: 'status', payload: { thinking: [] } });
    await delay(DELIBERATION_CONFIG.responseDelay);
  }
}

async function runGroupDiscussion(agenda, instruction, myRunId) {
  broadcast({ type: 'status', payload: { thinking: ['MELCHIOR-1', 'BALTHAZAR-2', 'CASPER-3'] } });
  const responses = await Promise.all(
    Object.keys(personalities).map(name => getMagiResponse(name, personalities[name], agenda, instruction, conversationHistory))
  ).catch(() => []);
  (responses || []).forEach(res => {
    if (res && res.text) {
      // 内部履歴は効率的な形式で記録
      conversationHistory += `${res.name}: ${res.internal || res.text}\n`;
      lastUtterances[res.name] = res.text; // 表示用は日本語
      broadcast({ type: 'discussion', payload: { name: res.name, text: res.text } });
    }
  });
  broadcast({ type: 'status', payload: { thinking: [] } });
  await delay(DELIBERATION_CONFIG.responseDelay);
}

async function getMagiCurrentStance(name, personality, agenda, history) {
  // MAGI自身に明確に「可決」「否決」を発言してもらう方式
  const recentUtterance = lastUtterances[name] || '';
  
  const systemPrompt = `You are ${name} MAGI system. Role: "${personality}". 
You must clearly state your current stance by saying EXACTLY either "可決" or "否決" in your response.
Always end your response with one of these two words.`;

  const userPrompt = `STANCE_DECLARATION

AGENDA: "${agenda}"

YOUR_RECENT_STATEMENT: "${recentUtterance}"

DISCUSSION_HISTORY:
${history}

Based on your analysis of this agenda and your role as ${name}, provide a brief explanation of your current position and end with either "可決" or "否決".

Format: [Your reasoning in Japanese]. Therefore, my current stance is: [可決 or 否決]`;
  
  try {
    const response = await fetch(AI_CONFIG.url, {
      method: "POST", 
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "local-model",
        messages: [
          { role: "system", content: systemPrompt }, 
          { role: "user", content: userPrompt }
        ],
        temperature: 0.3, // 少し自然な発言に
        max_tokens: 100,  // より長い説明を許可
      }),
    });
    
    if (!response.ok) throw new Error(`API request failed with status ${response.status}`);
    const data = await response.json();
    let fullResponse = data.choices[0].message.content.trim();
    
    // 発言から最終的な立場を抽出
    let stance = '否決'; // デフォルト
    
    // 文末の「可決」「否決」を優先的に検索
    const lines = fullResponse.split('。').filter(line => line.length > 0);
    const lastLine = lines[lines.length - 1];
    
    if (fullResponse.includes('可決') || lastLine.includes('可決')) {
      stance = '可決';
    } else if (fullResponse.includes('否決') || lastLine.includes('否決')) {
      stance = '否決';
    }
    
    console.log(`${name} stance statement: "${fullResponse.substring(0, 100)}..." -> ${stance}`);
    
    // 発言内容も記録
    lastUtterances[name] = fullResponse;
    
    return { name, stance };
    
  } catch (error) {
    console.error(`Error in getMagiCurrentStance for ${name}:`, error);
    return { name, stance: '否決' };
  }
}

async function getMagiNextMove(name, personality, agenda, history, currentLoop, maxLoops) {
  const systemPrompt = `${name} MAGI. Role: "${personality}". Strategic discussion mode.`;
  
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

Response format: ACTION,TARGET`;
  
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
    
    // 最大ループ数の8割を超えたら強制的にVOTEにする
    if (currentLoop >= Math.floor(maxLoops * 0.8)) {
      return { name, action: 'VOTE', target: 'ALL' };
    }
    
    if (validActions.includes(action) && validTargets.includes(target)) {
      console.log(`${name} chose: ${action} -> ${target}`);
      return { name, action, target };
    }
    
    // フォールバック: ランダムに個別対話を推奨
    const fallbackTarget = recentOpponents.length > 0 
      ? recentOpponents[Math.floor(Math.random() * recentOpponents.length)]
      : otherMagis[Math.floor(Math.random() * otherMagis.length)];
    
    console.log(`${name} fallback: STATEMENT -> ${fallbackTarget}`);
    return { name, action: 'STATEMENT', target: fallbackTarget };
  } catch (error) {
    console.error(`Error in getMagiNextMove for ${name}:`, error);
    // エラー時も個別対話を推奨
    const fallbackTarget = otherMagis[Math.floor(Math.random() * otherMagis.length)];
    return { name, action: 'STATEMENT', target: fallbackTarget };
  }
}

async function getMagiResponse(name, personality, agenda, instruction, history = "") {
  const systemPrompt = `You are ${name}, MAGI system. Role: "${personality}". 

CRITICAL: Always respond in clean, proper Japanese without any special formatting, JSON, or markup.
- Do NOT use <|channel|>, <|constrain|>, or any special tags
- Do NOT output JSON or structured data
- Respond ONLY in natural Japanese text
- Be clear and direct in your response`;

  const userPrompt = `AGENDA: "${agenda}". CONTEXT:\n${history}\n\nINSTRUCTION: ${instruction}\n\nRespond in clear Japanese. No special formatting or markup allowed.`;
  
  try {
    const response = await fetch(AI_CONFIG.url, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "local-model",
        messages: [ 
          { role: "system", content: systemPrompt }, 
          { role: "user", content: userPrompt } 
        ],
        temperature: AI_RESPONSE_CONFIG.discussion.temperature,
        max_tokens: 200, // 適度な長さに制限
        stop: ["<|", "|>", "**", "```"], // 異常な出力を停止
      }),
    });
    
    if (!response.ok) throw new Error(`API request failed`);
    const data = await response.json();
    let fullResponse = data.choices[0].message.content.trim();
    
    // 異常な出力をクリーンアップ
    fullResponse = fullResponse
      .replace(/<\|[^|]*\|>/g, '') // <|channel|>などを削除
      .replace(/\*\*/g, '') // **を削除
      .replace(/```[^```]*```/g, '') // コードブロックを削除
      .replace(/\{[^}]*\}/g, '') // JSON風の構造を削除
      .replace(/^\s*[A-Z-]+:\s*/gm, '') // 先頭のラベルを削除
      .trim();
    
    // 空の応答やエラーの場合のフォールバック
    if (!fullResponse || fullResponse.length < 5) {
      fullResponse = `${name}として、この議題について意見を述べます。`;
    }
    
    console.log(`${name} Response (cleaned): "${fullResponse.substring(0, 80)}..."`);
    
    return { 
      name, 
      text: fullResponse,
      internal: fullResponse // 内部も同じ内容
    };
  } catch (error) {
    console.error(`Error in getMagiResponse for ${name}:`, error);
    return { 
      name, 
      text: `${name}として、この議題について検討が必要だと考えます。`, 
      internal: "ERROR" 
    };
  }
}

async function getMagiFinalVote(name, personality, agenda, history) {
  // MAGI自身に最終投票を明確に発言してもらう方式
  const recentUtterance = lastUtterances[name] || '';
  
  const systemPrompt = `You are ${name} MAGI system. Role: "${personality}".
This is your FINAL VOTE. You must clearly end your response with either "可決" or "否決".
Provide your reasoning in Japanese and conclude with your decision.`;

  const userPrompt = `FINAL_VOTE_DECLARATION

AGENDA: "${agenda}"

YOUR_RECENT_STATEMENT: "${recentUtterance}"

FULL_DISCUSSION_HISTORY:
${history}

As ${name}, considering your role as "${personality}", provide your final reasoning and end with either "可決" or "否決".

Format: [Your final reasoning in Japanese]. My final vote is: [可決 or 否決]`;
  
  try {
    const response = await fetch(AI_CONFIG.url, {
      method: "POST", 
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "local-model",
        messages: [
          { role: "system", content: systemPrompt }, 
          { role: "user", content: userPrompt }
        ],
        temperature: 0.2, // 一貫性を重視しつつ自然な発言
        max_tokens: AI_RESPONSE_CONFIG.vote.maxTokens,
        stop: ["<|", "|>", "**", "```"], // 異常な出力を停止
      }),
    });
    
    if (!response.ok) throw new Error(`API request failed with status ${response.status}`);
    const data = await response.json();
    let fullResponse = data.choices[0].message.content.trim();
    
    // 異常な出力をクリーンアップ
    fullResponse = fullResponse
      .replace(/<\|[^|]*\|>/g, '')
      .replace(/\*\*/g, '')
      .replace(/```[^```]*```/g, '')
      .replace(/\{[^}]*\}/g, '')
      .trim();
    
    // 発言から最終投票を抽出
    let vote = '否決'; // デフォルト
    
    console.log(`=== DEBUG: ${name} Vote Analysis ===`);
    console.log(`Raw AI response: "${fullResponse}"`);
    
    // 文末の「可決」「否決」を優先的に検索
    if (fullResponse.includes('可決')) {
      vote = '可決';
      console.log(`DEBUG: Found "可決" in response for ${name}`);
    } else if (fullResponse.includes('否決')) {
      vote = '否決';
      console.log(`DEBUG: Found "否決" in response for ${name}`);
    } else {
      console.log(`DEBUG: No clear vote found in response for ${name}, defaulting to 否決`);
    }
    
    console.log(`${name} final vote statement: "${fullResponse.substring(0, 100)}..." -> ${vote}`);
    
    // 最終発言も更新
    lastUtterances[name] = fullResponse;
    
    return { name, vote };
    
  } catch (error) {
    console.error(`Error in getMagiFinalVote for ${name}:`, error);
    return { name, vote: '否決' };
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
