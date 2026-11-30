'use strict';
const request = require('supertest');
const { makeHarness, registerUser, makeAdmin } = require('./helpers');

describe('authentication', () => {
  let h;
  beforeAll(async () => { h = await makeHarness(); });

  test('health endpoint reports service status', async () => {
    const res = await request(h.app).get('/api/v1/health');
    expect(res.status).toBe(200);
    expect(res.body.data.checks.database).toBe('up');
  });

  test('registration creates user, personal workspace, default project and quota; password is hashed', async () => {
    const u = await registerUser(h.app);
    expect(u.project.name).toBe('default');
    const row = (await h.db.query('SELECT password_hash FROM users WHERE id=$1', [u.user.id])).rows[0];
    expect(row.password_hash).not.toContain('CorrectHorse42');
    expect(row.password_hash).toMatch(/^\$2[aby]\$/);
    const q = (await h.db.query('SELECT * FROM resource_quotas WHERE tenant_id=$1', [u.tenant.id])).rows;
    expect(q).toHaveLength(1);
  });

  test('rejects weak passwords, bad emails and duplicate accounts', async () => {
    expect((await request(h.app).post('/api/v1/auth/register').send({ email: 'a@b.co', password: 'short', fullName: 'X' })).status).toBe(400);
    expect((await request(h.app).post('/api/v1/auth/register').send({ email: 'not-an-email', password: 'LongEnough123', fullName: 'X' })).status).toBe(400);
    const u = await registerUser(h.app);
    const dup = await request(h.app).post('/api/v1/auth/register').send({ email: u.body.email.toUpperCase(), password: 'LongEnough123', fullName: 'Dup' });
    expect(dup.status).toBe(409);
  });

  test('login success, wrong password and unknown email look identical', async () => {
    const u = await registerUser(h.app);
    const ok = await request(h.app).post('/api/v1/auth/login').send({ email: u.body.email, password: u.body.password });
    expect(ok.status).toBe(200);
    expect(ok.headers['set-cookie'][0]).toMatch(/uc_refresh=.*HttpOnly.*SameSite=Strict/i);
    const bad = await request(h.app).post('/api/v1/auth/login').send({ email: u.body.email, password: 'WrongPassword1' });
    const none = await request(h.app).post('/api/v1/auth/login').send({ email: 'nobody@example.com', password: 'WrongPassword1' });
    expect(bad.status).toBe(401); expect(none.status).toBe(401);
    expect(bad.body.error.message).toBe(none.body.error.message);
  });

  test('protected routes require a valid token', async () => {
    expect((await request(h.app).get('/api/v1/projects')).status).toBe(401);
    expect((await request(h.app).get('/api/v1/projects').set('Authorization', 'Bearer garbage')).status).toBe(401);
  });

  test('refresh rotates the token and detects reuse', async () => {
    const u = await registerUser(h.app);
    const first = u.agent.jar ? null : null; // agent keeps cookie
    const r1 = await u.agent.post('/api/v1/auth/refresh');
    expect(r1.status).toBe(200);
    expect(r1.body.data.accessToken).toBeTruthy();
    const oldCookie = (await request(h.app).post('/api/v1/auth/login').send({ email: u.body.email, password: u.body.password })).headers['set-cookie'][0].split(';')[0];
    const r2 = await request(h.app).post('/api/v1/auth/refresh').set('Cookie', oldCookie);
    expect(r2.status).toBe(200);
    const reuse = await request(h.app).post('/api/v1/auth/refresh').set('Cookie', oldCookie);
    expect(reuse.status).toBe(401);
    const newCookie = r2.headers['set-cookie'][0].split(';')[0];
    expect((await request(h.app).post('/api/v1/auth/refresh').set('Cookie', newCookie)).status).toBe(401); // whole family revoked
    expect(first).toBeNull();
  });

  test('logout revokes the refresh token', async () => {
    const u = await registerUser(h.app);
    await u.agent.post('/api/v1/auth/logout');
    expect((await u.agent.post('/api/v1/auth/refresh')).status).toBe(401);
  });

  test('password reset flow changes the password and revokes sessions', async () => {
    const u = await registerUser(h.app);
    const rq = await request(h.app).post('/api/v1/auth/password-reset/request').send({ email: u.body.email });
    const token = rq.headers['x-test-reset-token'];
    expect(token).toBeTruthy();
    expect((await request(h.app).post('/api/v1/auth/password-reset/confirm').send({ token, newPassword: 'BrandNewPass99' })).status).toBe(200);
    expect((await request(h.app).post('/api/v1/auth/password-reset/confirm').send({ token, newPassword: 'AnotherPass99' })).status).toBe(400);
    expect((await request(h.app).post('/api/v1/auth/login').send({ email: u.body.email, password: 'BrandNewPass99' })).status).toBe(200);
    const unknown = await request(h.app).post('/api/v1/auth/password-reset/request').send({ email: 'ghost@example.com' });
    expect(unknown.status).toBe(200);
  });

  test('suspended accounts are locked out immediately, even with a valid token', async () => {
    const admin = await makeAdmin(h);
    const u = await registerUser(h.app);
    expect((await u.get('/api/v1/projects')).status).toBe(200);
    const r = await admin.patch(`/api/v1/admin/users/${u.user.id}`, { status: 'suspended' });
    expect(r.status).toBe(200);
    expect((await u.get('/api/v1/projects')).status).toBe(403);
    expect((await request(h.app).post('/api/v1/auth/login').send({ email: u.body.email, password: u.body.password })).status).toBe(403);
    await admin.patch(`/api/v1/admin/users/${u.user.id}`, { status: 'active' });
    expect((await u.get('/api/v1/projects')).status).toBe(200);
  });

  test('regular users cannot reach the admin API', async () => {
    const u = await registerUser(h.app);
    expect((await u.get('/api/v1/admin/users')).status).toBe(403);
    expect((await u.get('/api/v1/admin/overview')).status).toBe(403);
  });
});
