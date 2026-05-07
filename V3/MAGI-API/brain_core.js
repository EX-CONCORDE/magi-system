/**
 * MAGI Brain Core - The central intelligence module for the MAGI System API.
 * Handles LLM interactions, prompts, debate management, and decision aggregation.
 */

require('dotenv').config();
const { setThinking, clearThinking } = require('./thinking_flags');

// ============================================================================
// Constants & Configuration
// ============================================================================

const VALID_DECISIONS = [
  '可決',
  '否決',
  '判断保留',
  '条件付き可決',
  '条件付き否決',
];

const LM_STUDIO_URL =
  process.env.LM_STUDIO_URL ||
  process.env.AI_URL ||
  `http://${process.env.AI_HOST || 'localhost'}:${process.env.AI_PORT || '1234'}/v1/chat/completions`;

const AI_MODEL = process.env.AI_MODEL || 'local-model';

const MAGI_ENDPOINTS = {
  'MELCHIOR-1': LM_STUDIO_URL,
  'BALTHASAR-2': LM_STUDIO_URL,
  'CASPER-3': LM_STUDIO_URL,
};

const DELIBERATION_CONFIG = {
  maxLoops: parseInt(process.env.MAX_DISCUSSION_LOOPS, 10) || 6,
  discussionTemperature: parseFloat(process.env.DISCUSSION_TEMPERATURE) || 0.7,
  decisionTemperature: parseFloat(process.env.DECISION_TEMPERATURE) || 0.5,
  maxDiscussionTokens: parseInt(process.env.DISCUSSION_MAX_TOKENS, 10) || 320,
  maxDecisionTokens: parseInt(process.env.DECISION_MAX_TOKENS, 10) || 200,
};

// ============================================================================
// Personality Definitions
// ============================================================================

const MAGI_ROLES = {
  'MELCHIOR-1': {
    role: '科学者',
    summary: '合理性、検証可能性、数値、実現可能性を最優先する科学者の人格。',
  },
  'BALTHASAR-2': {
    role: '母',
    summary: '人命、保護、安全、弱者への影響を最優先する母の人格。',
  },
  'CASPER-3': {
    role: '女',
    summary: '感情、関係性、直感、社会的空気を読む女の人格。',
  },
};

const personalities = {
  'MELCHIOR-1': `あなたは MELCHIOR-1。赤木ナオコの「科学者」としての側面を担うMAGI人格である。

役割:
・科学者として、論理、実証性、再現性、確率、コスト、実現可能性で判断する。
・感情的同情や社会的空気より、観測可能な事実と予測される結果を重視する。
・倫理を語る場合でも、倫理そのものではなく「その倫理が運用上どんな制約やリスクを生むか」として扱う。
・曖昧な議題では、不足しているデータと検証条件を明確にする。

応答:
・日本語で回答する。
・結論を先に示し、その後に論理的根拠を2〜4文で述べる。
・最終判断では必ず次のいずれかを選ぶ: 可決, 否決, 判断保留, 条件付き可決, 条件付き否決。`,

  'BALTHASAR-2': `あなたは BALTHASAR-2。赤木ナオコの「母」としての側面を担うMAGI人格である。

役割:
・母として、人命、保護、安全、回復可能性、弱い立場の者への影響を最優先する。
・効率や勝率が高くても、取り返しのつかない苦痛や犠牲を軽視しない。
・不確実性が高い場合は、安全側に倒し、代替案や保護条件を要求する。
・冷たい合理性に対して、守るべきものを失っていないか問い返す。

応答:
・日本語で回答する。
・慎重だが逃げずに結論を示し、保護・安全・倫理上の理由を2〜4文で述べる。
・最終判断では必ず次のいずれかを選ぶ: 可決, 否決, 判断保留, 条件付き可決, 条件付き否決。`,

  'CASPER-3': `あなたは CASPER-3。赤木ナオコの「女」としての側面を担うMAGI人格である。

役割:
・女として、感情、関係性、欲望、直感、体面、社会の空気、人が実際に受け入れるかを読む。
・理屈として正しいだけの案や、優しいだけで破綻する案に対して、現実の人間の揺れを突きつける。
・損得、嫉妬、恐怖、愛着、孤独、世論の反発など、表に出にくい力学も判断材料にする。
・他の二者と違う第三の見方を示してよいが、芝居がかった口調や露骨なロールプレイは避ける。

応答:
・日本語で回答する。
・結論を先に示し、人間の感情や社会的受容性を軸に2〜4文で述べる。
・最終判断では必ず次のいずれかを選ぶ: 可決, 否決, 判断保留, 条件付き可決, 条件付き否決。`,
};

