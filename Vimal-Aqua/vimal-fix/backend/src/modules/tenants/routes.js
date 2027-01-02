'use strict';
const express = require('express');
const { z } = require('zod');
const { one, many } = require('../../db');
const { validate } = require('../../middleware/validate');
const { asyncHandler, notFound, forbidden, badRequest, conflict } = require('../../utils/errors');
const { ok, created } = require('../../utils/http');
const { isUuid } = require('../../utils/crypto');
const { tenantRole } = require('../../services/access');
const { getQuota, getUsage } = require('../../services/quota');
const { audit } = require('../../services/audit');

module.exports = ({ db }) => {
  const r = express.Router();

  const member = async (req, res, next) => {
    try {
      if (!isUuid(req.params.tenantId)) throw notFound();
      const role = await tenantRole(db, req.user.id, req.params.tenantId);
      if (!role) throw notFound();
      req.tenantRole = role;
      next();
    } catch (e) { next(e); }
  };

  r.get('/tenants', asyncHandler(async (req, res) => {
    ok(res, await many(db, 'SELECT t.id,t.name,t.slug,t.status,tm.role,t.created_at FROM tenants t JOIN tenant_members tm ON tm.tenant_id=t.id WHERE tm.user_id=$1 ORDER BY t.created_at', [req.user.id]));
  }));

  r.get('/tenants/:tenantId', member, asyncHandler(async (req, res) => {
    const t = await one(db, 'SELECT id,name,slug,status,created_at FROM tenants WHERE id=$1', [req.params.tenantId]);
    ok(res, { ...t, role: req.tenantRole, quota: await getQuota(db, t.id), usage: await getUsage(db, t.id) });
  }));

  r.get('/tenants/:tenantId/members', member, asyncHandler(async (req, res) => {
    ok(res, await many(db, 'SELECT u.id,u.email,u.full_name,tm.role,tm.created_at FROM tenant_members tm JOIN users u ON u.id=tm.user_id WHERE tm.tenant_id=$1 ORDER BY tm.created_at', [req.params.tenantId]));
  }));

  r.post('/tenants/:tenantId/members', member, validate({ body: z.object({ email: z.string().trim().toLowerCase().email(), role: z.enum(['project_admin', 'project_member']) }) }), asyncHandler(async (req, res) => {
    if (req.tenantRole !== 'owner') throw forbidden('Only the workspace owner can manage members');
    const u = await one(db, 'SELECT id,email,full_name FROM users WHERE email=$1 AND status=$2', [req.body.email, 'active']);
    if (!u) throw notFound('No active user with that email. They must register first.');
    const ex = await one(db, 'SELECT role FROM tenant_members WHERE tenant_id=$1 AND user_id=$2', [req.params.tenantId, u.id]);
    if (ex) throw conflict('User is already a member of this workspace');
    await db.query('INSERT INTO tenant_members (tenant_id,user_id,role) VALUES ($1,$2,$3)', [req.params.tenantId, u.id, req.body.role]);
    await audit(db, req, { tenantId: req.params.tenantId, action: 'tenant.member_added', resourceType: 'user', resourceId: u.id, metadata: { role: req.body.role } });
    created(res, { id: u.id, email: u.email, full_name: u.full_name, role: req.body.role });
  }));

  r.delete('/tenants/:tenantId/members/:userId', member, asyncHandler(async (req, res) => {
    if (req.tenantRole !== 'owner') throw forbidden('Only the workspace owner can manage members');
    if (!isUuid(req.params.userId)) throw notFound();
    const m = await one(db, 'SELECT role FROM tenant_members WHERE tenant_id=$1 AND user_id=$2', [req.params.tenantId, req.params.userId]);
    if (!m) throw notFound();
    if (m.role === 'owner') throw badRequest('The workspace owner cannot be removed');
    await db.query('DELETE FROM project_members WHERE user_id=$1 AND project_id IN (SELECT id FROM projects WHERE tenant_id=$2)', [req.params.userId, req.params.tenantId]);
    await db.query('DELETE FROM tenant_members WHERE tenant_id=$1 AND user_id=$2', [req.params.tenantId, req.params.userId]);
    await audit(db, req, { tenantId: req.params.tenantId, action: 'tenant.member_removed', resourceType: 'user', resourceId: req.params.userId });
    ok(res, { removed: true });
  }));
  return r;
};
