'use strict';
const { makeHarness, registerUser } = require('./helpers');

describe('storage module', () => {
  let h, u, bucket;
  beforeAll(async () => {
    h = await makeHarness(); u = await registerUser(h.app);
    bucket = (await u.post(`/api/v1/projects/${u.project.id}/buckets`, { name: 'assets' })).body.data;
  });
  const up = (name, content, prefix) => { const r = u.raw('post', `/api/v1/buckets/${bucket.id}/files`).attach('file', Buffer.from(content), name); return prefix ? r.field('prefix', prefix) : r; };

  test('bucket names are validated and unique per project', async () => {
    expect((await u.post(`/api/v1/projects/${u.project.id}/buckets`, { name: 'Bad Name!' })).status).toBe(400);
    expect((await u.post(`/api/v1/projects/${u.project.id}/buckets`, { name: 'assets' })).status).toBe(409);
  });

  test('upload, folder-style listing, download and size tracking', async () => {
    expect((await up('a.txt', 'hello')).status).toBe(201);
    expect((await up('b.txt', 'world!!', 'docs/2026')).status).toBe(201);
    const root = (await u.get(`/api/v1/buckets/${bucket.id}/files`)).body.data;
    expect(root.folders).toEqual(['docs']);
    expect(root.files.map((f) => f.name)).toEqual(['a.txt']);
    const sub = (await u.get(`/api/v1/buckets/${bucket.id}/files?prefix=docs/2026`)).body.data;
    expect(sub.files[0]).toMatchObject({ name: 'b.txt', size_bytes: 7 });
    const info = (await u.get(`/api/v1/buckets/${bucket.id}`)).body.data;
    expect(info).toMatchObject({ file_count: 2, size_bytes: 12 });
    const dl = await u.get(`/api/v1/files/${root.files[0].id}/download`);
    expect(dl.status).toBe(200);
    expect(dl.headers['content-disposition']).toMatch(/attachment/);
    expect(dl.text).toBe('hello');
  });

  test('overwriting a file replaces it without double counting', async () => {
    await up('a.txt', 'hello world');
    expect((await u.get(`/api/v1/buckets/${bucket.id}`)).body.data.size_bytes).toBe(11 + 7);
  });

  test('path traversal and odd names are rejected', async () => {
    expect((await up('x.txt', 'x', '../../etc')).status).toBe(400);
    expect((await u.get(`/api/v1/buckets/${bucket.id}/files?prefix=a/../b`)).status).toBe(400);
    expect((await up('bad<name>.txt', 'x')).status).toBe(400);
  });

  test('signed URLs are time-limited and logged; history lists uploads and downloads', async () => {
    const f = (await u.get(`/api/v1/buckets/${bucket.id}/files`)).body.data.files[0];
    const s = await u.post(`/api/v1/files/${f.id}/signed-url`, { expiresInSeconds: 120 });
    expect(s.body.data.url).toContain('X-Amz-Expires=120');
    expect((await u.post(`/api/v1/files/${f.id}/signed-url`, { expiresInSeconds: 5 })).status).toBe(400);
    const hist = (await u.get(`/api/v1/buckets/${bucket.id}/history`)).body.data.map((e) => e.action);
    expect(hist).toEqual(expect.arrayContaining(['upload', 'download', 'signed_url']));
  });

  test('private buckets are not publicly readable; public-read buckets are, sandboxed', async () => {
    const request = require('supertest');
    const f = (await u.get(`/api/v1/buckets/${bucket.id}/files`)).body.data.files[0];
    expect((await request(h.app).get(`/api/v1/public/${bucket.id}/${f.name}`)).status).toBe(404);
    expect((await u.patch(`/api/v1/buckets/${bucket.id}`, { visibility: 'public-read' })).status).toBe(200);
    const r = await request(h.app).get(`/api/v1/public/${bucket.id}/${f.name}`);
    expect(r.status).toBe(200);
    expect(r.headers['content-security-policy']).toMatch(/sandbox/);
    expect((await request(h.app).get(`/api/v1/public/${bucket.id}/docs/../a.txt`)).status).not.toBe(200);
  });

  test('storage quota is enforced per tenant', async () => {
    const r = await u.raw('post', `/api/v1/buckets/${bucket.id}/files`).attach('file', Buffer.alloc(1024 * 1024 + 10), 'big.bin');
    expect(r.status).toBe(402);
    expect(r.body.error.code).toBe('QUOTA_EXCEEDED');
  });

  test('deleting a file and a bucket (force) removes data from object storage', async () => {
    const files = (await u.get(`/api/v1/buckets/${bucket.id}/files`)).body.data.files;
    expect((await u.del(`/api/v1/files/${files[0].id}`)).status).toBe(200);
    expect((await u.del(`/api/v1/buckets/${bucket.id}`)).status).toBe(409);
    expect((await u.del(`/api/v1/buckets/${bucket.id}?force=true`)).status).toBe(200);
    expect(h.storage.buckets.size).toBe(0);
  });
});
