'use strict';
// Deployment & compute worker. This is the ONLY process that can reach the Docker API (through a restricted socket proxy).
const dns = require('dns').promises; // eslint-disable-line no-unused-vars
const { Worker } = require('bullmq');
const { config, assertSafe } = require('../config');
const { createDb } = require('../db');
const { createMinioStorage } = require('../services/storage');
const { createRedis, QUEUE_NAMES } = require('../services/queues');
const { DockerDriver } = require('./driver');
const { processDeployment, handleAction } = require('./pipeline');
const { processCompute } = require('./compute');
const { collectStats, snapshotUsage } = require('./maintenance');

async function main() {
  assertSafe();
  const db = createDb(config.databaseUrl);
  const storage = createMinioStorage(config.minio);
  const driver = new DockerDriver({ host: config.docker.host, port: config.docker.port, network: config.apps.network });
  const deps = { db, storage, driver, config };
  const connection = createRedis(config.redisUrl);

  const dw = new Worker(QUEUE_NAMES.deployments, (job) => (job.data.action === 'deploy' ? processDeployment(deps, job.data) : handleAction(deps, job.data)), { connection, concurrency: 1 });
  const cw = new Worker(QUEUE_NAMES.compute, (job) => processCompute(deps, job.data), { connection, concurrency: 2 });
  for (const w of [dw, cw]) w.on('failed', (job, err) => console.error(`[worker] job ${job && job.id} failed:`, err.message));

  const loop = (fn, ms, name) => setInterval(() => fn(deps).catch((e) => console.error(`[${name}]`, e.message)), ms);
  loop(collectStats, config.workerStatsIntervalMs, 'stats');
  loop(snapshotUsage, config.workerUsageIntervalMs, 'usage');
  console.log('UnifiedCloud worker ready (deployments, compute, stats collector)');
  const stop = async () => { await dw.close(); await cw.close(); await db.end(); process.exit(0); };
  process.on('SIGTERM', stop); process.on('SIGINT', stop);
}
main().catch((e) => { console.error(e.message || e); process.exit(1); });
