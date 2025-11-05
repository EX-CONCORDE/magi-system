require('dotenv').config();

const {
  Client,
  GatewayIntentBits,
  Partials,
  ChannelType,
} = require('discord.js');
const { randomUUID } = require('crypto');
const fs = require('fs');
const path = require('path');
const {
  initDatabase,
  upsertConversation,
  getConversationByThreadId,
  getConversation,
  recordMessage,
  getMessages,
  getLastMessage,
  getLastUserMessage,
  recordDecision,
  clearDecisions,
  recordFinalSummary,
  findConversationByInitialQuestion,
} = require('./db');
const { runMagiDeliberation } = require('./magiEngine');

const DISCORD_TOKEN = process.env.DISCORD_TOKEN;
const FORUM_CHANNEL_ID = process.env.DISCORD_FORUM_CHANNEL_ID;

if (!DISCORD_TOKEN) {
  console.error('DISCORD_TOKEN is not set in the environment.');
  process.exit(1);
}

if (!FORUM_CHANNEL_ID) {
  console.error('DISCORD_FORUM_CHANNEL_ID is not set in the environment.');
  process.exit(1);
}

console.log('=== MAGI Discord Bot Configuration ===');
console.log('MELCHIOR_URL:', process.env.MELCHIOR_URL || '(default)');
console.log('BALTHASAR_URL:', process.env.BALTHASAR_URL || '(default)');
console.log('CASPER_URL:', process.env.CASPER_URL || '(default)');
if (process.env.BALTHAZAR_URL && !process.env.BALTHASAR_URL) {
  console.log('BALTHAZAR_URL (alt spelling):', process.env.BALTHAZAR_URL);
}
console.log('AI_URL (fallback):', process.env.AI_URL || '(not set)');
console.log('Default AI host/port:', process.env.AI_HOST || 'localhost', process.env.AI_PORT || '1234');
console.log('Target forum channel:', FORUM_CHANNEL_ID);
console.log('======================================');

initDatabase();

const TRANSCRIPTS_DIR = process.env.TRANSCRIPTS_DIR
  ? path.resolve(process.env.TRANSCRIPTS_DIR)
  : path.join(process.cwd(), 'transcripts');

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
  ],
  partials: [Partials.Channel, Partials.Message, Partials.ThreadMember],
});

const queueOrder = [];
const queueEntries = new Map(); // conversationUuid -> entry state
const ignoredConversations = new Map(); // conversationUuid -> { link, originalUuid, originalThreadId, lastNotifiedAt }
let queueProcessing = false;

const DUPLICATE_REMINDER_INTERVAL_MS = 30 * 1000;

client.once('ready', () => {
  console.log(`Logged in as ${client.user.tag}`);
});

client.on('threadCreate', async (thread) => {
  try {
    if (thread.parentId !== FORUM_CHANNEL_ID) return;
    if (thread.type !== ChannelType.PublicThread && thread.type !== ChannelType.PrivateThread) {
      return;
    }

    const starter = await thread.fetchStarterMessage().catch(() => null);
    const initialQuestion =
      starter?.content?.trim() ||
      thread.name ||
      '議題が設定されていません。';

    const { conversation } = await ensureConversation(thread, {
      potentialQuestion: initialQuestion,
      starterMessage: starter,
    });
    if (!conversation) return;

    const similar = findSimilarConversation(conversation.initial_question, conversation.thread_id);
    if (similar) {
      const link = buildThreadLink(thread.guildId, similar.thread_id);
      const notice = formatDuplicateNotice(conversation.uuid, link, similar.uuid);
      await thread.send(notice);
      if (client.user) {
        recordMessage({
          conversationUuid: conversation.uuid,
          author: client.user.tag,
          role: 'system',
          content: notice,
        });
      }
      ignoredConversations.set(conversation.uuid, {
        link,
        originalUuid: similar.uuid,
        originalThreadId: similar.thread_id,
        lastNotifiedAt: Date.now(),
      });
      return;
    }

    const queueInfo = enqueueConversation(thread.id, conversation.uuid, initialQuestion);
    const queueMessage = formatQueueAnnouncement(conversation.uuid, queueInfo.position, true);
    await thread.send(queueMessage);
    if (client.user) {
      recordMessage({
        conversationUuid: conversation.uuid,
        author: client.user.tag,
        role: 'system',
        content: queueMessage,
      });
    }
  } catch (error) {
    console.error('threadCreate handler error:', error);
  }
});

