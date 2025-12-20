/**
 * MAGI Thinking Flags Module
 * 
 * Manages the "thinking" status flags for each MAGI instance.
 * Stores state in-memory and accepts updates from MAGI hosts.
 */

// ============================================================================
// State Management
// ============================================================================

const thinkingFlags = {
    'MELCHIOR-1': { thinking: false, topic: null, started_at: null },
    'BALTHASAR-2': { thinking: false, topic: null, started_at: null },
    'CASPER-3': { thinking: false, topic: null, started_at: null },
};

// ============================================================================
// Public Functions
// ============================================================================

/**
 * Set a MAGI's status to "thinking"
 * @param {string} name - MAGI name (MELCHIOR-1, BALTHASAR-2, CASPER-3)
 * @param {string|null} topic - The topic being processed (optional)
 */
function setThinking(name, topic = null) {
    if (thinkingFlags[name]) {
        thinkingFlags[name] = {
            thinking: true,
            topic: topic ? topic.substring(0, 100) : null, // Limit topic length
            started_at: new Date().toISOString(),
        };
        console.log(`[ThinkingFlags] ${name} started thinking: "${topic?.substring(0, 50) || 'N/A'}"`);
    }
}

/**
 * Clear a MAGI's thinking status (set to idle)
 * @param {string} name - MAGI name (MELCHIOR-1, BALTHASAR-2, CASPER-3)
 */
function clearThinking(name) {
    if (thinkingFlags[name]) {
        const wasThinking = thinkingFlags[name].thinking;
        thinkingFlags[name] = {
            thinking: false,
            topic: null,
            started_at: null,
        };
        if (wasThinking) {
            console.log(`[ThinkingFlags] ${name} finished thinking`);
        }
    }
}

/**
 * Get the current status of all MAGIs
 * @returns {object} - Object containing status for each MAGI
 */
function getStatus() {
    // Return a deep copy to prevent external modification
    return JSON.parse(JSON.stringify(thinkingFlags));
}

/**
 * Check if any MAGI is currently thinking
 * @returns {boolean} - True if at least one MAGI is thinking
 */
function isAnyThinking() {
    return Object.values(thinkingFlags).some(flag => flag.thinking);
}

/**
 * Get the list of valid MAGI names
 * @returns {string[]} - Array of valid MAGI names
 */
function getValidMagiNames() {
    return Object.keys(thinkingFlags);
}

// ============================================================================
// Exports
// ============================================================================

module.exports = {
    setThinking,
    clearThinking,
    getStatus,
    isAnyThinking,
    getValidMagiNames,
};
