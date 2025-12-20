/**
 * History Database Module - SQLite-based history tracking for MAGI Brain API.
 * Tracks token usage, system metrics, and API call history.
 */

const Database = require('better-sqlite3');
const path = require('path');

// ============================================================================
// Database Initialization
// ============================================================================

const DB_PATH = process.env.HISTORY_DB_PATH || path.join(__dirname, 'history.db');
let db = null;

/**
 * Initialize the database and create tables if they don't exist.
 */
function initDatabase() {
    if (db) return db;

    db = new Database(DB_PATH);
    db.pragma('journal_mode = WAL');

    // Token statistics table (single row)
    db.exec(`
        CREATE TABLE IF NOT EXISTS token_stats (
            id INTEGER PRIMARY KEY CHECK (id = 1),
            total_tokens INTEGER DEFAULT 0,
            updated_at TEXT
        );
    `);

    // Initialize token_stats row if not exists
    const initStats = db.prepare(`
        INSERT OR IGNORE INTO token_stats (id, total_tokens, updated_at)
        VALUES (1, 0, datetime('now'))
    `);
    initStats.run();

    // Topic-specific token usage (circular buffer, max 3)
    db.exec(`
        CREATE TABLE IF NOT EXISTS topic_tokens (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            topic TEXT NOT NULL,
            tokens_used INTEGER NOT NULL,
            created_at TEXT NOT NULL
        );
    `);

    // System usage history (keep last 5 minutes)
    db.exec(`
        CREATE TABLE IF NOT EXISTS usage_history (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            cpu_load REAL,
            memory_used_gb REAL,
            memory_total_gb REAL,
            memory_usage_percent REAL,
            gpu_load REAL,
            gpu_memory_used_gb REAL,
            gpu_memory_total_gb REAL,
            recorded_at TEXT NOT NULL
        );
    `);

    // API call history (max 10 entries)
    db.exec(`
        CREATE TABLE IF NOT EXISTS api_history (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            endpoint TEXT NOT NULL,
            method TEXT NOT NULL,
            request_body TEXT,
            response_body TEXT,
            tokens_used INTEGER DEFAULT 0,
            created_at TEXT NOT NULL
        );
    `);

    console.log('[HistoryDB] Database initialized at:', DB_PATH);
    return db;
}

/**
 * Get the database instance (initializes if needed)
 */
function getDb() {
    if (!db) {
        initDatabase();
    }
    return db;
}

// ============================================================================
// Token Statistics
// ============================================================================

/**
 * Add tokens to the total count
 * @param {number} tokens - Number of tokens to add
 */
function addTokenUsage(tokens) {
    if (!tokens || tokens <= 0) return;

    const stmt = getDb().prepare(`
        UPDATE token_stats
        SET total_tokens = total_tokens + ?,
            updated_at = datetime('now')
        WHERE id = 1
    `);
    stmt.run(tokens);
}

/**
 * Get total token usage
 * @returns {object} - { total_tokens, updated_at }
 */
function getTotalTokens() {
    const stmt = getDb().prepare('SELECT total_tokens, updated_at FROM token_stats WHERE id = 1');
    return stmt.get() || { total_tokens: 0, updated_at: null };
}

// ============================================================================
// Topic-specific Token Tracking (Circular Buffer - 3 items)
// ============================================================================

const MAX_TOPIC_ENTRIES = 3;

/**
 * Record token usage for a specific topic
 * @param {string} topic - The topic text
 * @param {number} tokens - Tokens used for this topic
 */
function recordTopicTokens(topic, tokens) {
    if (!topic || !tokens) return;

    const db = getDb();

    // Insert new record
    const insertStmt = db.prepare(`
        INSERT INTO topic_tokens (topic, tokens_used, created_at)
        VALUES (?, ?, datetime('now'))
    `);
    insertStmt.run(topic.substring(0, 500), tokens); // Limit topic length

    // Delete old entries if exceeding max
    const deleteStmt = db.prepare(`
        DELETE FROM topic_tokens
        WHERE id NOT IN (
            SELECT id FROM topic_tokens
            ORDER BY created_at DESC
            LIMIT ?
        )
    `);
    deleteStmt.run(MAX_TOPIC_ENTRIES);
}

/**
 * Get recent topic token records
 * @returns {Array} - Array of { topic, tokens_used, created_at }
 */
function getRecentTopicTokens() {
    const stmt = getDb().prepare(`
        SELECT topic, tokens_used, created_at
        FROM topic_tokens
        ORDER BY created_at DESC
        LIMIT ?
    `);
    return stmt.all(MAX_TOPIC_ENTRIES);
}

// ============================================================================
// System Usage History (5 minutes retention)
// ============================================================================

const USAGE_RETENTION_MINUTES = 5;

