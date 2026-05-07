/**
 * MAGI Admin Dashboard - Application JavaScript
 * Connects to Brain API and visualizes all system data
 */

// ============================================================================
// Configuration
// ============================================================================

let config = {
    apiUrl: localStorage.getItem('magiApiUrl') || '',  // Empty = same origin (uses proxy)
    refreshInterval: parseInt(localStorage.getItem('magiRefreshInterval')) || 5000,
};

let refreshTimer = null;
let tokenHistory = [];
let usageHistory = [];
let expandedRows = new Set(); // Track which rows are expanded
let isPaused = false; // Pause auto-refresh when viewing details

// Chart instances
let tokenChart = null;
let usageHistoryChart = null;

// ============================================================================
// Initialization
// ============================================================================

document.addEventListener('DOMContentLoaded', () => {
    // Load saved settings (with null check)
    const refreshIntervalInput = document.getElementById('refreshInterval');
    if (refreshIntervalInput) {
        refreshIntervalInput.value = config.refreshInterval;
    }

    // Start clock
    updateClock();
    setInterval(updateClock, 1000);

    // Initialize charts
    initCharts();

    // Start data polling
    startPolling();

    console.log('[MAGI Admin] Dashboard initialized');
});

// ============================================================================
// Clock
// ============================================================================

function updateClock() {
    const now = new Date();
    const timeStr = now.toLocaleTimeString('ja-JP', { hour12: false });
    document.getElementById('clock').textContent = timeStr;
}

// ============================================================================
// Charts Initialization
// ============================================================================

function initCharts() {
    const chartOptions = {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
            legend: {
                labels: { color: '#ff8c00' }
            }
        },
        scales: {
            x: {
                grid: { color: 'rgba(255, 107, 0, 0.1)' },
                ticks: { color: '#996600' }
            },
            y: {
                grid: { color: 'rgba(255, 107, 0, 0.1)' },
                ticks: { color: '#996600' }
            }
        }
    };

    // Token Chart
    const tokenCtx = document.getElementById('tokenChart').getContext('2d');
    tokenChart = new Chart(tokenCtx, {
        type: 'line',
        data: {
            labels: [],
            datasets: [{
                label: 'Tokens Used',
                data: [],
                borderColor: '#ff6b00',
                backgroundColor: 'rgba(255, 107, 0, 0.1)',
                fill: true,
                tension: 0.4
            }]
        },
        options: chartOptions
    });

    // Usage History Chart
    const usageCtx = document.getElementById('usageHistoryChart').getContext('2d');
    usageHistoryChart = new Chart(usageCtx, {
        type: 'line',
        data: {
            labels: [],
            datasets: [
                {
                    label: 'CPU',
                    data: [],
                    borderColor: '#ff6b00',
                    backgroundColor: 'transparent',
                    tension: 0.4
                },
                {
                    label: 'Memory',
                    data: [],
                    borderColor: '#00ff66',
                    backgroundColor: 'transparent',
                    tension: 0.4
                },
                {
                    label: 'GPU',
                    data: [],
                    borderColor: '#ffcc00',
                    backgroundColor: 'transparent',
                    tension: 0.4
                }
            ]
        },
        options: {
            ...chartOptions,
            scales: {
                ...chartOptions.scales,
                y: {
                    ...chartOptions.scales.y,
                    min: 0,
                    max: 100
                }
            }
        }
    });
}

// ============================================================================
// Data Polling
// ============================================================================

function startPolling() {
    // Initial fetch
    fetchAllData();

    // Set up interval
    if (refreshTimer) clearInterval(refreshTimer);
    refreshTimer = setInterval(fetchAllData, config.refreshInterval);
}

