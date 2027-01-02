'use strict';
const client = require('prom-client');
const { many, one } = require('../db');

// Real data only: counts come from the platform DB; container figures are what the worker last read from Docker.
function createMetrics(db) {
  const registry = new client.Registry();
  client.collectDefaultMetrics({ register: registry });
  const g = (name, help, labelNames, collect) => new client.Gauge({ name, help, labelNames, registers: [registry], async collect() { this.reset(); try { await collect(this); } catch (_) { /* scrape must not fail */ } } });
  const n = async (sql) => Number((await one(db, sql)).c);

  g('uc_users_total', 'Registered users', [], async (m) => m.set(await n('SELECT COUNT(*) AS c FROM users')));
  g('uc_projects_total', 'Projects', [], async (m) => m.set(await n('SELECT COUNT(*) AS c FROM projects')));
  g('uc_storage_bytes_total', 'Bytes stored across all tenants', [], async (m) => m.set(Number((await one(db, 'SELECT COALESCE(SUM(size_bytes),0) AS c FROM stored_files')).c)));
  g('uc_deployments', 'Deployments by status', ['status'], async (m) => { for (const r of await many(db, 'SELECT status, COUNT(*) AS c FROM deployments GROUP BY status')) m.set({ status: r.status }, Number(r.c)); });
  g('uc_compute_instances', 'Compute instances by status', ['status'], async (m) => { for (const r of await many(db, 'SELECT status, COUNT(*) AS c FROM compute_instances GROUP BY status')) m.set({ status: r.status }, Number(r.c)); });
  g('uc_databases_total', 'User databases', [], async (m) => m.set(await n('SELECT COUNT(*) AS c FROM databases')));
  g('uc_deployment_runs_failed_total', 'Failed deployment runs', [], async (m) => m.set(await n("SELECT COUNT(*) AS c FROM deployment_runs WHERE status='failed'")));
  const cpu = g('uc_container_cpu_percent', 'Container CPU percent', ['kind', 'name'], async () => {});
  const mem = g('uc_container_memory_bytes', 'Container memory bytes', ['kind', 'name'], async () => {});
  const up = g('uc_app_up', 'Application health (1=healthy)', ['name'], async () => {});
  // Override collect for the three container gauges with one shared query.
  const cutoff = () => Date.now() - 90000;
  cpu.collect = async function () { this.reset(); await fill('cpuPercent', this); };
  mem.collect = async function () { this.reset(); await fill('memUsageBytes', this); };
  up.collect = async function () {
    this.reset();
    for (const r of await many(db, "SELECT name,last_health FROM deployments WHERE status='running'")) if (r.last_health) this.set({ name: r.name }, r.last_health.ok ? 1 : 0);
  };
  async function fill(field, gauge) {
    for (const [kind, table] of [['deployment', 'deployments'], ['compute', 'compute_instances']]) {
      for (const r of await many(db, `SELECT name,last_stats,last_stats_at FROM ${table} WHERE status='running' AND last_stats IS NOT NULL`)) {
        if (new Date(r.last_stats_at).getTime() > cutoff() && r.last_stats[field] !== undefined) gauge.set({ kind, name: r.name }, Number(r.last_stats[field]));
      }
    }
  }
  const http = new client.Counter({ name: 'uc_http_requests_total', help: 'API requests', labelNames: ['method', 'status'], registers: [registry] });
  const middleware = (req, res, next) => { res.on('finish', () => http.inc({ method: req.method, status: String(res.statusCode) })); next(); };
  return { registry, middleware };
}
module.exports = { createMetrics };