client.on('messageCreate', async (message) => {
  try {
    if (message.author.bot) return;
    if (!message.channel?.isThread?.()) return;
    const thread = message.channel;
    if (thread.parentId !== FORUM_CHANNEL_ID) return;

    const content = extractMessageContent(message);
    if (!content) return;

    const { conversation, historyImported } = await ensureConversation(thread, {
      potentialQuestion: content,
    });
    if (!conversation) return;

    if (!historyImported) {
      const isDuplicate = isDuplicateUserMessage(conversation.uuid, message.author.tag, content);
      if (!isDuplicate) {
        recordMessage({
          conversationUuid: conversation.uuid,
          author: message.author.tag,
          role: 'user',
          content,
        });
      }
    }

    const ignoredInfo = ignoredConversations.get(conversation.uuid);
    if (ignoredInfo) {
      const now = Date.now();
      if (!ignoredInfo.lastNotifiedAt || now - ignoredInfo.lastNotifiedAt > DUPLICATE_REMINDER_INTERVAL_MS) {
        const reminder = formatDuplicateReminder(conversation.uuid, ignoredInfo.link, ignoredInfo.originalUuid);
        await thread.send(reminder);
        if (client.user) {
          recordMessage({
            conversationUuid: conversation.uuid,
            author: client.user.tag,
            role: 'system',
            content: reminder,
          });
        }
        ignoredInfo.lastNotifiedAt = now;
      }
      return;
    }

    const queueInfo = enqueueConversation(thread.id, conversation.uuid, content);
    if (queueInfo.isNewEntry) {
      const queueMessage = formatQueueAnnouncement(conversation.uuid, queueInfo.position, false);
      await thread.send(queueMessage);
      if (client.user) {
        recordMessage({
          conversationUuid: conversation.uuid,
          author: client.user.tag,
          role: 'system',
          content: queueMessage,
        });
      }
    }
  } catch (error) {
    console.error('messageCreate handler error:', error);
  }
});

async function ensureConversation(thread, options = {}) {
  const { potentialQuestion, starterMessage } = options;
  const existing = getConversationByThreadId(thread.id);
  if (existing) {
    return { conversation: existing, historyImported: false };
  }

  const parsed = await extractUuidFromThread(thread);
  const detectedUuid = parsed?.uuid;

  const uuid = detectedUuid || randomUUID();
  const initialQuestion =
    parsed?.initialQuestion ||
    potentialQuestion ||
    thread.name ||
    '議題が設定されていません。';

  const { uuid: storedUuid, isNew } = upsertConversation({
    uuid,
    threadId: thread.id,
    threadName: thread.name,
    initialQuestion,
  });

  if (isNew) {
    console.log(`New conversation registered ${storedUuid} for thread ${thread.id}`);
  }

  const conversation = getConversation(storedUuid);
  if (!conversation) {
    return { conversation: null, historyImported: false };
  }

  let historyImported = false;
  if (isNew) {
    const historyRecords = parsed?.history;
    if (historyRecords?.length) {
      historyRecords.forEach((record) => {
        if (!record.content) return;
        recordMessage({
          conversationUuid: storedUuid,
          author: record.author || 'UNKNOWN',
          role: record.role || 'user',
          content: record.content,
        });
      });
      historyImported = true;
    } else if (starterMessage && potentialQuestion) {
      const authorTag = starterMessage.author?.bot
        ? starterMessage.author.tag || starterMessage.author.username
        : `${starterMessage.author.username}#${starterMessage.author.discriminator}`;
      recordMessage({
        conversationUuid: storedUuid,
        author: authorTag || 'UNKNOWN',
        role: starterMessage.author?.bot ? 'system' : 'user',
        content: potentialQuestion,
      });
      historyImported = true;
    } else if (potentialQuestion) {
      recordMessage({
        conversationUuid: storedUuid,
        author: 'UNKNOWN',
        role: 'user',
        content: potentialQuestion,
      });
      historyImported = true;
    }
  }

  return { conversation, historyImported };
}

