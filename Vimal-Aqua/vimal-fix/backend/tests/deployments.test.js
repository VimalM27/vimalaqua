'use strict';
const AdmZip = require('adm-zip');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { makeHarness, registerUser, zipOf } = require('./helpers');
const { config } = require('../src/config');
const { processDeployment, handleAction, traefikLabels } = require('../src/workers/pipeline');
const { processCompute } = require('../src/workers/compute');
const { collectStats } = require('../src/workers/maintenance');
const { safeExtract, validateSource, dockerfileFor, ValidationError } = require('../src/workers/source');

class FakeDriver {
  constructor() { this.containers = new Map(); this.images = new Set(); this.builds = []; this.failBuild = null; this.crashOnStart = false; }
  async ensureImage() {}
  async buildImage({ contextDir, tag, onLog }) {
    this.builds.push({ tag, dockerfile: fs.readFileSync(path.join(contextDir, 'Dockerfile'), 'utf8'), files: fs.readdirSync(contextDir) });
    onLog('Step 1/3 : FROM base');
    if (this.failBuild) { onLog(this.failBuild, 'error'); throw new Error(this.failBuild); }
    this.images.add(tag);
  }
  async run(spec) { this.containers.set(spec.name, { spec, running: !this.crashOnStart, exitCode: this.crashOnStart ? 1 : 0 }); return spec.name; }
  async start(n) { this.containers.get(n).running = true; }
  async stop(n) { const c = this.containers.get(n); if (c) c.running = false; }
  async restart(n) { this.containers.get(n).running = true; }
  async remove(n) { this.containers.delete(n); }
  async removeImage(t) { this.images.delete(t); }
  async inspect(n) { const c = this.containers.get(n); return c ? { exists: true, running: c.running, exitCode: c.exitCode } : { exists: false, running: false }; }
  async stats() { return { cpuPercent: 1.5, memUsageBytes: 10 * 1024 * 1024, memLimitBytes: 256 * 1024 * 1024, memPercent: 3.9 }; }
  async logs() { return [{ stream: 'stdout', line: '2026-01-01T00:00:00.000000000Z listening on 8080' }]; }
  async listByLabel(l) { const id = l.split('=')[1]; return [...this.containers.entries()].filter(([, c]) => c.spec.labels && c.spec.labels['uc.id'] === id).map(([n]) => ({ id: n })); }
}

async function setup() {
  const h = await makeHarness();
  const u = await registerUser(h.app);
  const driver = new FakeDriver();
  const deps = { db: h.db, storage: h.storage, driver, config, httpHealth: async () => ({ ok: true, status: 200 }), healthIntervalMs: 1, settleMs: 1 };
  const create = (name, runtime, files, extra = {}) => {
    let r = u.raw('post', `/api/v1/projects/${u.project.id}/deployments`).field('name', name).field('runtime', runtime).field('sourceType', 'upload');
    for (const [k, v] of Object.entries(extra)) r = r.field(k, v);
    return r.attach('source', zipOf(files), 'src.zip');
  };
  const runJob = async () => { const j = h.queues.deployments.jobs.shift(); return processDeployment(deps, j.data); };
  return { h, u, driver, deps, create, runJob };
}