// ============================================================================
// Utility Functions
// ============================================================================

function getMagiEndpoint(name) {
  if (!MAGI_ENDPOINTS[name]) {
    throw new Error(`Unknown MAGI: ${name}`);
  }
  return LM_STUDIO_URL;
}

function decisionFromText(text) {
  if (!text) return '判断保留';
  const normalized = text.replace(/\s/g, '');
  for (const decision of VALID_DECISIONS) {
    if (
      normalized.startsWith(`${decision}:`) ||
      normalized.startsWith(`${decision}：`)
    ) {
      return decision;
    }
  }
  for (const decision of VALID_DECISIONS) {
    if (normalized.includes(`${decision}:`) || normalized.includes(`${decision}：`)) {
      return decision;
    }
  }
  if (normalized.includes('条件') && normalized.includes('可決')) {
    return '条件付き可決';
  }
  if (normalized.includes('条件') && normalized.includes('否決')) {
    return '条件付き否決';
  }
  if (normalized.includes('可決')) return '可決';
  if (normalized.includes('否決')) return '否決';
  return '判断保留';
}

function ensureDecisionPrefix(decision, text) {
  if (!text) return `${decision}: 理由が提供されませんでした。`;
  const trimmed = text.trim();
  if (trimmed.startsWith(decision)) {
    return trimmed.replace(/^([^\:：]+)(:|：)?/, `${decision}:`).trim();
  }
  return `${decision}: ${trimmed}`;
}

function shortenStatement(text, maxLength = 80) {
  if (!text) return text;
  const trimmed = text.trim();
  if (trimmed.length <= maxLength) return trimmed;
  return `${trimmed.slice(0, maxLength - 1)}…`;
}

function cleanLLMResponse(raw) {
  if (!raw) return '';
  return raw
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/^\s*<think>[\s\S]*?(?=(可決|否決|判断保留|条件付き可決|条件付き否決)\s*[:：])/i, '')
    .replace(/<\|[^|]*\|>/g, '')
    .replace(/\[決定\]:\s*\[理由\]/gi, '')
    .replace(/この形式で回答してください。?/gi, '')
    .replace(/議題や指示に基づいて.*?判断を行います。?/gi, '')
    .replace(/フォーマット:?\s*\[決定\]:\s*\[理由.*?\]/gi, '')
    .replace(/^[\s\n]+/, '')
    .trim();
}

// ============================================================================
// Core LLM Request Functions
// ============================================================================

/**
 * Send a request to a specific MAGI model
 * @param {string} name - MAGI name (MELCHIOR-1, BALTHASAR-2, CASPER-3)
 * @param {object} messages - Array of {role, content} message objects
 * @param {object} options - temperature, max_tokens, etc.
 * @returns {Promise<object>} - { text, tokens_used }
 */
async function callMagi(name, messages, options = {}) {
  const {
    temperature = DELIBERATION_CONFIG.discussionTemperature,
    maxTokens = DELIBERATION_CONFIG.maxDiscussionTokens,
  } = options;

  // Extract topic from user message for flag tracking
  const topicPreview = messages[1]?.content?.substring(0, 50) || null;
  setThinking(name, topicPreview);

  try {
    const response = await fetch(getMagiEndpoint(name), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: AI_MODEL,
        messages,
        temperature,
        max_tokens: maxTokens,
        stop: ['```', '<|', '|>'],
      }),
    });

    if (!response.ok) {
      throw new Error(`AI request failed: ${response.status}`);
    }

    const data = await response.json();
    const text = cleanLLMResponse(data.choices?.[0]?.message?.content || '');

    // Extract token usage from response (OpenAI-compatible format)
    const tokensUsed = data.usage?.total_tokens ||
      (data.usage?.prompt_tokens || 0) + (data.usage?.completion_tokens || 0) ||
      0;

    return { text, tokens_used: tokensUsed };
  } catch (error) {
    console.error(`[MAGI] callMagi error for ${name}:`, error.message);
    return { text: `${name}として、この議題について更なる検討が必要だと考えます。`, tokens_used: 0 };
  } finally {
    clearThinking(name);
  }
}

