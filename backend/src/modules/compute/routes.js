'use strict';
const express = require('express');
const { z } = require('zod');
const { config } = require('../../config');
const { one, many } = require('../../db');
const { validate } = require('../../middleware/validate');
const { asyncHandler, badRequest, conflict } = require('../../utils/errors');
const { ok, created } = require('../../utils/http');
const { encryptJson } = require('../../utils/crypto');
const { loadProject, loadResource } = require('../../services/access');
const { assertCountQuota } = require('../../services/quota');
const { audit } = require('../../services/audit');

const strip = ({ env_encrypted, container_ref, ...rest }) => rest;
const ENV_KEY = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;

module.exports = ({ db, queues }) => {
  const r = express.Router();

  // Abstraction point: 'kind' is currently always 'container'. A VM / remote-node driver can add new kinds later.
  r.get('/compute/images', (req, res) => ok(res, { kind: 'container', images: config.compute.imageAllowlist }));

  r.get('/projects/:projectId/compute', loadProject(db), asyncHandler(async (req, res) => {
    ok(res, (await many(db, 'SELECT * FROM compute_instances WHERE project_id=$1 ORDER BY created_at DESC', [req.project.id])).map(strip));
  }));

  r.post('/projects/:projectId/compute', loadProject(db, 'project_admin'), validate({ body: z.object({
    name: z.string().regex(/^[a-z0-9][a-z0-9-]{1,38}$/, 'Use 2-39 lowercase letters, numbers or hyphens'),
    image: z.string().max(200),
    command: z.string().max(300).regex(/^[\w ./:=@,+-]*$/, 'Command contains unsupported characters').optional(),
    cpuLimit: z.number().min(0.1).max(1).default(0.25),
    memoryMb: z.number().int().min(64).max(512).default(128),
    env: z.record(z.string().max(500)).optional(),
  }) }), asyncHandler(async (req, res) => {
    const b = req.body;
    if (!config.compute.imageAllowlist.includes(b.image)) throw badRequest('Image is not in the platform allowlist', { allowed: config.compute.imageAllowlist });
    if (b.env && Object.keys(b.env).some((k) => !ENV_KEY.test(k))) throw badRequest('Invalid environment variable name');
    await assertCountQuota(db, req.project.tenant_id, 'computeInstances');
    if (await one(db, 'SELECT 1 AS x FROM compute_instances WHERE project_id=$1 AND name=$2', [req.project.id, b.name])) throw conflict('An instance with this name already exists');
    const row = await one(db,
      `INSERT INTO compute_instances (tenant_id,project_id,name,image,command,cpu_limit,memory_limit_mb,env_encrypted,created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
      [req.project.tenant_id, req.project.id, b.name, b.image, b.command || null, b.cpuLimit, b.memoryMb, b.env ? encryptJson(b.env) : null, req.user.id]);
    await queues.compute.add('create', { action: 'create', instanceId: row.id });
    await audit(db, req, { tenantId: row.tenant_id, action: 'compute.created', resourceType: 'compute_instance', resourceId: row.id, metadata: { image: b.image } });
    created(res, strip(row));
  }));

  r.get('/compute/:instanceId', loadResource(db, 'compute_instances', 'instanceId'), (req, res) => ok(res, { ...strip(req.resource), role: req.projectRole }));

  const ALLOWED = { start: ['stopped'], stop: ['running'], restart: ['running', 'stopped'] };
  for (const action of Object.keys(ALLOWED)) {
    r.post(`/compute/:instanceId/${action}`, loadResource(db, 'compute_instances', 'instanceId', 'project_admin'), asyncHandler(async (req, res) => {
      if (!ALLOWED[action].includes(req.resource.status)) throw conflict(`Cannot ${action} an instance that is ${req.resource.status}`);
      await queues.compute.add(action, { action, instanceId: req.resource.id });
      await audit(db, req, { tenantId: req.resource.tenant_id, action: `compute.${action}`, resourceType: 'compute_instance', resourceId: req.resource.id });
      ok(res, { queued: true, action });
    }));
  }

  r.delete('/compute/:instanceId', loadResource(db, 'compute_instances', 'instanceId', 'project_admin'), asyncHandler(async (req, res) => {
    await db.query("UPDATE compute_instances SET status='deleting', updated_at=now() WHERE id=$1", [req.resource.id]);
    await queues.compute.add('delete', { action: 'delete', instanceId: req.resource.id });
    await audit(db, req, { tenantId: req.resource.tenant_id, action: 'compute.deleted', resourceType: 'compute_instance', resourceId: req.resource.id });
    ok(res, { queued: true });
  }));
  return r;
};
