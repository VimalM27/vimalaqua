'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { one, many } = require('../db');
const { decryptJson, decrypt } = require('../utils/crypto');
const { safeExtract, projectRoot, validateSource, dockerfileFor, ValidationError } = require('./source');

const MAX_BUILD_LOG_LINES = 4000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function withTimeout(promise, ms, label) {
  let t;
  return Promise.race([promise, new Promise((_, rej) => { t = setTimeout(() => rej(new Error(`${label} timed out after ${Math.round(ms / 1000)}s`)), ms); })]).finally(() => clearTimeout(t));
}

async function streamToBuffer(stream, limit) {
  const chunks = []; let n = 0;
  for await (const c of stream) { n += c.length; if (n > limit) throw new ValidationError('Stored source is too large'); chunks.push(c); }
  return Buffer.concat(chunks);
}

function httpHealth({ host, port, path: p = '/', timeoutMs = 3000 }) {
  return new Promise((resolve) => {
    const req = http.get({ host, port, path: p, timeout: timeoutMs }, (res) => { res.resume(); resolve({ ok: res.statusCode < 500, status: res.statusCode }); });
    req.on('timeout', () => { req.destroy(); resolve({ ok: false, error: 'timeout' }); });
    req.on('error', (e) => resolve({ ok: false, error: e.code || e.message }));
  });
}

async function waitHealthy(deps, { host, port, timeoutMs }) {
  const check = deps.httpHealth || httpHealth;
  const end = Date.now() + timeoutMs;
  let last = { ok: false, error: 'not started' }; let attempts = 0;
  while (Date.now() < end) {
    attempts++;
    const st = await deps.driver.inspect(host);
    if (!st.exists || (!st.running && !st.restarting)) return { ok: false, attempts, error: `Container stopped (exit code ${st.exitCode})` };
    last = await check({ host, port });
    if (last.ok) return { ...last, attempts };
    await sleep(deps.healthIntervalMs || 2000);
  }
  return { ...last, ok: false, attempts, error: last.error || `Health check failed (HTTP ${last.status})` };
}

function traefikLabels(dep, hosts, cfg) {
  const n = `app-${dep.slug}`;
  const labels = {
    'traefik.enable': 'true', 'traefik.docker.network': cfg.apps.network,
    [`traefik.http.routers.${n}.rule`]: hosts.map((h) => `Host(\`${h}\`)`).join(' || '),
    [`traefik.http.routers.${n}.entrypoints`]: cfg.apps.tlsEnabled ? 'websecure' : 'web',
    [`traefik.http.services.${n}.loadbalancer.server.port`]: String(dep.internal_port),
    'uc.managed': 'true', 'uc.kind': 'deployment', 'uc.id': dep.id, 'uc.tenant': dep.tenant_id,
  };
  if (cfg.apps.tlsEnabled) labels[`traefik.http.routers.${n}.tls.certresolver`] = cfg.apps.certResolver;
  return labels;
}

async function buildEnv(db, dep) {
  const env = { ...decryptJson(dep.env_encrypted) };
  env.PORT = String(dep.internal_port);
  if (dep.runtime === 'node') env.NODE_ENV = 'production';
  if (dep.database_id) {
    // Re-verify ownership at deploy time: the database must belong to the same project and tenant.
    const d = await one(db, `SELECT d.db_name,d.db_user,m.secret_encrypted FROM databases d JOIN database_credentials_metadata m ON m.database_id=d.id
                             WHERE d.id=$1 AND d.project_id=$2 AND d.tenant_id=$3 AND d.status='ready'`, [dep.database_id, dep.project_id, dep.tenant_id]);
    if (!d) throw new ValidationError('The attached database no longer exists in this project');
    const { config } = require('../config');
    const pw = decrypt(d.secret_encrypted);
    const h = config.userDb.internalHost; const pt = config.userDb.internalPort;
    Object.assign(env, { DATABASE_URL: `postgresql://${d.db_user}:${encodeURIComponent(pw)}@${h}:${pt}/${d.db_name}`, PGHOST: h, PGPORT: String(pt), PGDATABASE: d.db_name, PGUSER: d.db_user, PGPASSWORD: pw });
  }
  return env;
}

// Starts a container for an already-built image, waits until healthy, returns its name. Removes it again on failure.
async function launch(deps, dep, image, version, log) {
  const { db, driver, config } = deps;
  const hosts = [`${dep.slug}.${config.apps.domain}`, ...(await many(db, "SELECT hostname FROM domains WHERE deployment_id=$1 AND status='verified'", [dep.id])).map((d) => d.hostname)];
  const name = `uc-app-${dep.slug}-v${version}`;
  await driver.remove(name);
  await driver.run({
    name, image, env: await buildEnv(db, dep), labels: traefikLabels(dep, hosts, config), memoryMb: dep.memory_limit_mb, cpus: Number(dep.cpu_limit),
    readonlyRootfs: true, network: config.apps.network,
  });
  log('deploy', `Container ${name} started. Waiting for health check on port ${dep.internal_port}...`);
  const health = await waitHealthy(deps, { host: name, port: dep.internal_port, timeoutMs: config.apps.healthTimeoutMs });
  if (!health.ok) {
    try { const l = await driver.logs(name, { tail: 40 }); l.forEach((x) => log('deploy', x.line, 'warn')); } catch (_) { /* ignore */ }
    await driver.remove(name);
    throw new Error(`Health check failed: ${health.error}`);
  }
  log('deploy', `Health check passed (HTTP ${health.status}) after ${health.attempts} attempt(s)`);
  return { name, health };
}