async function fetchAllData() {
    try {
        await Promise.all([
            fetchMagiStatus(),
            fetchMagiUsage(),
            fetchHistory(),
            fetchSystemUsage()
        ]);

        updateSystemStatus('ONLINE', false);
        document.getElementById('lastUpdate').textContent =
            `Last Update: ${new Date().toLocaleTimeString('ja-JP')}`;
    } catch (error) {
        console.error('[MAGI Admin] Fetch error:', error);
        updateSystemStatus('OFFLINE', true);
    }
}

// ============================================================================
// API Fetch Functions
// ============================================================================

async function fetchMagiStatus() {
    try {
        const response = await fetch(`${config.apiUrl}/api/magi/status`);
        if (!response.ok) throw new Error('Status API failed');
        const data = await response.json();
        updateMagiStatusDisplay(data);
    } catch (error) {
        console.error('[MAGI Admin] Status fetch error:', error);
    }
}

async function fetchMagiUsage() {
    try {
        const response = await fetch(`${config.apiUrl}/api/magi/usage`);
        if (!response.ok) throw new Error('Usage API failed');
        const data = await response.json();
        updateMagiUsageDisplay(data);
    } catch (error) {
        console.error('[MAGI Admin] Usage fetch error:', error);
    }
}

async function fetchHistory() {
    try {
        const response = await fetch(`${config.apiUrl}/api/history`);
        if (!response.ok) throw new Error('History API failed');
        const data = await response.json();
        updateHistoryDisplay(data);
    } catch (error) {
        console.error('[MAGI Admin] History fetch error:', error);
    }
}

async function fetchSystemUsage() {
    try {
        const response = await fetch(`${config.apiUrl}/api/system/local`);
        if (!response.ok) throw new Error('System API failed');
        const data = await response.json();
        updateSystemUsageDisplay(data);
    } catch (error) {
        console.error('[MAGI Admin] System usage fetch error:', error);
    }
}

// ============================================================================
// Display Update Functions
// ============================================================================

function updateSystemStatus(status, isError) {
    const badge = document.getElementById('systemStatus');
    badge.textContent = status;
    badge.classList.toggle('error', isError);
}

function updateMagiStatusDisplay(data) {
    const magiMap = {
        'MELCHIOR-1': 'melchior',
        'BALTHASAR-2': 'balthasar',
        'CASPER-3': 'casper'
    };

    for (const [magiName, prefix] of Object.entries(magiMap)) {
        const status = data.magi[magiName];
        const panel = document.getElementById(`${prefix}Panel`);
        const thinkingDiv = document.getElementById(`${prefix}Thinking`);
        const topicDiv = document.getElementById(`${prefix}Topic`);

        if (status && status.thinking) {
            panel.classList.add('thinking');
            thinkingDiv.classList.add('active');
            thinkingDiv.querySelector('.status-icon').innerHTML = '<i class="bi bi-circle-fill"></i>';
            thinkingDiv.querySelector('.status-text').textContent = 'THINKING';
            topicDiv.textContent = status.topic || '-';
        } else {
            panel.classList.remove('thinking');
            thinkingDiv.classList.remove('active');
            thinkingDiv.querySelector('.status-icon').innerHTML = '<i class="bi bi-circle"></i>';
            thinkingDiv.querySelector('.status-text').textContent = 'IDLE';
            topicDiv.textContent = '-';
        }
    }
}

function updateMagiUsageDisplay(data) {
    const magiMap = {
        'MELCHIOR-1': 'melchior',
        'BALTHASAR-2': 'balthasar',
        'CASPER-3': 'casper'
    };

    for (const [magiName, prefix] of Object.entries(magiMap)) {
        const usage = data.magi[magiName];

        if (usage) {
            // CPU
            const cpuVal = usage.cpu_load || 0;
            document.getElementById(`${prefix}Cpu`).style.width = `${cpuVal}%`;
            document.getElementById(`${prefix}CpuVal`).textContent = `${cpuVal.toFixed(1)}%`;

            // GPU
            const gpuVal = usage.gpu_load || 0;
            document.getElementById(`${prefix}Gpu`).style.width = `${gpuVal}%`;
            document.getElementById(`${prefix}GpuVal`).textContent = usage.gpu_load !== null ? `${gpuVal.toFixed(1)}%` : 'N/A';

            // RAM
            const ramVal = usage.memory_usage_percent || 0;
            document.getElementById(`${prefix}Ram`).style.width = `${ramVal}%`;
            document.getElementById(`${prefix}RamVal`).textContent = `${ramVal.toFixed(1)}%`;
        } else {
            // No data
            document.getElementById(`${prefix}CpuVal`).textContent = '--';
            document.getElementById(`${prefix}GpuVal`).textContent = '--';
            document.getElementById(`${prefix}RamVal`).textContent = '--';
        }
    }
}