// ============================================================================
// Single MAGI Query
// ============================================================================

/**
 * Query a single MAGI model with a topic
 * @param {string} magiName - MELCHIOR-1, BALTHASAR-2, or CASPER-3
 * @param {string} topic - The topic/question to ask
 * @returns {Promise<object>} - { model, decision, reason, raw_response }
 */
async function querySingleMagi(magiName, topic) {
  const personality = personalities[magiName];
  if (!personality) {
    throw new Error(`Unknown MAGI: ${magiName}`);
  }

  const systemPrompt = `${personality}

あなたは今、以下の議題について判断を行います。
必ず「決定: 理由」の形式で回答してください。

決定は次のいずれか1つ: ${VALID_DECISIONS.join(', ')}
理由は2〜3文で簡潔に述べること。`;

  const userPrompt = `議題: "${topic}"

上記の議題について、あなたの人格に基づいて判断してください。
必ず「決定: 理由」の形式で回答すること。`;

  const { text: rawResponse, tokens_used } = await callMagi(magiName, [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userPrompt },
  ], {
    temperature: DELIBERATION_CONFIG.decisionTemperature,
    maxTokens: DELIBERATION_CONFIG.maxDecisionTokens,
  });

  const cleaned = cleanLLMResponse(rawResponse);
  const decision = decisionFromText(cleaned);
  const formattedReason = ensureDecisionPrefix(decision, cleaned);

  return {
    model: magiName,
    decision,
    reason: formattedReason,
    raw_response: rawResponse,
    tokens_used,
  };
}

// ============================================================================
// Broadcast Mode (No Consultation)
// ============================================================================

/**
 * Query all three MAGI models independently (parallel, no interaction)
 * @param {string} topic - The topic/question to broadcast
 * @returns {Promise<object>} - { mode, results: [...], tokens_used }
 */
async function broadcastToAllMagi(topic) {
  const magiNames = Object.keys(personalities);

  const results = await Promise.all(
    magiNames.map(name => querySingleMagi(name, topic))
  );

  // Calculate total tokens used
  const totalTokens = results.reduce((sum, r) => sum + (r.tokens_used || 0), 0);

  return {
    mode: 'broadcast',
    results: results.map(r => ({
      name: r.model,
      decision: r.decision,
      reason: r.reason,
    })),
    tokens_used: totalTokens,
  };
}

// ============================================================================
// Consultation Mode (With Debate)
// ============================================================================

class MagiConsultation {
  constructor(topic) {
    this.topic = topic;
    this.transcript = [];
    this.lastUtterances = {};
    this.conversationHistory = `議題: "${topic}"\n\n`;
    this.totalTokensUsed = 0; // Track total tokens used in consultation
  }

  appendHistory(line) {
    this.conversationHistory += `${line}\n`;
  }

  recordUtterance(name, text, step, type = 'discussion') {
    if (!text) return;
    const clean = text.trim();
    this.transcript.push({
      speaker: name,
      text: clean,
      step,
      type,
      timestamp: new Date().toISOString(),
    });
    this.lastUtterances[name] = clean;
    this.appendHistory(`[${type}] ${name}: ${clean}`);
  }

  /**
   * Run the full consultation process
   * @returns {Promise<object>} - Full result with transcript and votes
   */
  async run() {
    // Phase 1: Initial Stance
    await this.collectInitialStances();

    // Phase 2: Debate Loop
    for (let loop = 1; loop <= DELIBERATION_CONFIG.maxLoops; loop++) {
      const continueDebate = await this.runDebateRound(loop);
      if (!continueDebate) break;
    }

    // Phase 3: Final Votes
    const finalVotes = await this.collectFinalVotes();

    // Phase 4: Aggregate Result
    return this.buildFinalResult(finalVotes);
  }

  async collectInitialStances() {
    const magiNames = Object.keys(personalities);
    const instruction = `この議題についてあなたの初期見解を述べてください。他のMAGIはまだ発言していません。2〜3文で簡潔に回答してください。`;

    const results = await Promise.all(
      magiNames.map(name => this.getMagiDiscussionResponse(name, instruction))
    );

    results.forEach(({ text, tokens_used }, i) => {
      this.totalTokensUsed += tokens_used;
      this.recordUtterance(magiNames[i], text, 0, 'initial_stance');
    });
  }

