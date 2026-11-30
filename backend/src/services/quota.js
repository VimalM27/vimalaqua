'use strict';
const { one } = require('../db');
const { config } = require('../config');
const { quotaExceeded } = require('../utils/errors');

async function ensureQuota(db, tenantId) {
  const d = config.defaultQuota;
  await db.query(
    `INSERT INTO resource_quotas (tenant_id, max_projects, max_storage_bytes, max_buckets, max_deployments, max_compute_instances, max_databases)
     VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (tenant_id) DO NOTHING`,
    [tenantId, d.maxProjects, d.maxStorageBytes, d.maxBuckets, d.maxDeployments, d.maxComputeInstances, d.maxDatabases]
  );
}

async function getQuota(db, tenantId) {
  let q = await one(db, 'SELECT * FROM resource_quotas WHERE tenant_id=$1', [tenantId]);
  if (!q) { await ensureQuota(db, tenantId); q = await one(db, 'SELECT * FROM resource_quotas WHERE tenant_id=$1', [tenantId]); }
  return {
    maxProjects: Number(q.max_projects),
    maxStorageBytes: Number(q.max_storage_bytes),
    maxBuckets: Number(q.max_buckets),
    maxDeployments: Number(q.max_deployments),
    maxComputeInstances: Number(q.max_compute_instances),
    maxDatabases: Number(q.max_databases),
  };
}

const count = async (db, table, tenantId) => Number((await one(db, `SELECT COUNT(*) AS c FROM ${table} WHERE tenant_id=$1`, [tenantId])).c);

async function getUsage(db, tenantId) {
  const storage = await one(db, 'SELECT COALESCE(SUM(size_bytes),0) AS s FROM stored_files WHERE tenant_id=$1', [tenantId]);
  return {
    projects: await count(db, 'projects', tenantId),
    buckets: await count(db, 'storage_buckets', tenantId),
    deployments: await count(db, 'deployments', tenantId),
    computeInstances: await count(db, 'compute_instances', tenantId),
    databases: await count(db, 'databases', tenantId),
    storageBytes: Number(storage.s),
  };
}

const MAP = {
  projects: ['projects', 'maxProjects', 'projects'],
  buckets: ['buckets', 'maxBuckets', 'storage buckets'],
  deployments: ['deployments', 'maxDeployments', 'deployments'],
  computeInstances: ['computeInstances', 'maxComputeInstances', 'compute instances'],
  databases: ['databases', 'maxDatabases', 'databases'],
};

async function assertCountQuota(db, tenantId, kind) {
  const [uk, qk, label] = MAP[kind];
  const [q, u] = await Promise.all([getQuota(db, tenantId), getUsage(db, tenantId)]);
  if (u[uk] + 1 > q[qk]) throw quotaExceeded(`Quota reached: your workspace may have at most ${q[qk]} ${label}`);
}

async function assertStorageQuota(db, tenantId, addBytes) {
  const [q, u] = await Promise.all([getQuota(db, tenantId), getUsage(db, tenantId)]);
  if (u.storageBytes + addBytes > q.maxStorageBytes) throw quotaExceeded('Storage quota exceeded for this workspace');
}

module.exports = { ensureQuota, getQuota, getUsage, assertCountQuota, assertStorageQuota };
