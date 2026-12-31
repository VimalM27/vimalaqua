'use strict';
const path = require('path');
const dns = require('dns').promises;
const { config, assertSafe } = require('./config');
const { createDb } = require('./db');
const { runMigrations } = require('./db/migrate');
const { createMinioStorage } = require('./services/storage');
const { createPgProvisioner } = require('./services/provisioner');
const { createRedis, createQueues } = require('./services/queues');
const { createApp } = require('./app');

async function main() {
  assertSafe();
  const db = createDb(config.databaseUrl);
  const migrated = await runMigrations(db, process.env.DATABASE_DIR || path.resolve(__dirname, '../../database'));
  if (migrated.migrations.length) console.log('Applied migrations:', migrated.migrations.join(', '));
  const storage = createMinioStorage(config.minio);
  await storage.ensureBucket(config.minio.systemBucket);
  const redis = createRedis(config.redisUrl);
  const queues = createQueues(redis);
  const provisioner = createPgProvisioner(config.userDbAdminUrl);
  const app = createApp({ db, storage, redis, queues, provisioner, dns });
  const server = app.listen(config.port, () => console.log(`UnifiedCloud API listening on :${config.port} (${config.env})`));
  const stop = async () => { server.close(); await db.end(); redis.disconnect(); process.exit(0); };
  process.on('SIGTERM', stop); process.on('SIGINT', stop);
}
main().catch((e) => { console.error(e.message || e); process.exit(1); });
