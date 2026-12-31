'use strict';
const { one } = require('../db');
const { decryptJson } = require('../utils/crypto');
const { config } = require('../config');

const IDLE_CMD = { 'node:20-alpine': ['tail', '-f', '/dev/null'], 'python:3.12-alpine': ['tail', '-f', '/dev/null'], 'busybox:1.36': ['tail', '-f', '/dev/null'] };
// Minimal capabilities some stock images need to drop privileges (e.g. redis). Everything else stays dropped.
const COMPUTE_CAPS = ['CHOWN', 'SETUID', 'SETGID', 'FOWNER', 'DAC_OVERRIDE'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function processCompute(deps, { action, instanceId }) {
  const { db, driver } = deps;
  const inst = await one(db, 'SELECT * FROM compute_instances WHERE id=$1', [instanceId]);
  if (!inst) return { skipped: true };
  const set = (status, msg) => db.query('UPDATE compute_instances SET status=$1,status_message=$2,updated_at=now() WHERE id=$3', [status, msg || null, inst.id]);
  try {
    switch (action) {
      case 'create': {
        await set('creating');
        await driver.ensureImage(inst.image);
        const name = `uc-vm-${inst.id.slice(0, 8)}`;
        await driver.remove(name);
        const cmd = inst.command ? inst.command.split(/\s+/).filter(Boolean) : IDLE_CMD[inst.image];
        await driver.run({ name, image: inst.image, cmd, env: decryptJson(inst.env_encrypted), labels: { 'uc.managed': 'true', 'uc.kind': 'compute', 'uc.id': inst.id, 'uc.tenant': inst.tenant_id }, memoryMb: inst.memory_limit_mb, cpus: Number(inst.cpu_limit), readonlyRootfs: false, capAdd: COMPUTE_CAPS, network: config.apps.network });
        await db.query('UPDATE compute_instances SET container_ref=$1 WHERE id=$2', [name, inst.id]);
        await sleep(deps.settleMs ?? 1500);
        const st = await driver.inspect(name);
        if (st.running) await set('running'); else await set('failed', `Container exited immediately (code ${st.exitCode}). Provide a command that keeps running.`);
        break;
      }
      case 'start': await driver.start(inst.container_ref); await set('running'); break;
      case 'stop': await driver.stop(inst.container_ref); await set('stopped'); break;
      case 'restart': await driver.restart(inst.container_ref); await set('running'); break;
      case 'delete':
        if (inst.container_ref) await driver.remove(inst.container_ref);
        await db.query('DELETE FROM compute_instances WHERE id=$1', [inst.id]);
        break;
      default: return { skipped: true };
    }
    return { ok: true };
  } catch (e) {
    if (action !== 'delete') await set('failed', e.message.slice(0, 300)); else await set('failed', 'Delete failed: ' + e.message.slice(0, 200));
    return { ok: false, error: e.message };
  }
}
module.exports = { processCompute };