describe('deployment pipeline: source -> validation -> build -> container -> health -> routing -> URL', () => {
  test('static site deploys end to end and gets a unique public URL', async () => {
    const { h, u, driver, create, runJob } = await setup();
    const res = await create('site', 'static', { 'index.html': '<h1>hi</h1>' });
    expect(res.status).toBe(201);
    expect(res.body.data.status).toBe('pending');
    expect(res.body.data.public_url).toMatch(/^http:\/\/site-[0-9a-f]{6}\.apps\.localhost:8000$/);
    expect(h.queues.deployments.jobs[0].name).toBe('deploy');
    expect((await runJob()).ok).toBe(true);
    const d = (await u.get(`/api/v1/deployments/${res.body.data.id}`)).body.data;
    expect(d.status).toBe('running');
    expect(d.runs[0]).toMatchObject({ version: 1, status: 'running' });
    expect(d.last_health.ok).toBe(true);
    const [name, c] = [...driver.containers.entries()][0];
    expect(c.spec).toMatchObject({ readonlyRootfs: true, memoryMb: 256, network: 'unifiedcloud_apps' });
    expect(c.spec.labels[`traefik.http.routers.app-${d.slug}.rule`]).toContain(`${d.slug}.apps.localhost`);
    expect(c.spec.labels['traefik.docker.network']).toBe('unifiedcloud_apps');
    expect(name).toContain(d.slug);
    const logs = (await u.get(`/api/v1/deployments/${d.id}/logs`)).body.data.logs;
    expect(logs.map((l) => l.stream)).toEqual(expect.arrayContaining(['system', 'build', 'deploy']));
    expect(h.storage.has('uc-system', `sources/${d.id}/v1.zip`)).toBe(true);
  });

  test('user-supplied Dockerfiles are ignored: the platform template is always used', async () => {
    const { driver, create, runJob } = await setup();
    await create('evil', 'node', { 'package.json': '{"scripts":{"start":"node i.js"}}', 'Dockerfile': 'FROM evil\nUSER root', 'i.js': '1' });
    await runJob();
    expect(driver.builds[0].dockerfile).toContain('USER node');
    expect(driver.builds[0].dockerfile).not.toContain('evil');
  });

  test('validation failures mark the run failed with a clear message and start nothing', async () => {
    const { u, driver, create, runJob, h } = await setup();
    const res = await create('broken', 'static', { 'readme.txt': 'no index' });
    const out = await runJob();
    expect(out.ok).toBe(false);
    const d = (await u.get(`/api/v1/deployments/${res.body.data.id}`)).body.data;
    expect(d.status).toBe('failed');
    expect(d.status_message).toMatch(/index\.html/);
    expect(driver.containers.size).toBe(0);
    expect((await h.db.query("SELECT COUNT(*) AS c FROM deployment_runs WHERE status='failed'")).rows[0].c).toBeTruthy();
  });

  test('build errors and failed health checks fail the deployment and clean up', async () => {
    const s = await setup();
    s.driver.failBuild = 'npm ERR! missing script: build';
    const r1 = await s.create('b1', 'react', { 'package.json': '{"scripts":{"build":"x"}}' });
    expect((await s.runJob()).ok).toBe(false);
    expect((await s.u.get(`/api/v1/deployments/${r1.body.data.id}`)).body.data.status).toBe('failed');
    s.driver.failBuild = null; s.driver.crashOnStart = true;
    const r2 = await s.create('b2', 'static', { 'index.html': 'x' });
    expect((await s.runJob()).ok).toBe(false);
    expect(s.driver.containers.size).toBe(0);
    expect((await s.u.get(`/api/v1/deployments/${r2.body.data.id}`)).body.data.status_message).toMatch(/Health check failed/);
  });

  test('redeploy keeps the old version serving when the new one fails; success replaces it', async () => {
    const s = await setup();
    const r = await s.create('app', 'static', { 'index.html': 'v1' });
    await s.runJob();
    const first = [...s.driver.containers.keys()][0];
    s.driver.failBuild = 'boom';
    expect((await s.u.post(`/api/v1/deployments/${r.body.data.id}/redeploy`, {})).status).toBe(202);
    await s.runJob();
    let d = (await s.u.get(`/api/v1/deployments/${r.body.data.id}`)).body.data;
    expect(d.status).toBe('running');
    expect(d.status_message).toMatch(/Last deployment failed/);
    expect([...s.driver.containers.keys()]).toEqual([first]);
    s.driver.failBuild = null;
    await s.u.post(`/api/v1/deployments/${r.body.data.id}/redeploy`, {});
    await s.runJob();
    d = (await s.u.get(`/api/v1/deployments/${r.body.data.id}`)).body.data;
    expect(d.runs.map((x) => x.version)).toEqual([3, 2, 1]);
    expect(s.driver.containers.has(first)).toBe(false);
    expect(s.driver.containers.size).toBe(1);
  });

  test('stop, start, restart, runtime-log sync and delete', async () => {
    const s = await setup();
    const r = await s.create('life', 'static', { 'index.html': 'x' });
    const id = r.body.data.id;
    await s.runJob();
    for (const [act, expected] of [['stop', 'stopped'], ['start', 'running'], ['restart', 'running']]) {
      expect((await s.u.post(`/api/v1/deployments/${id}/${act}`, {})).status).toBe(200);
      await handleAction(s.deps, s.h.queues.deployments.jobs.shift().data);
      expect((await s.u.get(`/api/v1/deployments/${id}`)).body.data.status).toBe(expected);
    }
    expect((await s.u.post(`/api/v1/deployments/${id}/start`, {})).status).toBe(409);
    await s.u.post(`/api/v1/deployments/${id}/runtime-logs/sync`, {});
    await handleAction(s.deps, s.h.queues.deployments.jobs.shift().data);
    expect((await s.u.get(`/api/v1/deployments/${id}/logs?stream=runtime`)).body.data.logs[0].message).toBe('listening on 8080');
    await s.u.del(`/api/v1/deployments/${id}`);
    await handleAction(s.deps, s.h.queues.deployments.jobs.shift().data);
    expect((await s.u.get(`/api/v1/deployments/${id}`)).status).toBe(404);
    expect(s.driver.containers.size).toBe(0);
    expect(s.h.storage.has('uc-system', `sources/${id}/v1.zip`)).toBe(false);
  });

  test('attached database credentials reach the container as env vars, never via the API', async () => {
    const s = await setup();
    const db = (await s.u.post(`/api/v1/projects/${s.u.project.id}/databases`, { name: 'main' })).body.data;
    const r = await s.create('withdb', 'static', { 'index.html': 'x' }, { databaseId: db.id, env: JSON.stringify({ FOO: 'bar' }) });
    expect(r.status).toBe(201);
    await s.runJob();
    const env = [...s.driver.containers.values()][0].spec.env;
    expect(env.DATABASE_URL).toContain(db.password);
    expect(env).toMatchObject({ FOO: 'bar', PGDATABASE: db.connection.database });
    expect(JSON.stringify((await s.u.get(`/api/v1/deployments/${r.body.data.id}`)).body)).not.toContain(db.password);
    expect((await s.u.del(`/api/v1/databases/${db.id}`)).status).toBe(409); // still attached
  });

  test('request validation: runtime, env names, GitHub URL, zip signature, quotas', async () => {
    const s = await setup();
    expect((await s.create('x1', 'ruby', { 'a': 'b' })).status).toBe(400);
    expect((await s.create('x2', 'static', { 'index.html': 'x' }, { env: JSON.stringify({ PORT: '1' }) })).status).toBe(400);
    const notZip = await s.u.raw('post', `/api/v1/projects/${s.u.project.id}/deployments`).field('name', 'x3').field('runtime', 'static').field('sourceType', 'upload').attach('source', Buffer.from('not a zip at all, definitely'), 'a.zip');
    expect(notZip.status).toBe(400);
    const bad = await s.u.raw('post', `/api/v1/projects/${s.u.project.id}/deployments`).field('name', 'x4').field('runtime', 'node').field('sourceType', 'github').field('repoUrl', 'https://evil.com/a/b');
    expect(bad.status).toBe(400);
    const file = await s.u.raw('post', `/api/v1/projects/${s.u.project.id}/deployments`).field('name', 'x5').field('runtime', 'node').field('sourceType', 'github').field('repoUrl', 'file:///etc');
    expect(file.status).toBe(400);
    const good = await s.u.raw('post', `/api/v1/projects/${s.u.project.id}/deployments`).field('name', 'gh').field('runtime', 'node').field('sourceType', 'github').field('repoUrl', 'https://github.com/octocat/Hello-World');
    expect(good.status).toBe(201);
    for (const n of ['q1', 'q2']) expect((await s.create(n, 'static', { 'index.html': 'x' })).status).toBe(201);
    expect((await s.create('q3', 'static', { 'index.html': 'x' })).status).toBe(402); // limit of 3
  });

  test('GitHub source is cloned through the injected, validated clone function', async () => {
    const s = await setup();
    const cloned = [];
    s.deps.gitClone = async ({ url, dest }) => { cloned.push(url); fs.mkdirSync(dest, { recursive: true }); fs.writeFileSync(path.join(dest, 'index.html'), 'hi'); };
    await s.u.raw('post', `/api/v1/projects/${s.u.project.id}/deployments`).field('name', 'gh').field('runtime', 'static').field('sourceType', 'github').field('repoUrl', 'https://github.com/octocat/Hello-World');
    expect((await s.runJob()).ok).toBe(true);
    expect(cloned).toEqual(['https://github.com/octocat/Hello-World']);
  });

  test('stats collector stores real driver stats and flags crashed apps', async () => {
    const s = await setup();
    const r = await s.create('mon', 'static', { 'index.html': 'x' });
    await s.runJob();
    await collectStats(s.deps);
    const m = (await s.u.get(`/api/v1/projects/${s.u.project.id}/monitoring`)).body.data;
    expect(m.deployments.running).toBe(1);
    expect(m.containers[0].stats.cpuPercent).toBe(1.5);
    expect(m.availability[0].healthy).toBe(true);
    [...s.driver.containers.values()][0].running = false;
    await collectStats(s.deps);
    expect((await s.u.get(`/api/v1/deployments/${r.body.data.id}`)).body.data.status).toBe('failed');
  });
});

