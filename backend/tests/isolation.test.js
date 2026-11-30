'use strict';
const { makeHarness, registerUser, zipOf } = require('./helpers');

describe('tenant isolation: users cannot touch each other\'s resources', () => {
  let h, a, b, bucket, file, database, deployment, instance;
  beforeAll(async () => {
    h = await makeHarness();
    a = await registerUser(h.app); b = await registerUser(h.app);
    const pid = a.project.id;
    bucket = (await a.post(`/api/v1/projects/${pid}/buckets`, { name: 'private-a' })).body.data;
    file = (await a.raw('post', `/api/v1/buckets/${bucket.id}/files`).attach('file', Buffer.from('secret'), 'secret.txt')).body.data;
    database = (await a.post(`/api/v1/projects/${pid}/databases`, { name: 'db-a' })).body.data;
    instance = (await a.post(`/api/v1/projects/${pid}/compute`, { name: 'vm-a', image: 'busybox:1.36' })).body.data;
    deployment = (await a.raw('post', `/api/v1/projects/${pid}/deployments`).field('name', 'app-a').field('runtime', 'static').field('sourceType', 'upload').attach('source', zipOf({ 'index.html': '<h1>a</h1>' }), 'src.zip')).body.data;
  });

  test('setup created all of A\'s resources', () => {
    expect(bucket.id && file.id && database.id && instance.id && deployment.id).toBeTruthy();
  });

  test('B gets 404 (not 403) for every one of A\'s resource ids', async () => {
    const urls = [
      ['get', `/api/v1/projects/${a.project.id}`], ['get', `/api/v1/projects/${a.project.id}/buckets`], ['get', `/api/v1/buckets/${bucket.id}`],
      ['get', `/api/v1/buckets/${bucket.id}/files`], ['get', `/api/v1/buckets/${bucket.id}/history`], ['get', `/api/v1/files/${file.id}/download`],
      ['delete', `/api/v1/files/${file.id}`], ['delete', `/api/v1/buckets/${bucket.id}`],
      ['get', `/api/v1/databases/${database.id}`], ['delete', `/api/v1/databases/${database.id}`], ['post', `/api/v1/databases/${database.id}/rotate-credentials`],
      ['get', `/api/v1/deployments/${deployment.id}`], ['get', `/api/v1/deployments/${deployment.id}/logs`], ['delete', `/api/v1/deployments/${deployment.id}`], ['post', `/api/v1/deployments/${deployment.id}/redeploy`],
      ['get', `/api/v1/compute/${instance.id}`], ['post', `/api/v1/compute/${instance.id}/stop`], ['delete', `/api/v1/compute/${instance.id}`],
      ['get', `/api/v1/projects/${a.project.id}/monitoring`], ['get', `/api/v1/projects/${a.project.id}/networking`], ['get', `/api/v1/tenants/${a.tenant.id}`],
    ];
    for (const [m, u] of urls) {
      const r = await b.raw(m, u).send({});
      expect([u, r.status]).toEqual([u, 404]);
    }
  });

  test('B cannot create resources inside A\'s project', async () => {
    const pid = a.project.id;
    expect((await b.post(`/api/v1/projects/${pid}/buckets`, { name: 'evil' })).status).toBe(404);
    expect((await b.post(`/api/v1/projects/${pid}/databases`, { name: 'evil' })).status).toBe(404);
    expect((await b.post(`/api/v1/projects/${pid}/compute`, { name: 'evil', image: 'busybox:1.36' })).status).toBe(404);
    expect((await b.post(`/api/v1/projects/${pid}/members`, { email: b.body.email, role: 'project_admin' })).status).toBe(404);
  });

  test('B cannot attach A\'s database to B\'s own deployment', async () => {
    const r = await b.raw('post', `/api/v1/projects/${b.project.id}/deployments`).field('name', 'steal').field('runtime', 'static').field('sourceType', 'upload').field('databaseId', database.id).attach('source', zipOf({ 'index.html': 'x' }), 's.zip');
    expect(r.status).toBe(400);
  });

  test('B cannot map a domain to A\'s deployment', async () => {
    const r = await b.post(`/api/v1/projects/${b.project.id}/domains`, { hostname: 'evil.example.com', deploymentId: deployment.id });
    expect(r.status).toBe(400);
  });

  test('listings only show the caller\'s own data', async () => {
    expect((await b.get('/api/v1/projects')).body.data.map((p) => p.id)).toEqual([b.project.id]);
    expect((await b.get(`/api/v1/projects/${b.project.id}/buckets`)).body.data).toHaveLength(0);
  });

  test('malformed ids are rejected without errors', async () => {
    expect((await a.get('/api/v1/buckets/not-a-uuid')).status).toBe(404);
    expect((await a.get("/api/v1/deployments/1';DROP TABLE users;--")).status).toBe(404);
  });

  test('project_member role can read but not create or delete; removal revokes access', async () => {
    const m = await registerUser(h.app);
    expect((await a.post(`/api/v1/projects/${a.project.id}/members`, { email: m.body.email, role: 'project_member' })).status).toBe(201);
    expect((await m.get(`/api/v1/buckets/${bucket.id}`)).status).toBe(200);
    expect((await m.post(`/api/v1/projects/${a.project.id}/buckets`, { name: 'nope-nope' })).status).toBe(403);
    expect((await m.del(`/api/v1/buckets/${bucket.id}`)).status).toBe(403);
    expect((await m.post(`/api/v1/databases/${database.id}/rotate-credentials`, {})).status).toBe(403);
    expect((await m.get(`/api/v1/projects/${a.project.id}/members`)).status).toBe(200);
    expect((await m.get(`/api/v1/tenants/${a.tenant.id}`)).status).toBe(404); // no workspace-level access
    expect((await a.del(`/api/v1/projects/${a.project.id}/members/${m.user.id}`)).status).toBe(200);
    expect((await m.get(`/api/v1/buckets/${bucket.id}`)).status).toBe(404);
  });

  test('no response ever contains encrypted secrets or the physical bucket name', async () => {
    const d = JSON.stringify((await a.get(`/api/v1/databases/${database.id}`)).body);
    expect(d).not.toMatch(/secret_encrypted|v1:/);
    expect(JSON.stringify((await a.get(`/api/v1/buckets/${bucket.id}`)).body)).not.toContain('physical_name');
    expect(JSON.stringify((await a.get(`/api/v1/deployments/${deployment.id}`)).body)).not.toContain('env_encrypted');
  });
});
