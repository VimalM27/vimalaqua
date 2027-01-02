'use strict';
const express = require('express');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const { z } = require('zod');
const { config } = require('../../config');
const { one, many } = require('../../db');
const { validate } = require('../../middleware/validate');
const { authenticate } = require('../../middleware/auth');
const { asyncHandler, unauthorized, forbidden, badRequest, notFound } = require('../../utils/errors');
const { ok, created, ipOf } = require('../../utils/http');
const { randomToken, sha256, isUuid } = require('../../utils/crypto');
const { createUserWithWorkspace, hashPassword } = require('../../services/accounts');
const { audit } = require('../../services/audit');

const COOKIE = 'uc_refresh';
const COOKIE_PATH = '/api/v1/auth';
const password = z.string().min(10, 'Use at least 10 characters').max(128)
  .refine((p) => /[A-Za-z]/.test(p) && /[0-9]/.test(p), 'Password must contain letters and numbers');
const email = z.string().trim().toLowerCase().email().max(254);

const readCookie = (req, name) => {
  const m = (req.headers.cookie || '').split(';').map((s) => s.trim()).find((s) => s.startsWith(name + '='));
  return m ? decodeURIComponent(m.slice(name.length + 1)) : null;
};
// A fixed hash so unknown-email logins cost the same as known ones.
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', process.env.NODE_ENV === 'test' ? 4 : 12);

