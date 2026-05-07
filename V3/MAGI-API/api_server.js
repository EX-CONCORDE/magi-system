/**
 * MAGI Brain API Server
 * RESTful API for the MAGI System - provides endpoints for LLM consultations.
 */

require('dotenv').config();

const express = require('express');
const cors = require('cors');
const {
    querySingleMagi,
    broadcastToAllMagi,
    runConsultation,
    personalities,
    MAGI_ROLES,
    MAGI_ENDPOINTS,
    LM_STUDIO_URL,
    AI_MODEL,
} = require('./brain_core');
const { getSystemUsage, getMagiHostsUsage } = require('./resource_monitor');
const {
    initDatabase,
    addTokenUsage,
    recordTopicTokens,
    recordUsage,
    recordApiCall,
    getAllHistory,
} = require('./history_db');
const {
    setThinking,
    clearThinking,
    getStatus,
    isAnyThinking,
    getValidMagiNames,
} = require('./thinking_flags');
const path = require('path');

// ============================================================================
// Server Configuration
// ============================================================================

const app = express();
const PORT = parseInt(process.env.PORT, 10) || 3000;
const API_KEY = process.env.API_KEY || null;
const COCKPIT_DIR = path.join(__dirname, 'Cockpit');

// Middleware
app.use(cors());
app.use(express.json());

// V3 Cockpit is served by the Brain API itself.
app.use('/cockpit', express.static(COCKPIT_DIR));
app.use('/admin', express.static(COCKPIT_DIR));
app.use(express.static(COCKPIT_DIR));

app.get('/', (req, res) => {
    res.sendFile(path.join(COCKPIT_DIR, 'index.html'));
});

// Optional API Key authentication
function authMiddleware(req, res, next) {
    if (!API_KEY) {
        return next(); // No API key required
    }

    const providedKey = req.headers['x-api-key'] || req.query.api_key;
    if (providedKey !== API_KEY) {
        return res.status(401).json({ error: 'Unauthorized: Invalid API key' });
    }
    next();
}

// Apply auth to all /api routes
app.use('/api', authMiddleware);

// ============================================================================
// API Routes
// ============================================================================

/**
 * Health check endpoint
 */
app.get('/health', (req, res) => {
    res.json({
        status: 'ok',
        timestamp: new Date().toISOString(),
        version: '3.0.0',
        llm_backend: {
            type: 'lmstudio',
            url: LM_STUDIO_URL,
            model: AI_MODEL,
            shared_by: Object.keys(MAGI_ENDPOINTS),
        },
        cockpit: '/',
    });
});

/**
 * GET /api/magi/info
 * Get information about available MAGI models and their personalities
 */
app.get('/api/magi/info', (req, res) => {
    const info = Object.entries(personalities).map(([name, personality]) => ({
        name,
        role: MAGI_ROLES[name]?.role || '',
        endpoint: LM_STUDIO_URL,
        backend: 'shared-lmstudio',
        personality_summary: personality.split('\n').slice(0, 3).join(' ').substring(0, 100) + '...',
    }));

    res.json({
        version: '3.0.0',
        llm_backend: {
            type: 'lmstudio',
            url: LM_STUDIO_URL,
            model: AI_MODEL,
            mode: 'single shared backend',
        },
        available_models: info,
        endpoints: {
            single_query: 'POST /api/magi/:name',
            broadcast: 'POST /api/magi/broadcast',
            consultation: 'POST /api/magi/discuss',
            system_usage: 'GET /api/system/usage',
            thinking_status: 'GET /api/magi/status',
            thinking_update: 'POST /api/magi/status/update',
        },
    });
});

/**
 * POST /api/magi/melchior
 * Query MELCHIOR-1 directly
 */
app.post('/api/magi/melchior', async (req, res) => {
    try {
        const { topic } = req.body;
        if (!topic) {
            return res.status(400).json({ error: 'Missing required field: topic' });
        }

        const result = await querySingleMagi('MELCHIOR-1', topic);

        // Record to history
        const tokensUsed = result.tokens_used || 0;
        addTokenUsage(tokensUsed);
        recordTopicTokens(topic, tokensUsed);
        recordApiCall('/api/magi/melchior', 'POST', { topic }, result, tokensUsed);

        res.json(result);
    } catch (error) {
        console.error('[API] MELCHIOR error:', error.message);
        res.status(500).json({ error: error.message });
    }
});

/**
 * POST /api/magi/balthasar
 * Query BALTHASAR-2 directly
 */
app.post('/api/magi/balthasar', async (req, res) => {
    try {
        const { topic } = req.body;
        if (!topic) {
            return res.status(400).json({ error: 'Missing required field: topic' });
        }

        const result = await querySingleMagi('BALTHASAR-2', topic);

        // Record to history
        const tokensUsed = result.tokens_used || 0;
        addTokenUsage(tokensUsed);
        recordTopicTokens(topic, tokensUsed);
        recordApiCall('/api/magi/balthasar', 'POST', { topic }, result, tokensUsed);

        res.json(result);
    } catch (error) {
        console.error('[API] BALTHASAR error:', error.message);
        res.status(500).json({ error: error.message });
    }
});

