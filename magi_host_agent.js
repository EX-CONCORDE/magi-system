/**
 * MAGI Host Agent
 * 
 * A client application that runs on MAGI host machines to:
 * 1. Report CPU/GPU/RAM usage to Brain API
 * 2. Send thinking status notifications when processing LLM requests
 * 
 * Usage:
 *   node magi_host_agent.js
 * 
 * Environment Variables:
 *   BRAIN_API_URL     - Brain API server URL (default: http://localhost:3000)
 *   MAGI_NAME         - This MAGI instance name (MELCHIOR-1, BALTHASAR-2, CASPER-3)
 *   BRAIN_API_KEY     - API key for authentication (optional)
 *   REPORT_INTERVAL   - Usage report interval in ms (default: 5000)
 *   LLM_SERVER_URL    - Local LLM server URL to monitor (default: http://localhost:1234)
 */

require('dotenv').config();
const si = require('systeminformation');

// ============================================================================
// Configuration
// ============================================================================

const config = {
    brainApiUrl: process.env.BRAIN_API_URL || 'http://localhost:3000',
    magiName: process.env.MAGI_NAME || 'MELCHIOR-1',
    apiKey: process.env.BRAIN_API_KEY || null,
    reportInterval: parseInt(process.env.REPORT_INTERVAL, 10) || 5000,
    llmServerUrl: process.env.LLM_SERVER_URL || 'http://localhost:1234',
};

// Track current thinking state
let isCurrentlyThinking = false;
let currentTopic = null;

// ============================================================================
// System Usage Monitoring
// ============================================================================

/**
 * Get current system resource usage
 * @returns {Promise<object>}
 */
async function getSystemUsage() {
    try {
        const [cpuLoad, mem, graphics] = await Promise.all([
            si.currentLoad(),
            si.mem(),
            si.graphics(),
        ]);

        // CPU usage percentage
        const cpuPercent = cpuLoad.currentLoad || 0;

        // Memory in GB
        const memUsedGB = (mem.used || 0) / (1024 * 1024 * 1024);
        const memTotalGB = (mem.total || 0) / (1024 * 1024 * 1024);

        // GPU info (take first GPU)
        let gpuLoad = null;
        let gpuMemoryUsedGB = null;
        let gpuMemoryTotalGB = null;

        if (graphics.controllers && graphics.controllers.length > 0) {
            const gpu = graphics.controllers[0];
            if (typeof gpu.utilizationGpu === 'number') {
                gpuLoad = gpu.utilizationGpu;
            }
            if (typeof gpu.memoryUsed === 'number') {
                gpuMemoryUsedGB = gpu.memoryUsed / 1024;
            }
            if (typeof gpu.vram === 'number') {
                gpuMemoryTotalGB = gpu.vram / 1024;
            }
        }

        return {
            magi_name: config.magiName,
            cpu_load: Math.round(cpuPercent * 100) / 100,
            memory_used_gb: Math.round(memUsedGB * 100) / 100,
            memory_total_gb: Math.round(memTotalGB * 100) / 100,
            memory_usage_percent: Math.round((memUsedGB / memTotalGB) * 10000) / 100,
            gpu_load: gpuLoad !== null ? Math.round(gpuLoad * 100) / 100 : null,
            gpu_memory_used_gb: gpuMemoryUsedGB !== null ? Math.round(gpuMemoryUsedGB * 100) / 100 : null,
            gpu_memory_total_gb: gpuMemoryTotalGB !== null ? Math.round(gpuMemoryTotalGB * 100) / 100 : null,
            timestamp: new Date().toISOString(),
        };
    } catch (error) {
        console.error('[MAGIAgent] Error getting system usage:', error.message);
        return null;
    }
}

// ============================================================================
// Brain API Communication
// ============================================================================

/**
 * Send request to Brain API
 * @param {string} endpoint - API endpoint
 * @param {string} method - HTTP method
 * @param {object} body - Request body
 * @returns {Promise<object|null>}
 */
async function sendToBrainApi(endpoint, method = 'POST', body = null) {
    const url = `${config.brainApiUrl}${endpoint}`;

    const headers = {
        'Content-Type': 'application/json',
    };

    if (config.apiKey) {
        headers['x-api-key'] = config.apiKey;
    }

    const options = { method, headers };
    if (body) {
        options.body = JSON.stringify(body);
    }

    try {
        const response = await fetch(url, options);
        if (!response.ok) {
            const errorText = await response.text();
            console.error(`[MAGIAgent] API error: ${response.status} - ${errorText}`);
            return null;
        }
        return await response.json();
    } catch (error) {
        console.error(`[MAGIAgent] Failed to reach Brain API:`, error.message);
        return null;
    }
}

/**
 * Report system usage to Brain API
 */
async function reportUsage() {
    const usage = await getSystemUsage();
    if (!usage) return;

    const result = await sendToBrainApi('/api/magi/usage/report', 'POST', usage);
    if (result) {
        console.log(`[MAGIAgent] Usage reported - CPU: ${usage.cpu_load}%, RAM: ${usage.memory_usage_percent}%, GPU: ${usage.gpu_load ?? 'N/A'}%`);
    }
}