function updateHistoryDisplay(data) {
    // Total Tokens
    document.getElementById('totalTokens').textContent = formatNumber(data.total_tokens || 0);
    document.getElementById('tokenUpdatedAt').textContent = data.tokens_updated_at || '--';

    // Recent Topics
    const topicsContainer = document.getElementById('recentTopics');
    if (data.recent_topics && data.recent_topics.length > 0) {
        topicsContainer.innerHTML = data.recent_topics.map(t => `
            <div class="topic-item">
                <div>${escapeHtml(t.topic.substring(0, 50))}${t.topic.length > 50 ? '...' : ''}</div>
                <div class="tokens">${t.tokens_used} tokens</div>
            </div>
        `).join('');

        // Update token chart
        updateTokenChart(data.recent_topics);
    } else {
        topicsContainer.innerHTML = '<div class="topic-item">No recent topics</div>';
    }

    // API History Table with expandable details
    const tableBody = document.getElementById('apiHistoryTable');
    if (data.api_history && data.api_history.length > 0) {
        let html = '';
        data.api_history.forEach((item, index) => {
            const responseData = parseMaybeJson(item.response_body);
            const requestData = parseMaybeJson(item.request_body);

            // Extract topic preview
            const topic = requestData?.topic || responseData?.topic || '-';
            const topicPreview = topic === '-'
                ? '-'
                : topic.substring(0, 30) + (topic.length > 30 ? '...' : '');

            // Determine decision/result
            const decisionHtml = buildDecisionBadge(responseData?.final_decision || responseData?.decision);

            // Main row
            html += `
                <tr class="api-row" onclick="toggleDetailRow(${index})">
                    <td><i class="bi bi-chevron-right expand-icon"></i></td>
                    <td>${formatTimestamp(item.created_at)}</td>
                    <td>${escapeHtml(item.endpoint)}</td>
                    <td><span class="badge bg-primary">${item.method}</span></td>
                    <td>${escapeHtml(topicPreview)}</td>
                    <td>${item.tokens_used || 0}</td>
                    <td>${decisionHtml}</td>
                </tr>
            `;

            // Detail row (hidden by default)
            html += `
                <tr class="detail-row" id="detailRow${index}">
                    <td colspan="7" class="detail-cell">
                        ${buildResponseDetail(item, responseData)}
                    </td>
                </tr>
            `;
        });
        tableBody.innerHTML = html;
    } else {
        tableBody.innerHTML = '<tr><td colspan="7" class="text-center">No API calls recorded</td></tr>';
    }

    // Usage History Chart
    if (data.recent_usage && data.recent_usage.length > 0) {
        updateUsageHistoryChart(data.recent_usage);
    }
}