/**
 * POST /api/magi/casper
 * Query CASPER-3 directly
 */
app.post('/api/magi/casper', async (req, res) => {
    try {
        const { topic } = req.body;
        if (!topic) {
            return res.status(400).json({ error: 'Missing required field: topic' });
        }

        const result = await querySingleMagi('CASPER-3', topic);

        // Record to history
        const tokensUsed = result.tokens_used || 0;
        addTokenUsage(tokensUsed);
        recordTopicTokens(topic, tokensUsed);
        recordApiCall('/api/magi/casper', 'POST', { topic }, result, tokensUsed);

        res.json(result);
    } catch (error) {
        console.error('[API] CASPER error:', error.message);
        res.status(500).json({ error: error.message });
    }
});

/**
 * POST /api/magi/broadcast
 * MAGI (相談無し) - Query all three MAGIs independently without consultation
 */
app.post('/api/magi/broadcast', async (req, res) => {
    try {
        const { topic } = req.body;
        if (!topic) {
            return res.status(400).json({ error: 'Missing required field: topic' });
        }

        console.log(`[API] Broadcasting topic to all MAGI: "${topic.substring(0, 50)}..."`);
        const result = await broadcastToAllMagi(topic);

        // Record to history
        const tokensUsed = result.tokens_used || 0;
        addTokenUsage(tokensUsed);
        recordTopicTokens(topic, tokensUsed);
        recordApiCall('/api/magi/broadcast', 'POST', { topic }, result, tokensUsed);

        res.json(result);
    } catch (error) {
        console.error('[API] Broadcast error:', error.message);
        res.status(500).json({ error: error.message });
    }
});

/**
 * POST /api/magi/discuss
 * MAGI (相談あり) - Run full consultation with debate between MAGIs
 */
app.post('/api/magi/discuss', async (req, res) => {
    try {
        const { topic } = req.body;
        if (!topic) {
            return res.status(400).json({ error: 'Missing required field: topic' });
        }

        console.log(`[API] Starting MAGI consultation on: "${topic.substring(0, 50)}..."`);
        const result = await runConsultation(topic);

        // Record to history (includes full transcript for discuss)
        const tokensUsed = result.tokens_used || 0;
        addTokenUsage(tokensUsed);
        recordTopicTokens(topic, tokensUsed);
        recordApiCall('/api/magi/discuss', 'POST', { topic }, result, tokensUsed);

        res.json(result);
    } catch (error) {
        console.error('[API] Consultation error:', error.message);
        res.status(500).json({ error: error.message });
    }
});

/**
 * GET /api/system/usage
 * SOURCE_usage - Get system resource usage (CPU/GPU/RAM)
 */
app.get('/api/system/usage', async (req, res) => {
    try {
        const usage = await getMagiHostsUsage();

        // Record to usage history
        if (usage.api_server) {
            recordUsage(usage.api_server);
        }

        res.json(usage);
    } catch (error) {
        console.error('[API] System usage error:', error.message);
        res.status(500).json({ error: error.message });
    }
});

/**
 * GET /api/system/local
 * Get local system usage only
 */
app.get('/api/system/local', async (req, res) => {
    try {
        const usage = await getSystemUsage();

        // Record to usage history
        recordUsage(usage);

        res.json(usage);
    } catch (error) {
        console.error('[API] Local usage error:', error.message);
        res.status(500).json({ error: error.message });
    }
});

/**
 * GET /api/history
 * Get history data (tokens, topics, usage, API calls)
 */
app.get('/api/history', (req, res) => {
    try {
        const history = getAllHistory();
        res.json(history);
    } catch (error) {
        console.error('[API] History error:', error.message);
        res.status(500).json({ error: error.message });
    }
});

/**
 * GET /api/magi/status
 * Get current thinking status of all MAGI
 * For external apps to poll and display MAGI status
 */
app.get('/api/magi/status', (req, res) => {
    try {
        const status = getStatus();
        res.json({
            any_thinking: isAnyThinking(),
            magi: status,
        });
    } catch (error) {
        console.error('[API] Status error:', error.message);
        res.status(500).json({ error: error.message });
    }
});

/**
 * POST /api/magi/status/update
 * Update thinking status for a MAGI
 * For MAGI hosts to notify Brain API of their processing state
 * 
 * Request body:
 *   name: string - MAGI name (MELCHIOR-1, BALTHASAR-2, CASPER-3)
 *   thinking: boolean - Whether the MAGI is currently thinking
 *   topic: string (optional) - The topic being processed
 */
app.post('/api/magi/status/update', (req, res) => {
    try {
        const { name, thinking, topic } = req.body;

        if (!name) {
            return res.status(400).json({ error: 'Missing required field: name' });
        }

        const validNames = getValidMagiNames();
        if (!validNames.includes(name)) {
            return res.status(400).json({
                error: `Invalid MAGI name: ${name}. Valid names: ${validNames.join(', ')}`
            });
        }

        if (thinking) {
            setThinking(name, topic || null);
        } else {
            clearThinking(name);
        }

        const updatedStatus = getStatus()[name];
        res.json({
            success: true,
            status: updatedStatus
        });
    } catch (error) {
        console.error('[API] Status update error:', error.message);
        res.status(500).json({ error: error.message });
    }
});

