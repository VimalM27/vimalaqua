'use strict';
const express = require('express');
const { one, many } = require('../../db');
const { asyncHandler } = require('../../utils/errors');
const { ok } = require('../../utils/http');
const { loadProject } = require('../../services/access');
const { getQuota, getUsage } = require('../../services/quota');

const STALE_MS = 90 * 1000;
const fresh = (row) => row.last_stats_at && Date.now() - new Date(row.last_stats_at).getTime() < STALE_MS;
const pick = (kind) => (r) => ({ kind, id: r.id, name: r.name, status: r.status, stats: fresh(r) ? r.last_stats : null, statsAt: r.last_stats_at, health: r.last_health || null });

async function summarize(db, where, arg) {
  const deps = await many(db, `SELECT id,name,status,last_stats,last_stats_at,last_health FROM deployments WHERE ${where}`, [arg]);
  const inst = await many(db, `SELECT id,name,status,last_stats,last_stats_at FROM compute_instances WHERE ${where}`, [arg]);
  const count = (rows, s) => rows.filter((x) => x.status === s).length;
  const live = [...deps.map(pick('deployment')), ...inst.map(pick('compute'))];
  const withStats = live.filter((x) => x.stats);
  return {
    deployments: { total: deps.length, running: count(deps, 'running'), stopped: count(deps, 'stopped'), failed: count(deps, 'failed'), building: deps.filter((d) => ['pending', 'building', 'deploying'].includes(d.status)).length },
    compute: { total: inst.length, running: count(inst, 'running'), stopped: count(inst, 'stopped'), failed: count(inst, 'failed') },
    cpuPercentTotal: round(withStats.reduce((a, x) => a + (x.stats.cpuPercent || 0), 0)),
    memoryBytesTotal: withStats.reduce((a, x) => a + (x.stats.memUsageBytes || 0), 0),
    containers: live,
    availability: deps.filter((d) => d.status === 'running').map((d) => ({ id: d.id, name: d.name, healthy: !!(d.last_health && d.last_health.ok), checkedAt: d.last_health && d.last_health.at })),
  };
}
const round = (n) => Math.round(n * 100) / 100;

module.exports = ({ db }) => {
  const r = express.Router();

  r.get('/projects/:projectId/monitoring', loadProject(db), asyncHandler(async (req, res) => {
    const s = await summarize(db, 'project_id=$1', req.project.id);
    const dbs = await one(db, 'SELECT COUNT(*) AS c FROM databases WHERE project_id=$1', [req.project.id]);
    const st = await one(db, 'SELECT COALESCE(SUM(size_bytes),0) AS s FROM stored_files WHERE project_id=$1', [req.project.id]);
    ok(res, { ...s, databases: Number(dbs.c), storageBytes: Number(st.s) });
  }));

  // Tenant-wide view for the signed-in user's own workspace(s), including quota usage and storage history.
  r.get('/monitoring/me', asyncHandler(async (req, res) => {
    const t = await one(db, "SELECT tenant_id FROM tenant_members WHERE user_id=$1 AND role='owner' ORDER BY created_at LIMIT 1", [req.user.id]);
    if (!t) return ok(res, null);
    const s = await summarize(db, 'tenant_id=$1', t.tenant_id);
    const history = await many(db, "SELECT value, recorded_at FROM resource_usage WHERE tenant_id=$1 AND metric='storage_bytes' ORDER BY recorded_at DESC LIMIT 144", [t.tenant_id]);
    ok(res, { ...s, quota: await getQuota(db, t.tenant_id), usage: await getUsage(db, t.tenant_id), storageHistory: history.reverse().map((h) => ({ at: h.recorded_at, bytes: Number(h.value) })) });
  }));
  return r;
};
module.exports.summarize = summarize;
