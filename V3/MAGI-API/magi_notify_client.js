/**
 * MAGI Thinking Status Notifier Client
 * 
 * This module is designed to run on MAGI hosts (LLM servers) to notify
 * the Brain API of their processing status.
 * 
 * Usage:
 *   const notifier = require('./magi_notify_client');
 *   
 *   // Configure (optional - uses environment variables by default)
 *   notifier.configure({
 *     brainApiUrl: 'http://brain-api:3000',
 *     magiName: 'MELCHIOR-1',
 *     apiKey: 'your-api-key'  // optional
 *   });
 *   
 *   // When starting to process a request
 *   await notifier.notifyThinking('Processing topic...');
 *   
 *   // When finished processing
 *   await notifier.notifyIdle();
 * 
 * Environment Variables:
 *   BRAIN_API_URL - URL of the Brain API server (default: http://localhost:3000)
 *   MAGI_NAME     - Name of this MAGI instance (MELCHIOR-1, BALTHASAR-2, CASPER-3)
 *   BRAIN_API_KEY - API key for Brain API authentication (optional)
 */

// ============================================================================
// Configuration
// ============================================================================

const config = {
    brainApiUrl: process.env.BRAIN_API_URL || 'http://localhost:3000',
    magiName: process.env.MAGI_NAME || 'MELCHIOR-1',
    apiKey: process.env.BRAIN_API_KEY || null,
};

/**
 * Configure the notifier
 * @param {object} options - Configuration options
 * @param {string} options.brainApiUrl - URL of the Brain API server
 * @param {string} options.magiName - Name of this MAGI instance
 * @param {string} options.apiKey - API key for authentication (optional)
 */
function configure(options = {}) {
    if (options.brainApiUrl) config.brainApiUrl = options.brainApiUrl;
    if (options.magiName) config.magiName = options.magiName;
    if (options.apiKey !== undefined) config.apiKey = options.apiKey;
}

// ============================================================================
// Notification Functions
// ============================================================================

/**
 * Send a status update to the Brain API
 * @param {boolean} thinking - Whether this MAGI is currently thinking
 * @param {string|null} topic - The topic being processed (optional)
 * @returns {Promise<object|null>} - Response from Brain API or null on error
 */
async function sendStatusUpdate(thinking, topic = null) {
    const url = `${config.brainApiUrl}/api/magi/status/update`;

    const headers = {
        'Content-Type': 'application/json',
    };

    if (config.apiKey) {
        headers['x-api-key'] = config.apiKey;
    }

    const body = {
        name: config.magiName,
        thinking: thinking,
    };

    if (topic) {
        body.topic = topic;
    }

    try {
        const response = await fetch(url, {
            method: 'POST',
            headers,
            body: JSON.stringify(body),
        });

        if (!response.ok) {
            const errorText = await response.text();
            console.error(`[MAGINotify] Failed to update status: ${response.status} - ${errorText}`);
            return null;
        }

        const result = await response.json();
        console.log(`[MAGINotify] Status updated: ${config.magiName} thinking=${thinking}`);
        return result;
    } catch (error) {
        console.error(`[MAGINotify] Error sending status update:`, error.message);
        return null;
    }
}

/**
 * Notify Brain API that this MAGI is thinking
 * @param {string|null} topic - The topic being processed (optional)
 * @returns {Promise<object|null>} - Response from Brain API or null on error
 */
async function notifyThinking(topic = null) {
    return sendStatusUpdate(true, topic);
}

/**
 * Notify Brain API that this MAGI is idle (finished thinking)
 * @returns {Promise<object|null>} - Response from Brain API or null on error
 */
async function notifyIdle() {
    return sendStatusUpdate(false, null);
}

/**
 * Get current configuration
 * @returns {object} - Current configuration (copy)
 */
function getConfig() {
    return { ...config };
}

// ============================================================================
// Exports
// ============================================================================

module.exports = {
    configure,
    notifyThinking,
    notifyIdle,
    getConfig,
};
