'use strict';
const { makeHarness, registerUser, makeAdmin, zipOf } = require('./helpers');

describe('admin module', () => {
  let h, admin, u;
  beforeAll(async () => {
    h = await makeHarness(); admin = await makeAdmin(h); u = await registerUser(h.app);
    await u.post(`/api/v1/projects/${u.project.id}/buckets`, { name: 'data' });
  });
  test('all admin list endpoints respond', async () => {
    for (const p of ['users', 'tenants', 'projects', 'storage', 'deployments', 'compute', 'databases', 'audit-logs', 'deployment-failures', 'overview', 'monitoring', 'settings']) {
      const r = await admin.get(`/api/v1/admin/${p}`);
      expect([p, r.status]).toEqual([p, 200]);
    }
    const ov = (await admin.get('/api/v1/admin/overview')).body.data;
    expect(ov.users).toBeGreaterThanOrEqual(2);
    expect((await admin.get('/api/v1/admin/monitoring')).body.data.host.source).toBeTruthy();
  });
  test('quota can be read and changed, and takes effect', async () => {
    const q = (await admin.get(`/api/v1/admin/quotas/${u.tenant.id}`)).body.data.quota;
    const put = await admin.put(`/api/v1/admin/quotas/${u.tenant.id}`, { ...q, maxBuckets: 1 });
    expect(put.status).toBe(200);
    expect((await u.post(`/api/v1/projects/${u.project.id}/buckets`, { name: 'second' })).status).toBe(402);
  });
  test('admin actions are audited and admins cannot suspend themselves', async () => {
    await admin.patch(`/api/v1/admin/users/${u.user.id}`, { status: 'suspended' });
    const logs = (await admin.get('/api/v1/admin/audit-logs')).body.data.map((l) => l.action);
    expect(logs).toContain('admin.user_suspended');
    expect((await admin.patch(`/api/v1/admin/users/${admin.user.id}`, { status: 'suspended' })).status).toBe(400);
  });
  test('regular user security log shows own activity', async () => {
    const v = await registerUser(h.app);
    const r = await v.get('/api/v1/security/audit-logs');
    expect(r.body.data.map((x) => x.action)).toContain('auth.register');
  });
  test('compute: allowlist, quotas, state machine and queueing', async () => {
    const v = await registerUser(h.app);
    expect((await v.post(`/api/v1/projects/${v.project.id}/compute`, { name: 'bad', image: 'evil/image:latest' })).status).toBe(400);
    const c = (await v.post(`/api/v1/projects/${v.project.id}/compute`, { name: 'box', image: 'busybox:1.36' })).body.data;
    expect(h.queues.compute.jobs.pop()).toMatchObject({ name: 'create', data: { instanceId: c.id } });
    expect((await v.post(`/api/v1/compute/${c.id}/stop`, {})).status).toBe(409); // still pending
    await h.db.query("UPDATE compute_instances SET status='running' WHERE id=$1", [c.id]);
    expect((await v.post(`/api/v1/compute/${c.id}/stop`, {})).status).toBe(200);
    expect(h.queues.compute.jobs.pop().name).toBe('stop');
  });
  test('metrics endpoint exposes real platform gauges', async () => {
    const res = await require('supertest')(h.app).get('/metrics');
    expect(res.text).toMatch(/uc_users_total \d+/);
    expect(res.text).toContain('uc_storage_bytes_total');
  });
  test('OpenAPI document is served', async () => {
    const res = await require('supertest')(h.app).get('/api/v1/openapi.json');
    expect(res.body.openapi).toBe('3.0.3');
    expect(Object.keys(res.body.paths).length).toBeGreaterThan(40);
  });
});
