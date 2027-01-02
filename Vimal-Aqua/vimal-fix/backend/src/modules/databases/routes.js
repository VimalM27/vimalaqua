'use strict';
const express = require('express');
const { z } = require('zod');
const { config } = require('../../config');
const { one, many } = require('../../db');
const { validate } = require('../../middleware/validate');
const { asyncHandler, conflict, AppError } = require('../../utils/errors');
const { ok, created } = require('../../utils/http');
const { encrypt, sha256, randomHex, randomPassword } = require('../../utils/crypto');
const { loadProject, loadResource } = require('../../services/access');
const { assertCountQuota } = require('../../services/quota');
const { audit } = require('../../services/audit');

const connInfo = (d) => ({
  engine: 'postgres',
  database: d.db_name,
  username: d.db_user,
  internal: { host: config.userDb.internalHost, port: config.userDb.internalPort, note: 'Use from applications deployed on UnifiedCloud' },
  external: { host: config.userDb.publicHost, port: config.userDb.publicPort, note: 'For tools on your own computer (development setups)' },
  urlTemplateInternal: `postgresql://${d.db_user}:<password>@${config.userDb.internalHost}:${config.userDb.internalPort}/${d.db_name}`,
});
const view = ({ db_name, db_user, ...d }) => ({ ...d, connection: connInfo({ db_name, db_user }) });

module.exports = ({ db, provisioner }) => {
  const r = express.Router();

  r.get('/projects/:projectId/databases', loadProject(db), asyncHandler(async (req, res) => {
    ok(res, (await many(db, 'SELECT * FROM databases WHERE project_id=$1 ORDER BY created_at DESC', [req.project.id])).map(view));
  }));

  r.post('/projects/:projectId/databases', loadProject(db, 'project_admin'), validate({ body: z.object({ name: z.string().regex(/^[a-z0-9][a-z0-9-]{1,38}$/, 'Use 2-39 lowercase letters, numbers or hyphens') }) }), asyncHandler(async (req, res) => {
    await assertCountQuota(db, req.project.tenant_id, 'databases');
    if (await one(db, 'SELECT 1 AS x FROM databases WHERE project_id=$1 AND name=$2', [req.project.id, req.body.name])) throw conflict('A database with this name already exists');
    const id = randomHex(6);
    const dbName = `db_${id}`; const user = `u_${id}`; const password = randomPassword();
    const row = await one(db, "INSERT INTO databases (tenant_id,project_id,name,db_name,db_user,status,created_by) VALUES ($1,$2,$3,$4,$5,'creating',$6) RETURNING *", [req.project.tenant_id, req.project.id, req.body.name, dbName, user, req.user.id]);
    try {
      await provisioner.create({ dbName, user, password });
    } catch (e) {
      await db.query('DELETE FROM databases WHERE id=$1', [row.id]);
      console.error('[provisioner] create failed:', e.message);
      throw new AppError(502, 'PROVISIONING_FAILED', 'The database service could not create the database. Try again shortly.');
    }
    await db.query("UPDATE databases SET status='ready' WHERE id=$1", [row.id]);
    await db.query('INSERT INTO database_credentials_metadata (database_id,username,secret_encrypted,secret_fingerprint) VALUES ($1,$2,$3,$4)', [row.id, user, encrypt(password), sha256(password).slice(0, 12)]);
    await audit(db, req, { tenantId: row.tenant_id, action: 'database.created', resourceType: 'database', resourceId: row.id });
    created(res, { ...view({ ...row, status: 'ready' }), password, passwordNotice: 'Copy this password now. It is shown only once; you can rotate it later.' });
  }));

  r.get('/databases/:databaseId', loadResource(db, 'databases', 'databaseId'), asyncHandler(async (req, res) => {
    const d = req.resource;
    let size = Number(d.size_bytes);
    try { size = await provisioner.size(d.db_name); await db.query('UPDATE databases SET size_bytes=$1 WHERE id=$2', [size, d.id]); } catch (_) { /* keep last known */ }
    const meta = await one(db, 'SELECT secret_fingerprint,rotated_at FROM database_credentials_metadata WHERE database_id=$1', [d.id]);
    const apps = await many(db, 'SELECT id,name,status FROM deployments WHERE database_id=$1', [d.id]);
    ok(res, { ...view({ ...d, size_bytes: size }), credentials: meta, attachedDeployments: apps, role: req.projectRole });
  }));

  r.post('/databases/:databaseId/rotate-credentials', loadResource(db, 'databases', 'databaseId', 'project_admin'), asyncHandler(async (req, res) => {
    const d = req.resource;
    const password = randomPassword();
    try { await provisioner.setPassword({ user: d.db_user, password }); } catch (e) { throw new AppError(502, 'PROVISIONING_FAILED', 'The database service could not rotate the password.'); }
    await db.query('UPDATE database_credentials_metadata SET secret_encrypted=$1, secret_fingerprint=$2, rotated_at=now() WHERE database_id=$3', [encrypt(password), sha256(password).slice(0, 12), d.id]);
    await audit(db, req, { tenantId: d.tenant_id, action: 'database.credentials_rotated', resourceType: 'database', resourceId: d.id });
    ok(res, { password, passwordNotice: 'Copy this password now. Redeploy attached applications so they receive the new credentials.' });
  }));

  r.delete('/databases/:databaseId', loadResource(db, 'databases', 'databaseId', 'project_admin'), asyncHandler(async (req, res) => {
    const d = req.resource;
    const apps = await many(db, 'SELECT name FROM deployments WHERE database_id=$1', [d.id]);
    if (apps.length) throw conflict(`Database is attached to: ${apps.map((a) => a.name).join(', ')}. Detach or delete those deployments first.`);
    try { await provisioner.drop({ dbName: d.db_name, user: d.db_user }); } catch (e) { throw new AppError(502, 'PROVISIONING_FAILED', 'The database service could not delete the database.'); }
    await db.query('DELETE FROM databases WHERE id=$1', [d.id]);
    await audit(db, req, { tenantId: d.tenant_id, action: 'database.deleted', resourceType: 'database', resourceId: d.id });
    ok(res, { deleted: true });
  }));
  return r;
};
