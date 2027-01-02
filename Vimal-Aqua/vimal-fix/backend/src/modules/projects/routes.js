'use strict';
const express = require('express');
const { z } = require('zod');
const { one, many } = require('../../db');
const { validate } = require('../../middleware/validate');
const { asyncHandler, notFound, forbidden, badRequest, conflict } = require('../../utils/errors');
const { ok, created, slugify } = require('../../utils/http');
const { isUuid } = require('../../utils/crypto');
const { loadProject, tenantRole } = require('../../services/access');
const { assertCountQuota } = require('../../services/quota');
const { audit } = require('../../services/audit');

module.exports = ({ db }) => {
  const r = express.Router();

  r.get('/projects', asyncHandler(async (req, res) => {
    ok(res, await many(db,
      `SELECT p.id,p.tenant_id,p.name,p.slug,p.description,p.created_at,
              COALESCE(CASE WHEN tm.role IN ('owner','project_admin') THEN tm.role END, pm.role) AS role
       FROM projects p
       LEFT JOIN tenant_members tm ON tm.tenant_id=p.tenant_id AND tm.user_id=$1
       LEFT JOIN project_members pm ON pm.project_id=p.id AND pm.user_id=$1
       WHERE (tm.role IN ('owner','project_admin')) OR pm.user_id IS NOT NULL
       ORDER BY p.created_at`, [req.user.id]));
  }));

  r.post('/projects', validate({ body: z.object({ tenantId: z.string().uuid().optional(), name: z.string().trim().min(2).max(60), description: z.string().max(300).optional() }) }), asyncHandler(async (req, res) => {
    let tenantId = req.body.tenantId;
    if (!tenantId) {
      const t = await one(db, "SELECT tenant_id FROM tenant_members WHERE user_id=$1 AND role='owner' ORDER BY created_at LIMIT 1", [req.user.id]);
      if (!t) throw badRequest('No workspace found for this user');
      tenantId = t.tenant_id;
    }
    const role = await tenantRole(db, req.user.id, tenantId);
    if (!role) throw notFound('Workspace not found');
    if (role === 'project_member') throw forbidden('Your role does not allow creating projects');
    await assertCountQuota(db, tenantId, 'projects');
    const slug = slugify(req.body.name);
    if (await one(db, 'SELECT 1 AS x FROM projects WHERE tenant_id=$1 AND slug=$2', [tenantId, slug])) throw conflict('A project with this name already exists');
    const p = await one(db, 'INSERT INTO projects (tenant_id,name,slug,description,created_by) VALUES ($1,$2,$3,$4,$5) RETURNING *', [tenantId, req.body.name, slug, req.body.description || '', req.user.id]);
    await audit(db, req, { tenantId, action: 'project.created', resourceType: 'project', resourceId: p.id });
    created(res, p);
  }));

  r.get('/projects/:projectId', loadProject(db), asyncHandler(async (req, res) => ok(res, { ...req.project, role: req.projectRole })));

  r.patch('/projects/:projectId', loadProject(db, 'project_admin'), validate({ body: z.object({ name: z.string().trim().min(2).max(60).optional(), description: z.string().max(300).optional() }) }), asyncHandler(async (req, res) => {
    const p = await one(db, 'UPDATE projects SET name=COALESCE($1,name), description=COALESCE($2,description), updated_at=now() WHERE id=$3 RETURNING *', [req.body.name || null, req.body.description ?? null, req.project.id]);
    await audit(db, req, { tenantId: p.tenant_id, action: 'project.updated', resourceType: 'project', resourceId: p.id });
    ok(res, p);
  }));

  r.delete('/projects/:projectId', loadProject(db, 'owner'), asyncHandler(async (req, res) => {
    const id = req.project.id;
    const counts = await Promise.all(['storage_buckets', 'compute_instances', 'deployments', 'databases'].map(async (t) => Number((await one(db, `SELECT COUNT(*) AS c FROM ${t} WHERE project_id=$1`, [id])).c)));
    if (counts.some((c) => c > 0)) throw conflict('Delete all buckets, compute instances, deployments and databases in this project first');
    await db.query('DELETE FROM projects WHERE id=$1', [id]);
    await audit(db, req, { tenantId: req.project.tenant_id, action: 'project.deleted', resourceType: 'project', resourceId: id });
    ok(res, { deleted: true });
  }));

  r.get('/projects/:projectId/members', loadProject(db), asyncHandler(async (req, res) => {
    ok(res, await many(db, 'SELECT u.id,u.email,u.full_name,pm.role,pm.created_at FROM project_members pm JOIN users u ON u.id=pm.user_id WHERE pm.project_id=$1 ORDER BY pm.created_at', [req.project.id]));
  }));

  r.post('/projects/:projectId/members', loadProject(db, 'project_admin'), validate({ body: z.object({ email: z.string().trim().toLowerCase().email(), role: z.enum(['project_admin', 'project_member']) }) }), asyncHandler(async (req, res) => {
    const u = await one(db, 'SELECT id,email,full_name FROM users WHERE email=$1 AND status=$2', [req.body.email, 'active']);
    if (!u) throw notFound('No active user with that email. They must register first.');
    await db.query('INSERT INTO project_members (project_id,user_id,role) VALUES ($1,$2,$3) ON CONFLICT (project_id,user_id) DO UPDATE SET role=EXCLUDED.role', [req.project.id, u.id, req.body.role]);
    await audit(db, req, { tenantId: req.project.tenant_id, action: 'project.member_added', resourceType: 'project', resourceId: req.project.id, metadata: { userId: u.id, role: req.body.role } });
    created(res, { id: u.id, email: u.email, full_name: u.full_name, role: req.body.role });
  }));

  r.delete('/projects/:projectId/members/:userId', loadProject(db, 'project_admin'), asyncHandler(async (req, res) => {
    if (!isUuid(req.params.userId)) throw notFound();
    const x = await db.query('DELETE FROM project_members WHERE project_id=$1 AND user_id=$2', [req.project.id, req.params.userId]);
    if (!x.rowCount) throw notFound('Member not found');
    await audit(db, req, { tenantId: req.project.tenant_id, action: 'project.member_removed', resourceType: 'project', resourceId: req.project.id, metadata: { userId: req.params.userId } });
    ok(res, { removed: true });
  }));
  return r;
};
