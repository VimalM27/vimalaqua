'use strict';
const os = require('os');
const fs = require('fs');
const { config } = require('../config');

async function prom(q) {
  const r = await fetch(`${config.prometheusUrl}/api/v1/query?query=${encodeURIComponent(q)}`, { signal: AbortSignal.timeout(2500) });
  const j = await r.json();
  const v = j && j.data && j.data.result && j.data.result[0] && j.data.result[0].value;
  return v ? parseFloat(v[1]) : null;
}

// Real numbers only: Prometheus/node-exporter when reachable, otherwise what the backend container itself can read.
async function getHostMetrics() {
  if (config.prometheusUrl) {
    try {
      const [cpu, mem, disk, memTotal] = await Promise.all([
        prom('100 - (avg(rate(node_cpu_seconds_total{mode="idle"}[2m])) * 100)'),
        prom('(1 - node_memory_MemAvailable_bytes / node_memory_MemTotal_bytes) * 100'),
        prom('(1 - node_filesystem_avail_bytes{mountpoint="/"} / node_filesystem_size_bytes{mountpoint="/"}) * 100'),
        prom('node_memory_MemTotal_bytes'),
      ]);
      if (cpu !== null && mem !== null) return { source: 'prometheus/node-exporter', cpuPercent: round(cpu), memPercent: round(mem), memTotalBytes: memTotal, diskPercent: disk === null ? null : round(disk) };
    } catch (_) { /* fall through */ }
  }
  const total = os.totalmem(); const free = os.freemem();
  let disk = null;
  try { const s = fs.statfsSync('/'); disk = round((1 - s.bavail / s.blocks) * 100); } catch (_) { /* unsupported */ }
  return { source: 'backend-container (load average based)', cpuPercent: round(Math.min(100, (os.loadavg()[0] / os.cpus().length) * 100)), memPercent: round((1 - free / total) * 100), memTotalBytes: total, diskPercent: disk };
}
const round = (n) => Math.round(n * 10) / 10;
module.exports = { getHostMetrics };
