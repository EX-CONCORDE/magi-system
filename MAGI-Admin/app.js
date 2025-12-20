/**
 * MAGI Admin Dashboard - Application JavaScript
 * Connects to Brain API and visualizes all system data
 */

// ============================================================================
// Configuration
// ============================================================================

let config = {
    apiUrl: localStorage.getItem('magiApiUrl') || 'http://localhost:3000',
    refreshInterval: parseInt(localStorage.getItem('magiRefreshInterval')) || 5000,
};

let refreshTimer = null;
let tokenHistory = [];
let usageHistory = [];

// Chart instances
let tokenChart = null;
let usageHistoryChart = null;

// ============================================================================
// Initialization
// ============================================================================

document.addEventListener('DOMContentLoaded', () => {
    // Load saved settings
    document.getElementById('apiUrlInput').value = config.apiUrl;
    document.getElementById('refreshInterval').value = config.refreshInterval;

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

    // API History Table
    const tableBody = document.getElementById('apiHistoryTable');
    if (data.api_history && data.api_history.length > 0) {
        tableBody.innerHTML = data.api_history.map(item => `
            <tr>
                <td>${formatTimestamp(item.created_at)}</td>
                <td>${escapeHtml(item.endpoint)}</td>
                <td><span class="badge bg-primary">${item.method}</span></td>
                <td>${item.tokens_used || 0}</td>
                <td><span class="badge bg-success">OK</span></td>
            </tr>
        `).join('');
    } else {
        tableBody.innerHTML = '<tr><td colspan="5" class="text-center">No API calls recorded</td></tr>';
    }

    // Usage History Chart
    if (data.recent_usage && data.recent_usage.length > 0) {
        updateUsageHistoryChart(data.recent_usage);
    }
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
    config.apiUrl = document.getElementById('apiUrlInput').value;
    config.refreshInterval = parseInt(document.getElementById('refreshInterval').value) || 5000;

    localStorage.setItem('magiApiUrl', config.apiUrl);
    localStorage.setItem('magiRefreshInterval', config.refreshInterval.toString());

    // Restart polling with new settings
    startPolling();

    // Close modal
    const modal = bootstrap.Modal.getInstance(document.getElementById('settingsModal'));
    modal.hide();

    console.log('[MAGI Admin] Settings saved:', config);
}
