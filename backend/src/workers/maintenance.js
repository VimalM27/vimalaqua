'use strict';
const { many } = require('../db');
const { httpHealth } = require('./pipeline');

// Periodic jobs executed by the worker: real container stats, status reconciliation, usage snapshots.
async function collectStats(deps) {
  const { db, driver } = deps;
  for (const [table, isApp] of [['deployments', true], ['compute_instances', false]]) {
    for (const r of await many(db, `SELECT * FROM ${table} WHERE status='running' AND container_ref IS NOT NULL`)) {
      try {
        const st = await driver.inspect(r.container_ref);
        if (!st.exists || (!st.running && !st.restarting)) {
          const msg = st.exists ? `Container exited (code ${st.exitCode})` : 'Container no longer exists';
          await db.query(`UPDATE ${table} SET status=$1,status_message=$2,updated_at=now() WHERE id=$3`, [isApp ? 'failed' : 'stopped', msg, r.id]);
          continue;
        }
        const stats = await driver.stats(r.container_ref);
        await db.query(`UPDATE ${table} SET last_stats=$1,last_stats_at=now() WHERE id=$2`, [JSON.stringify(stats), r.id]);
        if (isApp) {
          const h = await (deps.httpHealth || httpHealth)({ host: r.container_ref, port: r.internal_port });
          await db.query('UPDATE deployments SET last_health=$1 WHERE id=$2', [JSON.stringify({ ok: h.ok, status: h.status, error: h.error, at: new Date().toISOString() }), r.id]);
        }
      } catch (e) { console.error(`[stats] ${table}/${r.id}: ${e.message}`); }
    }
  }
}

async function snapshotUsage(deps) {
  const { db } = deps;
  const tenants = await many(db, `SELECT t.id,
    (SELECT COALESCE(SUM(size_bytes),0) FROM stored_files f WHERE f.tenant_id=t.id) AS storage,
    (SELECT COUNT(*) FROM deployments d WHERE d.tenant_id=t.id AND d.status='running') AS apps FROM tenants t`);
  for (const t of tenants) {
    await db.query("INSERT INTO resource_usage (tenant_id,metric,value) VALUES ($1,'storage_bytes',$2),($1,'running_apps',$3)", [t.id, Number(t.storage), Number(t.apps)]);
  }
  await db.query("DELETE FROM resource_usage WHERE recorded_at < now() - interval '7 days'");
  await db.query("DELETE FROM refresh_tokens WHERE expires_at < now() - interval '1 day'");
}
module.exports = { collectStats, snapshotUsage };
