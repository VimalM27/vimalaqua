'use strict';
const express = require('express');
const bcrypt = require('bcryptjs');
const { z } = require('zod');
const { one, many } = require('../../db');
const { validate } = require('../../middleware/validate');
const { asyncHandler, badRequest } = require('../../utils/errors');
const { ok } = require('../../utils/http');
const { hashPassword } = require('../../services/accounts');
const { audit } = require('../../services/audit');
const { password } = require('../auth/routes');

module.exports = ({ db }) => {
  const r = express.Router();

  r.patch('/users/me', validate({ body: z.object({ fullName: z.string().trim().min(1).max(100) }) }), asyncHandler(async (req, res) => {
    const u = await one(db, 'UPDATE users SET full_name=$1, updated_at=now() WHERE id=$2 RETURNING id,email,full_name,role', [req.body.fullName, req.user.id]);
    await audit(db, req, { action: 'user.profile_updated', resourceType: 'user', resourceId: req.user.id });
    ok(res, u);
  }));

  r.post('/users/me/password', validate({ body: z.object({ currentPassword: z.string().min(1).max(128), newPassword: password }) }), asyncHandler(async (req, res) => {
    const u = await one(db, 'SELECT password_hash FROM users WHERE id=$1', [req.user.id]);
    if (!(await bcrypt.compare(req.body.currentPassword, u.password_hash))) throw badRequest('Current password is incorrect');
    await db.query('UPDATE users SET password_hash=$1, updated_at=now() WHERE id=$2', [await hashPassword(req.body.newPassword), req.user.id]);
    await db.query('UPDATE refresh_tokens SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL', [req.user.id]);
    await audit(db, req, { action: 'user.password_changed', resourceType: 'user', resourceId: req.user.id });
    ok(res, { changed: true, message: 'All sessions were signed out. Please sign in again.' });
  }));

  // Security page: activity on the caller's own account and workspaces they own.
  r.get('/security/audit-logs', asyncHandler(async (req, res) => {
    const limit = Math.min(parseInt(req.query.limit, 10) || 50, 200);
    const rows = await many(db,
      `SELECT id, user_id, action, resource_type, resource_id, ip, created_at FROM audit_logs
       WHERE user_id=$1 OR tenant_id IN (SELECT tenant_id FROM tenant_members WHERE user_id=$1 AND role='owner')
       ORDER BY id DESC LIMIT ${limit}`, [req.user.id]);
    ok(res, rows);
  }));
  return r;
};
