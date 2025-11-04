require('dotenv').config();

const VALID_DECISIONS = [
  '可決',
  '否決',
  '判断保留',
  '条件付き可決',
  '条件付き否決',
];

const DEFAULT_AI_URL =
  process.env.AI_URL ||
  `http://${process.env.AI_HOST || 'localhost'}:${process.env.AI_PORT || '1234'}/v1/chat/completions`;

const MAGI_ENDPOINTS = {
  'MELCHIOR-1': process.env.MELCHIOR_URL || DEFAULT_AI_URL,
  'BALTHAZAR-2': process.env.BALTHASAR_URL || process.env.BALTHAZAR_URL || DEFAULT_AI_URL,
  'CASPER-3': process.env.CASPER_URL || DEFAULT_AI_URL,
};

const DELIBERATION_CONFIG = {
  timeout: (parseInt(process.env.DELIBERATION_TIMEOUT, 10) || 150) * 1000,
  maxLoops: parseInt(process.env.MAX_DISCUSSION_LOOPS, 10) || 6,
  minVoteCallers: parseInt(process.env.MIN_VOTE_CALLERS, 10) || 2,
  responseDelay: parseInt(process.env.RESPONSE_DELAY, 10) || 500,
  voteDelay: parseInt(process.env.VOTE_DELAY, 10) || 400,
};

const AI_RESPONSE_CONFIG = {
  decision: {
    temperature: parseFloat(process.env.DECISION_TEMPERATURE) || 0.5,
    maxTokens: parseInt(process.env.DECISION_MAX_TOKENS, 10) || 32,
  },
  discussion: {
    temperature: parseFloat(process.env.DISCUSSION_TEMPERATURE) || 0.7,
    maxTokens: parseInt(process.env.DISCUSSION_MAX_TOKENS, 10) || 320,
  },
  vote: {
    temperature: parseFloat(process.env.VOTE_TEMPERATURE) || 0.1,
    maxTokens: parseInt(process.env.VOTE_MAX_TOKENS, 10) || 8,
  },
};

const personalities = {
  'MELCHIOR-1':
    'As a scientist, evaluate the presented agenda based on data and logic, prioritizing efficiency and feasibility. Exclude emotional and ethical aspects. Ultimately reach a clear conclusion using one of: 可決, 否決, 判断保留, 条件付き可決, 条件付き否決.',
  'BALTHAZAR-2':
    'As a mother, prioritize the impact on humans, especially the vulnerable. Ethics, morality, and dignity of life override efficiency or logic. If there is any concern, lean toward caution. Ultimately reach a clear conclusion using one of: 可決, 否決, 判断保留, 条件付き可決, 条件付き否決.',
  'CASPER-3':
    "As a realist, evaluate the realistic compromises and societal harmony the agenda will bring. Consider people's emotions and atmosphere, aiming for an outcome that society can accept. Ultimately reach a clear conclusion using one of: 可決, 否決, 判断保留, 条件付き可決, 条件付き否決.",
};