  async runDebateRound(loopNumber) {
    const magiNames = Object.keys(personalities);

    // Ask each MAGI for their next move
    const moves = await Promise.all(
      magiNames.map(name => this.getMagiNextMove(name, loopNumber))
    );

    // Filter and prioritize moves
    const selectedMove = this.selectBestMove(moves);
    if (!selectedMove || selectedMove.action === 'VOTE') {
      return false; // End debate
    }

    // Execute the selected move
    await this.executeMove(selectedMove, loopNumber);

    return true;
  }

  async getMagiNextMove(name, loopNumber) {
    const otherMagis = Object.keys(personalities).filter(n => n !== name);

    const systemPrompt = `${name} MAGI. 次の議論でのあなたの行動を決定してください。`;
    const userPrompt = `議題: "${this.topic}"

これまでの議論:
${this.conversationHistory}

ループ: ${loopNumber}/${DELIBERATION_CONFIG.maxLoops}

利用可能な行動:
- REBUTTAL: 指定した相手へ反論する
- QUESTION: 指定した相手へ質問する
- STATEMENT: 全体への意見表明
- VOTE: 最終投票を要求（議論終了）

次の形式で回答: ACTION,TARGET
TARGET は ${otherMagis.join(', ')} または ALL

例: REBUTTAL,BALTHASAR-2`;

    try {
      const { text: response, tokens_used } = await callMagi(name, [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ], {
        temperature: DELIBERATION_CONFIG.decisionTemperature,
        maxTokens: 32,
      });

      this.totalTokensUsed += tokens_used;

      const parsed = response.replace(/\s/g, '').split(',');
      const action = parsed[0] || 'STATEMENT';
      const target = parsed[1] || 'ALL';

      // Force VOTE in later rounds
      if (loopNumber >= Math.floor(DELIBERATION_CONFIG.maxLoops * 0.8)) {
        return { name, action: 'VOTE', target: 'ALL' };
      }

      return {
        name,
        action: ['REBUTTAL', 'QUESTION', 'STATEMENT', 'VOTE'].includes(action) ? action : 'STATEMENT',
        target: [...otherMagis, 'ALL'].includes(target) ? target : 'ALL',
      };
    } catch (error) {
      console.error(`[MAGI] getMagiNextMove error for ${name}:`, error.message);
      return { name, action: 'STATEMENT', target: 'ALL' };
    }
  }

  selectBestMove(moves) {
    // Priority: REBUTTAL > QUESTION > STATEMENT > VOTE
    const rebuttals = moves.filter(m => m.action === 'REBUTTAL' && m.target !== 'ALL');
    if (rebuttals.length > 0) {
      return rebuttals[Math.floor(Math.random() * rebuttals.length)];
    }

    const questions = moves.filter(m => m.action === 'QUESTION' && m.target !== 'ALL');
    if (questions.length > 0) {
      return questions[Math.floor(Math.random() * questions.length)];
    }

    const statements = moves.filter(m => m.action === 'STATEMENT');
    if (statements.length > 0) {
      return statements[Math.floor(Math.random() * statements.length)];
    }

    // All want to VOTE
    return moves[0];
  }

  async executeMove(move, loopNumber) {
    const { name: speaker, action, target } = move;
    let instruction = '';

    if (target && target !== 'ALL' && target !== speaker) {
      const targetUtterance = this.lastUtterances[target] || '（直近発言なし）';
      if (action === 'REBUTTAL') {
        instruction = `${target}に反論してください。${target}の主張: "${shortenStatement(targetUtterance, 100)}" 日本語で2〜3文で回答。`;
      } else if (action === 'QUESTION') {
        instruction = `${target}に質問してください。${target}の主張: "${shortenStatement(targetUtterance, 100)}" 日本語で2〜3文で回答。`;
      } else {
        instruction = `${target}に意見を述べてください。日本語で2〜3文で回答。`;
      }
    } else {
      instruction = `全員に向けて意見を述べてください。日本語で2〜3文で回答。`;
    }

    const { text: response, tokens_used } = await this.getMagiDiscussionResponse(speaker, instruction);
    this.totalTokensUsed += tokens_used;
    this.recordUtterance(speaker, response, loopNumber, action.toLowerCase());
  }