function buildResponseDetail(item, responseData) {
    let html = '<div class="response-detail">';

    // Request section
    html += `
        <div class="response-section">
            <div class="response-label"><i class="bi bi-arrow-right-circle"></i> REQUEST</div>
            <div class="response-content">${escapeHtml(formatJsonForDisplay(item.request_body) || 'No request body')}</div>
        </div>
    `;

    // Check if this is a discuss endpoint with MAGI responses
    if (responseData && (responseData.responses || responseData.transcript)) {
        // MAGI Responses with tabs
        html += `<div class="response-section">`;
        html += `<div class="response-label"><i class="bi bi-chat-dots"></i> MAGI RESPONSES</div>`;
        html += `<div class="magi-response-tabs" id="magiTabs${item.id || Math.random()}">`;

        const magiNames = ['MELCHIOR-1', 'BALTHASAR-2', 'CASPER-3'];
        magiNames.forEach((name, i) => {
            html += `<div class="magi-tab ${i === 0 ? 'active' : ''}" 
                     onclick="switchMagiTab(this, '${name}', 'magiContent${item.id || ''}')">${name.split('-')[0]}</div>`;
        });
        html += `</div>`;

        // Response contents
        magiNames.forEach((name, i) => {
            let content = '-';
            if (responseData.responses && responseData.responses[name]) {
                content = responseData.responses[name].response || responseData.responses[name].content || responseData.responses[name].reason || '-';
            } else if (Array.isArray(responseData.votes)) {
                const vote = responseData.votes.find(v => v.name === name);
                content = vote?.reason || vote?.decision || '-';
            } else if (Array.isArray(responseData.results)) {
                const result = responseData.results.find(v => v.name === name);
                content = result?.reason || result?.decision || '-';
            }
            html += `
                <div class="magi-response-content ${i === 0 ? 'active' : ''}" 
                     id="magiContent${item.id || ''}${name}" data-magi="${name}">
                    <div class="response-content">${escapeHtml(content)}</div>
                </div>
            `;
        });
        html += `</div>`;

        // Debate transcript if exists
        if (responseData.transcript && responseData.transcript.length > 0) {
            html += `
                <div class="response-section">
                    <div class="response-label"><i class="bi bi-journal-text"></i> DEBATE TRANSCRIPT</div>
                    <div class="response-content">`;
            responseData.transcript.forEach(entry => {
                html += `<div><strong>${escapeHtml(entry.name || entry.speaker || 'Unknown')}:</strong> ${escapeHtml(entry.content || entry.message || entry.text || '')}</div>`;
            });
            html += `</div></div>`;
        }

        // Final Decision (API returns final_decision)
        const decision = responseData.final_decision || responseData.decision;
        if (decision) {
            html += `
                <div class="response-section">
                    <div class="response-label"><i class="bi bi-check-circle"></i> FINAL DECISION</div>
                    <div class="response-content" style="color: var(--nerv-green); font-weight: bold;">${escapeHtml(decision)}</div>
                </div>
            `;
        }
    } else {
        // Simple response
        html += `
            <div class="response-section">
                <div class="response-label"><i class="bi bi-arrow-left-circle"></i> RESPONSE</div>
                <div class="response-content">${escapeHtml(formatJsonForDisplay(responseData) || 'No response')}</div>
            </div>
        `;
    }

    html += '</div>';
    return html;
}

function toggleDetailRow(index) {
    const row = document.querySelector(`#detailRow${index}`);
    const mainRow = row.previousElementSibling;

    const isExpanding = !row.classList.contains('show');

    row.classList.toggle('show');
    mainRow.classList.toggle('expanded');

    // Track expanded rows and pause/resume auto-refresh
    if (isExpanding) {
        expandedRows.add(index);
        pauseRefresh();
    } else {
        expandedRows.delete(index);
        if (expandedRows.size === 0) {
            resumeRefresh();
        }
    }
}

function pauseRefresh() {
    if (!isPaused) {
        isPaused = true;
        if (refreshTimer) {
            clearInterval(refreshTimer);
            refreshTimer = null;
        }
        // Show pause indicator
        document.getElementById('systemStatus').textContent = 'PAUSED';
        document.getElementById('systemStatus').classList.add('paused');
        console.log('[MAGI Admin] Auto-refresh paused');
    }
}