// Store for MAGI host usage reports (in-memory)
const magiUsageReports = {
    'MELCHIOR-1': null,
    'BALTHASAR-2': null,
    'CASPER-3': null,
};

/**
 * POST /api/magi/usage/report
 * Receive system usage report from MAGI host agent
 */
app.post('/api/magi/usage/report', (req, res) => {
    try {
        const { magi_name, cpu_load, memory_used_gb, memory_total_gb, memory_usage_percent,
            gpu_load, gpu_memory_used_gb, gpu_memory_total_gb, timestamp } = req.body;

        if (!magi_name) {
            return res.status(400).json({ error: 'Missing required field: magi_name' });
        }

        const validNames = getValidMagiNames();
        if (!validNames.includes(magi_name)) {
            return res.status(400).json({
                error: `Invalid MAGI name: ${magi_name}. Valid names: ${validNames.join(', ')}`
            });
        }

        magiUsageReports[magi_name] = {
            cpu_load,
            memory_used_gb,
            memory_total_gb,
            memory_usage_percent,
            gpu_load,
            gpu_memory_used_gb,
            gpu_memory_total_gb,
            reported_at: timestamp || new Date().toISOString(),
            received_at: new Date().toISOString(),
        };

        console.log(`[API] Usage report from ${magi_name}: CPU=${cpu_load}%, RAM=${memory_usage_percent}%, GPU=${gpu_load ?? 'N/A'}%`);

        res.json({ success: true, magi_name });
    } catch (error) {
        console.error('[API] Usage report error:', error.message);
        res.status(500).json({ error: error.message });
    }
});

/**
 * GET /api/magi/usage
 * Get all MAGI host usage reports
 */
app.get('/api/magi/usage', async (req, res) => {
    try {
        const usage = await getMagiHostsUsage();
        res.json({
            magi: usage.magi_hosts,
            lmstudio: usage.lmstudio,
            api_server: usage.api_server,
            reports: magiUsageReports,
            timestamp: usage.timestamp,
        });
    } catch (error) {
        console.error('[API] Usage get error:', error.message);
        res.status(500).json({ error: error.message });
    }
});

// ============================================================================
// Error Handling
// ============================================================================

// 404 handler
app.use((req, res) => {
    res.status(404).json({
        error: 'Not Found',
        message: `Endpoint ${req.method} ${req.path} does not exist`,
        available_endpoints: [
            'GET /health',
            'GET /api/magi/info',
            'POST /api/magi/melchior',
            'POST /api/magi/balthasar',
            'POST /api/magi/casper',
            'POST /api/magi/broadcast',
            'POST /api/magi/discuss',
            'GET /api/system/usage',
            'GET /api/system/local',
            'GET /api/history',
            'GET /api/magi/status',
            'POST /api/magi/status/update',
            'GET /api/magi/usage',
            'POST /api/magi/usage/report',
        ],
    });
});

// Global error handler
app.use((err, req, res, next) => {
    console.error('[API] Unhandled error:', err);
    res.status(500).json({
        error: 'Internal Server Error',
        message: err.message,
    });
});

// ============================================================================
// Server Startup
// ============================================================================

// Initialize database before starting server
initDatabase();

app.listen(PORT, () => {
    console.log('='.repeat(60));
    console.log('  MAGI Brain API Server V3');
    console.log('='.repeat(60));
    console.log(`  Cockpit:      http://localhost:${PORT}/`);
    console.log(`  API Base:     http://localhost:${PORT}/api`);
    console.log(`  LM Studio:    ${LM_STUDIO_URL}`);
    console.log(`  Model:        ${AI_MODEL}`);
    console.log('');
    console.log('  MAGI Roles (single LM Studio backend):');
    console.log('    MELCHIOR-1:  科学者');
    console.log('    BALTHASAR-2: 母');
    console.log('    CASPER-3:    女');
    console.log('');
    console.log('  API Endpoints:');
    console.log('    GET  /health               - Health check');
    console.log('    GET  /api/magi/info        - MAGI information');
    console.log('    POST /api/magi/melchior    - Query MELCHIOR');
    console.log('    POST /api/magi/balthasar   - Query BALTHASAR');
    console.log('    POST /api/magi/casper      - Query CASPER');
    console.log('    POST /api/magi/broadcast   - Query all (相談無し)');
    console.log('    POST /api/magi/discuss     - Consultation (相談あり)');
    console.log('    GET  /api/system/usage     - System resource usage');
    console.log('    GET  /api/system/local     - Local system usage');
    console.log('    GET  /api/history          - History data');
    console.log('    GET  /api/magi/status      - MAGI thinking status');
    console.log('    POST /api/magi/status/update - Update thinking status');
    console.log('    GET  /api/magi/usage       - MAGI host usage');
    console.log('    POST /api/magi/usage/report - Report host usage');
    console.log('='.repeat(60));
});

module.exports = app;