function isDuplicateUserMessage(conversationUuid, authorTag, content) {
  const lastMessage = getLastMessage(conversationUuid);
  if (!lastMessage) return false;
  if (lastMessage.role !== 'user') return false;
  const normalizedContent = (content || '').trim();
  const normalizedLast = (lastMessage.content || '').trim();
  return lastMessage.author === authorTag && normalizedLast === normalizedContent;
}

function hasNewUserMessagesSince(entry) {
  const latest = getLastUserMessage(entry.conversationUuid);
  if (!latest?.id) return false;
  if (entry.lastProcessedUserMessageId && latest.id <= entry.lastProcessedUserMessageId) {
    return false;
  }
  entry.lastProcessedUserMessageId = latest.id;
  return true;
}

async function extractUuidFromThread(thread) {
  try {
    const fetched = await thread.messages.fetch({ limit: 100 });
    const messages = Array.from(fetched.values()).sort(
      (a, b) => a.createdTimestamp - b.createdTimestamp
    );

    let detectedUuid = null;
    let initialQuestion = null;
    const history = [];

    messages.forEach((message) => {
      const content = extractMessageContent(message);
      if (!initialQuestion && !message.author?.bot && content) {
        initialQuestion = content;
      }
      if (!detectedUuid && content) {
        const match = content.match(
          /[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-5][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}/
        );
        if (match) detectedUuid = match[0];
      }

      history.push({
        author: message.author?.bot
          ? message.author.tag || message.author.username
          : `${message.author.username}#${message.author.discriminator}`,
        role: determineRoleFromMessage(message),
        content,
      });
    });

    return { uuid: detectedUuid, initialQuestion, history };
  } catch (error) {
    console.error('extractUuidFromThread error:', error);
    return null;
  }
}

function determineRoleFromMessage(message) {
  if (message.author?.id === client.user?.id) return 'system';
  if (message.author?.bot) return 'system';
  return 'user';
}

function enqueueConversation(threadId, conversationUuid, latestInquiry) {
  if (ignoredConversations.has(conversationUuid)) {
    return {
      position: 0,
      isNewEntry: false,
      ignored: true,
      duplicateInfo: ignoredConversations.get(conversationUuid),
    };
  }

  let entry = queueEntries.get(conversationUuid);
  const now = Date.now();

  if (!entry) {
    entry = {
      conversationUuid,
      threadId,
      latestInquiry: latestInquiry || '',
      enqueuedAt: now,
      status: 'queued',
      pendingReprocess: false,
      lastProcessedUserMessageId: null,
    };
    queueEntries.set(conversationUuid, entry);
    queueOrder.push(entry);
    if (!queueProcessing) {
      processQueue().catch((error) => console.error('processQueue error:', error));
    }
    return { position: queueOrder.length, isNewEntry: true };
  }

  entry.threadId = threadId;
  if (latestInquiry) {
    entry.latestInquiry = latestInquiry;
  }

  if (entry.status === 'queued') {
    const position = queueOrder.indexOf(entry) + 1;
    return { position: Math.max(position, 1), isNewEntry: false };
  }

  if (entry.status === 'processing') {
    entry.pendingReprocess = true;
    return { position: 1, isNewEntry: false };
  }

  // entry.status === 'idle'
  entry.status = 'queued';
  entry.pendingReprocess = false;
  entry.enqueuedAt = now;
  queueOrder.push(entry);
  if (!queueProcessing) {
    processQueue().catch((error) => console.error('processQueue error:', error));
  }
  return { position: queueOrder.length, isNewEntry: true };
}