function resumeRefresh() {
    if (isPaused) {
        isPaused = false;
        // Resume polling
        startPolling();
        console.log('[MAGI Admin] Auto-refresh resumed');
    }
}

function switchMagiTab(tabElement, magiName, containerId) {
    // Deactivate all tabs and contents in this group
    const tabsContainer = tabElement.parentElement;
    tabsContainer.querySelectorAll('.magi-tab').forEach(t => t.classList.remove('active'));
    tabElement.classList.add('active');

    // Get sibling content divs
    const contentContainer = tabsContainer.parentElement;
    contentContainer.querySelectorAll('.magi-response-content').forEach(c => {
        if (c.dataset.magi === magiName) {
            c.classList.add('active');
        } else {
            c.classList.remove('active');
        }
    });
}

function updateSystemUsageDisplay(data) {
    // API Server gauges
    const cpuVal = data.cpu_load || 0;
    const memVal = data.memory_usage_percent || 0;
    const gpuVal = data.gpu_load;

    document.getElementById('apiCpuValue').textContent = `${cpuVal.toFixed(1)}%`;
    document.getElementById('apiMemValue').textContent = `${memVal.toFixed(1)}%`;
    document.getElementById('apiGpuValue').textContent = gpuVal !== null ? `${gpuVal.toFixed(1)}%` : 'N/A';

    // Draw gauges
    drawGauge('apiCpuGauge', cpuVal);
    drawGauge('apiMemGauge', memVal);
    drawGauge('apiGpuGauge', gpuVal || 0);
}

// ============================================================================
// Chart Updates
// ============================================================================

function updateTokenChart(topics) {
    const labels = topics.map((t, i) => `Topic ${topics.length - i}`).reverse();
    const values = topics.map(t => t.tokens_used).reverse();

    tokenChart.data.labels = labels;
    tokenChart.data.datasets[0].data = values;
    tokenChart.update('none');
}

function updateUsageHistoryChart(usage) {
    const labels = usage.map(u => formatTimestamp(u.recorded_at, true)).reverse();
    const cpuData = usage.map(u => u.cpu_load || 0).reverse();
    const memData = usage.map(u => u.memory_usage_percent || 0).reverse();
    const gpuData = usage.map(u => u.gpu_load || 0).reverse();

    usageHistoryChart.data.labels = labels;
    usageHistoryChart.data.datasets[0].data = cpuData;
    usageHistoryChart.data.datasets[1].data = memData;
    usageHistoryChart.data.datasets[2].data = gpuData;
    usageHistoryChart.update('none');
}

// ============================================================================
// Gauge Drawing
// ============================================================================

function drawGauge(canvasId, value) {
    const canvas = document.getElementById(canvasId);
    const ctx = canvas.getContext('2d');
    const centerX = canvas.width / 2;
    const centerY = canvas.height / 2;
    const radius = 40;

    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // Background arc
    ctx.beginPath();
    ctx.arc(centerX, centerY, radius, 0.75 * Math.PI, 2.25 * Math.PI);
    ctx.strokeStyle = 'rgba(255, 107, 0, 0.2)';
    ctx.lineWidth = 8;
    ctx.stroke();

    // Value arc
    const endAngle = 0.75 * Math.PI + (value / 100) * 1.5 * Math.PI;
    ctx.beginPath();
    ctx.arc(centerX, centerY, radius, 0.75 * Math.PI, endAngle);

    // Color based on value
    if (value > 80) {
        ctx.strokeStyle = '#ff3333';
    } else if (value > 60) {
        ctx.strokeStyle = '#ffcc00';
    } else {
        ctx.strokeStyle = '#ff6b00';
    }
    ctx.lineWidth = 8;
    ctx.lineCap = 'round';
    ctx.stroke();
}

// ============================================================================
// Utility Functions
// ============================================================================

function parseMaybeJson(value) {
    if (!value) return null;
    if (typeof value === 'object') return value;
    try {
        return JSON.parse(value);
    } catch {
        return value;
    }
}