function logDebug(message, payload) {
  if (process.env.MAGI_DEBUG !== '1') return;
  const suffix = payload ? ` ${JSON.stringify(payload)}` : '';
  console.log(`[MAGI] ${message}${suffix}`);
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

class MagiDeliberation {
  constructor({ agenda, historyText, latestInquiry }) {
    this.agenda = agenda;
    this.latestInquiry = latestInquiry;
    this.conversationHistory = historyText
      ? `${historyText.trim()}\n`
      : `AGENDA: "${agenda}"\n\n`;
    this.lastUtterances = {};
    this.transcript = [];
    this.decisionLog = [];
    this.startTime = Date.now();
  }

  log(message, meta) {
    logDebug(message, meta);
  }

  appendHistory(line) {
    this.conversationHistory += `${line}\n`;
  }

  recordUtterance(name, text, internal, type = 'discussion_turn', meta = {}) {
    if (!text) return;
    const clean = text.trim();
    const timestamp = new Date().toISOString();
    this.transcript.push({
      name,
      text: clean,
      internal: internal || clean,
      type,
      meta,
      timestamp,
    });
    this.lastUtterances[name] = clean;
    const metaLabel = Object.keys(meta || {}).length
      ? ` ${Object.entries(meta)
          .map(([key, value]) => `${key}=${value}`)
          .join(' ')}`
      : '';
    this.appendHistory(`[${type}] ${name}${metaLabel}: ${internal || clean}`);
  }

  async run() {
    this.log('Deliberation start', { agenda: this.agenda });
    if (this.latestInquiry) {
      this.appendHistory(`USER: ${this.latestInquiry}`);
    }

    await this.runGroupDiscussion(
      `Provide your current analysis of the agenda. End your message with one of the following exact decisions in Japanese: ${VALID_DECISIONS.join(
        ', '
      )}. Give a thorough perspective, reference other MAGI expectations, and clearly state your decision (例: "結論: 可決").`
    );

    await this.runForcedIndividualDialogue();

    let loops = 0;
    while (
      loops < DELIBERATION_CONFIG.maxLoops &&
      Date.now() - this.startTime < DELIBERATION_CONFIG.timeout
    ) {
      loops += 1;
      this.log('Discussion loop', { loop: loops });

      await this.getCurrentStances();

      const decisions = await this.getNextMoves(loops);
      const voteCallers = decisions.filter((d) => d?.action === 'VOTE');
      if (voteCallers.length >= DELIBERATION_CONFIG.minVoteCallers) {
        this.log('Moving to final vote due to vote callers', { voteCallers });
        break;
      }

      const speakerDecision = this.pickSpeaker(decisions);
      if (!speakerDecision) {
        this.log('No speaker decision, forcing final vote');
        break;
      }

      await this.executeSpeakerDecision(speakerDecision);
    }

    const finalVotes = await this.collectFinalVotes();
    this.decisionLog = finalVotes;
    return this.buildFinalSummary(finalVotes);
  }

  async runGroupDiscussion(instruction) {
    const responses = await Promise.all(
      Object.entries(personalities).map(([name, personality]) =>
        this.getMagiResponse(name, personality, instruction)
      )
    ).catch(() => []);
    (responses || []).forEach((res) => {
      if (res?.text) {
        this.recordUtterance(res.name, res.text, res.internal, 'discussion_initial', {
          phase: 'initial',
        });
      }
    });
  }

  async runForcedIndividualDialogue() {
    const names = Object.keys(personalities);
    for (const speaker of names) {
      const targets = names.filter((name) => name !== speaker);
      const target = targets[Math.floor(Math.random() * targets.length)];
      const action = Math.random() > 0.5 ? 'QUESTION' : 'REBUTTAL';
      const targetUtterance = this.lastUtterances[target] || '（直近発言なし）';
      const instruction =
        action === 'QUESTION'
          ? `Direct QUESTION to ${target}. Ask about their position: "${targetUtterance}". Challenge their reasoning, highlight gaps, and request clarification.`
          : `Direct REBUTTAL to ${target}. Counter their position: "${targetUtterance}". Present a detailed opposing view in Japanese.`;

      const response = await this.getMagiResponse(
        speaker,
        personalities[speaker],
        instruction
      );
      if (response?.text) {
        this.recordUtterance(response.name, response.text, response.internal, 'discussion_pair', {
          phase: 'forced',
          speaker,
          target,
          action,
        });
      }
    }
  }

  async getCurrentStances() {
    await Promise.all(
      Object.entries(personalities).map(([name, personality]) =>
        this.getMagiCurrentStance(name, personality)
      )
    );
  }

  async getNextMoves(currentLoop) {
    return Promise.all(
      Object.entries(personalities).map(([name, personality]) =>
        this.getMagiNextMove(name, personality, currentLoop)
      )
    ).catch(() => []);
  }

  pickSpeaker(decisions) {
    if (!decisions?.length) return null;
    const directDialogue = decisions.filter(
      (d) =>
        d &&
        ['REBUTTAL', 'QUESTION'].includes(d.action) &&
        d.target &&
        d.target !== 'ALL' &&
        d.target !== d.name
    );
    const individualStatements = decisions.filter(
      (d) =>
        d &&
        d.action === 'STATEMENT' &&
        d.target &&
        d.target !== 'ALL' &&
        d.target !== d.name
    );
    const generalStatements = decisions.filter(
      (d) => d && ['STATEMENT', 'QUESTION', 'REBUTTAL'].includes(d.action)
    );
    return (
      directDialogue[Math.floor(Math.random() * directDialogue.length)] ||
      individualStatements[Math.floor(Math.random() * individualStatements.length)] ||
      generalStatements[Math.floor(Math.random() * generalStatements.length)] ||
      null
    );
  }

  async executeSpeakerDecision(decision) {
    const { name: speaker, action, target } = decision;
    let instruction = '';
    if (target && target !== 'ALL' && target !== speaker) {
      const targetUtterance = this.lastUtterances[target] || '（直近発言なし）';
      if (action === 'REBUTTAL') {
        instruction = `Direct rebuttal to ${target}. Challenge their position: "${targetUtterance}". Respond entirely in Japanese.`;
      } else if (action === 'QUESTION') {
        instruction = `Direct question to ${target}. Question their reasoning: "${targetUtterance}". Respond entirely in Japanese.`;
      } else {
        instruction = `Direct statement to ${target}. Address their position: "${targetUtterance}". Respond entirely in Japanese.`;
      }
    } else {
      instruction = `General statement addressed to all MAGI members. Share your overall perspective on the agenda in Japanese.`;
    }

    const response = await this.getMagiResponse(
      speaker,
      personalities[speaker],
      instruction
    );
    if (response?.text) {
      this.recordUtterance(response.name, response.text, response.internal, 'discussion_followup', {
        phase: 'loop',
        speaker,
        action,
        target: target || 'ALL',
      });
    }
  }

  async collectFinalVotes() {
    const votes = [];
    for (const [name, personality] of Object.entries(personalities)) {
      const result = await this.getMagiFinalVote(name, personality);
      votes.push(result);
    }
    return votes;
  }

  buildFinalSummary(finalVotes) {
    const summary = [];
    const decisionCounts = finalVotes.reduce((acc, vote) => {
      acc[vote.decision] = (acc[vote.decision] || 0) + 1;
      return acc;
    }, {});

    let finalDecision = '判断保留';
    const maxCount = Math.max(...Object.values(decisionCounts || { 判断保留: 0 }));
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

    finalVotes.forEach((vote) => {
      const detail = vote.rawStatement || ensureDecisionPrefix(vote.decision, vote.statement);
      summary.push(`${vote.name}: ${detail}`);
    });

    const combinedSummary = summary.join('\n');
    return {
      transcript: this.transcript,
      finalVotes,
      finalDecision,
      combinedSummary,
      conversationHistory: this.conversationHistory,
    };
  }

  async getMagiResponse(name, personality, instruction) {
    const systemPrompt = `You are ${name}, MAGI system. Role: "${personality}".
Respond ONLY in Japanese plain text. Do not use markdown or special formatting.
Provide substantive analysis, reference other MAGI when relevant, and pursue productive debate.`;

    const latestUser = this.latestInquiry
      ? `最新の利用者からの指示: "${this.latestInquiry}"`
      : '';

    const userPrompt = `議題: "${this.agenda}"

これまでの議論ログ:
${this.conversationHistory}

${latestUser}

指示: ${instruction}

必ず自然な日本語で回答し、markdownやJSONは使用しないこと。
他のMAGIの主張を引用・反論しながら議論を前に進めてください。`;

    try {
      const response = await fetch(getMagiEndpoint(name), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: process.env.AI_MODEL || 'local-model',
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
          temperature: AI_RESPONSE_CONFIG.discussion.temperature,
          max_tokens: AI_RESPONSE_CONFIG.discussion.maxTokens,
          stop: ['```', '<|', '|>'],
        }),
      });
      if (!response.ok) throw new Error(`AI request failed: ${response.status}`);
      const data = await response.json();
      const text = (data.choices?.[0]?.message?.content || '').trim();
      return { name, text, internal: text };
    } catch (error) {
      this.log('getMagiResponse error', { name, error: error.message });
      return {
        name,
        text: `${name}として、この議題について更なる検討が必要だと考えます。`,
        internal: 'ERROR',
      };
    }
  }

  async getMagiCurrentStance(name, personality) {
    const systemPrompt = `You are ${name} MAGI system. Role: "${personality}".
You must clearly state your current stance using one of: ${VALID_DECISIONS.join(
      ', '
    )}. Provide a focused explanation (1〜3 sentences) that references the ongoing debate.`;
    const lastUtterance = this.lastUtterances[name] || '';
    const userPrompt = `議題: "${this.agenda}"

これまでの議論ログ:
${this.conversationHistory}

あなたの直近の発言: "${lastUtterance}"

必ず次のフォーマットで回答してください:
[決定]: [理由]

決定は次のいずれか: ${VALID_DECISIONS.join(', ')}

例: "可決: 技術的なリスクは許容範囲内であり..."
`;

    try {
      const response = await fetch(getMagiEndpoint(name), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: process.env.AI_MODEL || 'local-model',
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
          temperature: AI_RESPONSE_CONFIG.decision.temperature,
          max_tokens: AI_RESPONSE_CONFIG.decision.maxTokens,
        }),
      });
      if (!response.ok) throw new Error(`AI request failed: ${response.status}`);
      const data = await response.json();
      const text = data.choices?.[0]?.message?.content?.trim() || '';
      const stance = decisionFromText(text);
      this.recordUtterance(name, text, text, 'stance_update', { stance });
      return { name, stance };
    } catch (error) {
      this.log('getMagiCurrentStance error', { name, error: error.message });
      return { name, stance: '判断保留' };
    }
  }

  async getMagiNextMove(name, personality, currentLoop) {
    const otherMagis = Object.keys(personalities).filter((n) => n !== name);
    const recentOpponents = otherMagis.filter((other) => this.lastUtterances[other]);
    const systemPrompt = `${name} MAGI. Role: "${personality}". Determine your next move in the deliberation.`;
    const userPrompt = `議題: "${this.agenda}"

これまでの議論ログ:
${this.conversationHistory}

現在のループ: ${currentLoop}/${DELIBERATION_CONFIG.maxLoops}

使用可能な行動:
- REBUTTAL: 指定した相手へ反論する
- QUESTION: 指定した相手へ質問する
- STATEMENT: 指定した相手または全体へ意見表明
- VOTE: 最終投票を要求

優先事項:
1. 具体的な相手を指定することを優先
2. recentOpponents: ${recentOpponents.join(', ') || '該当なし'}
3. ループ後半ではVOTEを検討

フォーマット: ACTION,TARGET
TARGET は ${otherMagis.join(', ')} または ALL のいずれか。
`;

    try {
      const response = await fetch(getMagiEndpoint(name), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: process.env.AI_MODEL || 'local-model',
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
          temperature: AI_RESPONSE_CONFIG.decision.temperature,
          max_tokens: AI_RESPONSE_CONFIG.decision.maxTokens,
        }),
      });
      if (!response.ok) throw new Error(`AI request failed: ${response.status}`);
      const data = await response.json();
      const rawResponse = data.choices?.[0]?.message?.content?.trim() || '';
      const parsed = rawResponse.replace(/\s/g, '').split(',');
      const action = parsed[0] || 'STATEMENT';
      const target = parsed[1] || 'ALL';
      if (currentLoop >= Math.floor(DELIBERATION_CONFIG.maxLoops * 0.8)) {
        return { name, action: 'VOTE', target: 'ALL' };
      }
      return {
        name,
        action: ['REBUTTAL', 'QUESTION', 'STATEMENT', 'VOTE'].includes(action)
          ? action
          : 'STATEMENT',
        target: [...otherMagis, 'ALL'].includes(target) ? target : 'ALL',
      };
    } catch (error) {
      this.log('getMagiNextMove error', { name, error: error.message });
      return { name, action: 'STATEMENT', target: 'ALL' };
    }
  }

  async getMagiFinalVote(name, personality) {
    const systemPrompt = `You are ${name} MAGI system. Role: "${personality}".
This is your FINAL VOTE. Respond ONLY in the format "[決定]: [理由]".
決定は ${VALID_DECISIONS.join(' / ')} のいずれかを使用すること。
Reasoning must be a single concise sentence in Japanese (maximum 60 characters).`;
    const userPrompt = `議題: "${this.agenda}"

議論ログ:
${this.conversationHistory}

最終判断を明確に述べてください。
フォーマット例:
可決: 技術的な問題は解決済みで...
判断保留: 情報が不足しているため...
条件付き可決: 以下の条件が満たされる場合に限り賛成...

理由文は一文のみ、60文字以内に収めてください。
`;

    try {
      const response = await fetch(getMagiEndpoint(name), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: process.env.AI_MODEL || 'local-model',
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
          temperature: 0.4,
          max_tokens: 512,
        }),
      });
      if (!response.ok) throw new Error(`AI request failed: ${response.status}`);
      const data = await response.json();
      const fullResponse = (data.choices?.[0]?.message?.content || '').trim();
      const decision = decisionFromText(fullResponse);
      const statement = ensureDecisionPrefix(decision, fullResponse);
      const shortStatement = shortenStatement(statement, 80);
      this.recordUtterance(name, statement, statement, 'final_vote', { decision });
      return { name, decision, statement: shortStatement, rawStatement: statement };
    } catch (error) {
      this.log('getMagiFinalVote error', { name, error: error.message });
      const fallbackRaw = '判断保留: 通信エラーが発生したため結論を保留します。';
      const fallbackShort = shortenStatement(fallbackRaw, 80);
      this.recordUtterance(name, fallbackRaw, fallbackRaw, 'final_vote', {
        decision: '判断保留',
        error: error.message,
      });
      return {
        name,
        decision: '判断保留',
        statement: fallbackShort,
        rawStatement: fallbackRaw,
      };
    }
  }
}

async function runMagiDeliberation({ agenda, historyText = '', latestInquiry }) {
  const deliberation = new MagiDeliberation({ agenda, historyText, latestInquiry });
  const finalResult = await deliberation.run();
  return finalResult;
}

module.exports = {
  runMagiDeliberation,
  VALID_DECISIONS,
};
function getMagiEndpoint(name) {
  const url = MAGI_ENDPOINTS[name];
  if (!url) {
    throw new Error(`No endpoint configured for ${name}`);
  }
  return url;
}