async function processQueue() {
  if (queueProcessing) return;
  queueProcessing = true;

  while (queueOrder.length > 0) {
    const entry = queueOrder.shift();
    if (!entry) {
      continue;
    }

    entry.status = 'processing';
    entry.pendingReprocess = false;

    try {
      await handleQueueEntry(entry);
    } catch (error) {
      console.error(`Queue entry processing failed for thread ${entry.threadId}:`, error);
    }

    entry.status = 'idle';

    if (entry.pendingReprocess && hasNewUserMessagesSince(entry)) {
      entry.pendingReprocess = false;
      entry.status = 'queued';
      entry.enqueuedAt = Date.now();
      queueOrder.push(entry);
      continue;
    }

    entry.pendingReprocess = false;
  }

  queueProcessing = false;
}

async function handleQueueEntry(entry) {
  const thread = await client.channels.fetch(entry.threadId).catch(() => null);
  if (!thread || !thread.isThread()) return;

  if (thread.archived) {
    await thread.setArchived(false).catch(() => {});
  }

  const conversation = getConversation(entry.conversationUuid);
  if (!conversation) return;

  const startNotice = '**処理を開始しました。最新の議題を解析しています。**';
  await thread.send(startNotice);
  if (client.user) {
    recordMessage({
      conversationUuid: conversation.uuid,
      author: client.user.tag,
      role: 'system',
      content: startNotice,
    });
  }

  const messages = getMessages(conversation.uuid);
  const agenda =
    conversation.initial_question ||
    messages.find((msg) => msg.role === 'user')?.content ||
    thread.name ||
    '議題が設定されていません。';
  const historyText = buildHistoryText(messages, agenda);

  const lastUserRecord = messages
    .filter((msg) => msg.role === 'user')
    .slice(-1)[0];
  if (lastUserRecord?.id) {
    entry.lastProcessedUserMessageId = lastUserRecord.id;
  }

  const latestInquiry =
    entry.latestInquiry ||
    messages
      .filter((msg) => msg.role === 'user')
      .map((msg) => msg.content)
      .slice(-1)[0];

  const result = await runMagiDeliberation({
    agenda,
    historyText,
    latestInquiry,
  });

  for (const transcriptEntry of result.transcript) {
    const serialized = serializeTranscriptEntry(transcriptEntry);
    recordMessage({
      conversationUuid: conversation.uuid,
      author: transcriptEntry.name,
      role: 'magi',
      content: serialized,
    });
  }

  clearDecisions(conversation.uuid);
  for (const vote of result.finalVotes) {
    recordDecision({
      conversationUuid: conversation.uuid,
      magiName: vote.name,
      decision: vote.decision,
      reasoning: vote.rawStatement || vote.statement,
    });
  }

  const summaryContent = `最終決定: ${result.finalDecision}\n${formatSummaryLine(
    result.finalVotes
  )}`;
  recordMessage({
    conversationUuid: conversation.uuid,
    author: 'SYSTEM',
    role: 'summary',
    content: summaryContent,
  });
  recordFinalSummary({
    conversationUuid: conversation.uuid,
    result: result.finalDecision,
    summary: result.combinedSummary,
  });

  let transcriptFilePath = null;
  try {
    transcriptFilePath = writeTranscriptFile({
      conversationUuid: conversation.uuid,
      agenda,
      result,
    });
  } catch (error) {
    console.error('Failed to write transcript file:', error);
  }

  const response = formatDiscordResponse(result.finalVotes, result.finalDecision);
  const messagePayload = transcriptFilePath
    ? {
        content: response,
        files: [
          {
            attachment: transcriptFilePath,
            name: path.basename(transcriptFilePath),
          },
        ],
      }
    : { content: response };

  await thread.send(messagePayload);
  if (client.user) {
    const storedContent = transcriptFilePath
      ? `${response}\n[TRANSCRIPT:${path.basename(transcriptFilePath)}]`
      : response;
    recordMessage({
      conversationUuid: conversation.uuid,
      author: client.user.tag,
      role: 'system',
      content: storedContent,
    });
    if (transcriptFilePath) {
      recordMessage({
        conversationUuid: conversation.uuid,
        author: client.user.tag,
        role: 'system',
        content: `TRANSCRIPT_FILE_PATH: ${transcriptFilePath}`,
      });
    }
  }
}