function formatJsonForDisplay(value) {
    if (!value) return '';
    if (typeof value === 'string') return value;
    return JSON.stringify(value, null, 2);
}

function buildDecisionBadge(decisionValue) {
    if (!decisionValue) {
        return '<span class="badge bg-success">OK</span>';
    }

    const decision = String(decisionValue);
    if (decision.includes('可決') && !decision.includes('否決')) {
        return '<span class="decision-badge decision-approve">' + escapeHtml(decision) + '</span>';
    }
    if (decision.includes('否決')) {
        return '<span class="decision-badge decision-deny">' + escapeHtml(decision) + '</span>';
    }
    return '<span class="decision-badge decision-pending">' + escapeHtml(decision) + '</span>';
}

function formatNumber(num) {
    return num.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

function formatTimestamp(ts, short = false) {
    if (!ts) return '--';
    const date = new Date(ts);
    if (short) {
        return date.toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' });
    }
    return date.toLocaleString('ja-JP');
}

function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

// ============================================================================
// Settings
// ============================================================================

function saveSettings() {
    config.refreshInterval = parseInt(document.getElementById('refreshInterval').value) || 5000;
    localStorage.setItem('magiRefreshInterval', config.refreshInterval.toString());

    // Restart polling with new settings
    startPolling();

    // Close modal
    const modal = bootstrap.Modal.getInstance(document.getElementById('settingsModal'));
    modal.hide();

    console.log('[MAGI Admin] Settings saved:', config);
}

// ============================================================================
// Main Tab Switching
// ============================================================================

function switchMainTab(tabName) {
    // Update tab buttons
    document.querySelectorAll('.main-tab').forEach(tab => {
        tab.classList.remove('active');
    });
    document.querySelector(`.main-tab[onclick*="${tabName}"]`).classList.add('active');

    // Update content panels
    document.getElementById('statusTabContent').style.display = tabName === 'status' ? 'block' : 'none';
    document.getElementById('testerTabContent').style.display = tabName === 'tester' ? 'block' : 'none';
}

// ============================================================================
// API Tester
// ============================================================================

let testerState = {
    mode: 'individual',
    targetMagi: 'MELCHIOR-1',
    topic: ''
};

function selectTestMode(mode) {
    testerState.mode = mode;

    // Update mode buttons
    document.querySelectorAll('.mode-option').forEach(opt => {
        opt.classList.toggle('active', opt.dataset.mode === mode);
    });

    // Show/hide MAGI selector for individual mode
    document.getElementById('individualOptions').style.display = mode === 'individual' ? 'block' : 'none';
}

function selectTargetMagi(magiName) {
    testerState.targetMagi = magiName;

    // Update MAGI buttons
    document.querySelectorAll('.magi-select-btn').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.magi === magiName);
    });
}

