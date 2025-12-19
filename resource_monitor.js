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

/**
 * Get usage from all three MAGI host machines.
 * This requires SSH access or a monitoring agent on each machine.
 * For now, we provide a stub that can be extended.
 * @returns {Promise<object>} - Usage data for each MAGI host
 */
async function getMagiHostsUsage() {
    // Note: This is a simplified version that assumes all MAGIs run on different machines.
    // In a real deployment, you would need to:
    // 1. Deploy a monitoring agent on each MAGI host machine
    // 2. Or use SSH to query each machine
    // 3. Or use a centralized monitoring service

    const hosts = {
        MELCHIOR: process.env.MELCHIOR_URL ? new URL(process.env.MELCHIOR_URL).hostname : 'unknown',
        BALTHASAR: process.env.BALTHASAR_URL ? new URL(process.env.BALTHASAR_URL).hostname : 'unknown',
        CASPER: process.env.CASPER_URL ? new URL(process.env.CASPER_URL).hostname : 'unknown',
    };

    // Get local system usage (this API server's host)
    const localUsage = await getSystemUsage();

    return {
        api_server: localUsage,
        magi_hosts: {
            MELCHIOR: {
                host: hosts.MELCHIOR,
                status: 'monitoring_not_implemented',
                note: 'Requires monitoring agent on 192.168.2.84',
            },
            BALTHASAR: {
                host: hosts.BALTHASAR,
                status: 'monitoring_not_implemented',
                note: 'Requires monitoring agent on 192.168.2.24',
            },
            CASPER: {
                host: hosts.CASPER,
                status: 'monitoring_not_implemented',
                note: 'Requires monitoring agent on 192.168.2.89',
            },
        },
        timestamp: new Date().toISOString(),
    };
}

module.exports = {
    getSystemUsage,
    getMagiHostsUsage,
};