async function processDeployment(deps, { deploymentId, runId }) {
  const { db, driver, storage, config } = deps;
  const dep = await one(db, 'SELECT * FROM deployments WHERE id=$1', [deploymentId]);
  const run = await one(db, 'SELECT * FROM deployment_runs WHERE id=$1 AND deployment_id=$2', [runId, deploymentId]);
  if (!dep || !run) return { skipped: true };

  let lines = 0;
  const log = async (stream, message, level = 'info') => {
    if (stream === 'build') { if (lines > MAX_BUILD_LOG_LINES) return; if (++lines === MAX_BUILD_LOG_LINES) message = 'Build log truncated'; }
    await db.query('INSERT INTO deployment_logs (deployment_id,run_id,stream,level,message) VALUES ($1,$2,$3,$4,$5)', [deploymentId, runId, stream, level, String(message).slice(0, 4000)]);
  };
  const setStatus = async (status, msg) => {
    await db.query('UPDATE deployments SET status=$1, status_message=$2, updated_at=now() WHERE id=$3', [status, msg || null, deploymentId]);
    await db.query('UPDATE deployment_runs SET status=$1 WHERE id=$2', [status, runId]);
  };

  const workdir = fs.mkdtempSync(path.join(os.tmpdir(), 'uc-build-'));
  const tag = `uc-app/${dep.slug}:v${run.version}`;
  try {
    await withTimeout((async () => {
      await setStatus('building');
      await log('system', `Starting deployment v${run.version} (${dep.runtime})`);

      // 1. SOURCE
      const raw = path.join(workdir, 'raw');
      if (dep.source_type === 'upload') {
        await log('build', 'Fetching uploaded source archive');
        const buf = await streamToBuffer(await storage.get(config.minio.systemBucket, run.source_key), config.limits.maxSourceZipBytes);
        safeExtract(buf, raw, { maxBytes: config.limits.maxExtractedBytes, maxFiles: config.limits.maxExtractedFiles });
      } else {
        await log('build', `Cloning ${dep.source_ref}${dep.branch ? ' (' + dep.branch + ')' : ''}`);
        await (deps.gitClone || require('./source').gitClone)({ url: dep.source_ref, branch: dep.branch, dest: raw });
      }
      const ctx = projectRoot(raw);

      // 2. VALIDATION
      await log('build', 'Validating source for runtime: ' + dep.runtime);
      validateSource(ctx, dep.runtime, dep.entrypoint);
      const df = dockerfileFor(dep.runtime, { entrypoint: dep.entrypoint, ignoreScripts: config.apps.npmIgnoreScripts });
      fs.writeFileSync(path.join(ctx, 'Dockerfile'), df.dockerfile);
      for (const [n, c] of Object.entries(df.files)) fs.writeFileSync(path.join(ctx, n), c);

      // 3-4. BUILD JOB -> DOCKER IMAGE
      await log('build', `Building image ${tag}`);
      await driver.buildImage({ contextDir: ctx, tag, memoryMb: config.apps.buildMemoryMb, timeoutMs: config.apps.buildTimeoutMs, labels: { 'uc.managed': 'true', 'uc.id': dep.id }, onLog: (l, lvl) => log('build', l, lvl || 'info') });

      // 5-8. CONTAINER CREATION -> HEALTH CHECK -> ROUTING
      await setStatus('deploying');
      const { name, health } = await launch(deps, dep, tag, run.version, log);
      const previous = dep.container_ref; const previousImage = dep.current_image;
      if (previous && previous !== name) { await driver.remove(previous); await log('deploy', `Removed previous container ${previous}`); }
      if (previousImage && previousImage !== tag) await driver.removeImage(previousImage);

      await db.query("UPDATE deployments SET status='running', status_message=NULL, current_image=$1, container_ref=$2, last_health=$3, updated_at=now() WHERE id=$4", [tag, name, JSON.stringify({ ok: true, status: health.status, at: new Date().toISOString() }), deploymentId]);
      await db.query("UPDATE deployment_runs SET status='running', image=$1, finished_at=now() WHERE id=$2", [tag, runId]);
      await log('system', `Deployment live at ${dep.public_url}`);
    })(), config.apps.pipelineTimeoutMs, 'Deployment');
    return { ok: true };
  } catch (e) {
    const msg = e instanceof ValidationError || /Health check|timed out|Build/.test(e.message) ? e.message : `Deployment failed: ${e.message}`;
    await log('system', msg, 'error').catch(() => {});
    await db.query("UPDATE deployment_runs SET status='failed', error=$1, finished_at=now() WHERE id=$2", [msg.slice(0, 1000), runId]);
    // A failed redeploy must not take down a version that is still serving traffic.
    let keepPrevious = false;
    if (dep.container_ref) { try { keepPrevious = (await driver.inspect(dep.container_ref)).running; } catch (_) { /* ignore */ } }
    if (keepPrevious) await db.query("UPDATE deployments SET status='running', status_message=$1, updated_at=now() WHERE id=$2", [`Last deployment failed: ${msg}`.slice(0, 500), deploymentId]);
    else await db.query("UPDATE deployments SET status='failed', status_message=$1, updated_at=now() WHERE id=$2", [msg.slice(0, 500), deploymentId]);
    await driver.removeImage(tag).catch(() => {});
    return { ok: false, error: msg };
  } finally {
    fs.rmSync(workdir, { recursive: true, force: true });
  }
}