module.exports = (deps) => {
  const { db } = deps;
  const r = express.Router();
  const auth = authenticate(db);

  async function issue(req, res, user) {
    const access = jwt.sign({ sub: user.id, role: user.role }, config.jwt.accessSecret, { algorithm: 'HS256', expiresIn: config.jwt.accessTtlSeconds });
    const refresh = randomToken();
    const expires = new Date(Date.now() + config.jwt.refreshTtlDays * 86400000);
    await db.query('INSERT INTO refresh_tokens (user_id, token_hash, user_agent, ip, expires_at) VALUES ($1,$2,$3,$4,$5)',
      [user.id, sha256(refresh), String(req.headers['user-agent'] || '').slice(0, 300), ipOf(req), expires]);
    res.cookie(COOKIE, refresh, { httpOnly: true, sameSite: 'strict', secure: config.cookieSecure, path: COOKIE_PATH, expires });
    return { accessToken: access, expiresIn: config.jwt.accessTtlSeconds };
  }

  async function profile(userId) {
    const user = await one(db, 'SELECT id,email,full_name,role,status,email_verified,created_at,last_login_at FROM users WHERE id=$1', [userId]);
    const tenants = await many(db, 'SELECT t.id,t.name,t.slug,tm.role FROM tenants t JOIN tenant_members tm ON tm.tenant_id=t.id WHERE tm.user_id=$1 ORDER BY t.created_at', [userId]);
    return { user, tenants };
  }

  r.post('/register', validate({ body: z.object({ email, password, fullName: z.string().trim().min(1).max(100) }) }), asyncHandler(async (req, res) => {
    const { user, tenant, project } = await createUserWithWorkspace(db, req.body);
    await audit(db, req, { userId: user.id, tenantId: tenant.id, action: 'auth.register', resourceType: 'user', resourceId: user.id });
    const tokens = await issue(req, res, user);
    created(res, { ...tokens, user, tenant, project });
  }));

  r.post('/login', validate({ body: z.object({ email, password: z.string().min(1).max(128) }) }), asyncHandler(async (req, res) => {
    const u = await one(db, 'SELECT * FROM users WHERE email=$1', [req.body.email]);
    const good = await bcrypt.compare(req.body.password, u ? u.password_hash : DUMMY_HASH);
    if (!u || !good) {
      await audit(db, req, { userId: u ? u.id : null, action: 'auth.login_failed', metadata: { email: req.body.email } });
      throw unauthorized('Invalid email or password');
    }
    if (u.status !== 'active') throw forbidden('This account has been suspended');
    await db.query('UPDATE users SET last_login_at=now() WHERE id=$1', [u.id]);
    await audit(db, req, { userId: u.id, action: 'auth.login', resourceType: 'user', resourceId: u.id });
    const tokens = await issue(req, res, u);
    ok(res, { ...tokens, ...(await profile(u.id)) });
  }));

  // Refresh-token rotation with reuse detection: presenting a revoked token revokes every session.
  r.post('/refresh', asyncHandler(async (req, res) => {
    const raw = readCookie(req, COOKIE);
    if (!raw) throw unauthorized('No refresh token');
    const rt = await one(db, 'SELECT * FROM refresh_tokens WHERE token_hash=$1', [sha256(raw)]);
    if (!rt) throw unauthorized('Invalid refresh token');
    if (rt.revoked_at) {
      await db.query('UPDATE refresh_tokens SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL', [rt.user_id]);
      await audit(db, req, { userId: rt.user_id, action: 'auth.refresh_reuse_detected' });
      throw unauthorized('Session revoked');
    }
    if (new Date(rt.expires_at) < new Date()) throw unauthorized('Session expired');
    const user = await one(db, 'SELECT id,email,full_name,role,status FROM users WHERE id=$1', [rt.user_id]);
    if (!user || user.status !== 'active') throw forbidden('This account has been suspended');
    await db.query('UPDATE refresh_tokens SET revoked_at=now() WHERE id=$1', [rt.id]);
    const tokens = await issue(req, res, user);
    ok(res, { ...tokens, ...(await profile(user.id)) });
  }));

  r.post('/logout', asyncHandler(async (req, res) => {
    const raw = readCookie(req, COOKIE);
    if (raw) await db.query('UPDATE refresh_tokens SET revoked_at=now() WHERE token_hash=$1 AND revoked_at IS NULL', [sha256(raw)]);
    res.clearCookie(COOKIE, { path: COOKIE_PATH });
    ok(res, { loggedOut: true });
  }));

  r.get('/me', auth, asyncHandler(async (req, res) => ok(res, await profile(req.user.id))));

  r.get('/sessions', auth, asyncHandler(async (req, res) => {
    const cur = readCookie(req, COOKIE);
    const rows = await many(db, 'SELECT id,user_agent,ip,created_at,expires_at,token_hash FROM refresh_tokens WHERE user_id=$1 AND revoked_at IS NULL AND expires_at>now() ORDER BY created_at DESC', [req.user.id]);
    ok(res, rows.map(({ token_hash, ...s }) => ({ ...s, current: !!cur && token_hash === sha256(cur) })));
  }));

  r.delete('/sessions/:id', auth, asyncHandler(async (req, res) => {
    if (!isUuid(req.params.id)) throw notFound();
    const x = await db.query('UPDATE refresh_tokens SET revoked_at=now() WHERE id=$1 AND user_id=$2 AND revoked_at IS NULL', [req.params.id, req.user.id]);
    if (!x.rowCount) throw notFound('Session not found');
    await audit(db, req, { action: 'auth.session_revoked', resourceId: req.params.id });
    ok(res, { revoked: true });
  }));

  // Password reset foundation: token creation and consumption work; e-mail delivery is NOT implemented.
  r.post('/password-reset/request', validate({ body: z.object({ email }) }), asyncHandler(async (req, res) => {
    const u = await one(db, 'SELECT id FROM users WHERE email=$1 AND status=$2', [req.body.email, 'active']);
    if (u) {
      const token = randomToken(32);
      await db.query('INSERT INTO password_reset_tokens (user_id, token_hash, expires_at) VALUES ($1,$2,$3)', [u.id, sha256(token), new Date(Date.now() + 3600000)]);
      await audit(db, req, { userId: u.id, action: 'auth.password_reset_requested' });
      if (!config.isProd && !config.isTest) console.log(`[dev] password reset token for ${req.body.email}: ${token}`);
      if (config.isTest) res.set('x-test-reset-token', token);
    }
    ok(res, { message: 'If the account exists, a reset token has been issued. (Email delivery is not configured yet; in development the token is printed to the backend log.)' });
  }));

  r.post('/password-reset/confirm', validate({ body: z.object({ token: z.string().min(10).max(200), newPassword: password }) }), asyncHandler(async (req, res) => {
    const t = await one(db, 'SELECT * FROM password_reset_tokens WHERE token_hash=$1', [sha256(req.body.token)]);
    if (!t || t.used_at || new Date(t.expires_at) < new Date()) throw badRequest('Reset token is invalid or expired');
    await db.tx(async (x) => {
      await x.query('UPDATE users SET password_hash=$1, updated_at=now() WHERE id=$2', [await hashPassword(req.body.newPassword), t.user_id]);
      await x.query('UPDATE password_reset_tokens SET used_at=now() WHERE id=$1', [t.id]);
      await x.query('UPDATE refresh_tokens SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL', [t.user_id]);
    });
    await audit(db, req, { userId: t.user_id, action: 'auth.password_reset_completed' });
    ok(res, { reset: true });
  }));

  return r;
};
module.exports.password = password;