/**
 * Record system usage data
 * @param {object} usageData - Usage data from resource_monitor
 */
function recordUsage(usageData) {
    if (!usageData) return;

    const db = getDb();

    // Insert new record
    const insertStmt = db.prepare(`
        INSERT INTO usage_history (
            cpu_load, memory_used_gb, memory_total_gb, memory_usage_percent,
            gpu_load, gpu_memory_used_gb, gpu_memory_total_gb, recorded_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))
    `);
    insertStmt.run(
        usageData.cpu_load,
        usageData.memory_used_gb,
        usageData.memory_total_gb,
        usageData.memory_usage_percent,
        usageData.gpu_load,
        usageData.gpu_memory_used_gb,
        usageData.gpu_memory_total_gb
    );

    // Delete entries older than 5 minutes
    const deleteStmt = db.prepare(`
        DELETE FROM usage_history
        WHERE recorded_at < datetime('now', '-' || ? || ' minutes')
    `);
    deleteStmt.run(USAGE_RETENTION_MINUTES);
}

/**
 * Get recent usage history (last 5 minutes)
 * @returns {Array} - Array of usage records
 */
function getRecentUsage() {
    const stmt = getDb().prepare(`
        SELECT cpu_load, memory_used_gb, memory_total_gb, memory_usage_percent,
               gpu_load, gpu_memory_used_gb, gpu_memory_total_gb, recorded_at
        FROM usage_history
        WHERE recorded_at >= datetime('now', '-' || ? || ' minutes')
        ORDER BY recorded_at DESC
    `);
    return stmt.all(USAGE_RETENTION_MINUTES);
}

// ============================================================================
// API Call History (Max 10 entries)
// ============================================================================

const MAX_API_HISTORY = 10;

/**
 * Record an API call
 * @param {string} endpoint - API endpoint path
 * @param {string} method - HTTP method
 * @param {object} request - Request body
 * @param {object} response - Response body
 * @param {number} tokens - Tokens used (if applicable)
 */
function recordApiCall(endpoint, method, request, response, tokens = 0) {
    const db = getDb();

    // Insert new record
    const insertStmt = db.prepare(`
        INSERT INTO api_history (endpoint, method, request_body, response_body, tokens_used, created_at)
        VALUES (?, ?, ?, ?, ?, datetime('now'))
    `);
    insertStmt.run(
        endpoint,
        method,
        JSON.stringify(request),
        JSON.stringify(response),
        tokens
    );

    // Delete old entries if exceeding max
    const deleteStmt = db.prepare(`
        DELETE FROM api_history
        WHERE id NOT IN (
            SELECT id FROM api_history
            ORDER BY created_at DESC
            LIMIT ?
        )
    `);
    deleteStmt.run(MAX_API_HISTORY);
}

/**
 * Get API call history
 * @returns {Array} - Array of API call records
 */
function getApiHistory() {
    const stmt = getDb().prepare(`
        SELECT endpoint, method, request_body, response_body, tokens_used, created_at
        FROM api_history
        ORDER BY created_at DESC
        LIMIT ?
    `);

    const rows = stmt.all(MAX_API_HISTORY);

    // Parse JSON fields
    return rows.map(row => ({
        endpoint: row.endpoint,
        method: row.method,
        request_body: safeJsonParse(row.request_body),
        response_body: safeJsonParse(row.response_body),
        tokens_used: row.tokens_used,
        created_at: row.created_at,
    }));
}

/**
 * Safely parse JSON string
 */
function safeJsonParse(str) {
    if (!str) return null;
    try {
        return JSON.parse(str);
    } catch {
        return str;
    }
}

// ============================================================================
// Combined History Retrieval
// ============================================================================

/**
 * Get all history data combined
 * @returns {object} - Complete history object
 */
function getAllHistory() {
    const tokenStats = getTotalTokens();

    return {
        total_tokens: tokenStats.total_tokens,
        tokens_updated_at: tokenStats.updated_at,
        recent_topics: getRecentTopicTokens(),
        recent_usage: getRecentUsage(),
        api_history: getApiHistory(),
    };
}

// ============================================================================
// Cleanup
// ============================================================================

/**
 * Close the database connection
 */
function closeDatabase() {
    if (db) {
        db.close();
        db = null;
        console.log('[HistoryDB] Database connection closed');
    }
}

// Handle process exit
process.on('exit', closeDatabase);
process.on('SIGINT', () => {
    closeDatabase();
    process.exit(0);
});

// ============================================================================
// Exports
// ============================================================================

module.exports = {
    initDatabase,
    getDb,
    addTokenUsage,
    getTotalTokens,
    recordTopicTokens,
    getRecentTopicTokens,
    recordUsage,
    getRecentUsage,
    recordApiCall,
    getApiHistory,
    getAllHistory,
    closeDatabase,
};