function buildHistoryText(messages, agenda) {
  if (!messages?.length) {
    return `AGENDA: "${agenda}"\n`;
  }
  const lines = [`AGENDA: "${agenda}"`];
  messages.forEach((msg) => {
    const prefix =
      msg.role === 'user'
        ? `USER(${msg.author})`
        : msg.role === 'magi'
        ? `MAGI(${msg.author})`
        : `SYSTEM(${msg.author})`;
    const normalizedContent = decodeStoredContent(msg.content);
    lines.push(`${prefix}: ${normalizedContent}`);
  });
  return `${lines.join('\n')}\n`;
}

function formatQueueAnnouncement(uuid, position, isInitial) {
  const header = isInitial ? '**受付完了**' : '**更新受付**';
  const place = Math.max(position, 1);
  return `${header}\n**管理UUID**: \`${uuid}\`\n**順番**: あなたは現在 **${place}番目** です。しばらくお待ちください。`;
}

function formatDuplicateNotice(uuid, link, referenceUuid) {
  const lines = [
    '**受付情報**',
    `**管理UUID**: \`${uuid}\``,
    'この議題は既に審議済みです。新規審議は行わず、過去の議論を参照してください。',
  ];
  if (link) {
    lines.push(`過去の議論: ${link}`);
  }
  if (referenceUuid) {
    lines.push(`参照UUID: \`${referenceUuid}\``);
  }
  return lines.join('\n');
}

function formatDuplicateReminder(uuid, link, referenceUuid) {
  const lines = [
    '**リマインド**',
    `**管理UUID**: \`${uuid}\``,
    'この議題は既に審議済みです。以下のスレッドをご確認ください。',
  ];
  if (link) {
    lines.push(`過去の議論: ${link}`);
  }
  if (referenceUuid) {
    lines.push(`参照UUID: \`${referenceUuid}\``);
  }
  return lines.join('\n');
}

function serializeTranscriptEntry(entry) {
  try {
    return JSON.stringify({
      type: entry.type || 'discussion_turn',
      speaker: entry.name,
      text: entry.text,
      internal: entry.internal || entry.text,
      meta: entry.meta || {},
      timestamp: entry.timestamp || new Date().toISOString(),
    });
  } catch (error) {
    console.error('serializeTranscriptEntry error:', error);
    return entry.text || '';
  }
}

function decodeStoredContent(content) {
  if (!content) return '';
  const trimmed = content.trim();
  if (trimmed.startsWith('{')) {
    try {
      const data = JSON.parse(trimmed);
      const label = data.type || 'log';
      const metaEntries = Object.entries(data.meta || {})
        .map(([key, value]) => `${key}=${value}`)
        .join(' ');
      const metaSuffix = metaEntries ? ` ${metaEntries}` : '';
      return `[${label}${metaSuffix}] ${data.text || ''}`.trim();
    } catch (error) {
      console.error('decodeStoredContent parse error:', error);
    }
  }
  return content;
}

function findSimilarConversation(initialQuestion, excludeThreadId) {
  return findConversationByInitialQuestion(initialQuestion, excludeThreadId);
}

function buildThreadLink(guildId, threadId) {
  if (!guildId || !threadId) return '';
  return `https://discord.com/channels/${guildId}/${threadId}`;
}

function ensureTranscriptDirectory() {
  try {
    fs.mkdirSync(TRANSCRIPTS_DIR, { recursive: true });
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
  }
}