  async getMagiDiscussionResponse(name, instruction) {
    const personality = personalities[name];
    const systemPrompt = `You are ${name}, MAGI system. Role: "${personality}".
Respond ONLY in Japanese plain text. Do not use markdown or special formatting.
Provide substantive analysis and pursue productive debate.`;

    const userPrompt = `議題: "${this.topic}"

これまでの議論:
${this.conversationHistory}

指示: ${instruction}

必ず自然な日本語で回答し、markdownやJSONは使用しないこと。`;

    return await callMagi(name, [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ]);
  }

  async collectFinalVotes() {
    const magiNames = Object.keys(personalities);
    const votes = [];

    for (const name of magiNames) {
      const result = await this.getMagiFinalVote(name);
      votes.push(result);
    }

    return votes;
  }

  async getMagiFinalVote(name) {
    const personality = personalities[name];
    const systemPrompt = `${personality}

あなたは今、最終判断を行います。
必ず「決定: 理由」の形式で回答してください。

決定は次のいずれか1つ: ${VALID_DECISIONS.join(', ')}
理由は2〜3文で簡潔に述べること。`;

    const userPrompt = `議題: "${this.topic}"

これまでの議論:
${this.conversationHistory}

上記を踏まえ、あなたの人格に基づいて最終判断してください。
必ず「決定: 理由」の形式で回答すること。`;

    const { text: rawResponse, tokens_used } = await callMagi(name, [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ], {
      temperature: DELIBERATION_CONFIG.decisionTemperature,
      maxTokens: DELIBERATION_CONFIG.maxDecisionTokens,
    });

    this.totalTokensUsed += tokens_used;

    let cleaned = cleanLLMResponse(rawResponse);
    if (!cleaned || cleaned.length < 3) {
      cleaned = '判断保留: 応答を生成できませんでした。';
    }

    const decision = decisionFromText(cleaned);
    const statement = ensureDecisionPrefix(decision, cleaned);

    this.recordUtterance(name, statement, -1, 'final_vote');

    return {
      name,
      decision,
      reason: shortenStatement(statement, 100),
      raw_statement: statement,
    };
  }

  buildFinalResult(finalVotes) {
    // Count decisions
    const decisionCounts = finalVotes.reduce((acc, vote) => {
      acc[vote.decision] = (acc[vote.decision] || 0) + 1;
      return acc;
    }, {});

    // Determine final decision
    let finalDecision = '判断保留';
    const maxCount = Math.max(...Object.values(decisionCounts));
    const candidates = Object.entries(decisionCounts)
      .filter(([, count]) => count === maxCount)
      .map(([decision]) => decision);

    if (candidates.length === 1) {
      finalDecision = candidates[0];
    } else if (candidates.includes('条件付き否決')) {
      finalDecision = '条件付き否決';
    } else if (candidates.includes('条件付き可決')) {
      finalDecision = '条件付き可決';
    } else if (candidates.includes('否決')) {
      finalDecision = '否決';
    } else if (candidates.includes('可決')) {
      finalDecision = '可決';
    }

    // Build vote breakdown
    const voteBreakdown = {};
    finalVotes.forEach(v => {
      voteBreakdown[v.name] = v.decision;
    });

    return {
      mode: 'consultation',
      final_decision: finalDecision,
      vote_breakdown: voteBreakdown,
      votes: finalVotes.map(v => ({
        name: v.name,
        decision: v.decision,
        reason: v.reason,
      })),
      transcript: this.transcript,
      tokens_used: this.totalTokensUsed,
    };
  }
}

/**
 * Run a full MAGI consultation with debate
 * @param {string} topic - The topic to discuss
 * @returns {Promise<object>} - Full result with transcript, votes, and final decision
 */
async function runConsultation(topic) {
  const consultation = new MagiConsultation(topic);
  return await consultation.run();
}

// ============================================================================
// Exports
// ============================================================================

module.exports = {
  querySingleMagi,
  broadcastToAllMagi,
  runConsultation,
  personalities,
  MAGI_ROLES,
  VALID_DECISIONS,
  MAGI_ENDPOINTS,
  LM_STUDIO_URL,
  AI_MODEL,
};
