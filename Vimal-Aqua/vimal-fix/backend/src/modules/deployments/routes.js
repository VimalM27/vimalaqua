'use strict';
const express = require('express');
const multer = require('multer');
const { z } = require('zod');
const { config } = require('../../config');
const { one, many } = require('../../db');
const { validate } = require('../../middleware/validate');
const { asyncHandler, badRequest, conflict, notFound } = require('../../utils/errors');
const { ok, created, slugify } = require('../../utils/http');
const { encryptJson, decryptJson, randomHex, uuid, isUuid } = require('../../utils/crypto');
const { loadProject, loadResource } = require('../../services/access');
const { assertCountQuota } = require('../../services/quota');
const { audit } = require('../../services/audit');
const { RUNTIMES, RESERVED_ENV, ENV_KEY, GITHUB_RE, BRANCH_RE, ENTRYPOINT_RE } = require('../../services/runtimes');

const strip = ({ env_encrypted, container_ref, ...rest }) => rest;
const BUSY = ['pending', 'building', 'deploying'];
const publicUrl = (slug) => `${config.apps.scheme}://${slug}.${config.apps.domain}${[80, 443].includes(config.apps.publicPort) ? '' : ':' + config.apps.publicPort}`;

const envSchema = z.record(z.string().max(1000)).superRefine((env, ctx) => {
  for (const k of Object.keys(env)) {
    if (!ENV_KEY.test(k) || RESERVED_ENV.has(k.toUpperCase())) ctx.addIssue({ code: 'custom', message: `Environment variable name not allowed: ${k}` });
  }
  if (Object.keys(env).length > 40) ctx.addIssue({ code: 'custom', message: 'At most 40 environment variables' });
});
const jsonField = (schema) => z.preprocess((v) => { if (typeof v !== 'string' || v === '') return v === '' ? undefined : v; try { return JSON.parse(v); } catch { return v; } }, schema.optional());

const createSchema = z.object({
  name: z.string().regex(/^[a-z0-9][a-z0-9-]{1,38}$/, 'Use 2-39 lowercase letters, numbers or hyphens'),
  runtime: z.enum(['static', 'react', 'node', 'flask']),
  sourceType: z.enum(['upload', 'github']),
  repoUrl: z.string().regex(GITHUB_RE, 'Only public https://github.com/<owner>/<repo> URLs are supported').optional(),
  branch: z.string().regex(BRANCH_RE).optional().or(z.literal('').transform(() => undefined)),
  entrypoint: z.string().regex(ENTRYPOINT_RE, 'Use module:variable, e.g. app:app').optional().or(z.literal('').transform(() => undefined)),
  databaseId: z.string().uuid().optional().or(z.literal('').transform(() => undefined)),
  memoryMb: z.coerce.number().int().min(64).max(512).optional(),
  env: jsonField(envSchema),
});

