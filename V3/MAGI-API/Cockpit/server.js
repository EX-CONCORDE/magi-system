/**
 * MAGI Admin Server
 * Serves static dashboard files and proxies API requests to Brain API
 */

const express = require('express');
const path = require('path');

const app = express();
const PORT = parseInt(process.env.PORT, 10) || 3001;

// Brain API URL - configure via environment variable
const BRAIN_API_URL = process.env.BRAIN_API_URL || 'http://localhost:3000';

console.log('='.repeat(60));
console.log('  MAGI Brain Cockpit Standalone Server');
console.log('='.repeat(60));
console.log(`  Cockpit:    http://localhost:${PORT}`);
console.log(`  Brain API:  ${BRAIN_API_URL} (proxied)`);
console.log('='.repeat(60));

// Disable caching for development/debugging
app.use((req, res, next) => {
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.set('Pragma', 'no-cache');
    res.set('Expires', '0');
    next();
});

// Serve static files
app.use(express.static(path.join(__dirname, '.'), {
    etag: false,
    lastModified: false
}));

// Proxy all /api/* requests to Brain API
app.use('/api', async (req, res) => {
    const targetUrl = `${BRAIN_API_URL}${req.originalUrl}`;

    try {
        const options = {
            method: req.method,
            headers: {
                'Content-Type': 'application/json',
            },
        };

        // Forward body for POST requests
        if (req.method !== 'GET' && req.method !== 'HEAD') {
            let body = '';
            for await (const chunk of req) {
                body += chunk;
            }
            if (body) {
                options.body = body;
            }
        }

        const response = await fetch(targetUrl, options);
        const data = await response.text();

        // Forward status and headers
        res.status(response.status);
        res.set('Content-Type', response.headers.get('Content-Type') || 'application/json');
        res.send(data);
    } catch (error) {
        console.error('[Proxy] Error:', error.message);
        res.status(502).json({
            error: 'Bad Gateway',
            message: `Failed to reach Brain API: ${error.message}`,
            target: targetUrl
        });
    }
});

// Health check
app.get('/health', (req, res) => {
    res.json({ status: 'ok', brain_api: BRAIN_API_URL });
});

app.listen(PORT, () => {
    console.log(`[Server] Listening on http://localhost:${PORT}`);
    console.log(`[Server] API requests proxied to ${BRAIN_API_URL}`);
});