describe('compute worker', () => {
  test('create -> running; idle default command; exits are reported honestly; delete removes the row', async () => {
    const { h, u, driver, deps } = await setup();
    const c = (await u.post(`/api/v1/projects/${u.project.id}/compute`, { name: 'box', image: 'busybox:1.36' })).body.data;
    await processCompute(deps, h.queues.compute.jobs.shift().data);
    const spec = [...driver.containers.values()][0].spec;
    expect(spec.cmd).toEqual(['tail', '-f', '/dev/null']);
    expect(spec.readonlyRootfs).toBe(false);
    expect((await u.get(`/api/v1/compute/${c.id}`)).body.data.status).toBe('running');
    driver.crashOnStart = true;
    const c2 = (await u.post(`/api/v1/projects/${u.project.id}/compute`, { name: 'dead', image: 'busybox:1.36' })).body.data;
    await processCompute(deps, h.queues.compute.jobs.shift().data);
    expect((await u.get(`/api/v1/compute/${c2.id}`)).body.data.status).toBe('failed');
    await u.del(`/api/v1/compute/${c.id}`);
    await processCompute(deps, h.queues.compute.jobs.shift().data);
    expect((await u.get(`/api/v1/compute/${c.id}`)).status).toBe(404);
  });
});

describe('source handling security', () => {
  const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'uc-t-'));
  const lim = { maxBytes: 1024 * 1024, maxFiles: 50 };
  test('zip-slip paths are rejected', () => {
    const z = new AdmZip(); z.addFile('ok.txt', Buffer.from('x')); z.addFile('../../evil.txt', Buffer.from('x'));
    const buf = z.toBuffer();
    // adm-zip normalises on add, so craft the entry name directly
    const raw = Buffer.from(buf); const idx = raw.indexOf('evil.txt');
    expect(() => { const dest = tmp(); const zz = new AdmZip(); const e = zz.addFile('a/evil.txt', Buffer.from('x')); e.entryName = '../../evil.txt'; safeExtract(zz.toBuffer(), dest, lim); }).toThrow(ValidationError);
    expect(idx).toBeGreaterThan(0);
  });
  test('symlinks, oversized and too-many-file archives are rejected', () => {
    const z = new AdmZip(); const e = z.addFile('link', Buffer.from('/etc/passwd')); e.attr = (0o120777 << 16) >>> 0;
    expect(() => safeExtract(z.toBuffer(), tmp(), lim)).toThrow(/symbolic link/);
    expect(() => safeExtract(zipOf2({ 'big.bin': 'x'.repeat(2048) }), tmp(), { maxBytes: 1000, maxFiles: 50 })).toThrow(/larger/);
    expect(() => safeExtract(zipOf2({ a: '1', b: '2', c: '3' }), tmp(), { maxBytes: 1e6, maxFiles: 2 })).toThrow(/more than/);
  });
  test('runtime validation and generated Dockerfiles', () => {
    const d = tmp();
    expect(() => validateSource(d, 'static')).toThrow(/index\.html/);
    fs.writeFileSync(path.join(d, 'requirements.txt'), 'flask');
    expect(() => validateSource(d, 'flask', 'app:app')).toThrow(/not found/);
    fs.writeFileSync(path.join(d, 'app.py'), 'app=1');
    expect(() => validateSource(d, 'flask', 'app:app')).not.toThrow();
    expect(() => validateSource(d, 'flask', 'app:app;rm -rf /')).toThrow();
    const f = dockerfileFor('flask', { entrypoint: 'app:app', ignoreScripts: true });
    expect(f.dockerfile).toContain('USER app');
    expect(dockerfileFor('react', { ignoreScripts: true }).dockerfile).toContain('--ignore-scripts');
    expect(dockerfileFor('static', {}).dockerfile).toContain('nginx-unprivileged');
  });
  test('Traefik labels route by host and enable TLS only when configured', () => {
    const l = traefikLabels({ id: 'i', slug: 's-1', internal_port: 3000, tenant_id: 't' }, ['s-1.apps.localhost'], config);
    expect(l['traefik.http.services.app-s-1.loadbalancer.server.port']).toBe('3000');
    expect(l['traefik.http.routers.app-s-1.entrypoints']).toBe('web');
    const t = traefikLabels({ id: 'i', slug: 's-1', internal_port: 3000, tenant_id: 't' }, ['a.com'], { apps: { ...config.apps, tlsEnabled: true } });
    expect(t['traefik.http.routers.app-s-1.tls.certresolver']).toBe('letsencrypt');
  });
});
function zipOf2(files) { return require('./helpers').zipOf(files); }

