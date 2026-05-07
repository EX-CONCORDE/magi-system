/**
 * Resource Monitor - System usage monitoring for MAGI host machines.
 * Provides CPU, GPU, and RAM utilization metrics.
 */

const si = require('systeminformation');

/**
 * Get current system resource usage
 * @returns {Promise<object>} - { cpu_load, memory_used_gb, memory_total_gb, gpu_load, gpu_memory_used_gb, gpu_memory_total_gb }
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

        // GPU info (take the first GPU if available)
        let gpuLoad = null;
        let gpuMemoryUsedGB = null;
        let gpuMemoryTotalGB = null;

        if (graphics.controllers && graphics.controllers.length > 0) {
            const gpu = graphics.controllers[0];

            // GPU utilization (may be null on some systems)
            if (typeof gpu.utilizationGpu === 'number') {
                gpuLoad = gpu.utilizationGpu;
            }

            // GPU memory usage
            if (typeof gpu.memoryUsed === 'number') {
                gpuMemoryUsedGB = gpu.memoryUsed / 1024; // Usually in MB
            }
            if (typeof gpu.vram === 'number') {
                gpuMemoryTotalGB = gpu.vram / 1024; // Usually in MB
            }
        }

        return {
            cpu_load: Math.round(cpuPercent * 100) / 100,
            memory_used_gb: Math.round(memUsedGB * 100) / 100,
            memory_total_gb: Math.round(memTotalGB * 100) / 100,
            memory_usage_percent: Math.round((memUsedGB / memTotalGB) * 10000) / 100,
            gpu_load: gpuLoad !== null ? Math.round(gpuLoad * 100) / 100 : null,
            gpu_memory_used_gb: gpuMemoryUsedGB !== null ? Math.round(gpuMemoryUsedGB * 100) / 100 : null,
            gpu_memory_total_gb: gpuMemoryTotalGB !== null ? Math.round(gpuMemoryTotalGB * 100) / 100 : null,
        };
    } catch (error) {
        console.error('[ResourceMonitor] Error getting system usage:', error.message);
        return {
            cpu_load: null,
            memory_used_gb: null,
            memory_total_gb: null,
            memory_usage_percent: null,
            gpu_load: null,
            gpu_memory_used_gb: null,
            gpu_memory_total_gb: null,
            error: error.message,
        };
    }
}

async function getMagiHostsUsage() {
    const lmStudioUrl =
        process.env.LM_STUDIO_URL ||
        process.env.AI_URL ||
        `http://${process.env.AI_HOST || 'localhost'}:${process.env.AI_PORT || '1234'}/v1/chat/completions`;

    const localUsage = await getSystemUsage();
    let lmStudioHost = 'localhost';

    try {
        lmStudioHost = new URL(lmStudioUrl).host;
    } catch {
        lmStudioHost = lmStudioUrl;
    }

    const sharedUsage = {
        ...localUsage,
        host: lmStudioHost,
        backend: 'shared-lmstudio',
        note: 'V3 uses one LM Studio backend. These MAGI entries share the same local resource view.',
    };

    return {
        api_server: localUsage,
        lmstudio: {
            host: lmStudioHost,
            url: lmStudioUrl,
            usage: localUsage,
        },
        magi_hosts: {
            'MELCHIOR-1': { ...sharedUsage, role: '科学者' },
            'BALTHASAR-2': { ...sharedUsage, role: '母' },
            'CASPER-3': { ...sharedUsage, role: '女' },
        },
        timestamp: new Date().toISOString(),
    };
}

module.exports = {
    getSystemUsage,
    getMagiHostsUsage,
};