/**
 * Update thinking status on Brain API
 * @param {boolean} thinking
 * @param {string|null} topic
 */
async function updateThinkingStatus(thinking, topic = null) {
    const body = {
        name: config.magiName,
        thinking: thinking,
    };
    if (topic) {
        body.topic = topic;
    }

    const result = await sendToBrainApi('/api/magi/status/update', 'POST', body);
    if (result) {
        console.log(`[MAGIAgent] Thinking status: ${thinking ? 'THINKING' : 'IDLE'}${topic ? ` (${topic.substring(0, 30)}...)` : ''}`);
    }
    return result;
}

// ============================================================================
// Thinking Status Detection (LLM Server Monitoring)
// ============================================================================

/**
 * Check if LLM server is currently processing
 * This polls the LLM server's /health or similar endpoint
 * and/or monitors GPU usage spikes to detect activity
 */
async function detectThinkingFromGPU() {
    const usage = await getSystemUsage();
    if (!usage || usage.gpu_load === null) {
        return null; // Can't detect
    }

    // Consider "thinking" if GPU load is above 30%
    const GPU_THINKING_THRESHOLD = 30;
    return usage.gpu_load > GPU_THINKING_THRESHOLD;
}

// ============================================================================
// Public API for Manual Integration
// ============================================================================

/**
 * Call this when LLM processing starts
 * @param {string} topic - The topic/prompt being processed
 */
async function notifyThinking(topic = null) {
    if (isCurrentlyThinking && currentTopic === topic) {
        return; // Already notified
    }
    isCurrentlyThinking = true;
    currentTopic = topic;
    await updateThinkingStatus(true, topic);
}

/**
 * Call this when LLM processing ends
 */
async function notifyIdle() {
    if (!isCurrentlyThinking) {
        return; // Already idle
    }
    isCurrentlyThinking = false;
    currentTopic = null;
    await updateThinkingStatus(false);
}

// ============================================================================
// Express Server for Local Integration
// ============================================================================

const express = require('express');
const app = express();
app.use(express.json());

const AGENT_PORT = parseInt(process.env.AGENT_PORT, 10) || 3001;

// Endpoint for LLM server to call when starting processing
app.post('/thinking', async (req, res) => {
    const { topic } = req.body;
    await notifyThinking(topic);
    res.json({ success: true, status: 'thinking' });
});

// Endpoint for LLM server to call when done processing
app.post('/idle', async (req, res) => {
    await notifyIdle();
    res.json({ success: true, status: 'idle' });
});

// Get current agent status
app.get('/status', async (req, res) => {
    const usage = await getSystemUsage();
    res.json({
        magi_name: config.magiName,
        thinking: isCurrentlyThinking,
        topic: currentTopic,
        usage: usage,
    });
});

// Health check
app.get('/health', (req, res) => {
    res.json({ status: 'ok', magi_name: config.magiName });
});

// ============================================================================
// Main Loop
// ============================================================================

let usageReportInterval = null;

async function startAgent() {
    console.log('='.repeat(60));
    console.log('  MAGI Host Agent');
    console.log('='.repeat(60));
    console.log(`  MAGI Name:      ${config.magiName}`);
    console.log(`  Brain API:      ${config.brainApiUrl}`);
    console.log(`  Report Interval: ${config.reportInterval}ms`);
    console.log(`  Agent Port:      ${AGENT_PORT}`);
    console.log('');
    console.log('  Local Endpoints:');
    console.log(`    POST /thinking  - Notify thinking started`);
    console.log(`    POST /idle      - Notify thinking ended`);
    console.log(`    GET  /status    - Get current status`);
    console.log(`    GET  /health    - Health check`);
    console.log('='.repeat(60));

    // Start Express server
    app.listen(AGENT_PORT, () => {
        console.log(`[MAGIAgent] Local server listening on port ${AGENT_PORT}`);
    });

    // Start periodic usage reporting
    usageReportInterval = setInterval(reportUsage, config.reportInterval);

    // Initial report
    await reportUsage();

    // Notify Brain API that we're online (idle)
    await updateThinkingStatus(false);

    console.log('[MAGIAgent] Agent started and reporting to Brain API');
}

// Graceful shutdown
process.on('SIGINT', async () => {
    console.log('\n[MAGIAgent] Shutting down...');
    if (usageReportInterval) {
        clearInterval(usageReportInterval);
    }
    await updateThinkingStatus(false);
    process.exit(0);
});

process.on('SIGTERM', async () => {
    console.log('\n[MAGIAgent] Terminating...');
    if (usageReportInterval) {
        clearInterval(usageReportInterval);
    }
    await updateThinkingStatus(false);
    process.exit(0);
});

// ============================================================================
// Exports (for use as module)
// ============================================================================

module.exports = {
    notifyThinking,
    notifyIdle,
    getSystemUsage,
    updateThinkingStatus,
    config,
};

// Start if run directly
if (require.main === module) {
    startAgent();
}
