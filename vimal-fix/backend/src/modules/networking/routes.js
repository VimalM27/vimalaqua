'use strict';
const express = require('express');
const crypto = require('crypto');
const { z } = require('zod');
const { config } = require('../../config');
const { one, many } = require('../../db');
const { validate } = require('../../middleware/validate');
const { asyncHandler, badRequest, conflict } = require('../../utils/errors');
const { ok, created } = require('../../utils/http');
const { loadProject, loadResource } = require('../../services/access');
const { audit } = require('../../services/audit');

const HOST_RE = /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

module.exports = ({ db, queues, dns }) => {
  const r = express.Router();

  r.get('/projects/:projectId/networking', loadProject(db), asyncHandler(async (req, res) => {
    const deployments = await many(db, 'SELECT id,name,slug,status,public_url,internal_port,last_health FROM deployments WHERE project_id=$1 ORDER BY created_at', [req.project.id]);
    const domains = await many(db, 'SELECT id,deployment_id,hostname,status,tls_status,verification_token,verified_at,created_at FROM domains WHERE project_id=$1 ORDER BY created_at', [req.project.id]);
    ok(res, {
      appsDomain: config.apps.domain,
      tlsEnabled: config.apps.tlsEnabled,
      routes: deployments.map((d) => ({ ...d, domains: domains.filter((x) => x.deployment_id === d.id).map((x) => x.hostname) })),
      domains: domains.map((d) => ({ ...d, dnsInstructions: dnsInstructions(d) })),
      policies: [
        { name: 'Application network isolation', status: 'enforced', detail: 'Applications run on a dedicated Docker network that has no route to the platform database, Redis, MinIO or the API.' },
        { name: 'Container hardening', status: 'enforced', detail: 'Non-root user, all Linux capabilities dropped, no-new-privileges, read-only root filesystem, CPU/memory/PID limits.' },
        { name: 'Tenant-to-tenant traffic', status: 'not_enforced', detail: 'Applications of different tenants share one Docker network in this version. Per-tenant networks are on the roadmap.' },
        { name: 'HTTPS', status: config.apps.tlsEnabled ? 'enabled' : 'not_configured', detail: 'HTTPS-ready via Traefik; enable it by following documentation/PRODUCTION.md.' },
      ],
    });
  }));

  const dnsInstructions = (d) => ({
    txt: { name: `_unifiedcloud-verify.${d.hostname}`, value: d.verification_token },
    route: `Point ${d.hostname} to this platform's public IP (A record) or to the platform hostname (CNAME).`,
  });

  r.post('/projects/:projectId/domains', loadProject(db, 'project_admin'), validate({ body: z.object({ hostname: z.string().trim().toLowerCase().regex(HOST_RE, 'Enter a valid hostname such as app.example.com'), deploymentId: z.string().uuid() }) }), asyncHandler(async (req, res) => {
    const { hostname, deploymentId } = req.body;
    if (hostname === config.apps.domain || hostname.endsWith('.' + config.apps.domain)) throw badRequest('That hostname belongs to the platform');
    const dep = await one(db, 'SELECT id FROM deployments WHERE id=$1 AND project_id=$2', [deploymentId, req.project.id]);
    if (!dep) throw badRequest('Deployment not found in this project');
    if (await one(db, 'SELECT 1 AS x FROM domains WHERE hostname=$1', [hostname])) throw conflict('This hostname is already mapped');
    const token = 'uc-verify-' + crypto.randomBytes(16).toString('hex');
    const d = await one(db, 'INSERT INTO domains (tenant_id,project_id,deployment_id,hostname,verification_token) VALUES ($1,$2,$3,$4,$5) RETURNING *', [req.project.tenant_id, req.project.id, deploymentId, hostname, token]);
    await audit(db, req, { tenantId: d.tenant_id, action: 'domain.added', resourceType: 'domain', resourceId: d.id, metadata: { hostname } });
    created(res, { ...d, dnsInstructions: dnsInstructions(d) });
  }));

  r.post('/domains/:domainId/verify', loadResource(db, 'domains', 'domainId', 'project_admin'), asyncHandler(async (req, res) => {
    const d = req.resource;
    let records = [];
    try { records = (await dns.resolveTxt(`_unifiedcloud-verify.${d.hostname}`)).map((x) => x.join('')); } catch (_) { /* no record */ }
    if (!records.includes(d.verification_token)) {
      await db.query("UPDATE domains SET status='failed' WHERE id=$1", [d.id]);
      throw badRequest('TXT record not found yet. DNS changes can take time to propagate.');
    }
    await db.query("UPDATE domains SET status='verified', verified_at=now() WHERE id=$1", [d.id]);
    await queues.deployments.add('reroute', { action: 'reroute', deploymentId: d.deployment_id });
    await audit(db, req, { tenantId: d.tenant_id, action: 'domain.verified', resourceType: 'domain', resourceId: d.id });
    ok(res, { verified: true, note: 'Routing is being updated. HTTPS certificates require the production setup (see documentation).' });
  }));

  r.delete('/domains/:domainId', loadResource(db, 'domains', 'domainId', 'project_admin'), asyncHandler(async (req, res) => {
    await db.query('DELETE FROM domains WHERE id=$1', [req.resource.id]);
    await queues.deployments.add('reroute', { action: 'reroute', deploymentId: req.resource.deployment_id });
    await audit(db, req, { tenantId: req.resource.tenant_id, action: 'domain.removed', resourceType: 'domain', resourceId: req.resource.id });
    ok(res, { deleted: true });
  }));
  return r;
};
