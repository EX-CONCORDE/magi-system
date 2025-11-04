require('dotenv').config();

const {
  Client,
  GatewayIntentBits,
  Partials,
  ChannelType,
} = require('discord.js');
const { randomUUID } = require('crypto');
const {
  initDatabase,
  upsertConversation,
  getConversationByThreadId,
  getConversation,
  recordMessage,
  getMessages,
  recordDecision,
  clearDecisions,
  recordFinalSummary,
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
console.log('AI endpoint:', process.env.AI_HOST || 'localhost', process.env.AI_PORT || '1234');
console.log('Target forum channel:', FORUM_CHANNEL_ID);
console.log('======================================');

initDatabase();

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
  ],
  partials: [Partials.Channel, Partials.Message, Partials.ThreadMember],
});

const processingThreads = new Map();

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

    const existing = getConversationByThreadId(thread.id);
    const uuid = existing?.uuid || randomUUID();
    const { uuid: finalUuid, isNew } = upsertConversation({
      uuid,
      threadId: thread.id,
      threadName: thread.name,
      initialQuestion,
    });

    if (isNew) {
      console.log(`New conversation registered ${finalUuid} for thread ${thread.id}`);
    }

    await thread.send(`このスレッドの管理UUID: ${finalUuid}`);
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

    const conversation = ensureConversation(thread, content);
    recordMessage({
      conversationUuid: conversation.uuid,
      author: message.author.tag,
      role: 'user',
      content,
    });

    enqueueThreadProcessing(thread, () =>
      processThreadMessage(thread, conversation, content)
    );
  } catch (error) {
    console.error('messageCreate handler error:', error);
  }
});

function ensureConversation(thread, potentialQuestion) {
  const existing = getConversationByThreadId(thread.id);
  const uuid = existing?.uuid || randomUUID();
  const { uuid: storedUuid } = upsertConversation({
    uuid,
    threadId: thread.id,
    threadName: thread.name,
    initialQuestion: potentialQuestion,
  });
  return getConversation(storedUuid);
}

function enqueueThreadProcessing(thread, task) {
  const current = processingThreads.get(thread.id) || Promise.resolve();
  const runPromise = current
    .catch(() => {})
    .then(() => task())
    .catch((error) => {
      console.error(`Processing error for thread ${thread.id}:`, error);
    });

  let finalPromise;
  finalPromise = runPromise.finally(() => {
    if (processingThreads.get(thread.id) === finalPromise) {
      processingThreads.delete(thread.id);
    }
  });

  processingThreads.set(thread.id, finalPromise);
}

async function processThreadMessage(thread, conversation, latestInquiry) {
  const messages = getMessages(conversation.uuid);
  const agenda =
    conversation.initial_question ||
    messages.find((msg) => msg.role === 'user')?.content ||
    thread.name ||
    '議題が設定されていません。';
  const historyText = buildHistoryText(messages, agenda);

  const result = await runMagiDeliberation({
    agenda,
    historyText,
    latestInquiry,
  });

  for (const entry of result.transcript) {
    recordMessage({
      conversationUuid: conversation.uuid,
      author: entry.name,
      role: 'magi',
      content: entry.text,
    });
  }

  clearDecisions(conversation.uuid);
  for (const vote of result.finalVotes) {
    recordDecision({
      conversationUuid: conversation.uuid,
      magiName: vote.name,
      decision: vote.decision,
      reasoning: vote.statement,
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

  const response = formatDiscordResponse(result.finalVotes, result.finalDecision);
  await thread.send(response);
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
    lines.push(`${prefix}: ${msg.content}`);
  });
  return `${lines.join('\n')}\n`;
}

function formatSummaryLine(finalVotes) {
  return finalVotes
    .map((vote) => `${vote.name}=${vote.decision}`)
    .join(' / ');
}

function formatDiscordResponse(finalVotes, finalDecision) {
  const lines = finalVotes.map((vote) => {
    const reason = extractReason(vote.statement);
    return `${vote.name}: ${vote.decision} - ${reason}`;
  });
  lines.push('');
  lines.push(`最終決定: ${finalDecision}`);
  lines.push(`総括: ${finalVotes
    .map((vote) => `${vote.name}は${vote.decision}`)
    .join(' / ')}`);
  return lines.join('\n');
}

function extractReason(statement) {
  if (!statement) return '理由の取得に失敗しました。';
  const parts = statement.split(/[:：]/);
  if (parts.length > 1) {
    return truncate(parts.slice(1).join(':').trim());
  }
  return truncate(statement);
}

function truncate(text, maxLength = 140) {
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