async function handleAction(deps, job) {
  const { db, driver, storage, config } = deps;
  const dep = await one(db, 'SELECT * FROM deployments WHERE id=$1', [job.deploymentId]);
  if (!dep) return { skipped: true };
  const sys = (m, level = 'info') => db.query("INSERT INTO deployment_logs (deployment_id,stream,level,message) VALUES ($1,'system',$2,$3)", [dep.id, level, m]);
  const setStatus = (s, m) => db.query('UPDATE deployments SET status=$1,status_message=$2,updated_at=now() WHERE id=$3', [s, m || null, dep.id]);

  switch (job.action) {
    case 'stop':
      if (dep.container_ref) await driver.stop(dep.container_ref);
      await setStatus('stopped'); await sys('Application stopped'); return { ok: true };
    case 'start':
    case 'restart': {
      if (!dep.container_ref) { await setStatus('failed', 'No container exists. Redeploy the application.'); return { ok: false }; }
      if (job.action === 'start') await driver.start(dep.container_ref); else await driver.restart(dep.container_ref);
      const h = await waitHealthy(deps, { host: dep.container_ref, port: dep.internal_port, timeoutMs: config.apps.healthTimeoutMs });
      await db.query('UPDATE deployments SET last_health=$1 WHERE id=$2', [JSON.stringify({ ok: h.ok, status: h.status, at: new Date().toISOString() }), dep.id]);
      if (h.ok) { await setStatus('running'); await sys(`Application ${job.action === 'start' ? 'started' : 'restarted'}`); } else { await setStatus('failed', h.error); await sys(`${job.action} failed: ${h.error}`, 'error'); }
      return { ok: h.ok };
    }
    case 'reroute': {
      // Docker labels are immutable, so routing changes (custom domains) recreate the container from the existing image.
      if (!dep.current_image || !dep.container_ref || dep.status !== 'running') return { skipped: true };
      const version = dep.deploy_count; const n = Date.now() % 100000;
      const out = await launch(deps, dep, dep.current_image, `${version}r${n}`, (s, m, l) => sys(m, l)).catch(async (e) => { await sys('Routing update failed: ' + e.message, 'error'); return null; });
      if (out) { await driver.remove(dep.container_ref); await db.query('UPDATE deployments SET container_ref=$1 WHERE id=$2', [out.name, dep.id]); await sys('Routing updated'); }
      return { ok: !!out };
    }
    case 'logs': {
      if (!dep.container_ref) return { skipped: true };
      const since = dep.logs_synced_at;
      const lines = await driver.logs(dep.container_ref, { since, tail: 300 });
      const cutoff = since ? new Date(since).getTime() : 0;
      for (const l of lines) {
        const m = /^(\S+Z)\s(.*)$/.exec(l.line);
        const ts = m ? new Date(m[1]).getTime() : Date.now();
        if (ts <= cutoff) continue;
        await db.query('INSERT INTO deployment_logs (deployment_id,stream,level,message) VALUES ($1,$2,$3,$4)', [dep.id, 'runtime', l.stream === 'stderr' ? 'warn' : 'info', (m ? m[2] : l.line).slice(0, 4000)]);
      }
      await db.query('UPDATE deployments SET logs_synced_at=now() WHERE id=$1', [dep.id]);
      return { ok: true };
    }
    case 'delete': {
      for (const c of await driver.listByLabel(`uc.id=${dep.id}`)) await driver.remove(c.id);
      if (dep.container_ref) await driver.remove(dep.container_ref);
      if (dep.current_image) await driver.removeImage(dep.current_image);
      for (const r of await many(db, 'SELECT source_key FROM deployment_runs WHERE deployment_id=$1 AND source_key IS NOT NULL', [dep.id])) {
        try { await storage.remove(config.minio.systemBucket, r.source_key); } catch (_) { /* best effort */ }
      }
      await db.query('DELETE FROM deployments WHERE id=$1', [dep.id]);
      return { ok: true };
    }
    default: return { skipped: true };
  }
}

module.exports = { processDeployment, handleAction, traefikLabels, waitHealthy, httpHealth, withTimeout };