module.exports = ({ db, storage, queues }) => {
  const r = express.Router();
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: config.limits.maxSourceZipBytes, files: 1 } });
  const sysBucket = config.minio.systemBucket;

  const checkZip = (file) => {
    if (!file) throw badRequest('Attach your source code as a .zip file in the "source" field');
    if (file.size < 22 || file.buffer.readUInt32LE(0) !== 0x04034b50) throw badRequest('The uploaded file is not a valid .zip archive');
  };
  const storeSource = async (deploymentId, version, file) => {
    const key = `sources/${deploymentId}/v${version}.zip`;
    await storage.put(sysBucket, key, file.buffer, file.size, 'application/zip');
    return key;
  };
  async function newRun(deployment, trigger, sourceKey) {
    const version = deployment.deploy_count + 1;
    const run = await one(db, "INSERT INTO deployment_runs (deployment_id,version,trigger,status,source_key) VALUES ($1,$2,$3,'pending',$4) RETURNING *", [deployment.id, version, trigger, sourceKey || null]);
    await db.query("UPDATE deployments SET deploy_count=$1, status='pending', status_message=NULL, updated_at=now() WHERE id=$2", [version, deployment.id]);
    await db.query("INSERT INTO deployment_logs (deployment_id,run_id,stream,message) VALUES ($1,$2,'system',$3)", [deployment.id, run.id, `Deployment v${version} queued (${trigger})`]);
    await queues.deployments.add('deploy', { action: 'deploy', deploymentId: deployment.id, runId: run.id });
    return run;
  }

  r.get('/runtimes', (req, res) => ok(res, Object.entries(RUNTIMES).map(([id, v]) => ({ id, ...v }))));

  r.get('/projects/:projectId/deployments', loadProject(db), asyncHandler(async (req, res) => {
    ok(res, (await many(db, 'SELECT * FROM deployments WHERE project_id=$1 ORDER BY created_at DESC', [req.project.id])).map(strip));
  }));

  r.post('/projects/:projectId/deployments', loadProject(db, 'project_admin'), upload.single('source'), validate({ body: createSchema }), asyncHandler(async (req, res) => {
    const b = req.body;
    if (b.sourceType === 'upload') checkZip(req.file);
    else if (!b.repoUrl) throw badRequest('repoUrl is required for GitHub deployments');
    if (b.runtime === 'flask' && !b.entrypoint) b.entrypoint = 'app:app';
    await assertCountQuota(db, req.project.tenant_id, 'deployments');
    if (await one(db, 'SELECT 1 AS x FROM deployments WHERE project_id=$1 AND name=$2', [req.project.id, b.name])) throw conflict('A deployment with this name already exists');
    if (b.databaseId) {
      const d = await one(db, "SELECT id FROM databases WHERE id=$1 AND project_id=$2 AND status='ready'", [b.databaseId, req.project.id]);
      if (!d) throw badRequest('Database not found in this project');
    }
    const id = uuid();
    const slug = `${slugify(b.name)}-${randomHex(3)}`;
    const dep = await one(db,
      `INSERT INTO deployments (id,tenant_id,project_id,name,slug,runtime,source_type,source_ref,branch,entrypoint,internal_port,public_url,env_encrypted,database_id,cpu_limit,memory_limit_mb,created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17) RETURNING *`,
      [id, req.project.tenant_id, req.project.id, b.name, slug, b.runtime, b.sourceType, b.sourceType === 'upload' ? 'upload' : b.repoUrl, b.branch || null, b.entrypoint || null,
        RUNTIMES[b.runtime].port, publicUrl(slug), b.env ? encryptJson(b.env) : null, b.databaseId || null, config.apps.defaultCpus, b.memoryMb || config.apps.defaultMemoryMb, req.user.id]);
    const key = b.sourceType === 'upload' ? await storeSource(id, 1, req.file) : null;
    const run = await newRun(dep, 'create', key);
    await audit(db, req, { tenantId: dep.tenant_id, action: 'deployment.created', resourceType: 'deployment', resourceId: dep.id, metadata: { runtime: b.runtime, source: b.sourceType } });
    created(res, { ...strip(dep), status: 'pending', runId: run.id });
  }));

  r.get('/deployments/:deploymentId', loadResource(db, 'deployments', 'deploymentId'), asyncHandler(async (req, res) => {
    const d = req.resource;
    const runs = await many(db, 'SELECT id,version,trigger,status,error,started_at,finished_at FROM deployment_runs WHERE deployment_id=$1 ORDER BY version DESC LIMIT 20', [d.id]);
    let envKeys = [];
    try { envKeys = Object.keys(decryptJson(d.env_encrypted)); } catch (_) { /* ignore */ }
    ok(res, { ...strip(d), envKeys, runs, role: req.projectRole });
  }));

  r.get('/deployments/:deploymentId/runs', loadResource(db, 'deployments', 'deploymentId'), asyncHandler(async (req, res) => {
    ok(res, await many(db, 'SELECT id,version,trigger,status,error,image,started_at,finished_at FROM deployment_runs WHERE deployment_id=$1 ORDER BY version DESC LIMIT 100', [req.resource.id]));
  }));

  r.get('/deployments/:deploymentId/logs', loadResource(db, 'deployments', 'deploymentId'), asyncHandler(async (req, res) => {
    const after = parseInt(req.query.after, 10) || 0;
    const limit = Math.min(parseInt(req.query.limit, 10) || 500, 2000);
    const args = [req.resource.id, after];
    let sql = 'SELECT id,run_id,stream,level,message,created_at FROM deployment_logs WHERE deployment_id=$1 AND id>$2';
    if (req.query.runId) { if (!isUuid(req.query.runId)) throw notFound(); args.push(req.query.runId); sql += ' AND run_id=$3'; }
    if (req.query.stream && ['build', 'deploy', 'runtime', 'system'].includes(req.query.stream)) { args.push(req.query.stream); sql += ` AND stream=$${args.length}`; }
    const rows = await many(db, `${sql} ORDER BY id ASC LIMIT ${limit}`, args);
    ok(res, { logs: rows.map((x) => ({ ...x, id: Number(x.id) })), lastId: rows.length ? Number(rows[rows.length - 1].id) : after });
  }));

  r.post('/deployments/:deploymentId/runtime-logs/sync', loadResource(db, 'deployments', 'deploymentId'), asyncHandler(async (req, res) => {
    await queues.deployments.add('logs', { action: 'logs', deploymentId: req.resource.id });
    ok(res, { queued: true });
  }));

  r.post('/deployments/:deploymentId/redeploy', loadResource(db, 'deployments', 'deploymentId', 'project_admin'), upload.single('source'), asyncHandler(async (req, res) => {
    const d = req.resource;
    if (BUSY.includes(d.status)) throw conflict('A deployment is already in progress');
    let key = null;
    if (d.source_type === 'upload') {
      if (req.file) { checkZip(req.file); key = await storeSource(d.id, d.deploy_count + 1, req.file); }
      else {
        const prev = await one(db, 'SELECT source_key FROM deployment_runs WHERE deployment_id=$1 AND source_key IS NOT NULL ORDER BY version DESC LIMIT 1', [d.id]);
        if (!prev) throw conflict('No previous source is stored. Upload a new .zip');
        key = prev.source_key;
      }
    }
    const run = await newRun(d, 'redeploy', key);
    await audit(db, req, { tenantId: d.tenant_id, action: 'deployment.redeploy', resourceType: 'deployment', resourceId: d.id });
    ok(res, { queued: true, runId: run.id }, undefined, 202);
  }));

  const ACTIONS = { stop: ['running'], start: ['stopped'], restart: ['running'] };
  for (const action of Object.keys(ACTIONS)) {
    r.post(`/deployments/:deploymentId/${action}`, loadResource(db, 'deployments', 'deploymentId', 'project_admin'), asyncHandler(async (req, res) => {
      if (!ACTIONS[action].includes(req.resource.status)) throw conflict(`Cannot ${action} a deployment that is ${req.resource.status}`);
      await queues.deployments.add(action, { action, deploymentId: req.resource.id });
      await audit(db, req, { tenantId: req.resource.tenant_id, action: `deployment.${action}`, resourceType: 'deployment', resourceId: req.resource.id });
      ok(res, { queued: true, action });
    }));
  }

  r.put('/deployments/:deploymentId/env', loadResource(db, 'deployments', 'deploymentId', 'project_admin'), validate({ body: z.object({ env: envSchema, databaseId: z.string().uuid().nullable().optional() }) }), asyncHandler(async (req, res) => {
    const d = req.resource;
    let dbId = d.database_id;
    if (req.body.databaseId !== undefined) {
      dbId = req.body.databaseId;
      if (dbId && !(await one(db, "SELECT id FROM databases WHERE id=$1 AND project_id=$2 AND status='ready'", [dbId, d.project_id]))) throw badRequest('Database not found in this project');
    }
    await db.query('UPDATE deployments SET env_encrypted=$1, database_id=$2, updated_at=now() WHERE id=$3', [encryptJson(req.body.env), dbId, d.id]);
    await audit(db, req, { tenantId: d.tenant_id, action: 'deployment.env_updated', resourceType: 'deployment', resourceId: d.id, metadata: { keys: Object.keys(req.body.env), databaseId: dbId } });
    ok(res, { updated: true, note: 'Redeploy for the new configuration to take effect.' });
  }));

  r.delete('/deployments/:deploymentId', loadResource(db, 'deployments', 'deploymentId', 'project_admin'), asyncHandler(async (req, res) => {
    await queues.deployments.add('delete', { action: 'delete', deploymentId: req.resource.id });
    await audit(db, req, { tenantId: req.resource.tenant_id, action: 'deployment.deleted', resourceType: 'deployment', resourceId: req.resource.id });
    ok(res, { queued: true }, undefined, 202);
  }));
  return r;
};
module.exports.publicUrl = publicUrl;
