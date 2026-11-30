'use strict';
const express = require('express');
const { z } = require('zod');
const { config } = require('../../config');
const { one, many } = require('../../db');
const { validate } = require('../../middleware/validate');
const { asyncHandler, notFound, badRequest, conflict } = require('../../utils/errors');
const { ok } = require('../../utils/http');
const { isUuid } = require('../../utils/crypto');
const { getQuota, getUsage } = require('../../services/quota');
const { getHostMetrics } = require('../../services/hostMetrics');
const { audit } = require('../../services/audit');
const { summarize } = require('../monitoring/routes');

// Mounted behind authenticate + requireSuperAdmin.
module.exports = ({ db, queues }) => {
  const r = express.Router();
  const page = (req) => ({ limit: Math.min(parseInt(req.query.limit, 10) || 100, 500), offset: Math.max(parseInt(req.query.offset, 10) || 0, 0) });
  const num = (rows, keys) => rows.map((x) => { const o = { ...x }; keys.forEach((k) => { if (o[k] !== undefined && o[k] !== null) o[k] = Number(o[k]); }); return o; });

  const list = (path, sql, numKeys = []) => r.get(path, asyncHandler(async (req, res) => {
    const { limit, offset } = page(req);
    ok(res, num(await many(db, `${sql} LIMIT ${limit} OFFSET ${offset}`), numKeys));
  }));

  list('/users', 'SELECT id,email,full_name,role,status,email_verified,created_at,last_login_at FROM users ORDER BY created_at DESC');
  // Aggregations are done with plain GROUP BY queries (portable, no correlated subqueries).
  const sumBy = async (table, col, extra = '') => Object.fromEntries((await many(db, `SELECT ${col} AS k, COUNT(*) AS c, COALESCE(SUM(size_bytes),0) AS s FROM ${table} ${extra} GROUP BY ${col}`)).map((x) => [x.k, { c: Number(x.c), s: Number(x.s) }]));
  const cntBy = async (table, col, where = '') => Object.fromEntries((await many(db, `SELECT ${col} AS k, COUNT(*) AS c FROM ${table} ${where} GROUP BY ${col}`)).map((x) => [x.k, Number(x.c)]));
  r.get('/tenants', asyncHandler(async (req, res) => {
    const { limit, offset } = page(req);
    const rows = await many(db, `SELECT t.id,t.name,t.slug,t.status,t.created_at,u.email AS owner_email FROM tenants t JOIN users u ON u.id=t.owner_id ORDER BY t.created_at DESC LIMIT ${limit} OFFSET ${offset}`);
    const [pr, st, dp] = await Promise.all([cntBy('projects', 'tenant_id'), sumBy('stored_files', 'tenant_id'), cntBy('deployments', 'tenant_id')]);
    ok(res, rows.map((t) => ({ ...t, projects: pr[t.id] || 0, storage_bytes: (st[t.id] || { s: 0 }).s, deployments: dp[t.id] || 0 })));
  }));
  list('/projects', 'SELECT p.id,p.name,p.slug,p.created_at,t.name AS tenant_name,t.id AS tenant_id FROM projects p JOIN tenants t ON t.id=p.tenant_id ORDER BY p.created_at DESC');
  r.get('/storage', asyncHandler(async (req, res) => {
    const { limit, offset } = page(req);
    const rows = await many(db, `SELECT b.id,b.name,b.visibility,b.created_at,t.name AS tenant_name,p.name AS project_name FROM storage_buckets b JOIN tenants t ON t.id=b.tenant_id JOIN projects p ON p.id=b.project_id ORDER BY b.created_at DESC LIMIT ${limit} OFFSET ${offset}`);
    const st = await sumBy('stored_files', 'bucket_id');
    ok(res, rows.map((b) => ({ ...b, file_count: (st[b.id] || { c: 0 }).c, size_bytes: (st[b.id] || { s: 0 }).s })));
  }));
  list('/deployments', `SELECT d.id,d.name,d.runtime,d.status,d.status_message,d.public_url,d.last_stats,d.created_at,t.name AS tenant_name,p.name AS project_name
    FROM deployments d JOIN tenants t ON t.id=d.tenant_id JOIN projects p ON p.id=d.project_id ORDER BY d.created_at DESC`);
  list('/compute', `SELECT c.id,c.name,c.image,c.status,c.status_message,c.last_stats,c.created_at,t.name AS tenant_name,p.name AS project_name
    FROM compute_instances c JOIN tenants t ON t.id=c.tenant_id JOIN projects p ON p.id=c.project_id ORDER BY c.created_at DESC`);
  list('/databases', `SELECT d.id,d.name,d.engine,d.status,d.size_bytes,d.created_at,t.name AS tenant_name,p.name AS project_name
    FROM databases d JOIN tenants t ON t.id=d.tenant_id JOIN projects p ON p.id=d.project_id ORDER BY d.created_at DESC`, ['size_bytes']);
  list('/deployment-failures', `SELECT r.id,r.version,r.error,r.started_at,r.finished_at,d.id AS deployment_id,d.name AS deployment_name,t.name AS tenant_name
    FROM deployment_runs r JOIN deployments d ON d.id=r.deployment_id JOIN tenants t ON t.id=d.tenant_id WHERE r.status='failed' ORDER BY r.started_at DESC`);
  list('/audit-logs', `SELECT a.id,a.action,a.resource_type,a.resource_id,a.metadata,a.ip,a.created_at,u.email AS user_email
    FROM audit_logs a LEFT JOIN users u ON u.id=a.user_id ORDER BY a.id DESC`, ['id']);

  r.patch('/users/:userId', validate({ body: z.object({ status: z.enum(['active', 'suspended']).optional(), role: z.enum(['user', 'super_admin']).optional() }) }), asyncHandler(async (req, res) => {
    if (!isUuid(req.params.userId)) throw notFound();
    const u = await one(db, 'SELECT id,email,role,status FROM users WHERE id=$1', [req.params.userId]);
    if (!u) throw notFound('User not found');
    if (u.id === req.user.id) throw badRequest('Administrators cannot change their own status or role');
    const { status, role } = req.body;
    const upd = await one(db, 'UPDATE users SET status=COALESCE($1,status), role=COALESCE($2,role), updated_at=now() WHERE id=$3 RETURNING id,email,full_name,role,status', [status || null, role || null, u.id]);
    if (status === 'suspended') await db.query('UPDATE refresh_tokens SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL', [u.id]);
    await audit(db, req, { action: status && status !== u.status ? `admin.user_${status === 'suspended' ? 'suspended' : 'reactivated'}` : 'admin.user_updated', resourceType: 'user', resourceId: u.id, metadata: { status, role } });
    ok(res, upd);
  }));

  r.get('/quotas/:tenantId', asyncHandler(async (req, res) => {
    if (!isUuid(req.params.tenantId) || !(await one(db, 'SELECT 1 AS x FROM tenants WHERE id=$1', [req.params.tenantId]))) throw notFound();
    ok(res, { quota: await getQuota(db, req.params.tenantId), usage: await getUsage(db, req.params.tenantId) });
  }));

  r.put('/quotas/:tenantId', validate({ body: z.object({
    maxProjects: z.number().int().min(1).max(1000), maxStorageBytes: z.number().int().min(0), maxBuckets: z.number().int().min(0).max(10000),
    maxDeployments: z.number().int().min(0).max(1000), maxComputeInstances: z.number().int().min(0).max(1000), maxDatabases: z.number().int().min(0).max(1000),
  }) }), asyncHandler(async (req, res) => {
    if (!isUuid(req.params.tenantId) || !(await one(db, 'SELECT 1 AS x FROM tenants WHERE id=$1', [req.params.tenantId]))) throw notFound();
    const q = req.body;
    await getQuota(db, req.params.tenantId);
    await db.query('UPDATE resource_quotas SET max_projects=$1,max_storage_bytes=$2,max_buckets=$3,max_deployments=$4,max_compute_instances=$5,max_databases=$6,updated_at=now() WHERE tenant_id=$7',
      [q.maxProjects, q.maxStorageBytes, q.maxBuckets, q.maxDeployments, q.maxComputeInstances, q.maxDatabases, req.params.tenantId]);
    await audit(db, req, { tenantId: req.params.tenantId, action: 'admin.quota_updated', resourceType: 'tenant', resourceId: req.params.tenantId, metadata: q });
    ok(res, { quota: await getQuota(db, req.params.tenantId) });
  }));

  r.post('/deployments/:id/stop', asyncHandler(async (req, res) => {
    if (!isUuid(req.params.id)) throw notFound();
    const d = await one(db, 'SELECT id,status,tenant_id FROM deployments WHERE id=$1', [req.params.id]);
    if (!d) throw notFound();
    if (d.status !== 'running') throw conflict(`Deployment is ${d.status}`);
    await queues.deployments.add('stop', { action: 'stop', deploymentId: d.id });
    await audit(db, req, { tenantId: d.tenant_id, action: 'admin.deployment_stopped', resourceType: 'deployment', resourceId: d.id });
    ok(res, { queued: true });
  }));

  const count = async (t, where = '') => Number((await one(db, `SELECT COUNT(*) AS c FROM ${t} ${where}`)).c);
  async function overview() {
    const storage = await one(db, 'SELECT COALESCE(SUM(size_bytes),0) AS s FROM stored_files');
    const byStatus = await many(db, 'SELECT status, COUNT(*) AS c FROM deployments GROUP BY status');
    const s = Object.fromEntries(byStatus.map((x) => [x.status, Number(x.c)]));
    return {
      users: await count('users'), suspendedUsers: await count('users', "WHERE status='suspended'"), tenants: await count('tenants'), projects: await count('projects'),
      buckets: await count('storage_buckets'), storageBytes: Number(storage.s), databases: await count('databases'), computeInstances: await count('compute_instances'),
      deployments: { total: await count('deployments'), running: s.running || 0, stopped: s.stopped || 0, failed: s.failed || 0, inProgress: (s.pending || 0) + (s.building || 0) + (s.deploying || 0) },
      failedRuns: await count('deployment_runs', "WHERE status='failed'"),
    };
  }
  r.get('/overview', asyncHandler(async (req, res) => ok(res, await overview())));

  r.get('/monitoring', asyncHandler(async (req, res) => {
    const [host, o] = await Promise.all([getHostMetrics(), overview()]);
    const live = await summarize(db, '$1=$1', 1);
    const tenants = await many(db, 'SELECT id,name FROM tenants');
    const [st, run] = await Promise.all([sumBy('stored_files', 'tenant_id'), cntBy('deployments', 'tenant_id', "WHERE status='running'")]);
    const topUsers = tenants.map((t) => ({ tenant_id: t.id, name: t.name, storage_bytes: (st[t.id] || { s: 0 }).s, running_apps: run[t.id] || 0 })).sort((x, y) => y.storage_bytes - x.storage_bytes).slice(0, 10);
    ok(res, { host, overview: o, containers: live.containers, availability: live.availability, perTenant: topUsers });
  }));

  r.get('/settings', (req, res) => ok(res, {
    environment: config.env, appsDomain: config.apps.domain, appsPublicPort: config.apps.publicPort, tlsEnabled: config.apps.tlsEnabled,
    limits: { maxUploadBytes: config.limits.maxUploadBytes, maxSourceZipBytes: config.limits.maxSourceZipBytes, maxExtractedBytes: config.limits.maxExtractedBytes },
    appDefaults: { memoryMb: config.apps.defaultMemoryMb, cpus: config.apps.defaultCpus, buildMemoryMb: config.apps.buildMemoryMb, buildTimeoutMs: config.apps.buildTimeoutMs, npmIgnoreScripts: config.apps.npmIgnoreScripts },
    defaultQuota: config.defaultQuota, computeImageAllowlist: config.compute.imageAllowlist,
    note: 'Read-only view. Change values in .env and restart the stack. Per-tenant quotas are editable on the Tenants page.',
  }));
  return r;
};