async function sendTestRequest() {
    const topic = document.getElementById('testTopic').value.trim();
    if (!topic) {
        alert('Please enter a topic or prompt');
        return;
    }

    testerState.topic = topic;

    const btn = document.getElementById('sendTestBtn');
    const responseArea = document.getElementById('testerResponse');

    // Show loading state
    btn.disabled = true;
    btn.classList.add('loading');
    btn.innerHTML = '<i class="bi bi-hourglass-split"></i> PROCESSING...';
    responseArea.innerHTML = '<span class="text-muted">Sending request...</span>';

    try {
        let endpoint, body;

        switch (testerState.mode) {
            case 'individual':
                endpoint = `/api/magi/${magiEndpointSlug(testerState.targetMagi)}`;
                body = { topic };
                break;
            case 'broadcast':
                endpoint = '/api/magi/broadcast';
                body = { topic };
                break;
            case 'discuss':
                endpoint = '/api/magi/discuss';
                body = { topic };
                break;
        }

        console.log(`[API Tester] ${testerState.mode}: ${endpoint}`);

        const response = await fetch(`${config.apiUrl}${endpoint}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body)
        });

        const data = await response.json();
        if (!response.ok) {
            throw new Error(data.error || `API Error: ${response.status}`);
        }

        // Format and display response
        responseArea.innerHTML = formatTesterResponse(data, testerState.mode);

    } catch (error) {
        console.error('[API Tester] Error:', error);
        responseArea.innerHTML = `<span style="color: var(--nerv-red);">Error: ${escapeHtml(error.message)}</span>`;
    } finally {
        btn.disabled = false;
        btn.classList.remove('loading');
        btn.innerHTML = '<i class="bi bi-send"></i> SEND REQUEST';
    }
}

function formatTesterResponse(data, mode) {
    let html = '';

    if (mode === 'individual') {
        html = `
            <div style="color: var(--nerv-orange); font-weight: bold; margin-bottom: 8px;">${escapeHtml(data.model || testerState.targetMagi)}</div>
            <div style="color: var(--nerv-green); margin-bottom: 8px;">${escapeHtml(data.decision || '判断保留')}</div>
            <div>${escapeHtml(data.reason || data.raw_response || JSON.stringify(data, null, 2))}</div>
        `;
    } else if (mode === 'broadcast') {
        html = '<div class="broadcast-responses">';
        const results = Array.isArray(data.results) ? data.results : [];
        results.forEach(result => {
            html += `
                <div style="margin-bottom: 15px;">
                    <div style="color: var(--nerv-orange); font-weight: bold; margin-bottom: 5px;">${escapeHtml(result.name)}</div>
                    <div style="color: var(--nerv-green); margin-bottom: 5px;">${escapeHtml(result.decision || '判断保留')}</div>
                    <div style="padding-left: 10px; border-left: 2px solid var(--nerv-orange);">
                        ${escapeHtml(result.reason || '-')}
                    </div>
                </div>
            `;
        });
        html += '</div>';
    } else if (mode === 'discuss') {
        // Discussion with transcript
        html = '<div class="discuss-response">';

        // Decision (API returns final_decision)
        const decision = data.final_decision || data.decision;
        if (decision) {
            html += `<div style="color: var(--nerv-green); font-size: 1.2rem; font-weight: bold; margin-bottom: 15px;">
                Decision: ${escapeHtml(decision)}
            </div>`;
        }

        // Transcript (API uses name and content, not speaker and message)
        if (data.transcript && data.transcript.length > 0) {
            html += '<div style="margin-bottom: 15px;"><strong>Transcript:</strong></div>';
            data.transcript.forEach(entry => {
                html += `<div style="margin-bottom: 10px;">
                    <span style="color: var(--nerv-orange);">${escapeHtml(entry.name || entry.speaker || '?')}:</span>
                    ${escapeHtml(entry.content || entry.message || entry.text || '')}
                </div>`;
            });
        }

        if (data.votes && data.votes.length > 0) {
            html += '<div style="margin-top: 20px;"><strong>Final Votes:</strong></div>';
            data.votes.forEach(vote => {
                html += `
                    <div style="margin: 10px 0;">
                        <div style="color: var(--nerv-orange);">${escapeHtml(vote.name)}</div>
                        <div style="color: var(--nerv-green);">${escapeHtml(vote.decision || '判断保留')}</div>
                        <div style="padding-left: 10px; border-left: 2px solid var(--nerv-orange);">
                            ${escapeHtml(vote.reason || '-')}
                        </div>
                    </div>
                `;
            });
        }

        html += '</div>';
    } else {
        html = `<pre>${escapeHtml(JSON.stringify(data, null, 2))}</pre>`;
    }

    return html;
}

function magiEndpointSlug(magiName) {
    const slugMap = {
        'MELCHIOR-1': 'melchior',
        'BALTHASAR-2': 'balthasar',
        'CASPER-3': 'casper',
    };
    return slugMap[magiName] || 'melchior';
}