function writeTranscriptFile({ conversationUuid, agenda, result }) {
  ensureTranscriptDirectory();
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const fileName = `${conversationUuid}-${timestamp}.txt`;
  const filePath = path.join(TRANSCRIPTS_DIR, fileName);
  const content = formatTranscriptDocument({ conversationUuid, agenda, result });
  fs.writeFileSync(filePath, content, 'utf8');
  return filePath;
}

function formatTranscriptDocument({ conversationUuid, agenda, result }) {
  const lines = [];
  lines.push('MAGI Deliberation Transcript');
  lines.push(`UUID: ${conversationUuid}`);
  lines.push(`GeneratedAt: ${new Date().toISOString()}`);
  lines.push(`Agenda: ${agenda}`);
  lines.push('');
  lines.push('=== Conversation Log ===');

  (result.transcript || []).forEach((entry) => {
    const time = entry.timestamp || '';
    const type = entry.type || 'discussion';
    const metaEntries = entry.meta
      ? Object.entries(entry.meta)
          .map(([key, value]) => `${key}=${value}`)
          .join(' ')
      : '';
    const metaLabel = metaEntries ? ` ${metaEntries}` : '';
    lines.push(`[${time}] ${entry.name} <${type}${metaLabel}>`);
    lines.push(entry.text || '');
    lines.push('');
  });

  lines.push('=== Final Votes ===');
  (result.finalVotes || []).forEach((vote) => {
    lines.push(`${vote.name}: ${vote.rawStatement || vote.statement || vote.decision}`);
  });
  lines.push('');
  lines.push(`Final Decision: ${result.finalDecision}`);
  lines.push('');
  lines.push('=== Combined Summary ===');
  lines.push(result.combinedSummary || '');
  lines.push('');
  lines.push('=== Conversation History Snapshot ===');
  lines.push(result.conversationHistory || '');
  lines.push('');

  return lines.join('\n');
}

function formatSummaryLine(finalVotes) {
  return finalVotes
    .map((vote) => `${vote.name}=${vote.decision}`)
    .join(' / ');
}

function formatDiscordResponse(finalVotes, finalDecision) {
  const formatted = finalVotes.map((vote) => {
    const marker = decisionMarker(vote.decision);
    const reason = extractReason(vote.statement);
    return {
      diffLine: `${marker} ${vote.name}: ${vote.decision} - ${reason}`,
      boldLine: `**${vote.name}**: ${vote.decision} - ${reason}`,
    };
  });

  const diffBlock = ['```diff', ...formatted.map((f) => f.diffLine), '```'].join('\n');
  const boldSection = formatted.map((f) => f.boldLine).join('\n');
  const summaryLine = finalVotes
    .map((vote) => `${vote.name}は${vote.decision}`)
    .join('、');

  return `${diffBlock}\n${boldSection}\n\n**最終決定**: \`${finalDecision}\`\n**総括**: ${summaryLine}`;
}

function decisionMarker(decision) {
  if (decision === '可決' || decision === '条件付き可決') return '+';
  if (decision === '否決' || decision === '条件付き否決') return '-';
  return '!';
}

function extractReason(statement) {
  if (!statement) return '理由の取得に失敗しました。';
  const parts = statement.split(/[:：]/);
  if (parts.length > 1) {
    return truncate(parts.slice(1).join(':').trim());
  }
  return truncate(statement);
}

function truncate(text, maxLength = 80) {
  if (!text) return '';
  const trimmed = text.trim();
  if (trimmed.length <= maxLength) return trimmed;
  return `${trimmed.slice(0, maxLength - 1)}…`;
}

function extractMessageContent(message) {
  const baseContent = message.cleanContent?.trim() || '';
  const attachmentText = message.attachments?.size
    ? `添付ファイル: ${[...message.attachments.values()]
        .map((att) => att.url || att.name)
        .join(', ')}`
    : '';
  const combined = [baseContent, attachmentText].filter(Boolean).join('\n');
  return combined.trim();
}

client.login(DISCORD_TOKEN).catch((error) => {
  console.error('Failed to login to Discord:', error);
  process.exit(1);
});
