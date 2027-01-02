'use strict';
const path = require('path');
const crypto = require('crypto');
const { Readable } = require('stream');
const AdmZip = require('adm-zip');
const request = require('supertest');
const { newDb, DataType } = require('pg-mem');
const { wrap } = require('../src/db');
const { runMigrations } = require('../src/db/migrate');
const { createApp } = require('../src/app');

class FakeStorage {
  constructor() { this.buckets = new Map(); }
  async ensureBucket(n) { if (!this.buckets.has(n)) this.buckets.set(n, new Map()); }
  async removeBucket(n) { this.buckets.delete(n); }
  async put(b, k, body, size, ct) { await this.ensureBucket(b); this.buckets.get(b).set(k, { body: Buffer.from(body), ct }); }
  async get(b, k) { const o = this.buckets.get(b) && this.buckets.get(b).get(k); if (!o) throw Object.assign(new Error('NoSuchKey'), { code: 'NoSuchKey' }); return Readable.from([o.body]); }
  async remove(b, k) { this.buckets.get(b) && this.buckets.get(b).delete(k); }
  async presignGet(b, k, s) { return `http://localhost:9000/${b}/${k}?X-Amz-Expires=${s}&X-Amz-Signature=fake`; }
  async ping() { return true; }
  has(b, k) { return !!(this.buckets.get(b) && this.buckets.get(b).has(k)); }
}
class FakeProvisioner {
  constructor() { this.dbs = new Map(); this.fail = false; }
  async create({ dbName, user, password }) { if (this.fail) throw new Error('boom'); this.dbs.set(dbName, { user, password }); }
  async setPassword({ user, password }) { for (const v of this.dbs.values()) if (v.user === user) v.password = password; }
  async drop({ dbName }) { this.dbs.delete(dbName); }
  async size() { return 8192; }
  async ping() { return true; }
}
class FakeQueue { constructor() { this.jobs = []; } async add(name, data) { this.jobs.push({ name, data }); } }

async function makeDb() {
  const mem = newDb();
  mem.public.registerFunction({ name: 'gen_random_uuid', returns: DataType.uuid, implementation: () => crypto.randomUUID(), impure: true });
  const { Pool } = mem.adapters.createPg();
  const db = wrap(new Pool());
  await runMigrations(db, path.resolve(__dirname, '../../database'));
  return db;
}

async function makeHarness() {
  const db = await makeDb();
  const storage = new FakeStorage(); const provisioner = new FakeProvisioner();
  const queues = { deployments: new FakeQueue(), compute: new FakeQueue() };
  const dns = { resolveTxt: async () => { throw new Error('ENOTFOUND'); } };
  const deps = { db, storage, provisioner, queues, dns };
  const app = createApp(deps);
  return { app, deps, db, storage, provisioner, queues, dns };
}

let n = 0;
async function registerUser(app, overrides = {}) {
  n += 1;
  const body = { email: `user${n}-${Date.now()}@example.com`, password: 'CorrectHorse42', fullName: `Test User ${n}`, ...overrides };
  const agent = request.agent(app);
  const res = await agent.post('/api/v1/auth/register').send(body);
  if (res.status !== 201) throw new Error('register failed ' + JSON.stringify(res.body));
  const token = res.body.data.accessToken;
  const auth = (r) => r.set('Authorization', `Bearer ${token}`);
  return { agent, token, body, user: res.body.data.user, tenant: res.body.data.tenant, project: res.body.data.project, get: (u) => auth(request(app).get(u)), post: (u, b) => auth(request(app).post(u)).send(b), patch: (u, b) => auth(request(app).patch(u)).send(b), put: (u, b) => auth(request(app).put(u)).send(b), del: (u) => auth(request(app).delete(u)), raw: (m, u) => auth(request(app)[m](u)) };
}
async function makeAdmin(h) {
  const u = await registerUser(h.app);
  await h.db.query("UPDATE users SET role='super_admin' WHERE id=$1", [u.user.id]);
  return u;
}

function zipOf(files) {
  const z = new AdmZip();
  for (const [name, content] of Object.entries(files)) z.addFile(name, Buffer.from(content));
  return z.toBuffer();
}
module.exports = { makeHarness, registerUser, makeAdmin, FakeStorage, FakeProvisioner, FakeQueue, makeDb, zipOf };
