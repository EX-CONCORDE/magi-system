const path = require('path');
const Database = require('better-sqlite3');

const DB_PATH = process.env.CONVERSATION_DB_PATH
  ? path.resolve(process.env.CONVERSATION_DB_PATH)
  : path.join(__dirname, 'conversation.db');

let dbInstance;

function getDb() {
  if (!dbInstance) {
    dbInstance = new Database(DB_PATH);
    dbInstance.pragma('journal_mode = WAL');
  }
  return dbInstance;
}

function initDatabase() {
  const db = getDb();
  db.exec(`
    CREATE TABLE IF NOT EXISTS conversations (
      uuid TEXT PRIMARY KEY,
      thread_id TEXT NOT NULL UNIQUE,
      thread_name TEXT,
      initial_question TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      conversation_uuid TEXT NOT NULL,
      author TEXT NOT NULL,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (conversation_uuid) REFERENCES conversations(uuid)
    );

    CREATE TABLE IF NOT EXISTS decisions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      conversation_uuid TEXT NOT NULL,
      magi_name TEXT NOT NULL,
      decision TEXT NOT NULL,
      reasoning TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (conversation_uuid) REFERENCES conversations(uuid)
    );

    CREATE TABLE IF NOT EXISTS final_summaries (
      conversation_uuid TEXT PRIMARY KEY,
      result TEXT NOT NULL,
      summary TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (conversation_uuid) REFERENCES conversations(uuid)
    );
  `);
}

function upsertConversation({ uuid, threadId, threadName, initialQuestion }) {
  const db = getDb();
  const existing = db
    .prepare('SELECT uuid, initial_question FROM conversations WHERE thread_id = ?')
    .get(threadId);

  if (existing) {
    if (initialQuestion && !existing.initial_question) {
      db.prepare(
        'UPDATE conversations SET initial_question = ? WHERE uuid = ?'
      ).run(initialQuestion, existing.uuid);
    }
    return { uuid: existing.uuid, isNew: false };
  }

  db.prepare(
    'INSERT INTO conversations (uuid, thread_id, thread_name, initial_question) VALUES (?, ?, ?, ?)'
  ).run(uuid, threadId, threadName || null, initialQuestion || null);
  return { uuid, isNew: true };
}

function getConversationByThreadId(threadId) {
  const db = getDb();
  return db
    .prepare('SELECT * FROM conversations WHERE thread_id = ?')
    .get(threadId);
}

function getConversation(uuid) {
  const db = getDb();
  return db.prepare('SELECT * FROM conversations WHERE uuid = ?').get(uuid);
}

function recordMessage({ conversationUuid, author, role, content }) {
  const db = getDb();
  db.prepare(
    'INSERT INTO messages (conversation_uuid, author, role, content) VALUES (?, ?, ?, ?)'
  ).run(conversationUuid, author, role, content);
}

function getMessages(conversationUuid) {
  const db = getDb();
  return db
    .prepare(
      'SELECT id, author, role, content, created_at FROM messages WHERE conversation_uuid = ? ORDER BY id ASC'
    )
    .all(conversationUuid);
}

function getLastMessage(conversationUuid) {
  const db = getDb();
  return db
    .prepare(
      'SELECT author, role, content, created_at FROM messages WHERE conversation_uuid = ? ORDER BY id DESC LIMIT 1'
    )
    .get(conversationUuid);
}

function getLastUserMessage(conversationUuid) {
  const db = getDb();
  return db
    .prepare(
      `SELECT id, author, role, content, created_at
       FROM messages
       WHERE conversation_uuid = ? AND role = 'user'
       ORDER BY id DESC
       LIMIT 1`
    )
    .get(conversationUuid);
}

function recordDecision({ conversationUuid, magiName, decision, reasoning }) {
  const db = getDb();
  db.prepare(
    `INSERT INTO decisions (conversation_uuid, magi_name, decision, reasoning)
     VALUES (?, ?, ?, ?)`
  ).run(conversationUuid, magiName, decision, reasoning);
}

function clearDecisions(conversationUuid) {
  const db = getDb();
  db.prepare('DELETE FROM decisions WHERE conversation_uuid = ?').run(
    conversationUuid
  );
}

function recordFinalSummary({ conversationUuid, result, summary }) {
  const db = getDb();
  db.prepare(
    `INSERT INTO final_summaries (conversation_uuid, result, summary)
     VALUES (?, ?, ?)
     ON CONFLICT(conversation_uuid) DO UPDATE SET
       result = excluded.result,
       summary = excluded.summary,
       created_at = CURRENT_TIMESTAMP`
  ).run(conversationUuid, result, summary);
}

function findConversationByInitialQuestion(initialQuestion, excludeThreadId) {
  if (!initialQuestion) return null;
  const normalized = initialQuestion.trim().toLowerCase();
  if (!normalized) return null;
  const db = getDb();
  if (excludeThreadId) {
    return db
      .prepare(
        `SELECT *
         FROM conversations
         WHERE thread_id != ?
           AND lower(trim(initial_question)) = ?
         ORDER BY created_at ASC
         LIMIT 1`
      )
      .get(excludeThreadId, normalized);
  }
  return db
    .prepare(
      `SELECT *
       FROM conversations
       WHERE lower(trim(initial_question)) = ?
       ORDER BY created_at ASC
       LIMIT 1`
    )
    .get(normalized);
}

module.exports = {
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
  getDb,
  findConversationByInitialQuestion,
};