describe('networking & domains', () => {
  test('domain mapping requires DNS TXT verification', async () => {
    const s = await setup();
    const r = await s.create('web', 'static', { 'index.html': 'x' });
    await s.runJob();
    const dom = await s.u.post(`/api/v1/projects/${s.u.project.id}/domains`, { hostname: 'www.example.com', deploymentId: r.body.data.id });
    expect(dom.status).toBe(201);
    expect(dom.body.data.dnsInstructions.txt.name).toBe('_unifiedcloud-verify.www.example.com');
    expect((await s.u.post(`/api/v1/projects/${s.u.project.id}/domains`, { hostname: 'x.apps.localhost', deploymentId: r.body.data.id })).status).toBe(400);
    expect((await s.u.post(`/api/v1/domains/${dom.body.data.id}/verify`, {})).status).toBe(400);
    s.h.dns.resolveTxt = async () => [[dom.body.data.verification_token]];
    expect((await s.u.post(`/api/v1/domains/${dom.body.data.id}/verify`, {})).status).toBe(200);
    expect(s.h.queues.deployments.jobs.pop().name).toBe('reroute');
    const net = (await s.u.get(`/api/v1/projects/${s.u.project.id}/networking`)).body.data;
    expect(net.routes[0].domains).toEqual(['www.example.com']);
    expect(net.policies.find((p) => p.name.startsWith('Tenant-to-tenant')).status).toBe('not_enforced');
  });
});
