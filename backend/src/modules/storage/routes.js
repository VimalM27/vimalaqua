'use strict';
const express = require('express');
const multer = require('multer');
const path = require('path');
const { z } = require('zod');
const { config } = require('../../config');
const { one, many } = require('../../db');
const { validate } = require('../../middleware/validate');
const { asyncHandler, notFound, badRequest, conflict, AppError } = require('../../utils/errors');
const { ok, created } = require('../../utils/http');
const { randomHex, isUuid } = require('../../utils/crypto');
const { loadProject, loadResource } = require('../../services/access');
const { assertCountQuota, assertStorageQuota, getQuota } = require('../../services/quota');
const { audit } = require('../../services/audit');

const KEY_RE = /^[\w.\-()+@ ]+(\/[\w.\-()+@ ]+)*$/;
function cleanPrefix(p) {
  p = String(p || '').trim().replace(/^\/+/, '');
  if (!p) return '';
  p = p.replace(/\/+$/, '');
  if (p.length > 400 || p.split('/').some((s) => s === '.' || s === '..') || !KEY_RE.test(p)) throw badRequest('Invalid folder path');
  return p + '/';
}
const cleanName = (n) => {
  const base = path.basename(String(n || '').replace(/\\/g, '/')).trim();
  if (!base || base === '.' || base === '..' || base.length > 200 || !KEY_RE.test(base)) throw badRequest('Invalid file name. Use letters, numbers and . _ - ( ) + @ space');
  return base;
};
const likeEscape = (s) => s.replace(/[\\%_]/g, (c) => '\\' + c);

module.exports = (deps) => {
  const { db, storage } = deps;
  const r = express.Router();
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: config.limits.maxUploadBytes, files: 1 } });

  const event = (tenantId, bucketId, key, action, userId, size = 0) =>
    db.query('INSERT INTO file_events (tenant_id,bucket_id,object_key,action,user_id,size_bytes) VALUES ($1,$2,$3,$4,$5,$6)', [tenantId, bucketId, key, action, userId, size]).catch(() => {});

  // ---- buckets
  r.get('/projects/:projectId/buckets', loadProject(db), asyncHandler(async (req, res) => {
    const buckets = await many(db, 'SELECT id,name,visibility,created_at FROM storage_buckets WHERE project_id=$1 ORDER BY created_at', [req.project.id]);
    const files = await many(db, 'SELECT bucket_id, size_bytes FROM stored_files WHERE project_id=$1', [req.project.id]);
    ok(res, buckets.map((b) => {
      const fs_ = files.filter((f) => f.bucket_id === b.id);
      return { ...b, file_count: fs_.length, size_bytes: fs_.reduce((a, f) => a + Number(f.size_bytes), 0) };
    }));
  }));

  r.post('/projects/:projectId/buckets', loadProject(db, 'project_admin'),
    validate({ body: z.object({ name: z.string().regex(/^[a-z0-9][a-z0-9-]{2,39}$/, 'Use 3-40 lowercase letters, numbers or hyphens'), visibility: z.enum(['private', 'public-read']).default('private') }) }),
    asyncHandler(async (req, res) => {
      await assertCountQuota(db, req.project.tenant_id, 'buckets');
      if (await one(db, 'SELECT 1 AS x FROM storage_buckets WHERE project_id=$1 AND name=$2', [req.project.id, req.body.name])) throw conflict('A bucket with this name already exists in the project');
      const physical = `uc-${randomHex(10)}`;
      await storage.ensureBucket(physical);
      let b;
      try {
        b = await one(db, 'INSERT INTO storage_buckets (tenant_id,project_id,name,physical_name,visibility,created_by) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id,name,visibility,created_at', [req.project.tenant_id, req.project.id, req.body.name, physical, req.body.visibility, req.user.id]);
      } catch (e) { await storage.removeBucket(physical).catch(() => {}); throw e; }
      await audit(db, req, { tenantId: req.project.tenant_id, action: 'storage.bucket_created', resourceType: 'bucket', resourceId: b.id });
      created(res, b);
    }));

  const pubBucket = ({ physical_name, ...b }) => b;
  r.get('/buckets/:bucketId', loadResource(db, 'storage_buckets', 'bucketId'), asyncHandler(async (req, res) => {
    const s = await one(db, 'SELECT COUNT(*) AS c, COALESCE(SUM(size_bytes),0) AS s FROM stored_files WHERE bucket_id=$1', [req.resource.id]);
    const q = await getQuota(db, req.resource.tenant_id);
    ok(res, { ...pubBucket(req.resource), file_count: Number(s.c), size_bytes: Number(s.s), role: req.projectRole, tenant_quota_bytes: q.maxStorageBytes, public_base_path: `/api/v1/public/${req.resource.id}/` });
  }));

  r.patch('/buckets/:bucketId', loadResource(db, 'storage_buckets', 'bucketId', 'project_admin'), validate({ body: z.object({ visibility: z.enum(['private', 'public-read']) }) }), asyncHandler(async (req, res) => {
    const b = await one(db, 'UPDATE storage_buckets SET visibility=$1 WHERE id=$2 RETURNING *', [req.body.visibility, req.resource.id]);
    await audit(db, req, { tenantId: b.tenant_id, action: 'storage.bucket_visibility_changed', resourceType: 'bucket', resourceId: b.id, metadata: { visibility: b.visibility } });
    ok(res, pubBucket(b));
  }));

  r.delete('/buckets/:bucketId', loadResource(db, 'storage_buckets', 'bucketId', 'project_admin'), asyncHandler(async (req, res) => {
    const b = req.resource;
    const files = await many(db, 'SELECT object_key FROM stored_files WHERE bucket_id=$1', [b.id]);
    if (files.length && req.query.force !== 'true') throw conflict(`Bucket contains ${files.length} file(s). Delete them first or confirm force deletion.`);
    for (const f of files) await storage.remove(b.physical_name, f.object_key);
    await storage.removeBucket(b.physical_name).catch((e) => { if (!/NoSuchBucket/i.test(String(e.code || e.message))) throw e; });
    await db.query('DELETE FROM storage_buckets WHERE id=$1', [b.id]);
    await audit(db, req, { tenantId: b.tenant_id, action: 'storage.bucket_deleted', resourceType: 'bucket', resourceId: b.id, metadata: { files: files.length } });
    ok(res, { deleted: true });
  }));

  // ---- files
  r.get('/buckets/:bucketId/files', loadResource(db, 'storage_buckets', 'bucketId'), asyncHandler(async (req, res) => {
    const prefix = cleanPrefix(req.query.prefix);
    const rows = await many(db, `SELECT id,object_key,size_bytes,content_type,created_at FROM stored_files WHERE bucket_id=$1 AND object_key LIKE $2 ORDER BY object_key LIMIT 5000`, [req.resource.id, likeEscape(prefix) + '%']);
    const folders = new Set();
    const files = [];
    for (const f of rows) {
      const rest = f.object_key.slice(prefix.length);
      const i = rest.indexOf('/');
      if (i >= 0) folders.add(rest.slice(0, i)); else files.push({ id: f.id, name: rest, key: f.object_key, size_bytes: Number(f.size_bytes), content_type: f.content_type, created_at: f.created_at });
    }
    ok(res, { prefix, folders: [...folders].sort(), files });
  }));

  r.post('/buckets/:bucketId/files', loadResource(db, 'storage_buckets', 'bucketId'), upload.single('file'), asyncHandler(async (req, res) => {
    if (!req.file) throw badRequest('Attach a file in the "file" field');
    const b = req.resource;
    const key = cleanPrefix(req.body.prefix) + cleanName(req.file.originalname);
    const existing = await one(db, 'SELECT size_bytes FROM stored_files WHERE bucket_id=$1 AND object_key=$2', [b.id, key]);
    await assertStorageQuota(db, b.tenant_id, req.file.size - (existing ? Number(existing.size_bytes) : 0));
    const ct = (req.file.mimetype || 'application/octet-stream').slice(0, 120);
    await storage.put(b.physical_name, key, req.file.buffer, req.file.size, ct);
    const f = await one(db,
      `INSERT INTO stored_files (tenant_id,project_id,bucket_id,object_key,size_bytes,content_type,uploaded_by) VALUES ($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT (bucket_id,object_key) DO UPDATE SET size_bytes=EXCLUDED.size_bytes, content_type=EXCLUDED.content_type, uploaded_by=EXCLUDED.uploaded_by
       RETURNING id,object_key,size_bytes,content_type,created_at`, [b.tenant_id, b.project_id, b.id, key, req.file.size, ct, req.user.id]);
    await event(b.tenant_id, b.id, key, 'upload', req.user.id, req.file.size);
    created(res, { ...f, size_bytes: Number(f.size_bytes) });
  }));

  r.get('/files/:fileId/download', loadResource(db, 'stored_files', 'fileId'), asyncHandler(async (req, res) => {
    const f = req.resource;
    const b = await one(db, 'SELECT * FROM storage_buckets WHERE id=$1', [f.bucket_id]);
    const stream = await storage.get(b.physical_name, f.object_key);
    await event(f.tenant_id, b.id, f.object_key, 'download', req.user.id, Number(f.size_bytes));
    res.set({ 'Content-Type': f.content_type, 'Content-Disposition': `attachment; filename="${path.basename(f.object_key).replace(/[^\w.\- ]/g, '_')}"`, 'Content-Length': String(f.size_bytes) });
    stream.on('error', () => res.destroy());
    stream.pipe(res);
  }));

  r.post('/files/:fileId/signed-url', loadResource(db, 'stored_files', 'fileId'), validate({ body: z.object({ expiresInSeconds: z.number().int().min(60).max(config.limits.maxSignedUrlSeconds).default(900) }) }), asyncHandler(async (req, res) => {
    const f = req.resource;
    const b = await one(db, 'SELECT * FROM storage_buckets WHERE id=$1', [f.bucket_id]);
    const url = await storage.presignGet(b.physical_name, f.object_key, req.body.expiresInSeconds, path.basename(f.object_key));
    await event(f.tenant_id, b.id, f.object_key, 'signed_url', req.user.id, Number(f.size_bytes));
    await audit(db, req, { tenantId: f.tenant_id, action: 'storage.signed_url_created', resourceType: 'file', resourceId: f.id, metadata: { expiresInSeconds: req.body.expiresInSeconds } });
    ok(res, { url, expiresAt: new Date(Date.now() + req.body.expiresInSeconds * 1000).toISOString() });
  }));

  r.delete('/files/:fileId', loadResource(db, 'stored_files', 'fileId'), asyncHandler(async (req, res) => {
    const f = req.resource;
    const b = await one(db, 'SELECT * FROM storage_buckets WHERE id=$1', [f.bucket_id]);
    await storage.remove(b.physical_name, f.object_key);
    await db.query('DELETE FROM stored_files WHERE id=$1', [f.id]);
    await event(f.tenant_id, b.id, f.object_key, 'delete', req.user.id, Number(f.size_bytes));
    ok(res, { deleted: true });
  }));

  r.get('/buckets/:bucketId/history', loadResource(db, 'storage_buckets', 'bucketId'), asyncHandler(async (req, res) => {
    ok(res, await many(db, 'SELECT e.id,e.object_key,e.action,e.size_bytes,e.created_at,u.email AS user_email FROM file_events e LEFT JOIN users u ON u.id=e.user_id WHERE e.bucket_id=$1 ORDER BY e.id DESC LIMIT 100', [req.resource.id]));
  }));

  r.get('/projects/:projectId/storage/usage', loadProject(db), asyncHandler(async (req, res) => {
    const bs = await many(db, 'SELECT id,name FROM storage_buckets WHERE project_id=$1', [req.project.id]);
    const fl = await many(db, 'SELECT bucket_id,size_bytes FROM stored_files WHERE project_id=$1', [req.project.id]);
    const rows = bs.map((b) => ({ ...b, bytes: fl.filter((f) => f.bucket_id === b.id).reduce((a, f) => a + Number(f.size_bytes), 0) }));
    const t = await one(db, 'SELECT COALESCE(SUM(size_bytes),0) AS s FROM stored_files WHERE tenant_id=$1', [req.project.tenant_id]);
    const q = await getQuota(db, req.project.tenant_id);
    ok(res, { buckets: rows.map((x) => ({ id: x.id, name: x.name, bytes: Number(x.bytes) })), projectBytes: rows.reduce((a, x) => a + Number(x.bytes), 0), tenantBytes: Number(t.s), quotaBytes: q.maxStorageBytes });
  }));

  return r;
};

// Public-read buckets: served through the API (never directly from MinIO) so visibility is enforced here.
module.exports.publicRoutes = ({ db, storage }) => {
  const r = express.Router();
  r.get('/public/:bucketId/*', asyncHandler(async (req, res) => {
    if (!isUuid(req.params.bucketId)) throw notFound();
    const b = await one(db, "SELECT * FROM storage_buckets WHERE id=$1 AND visibility='public-read'", [req.params.bucketId]);
    if (!b) throw notFound();
    const key = req.params[0];
    if (!KEY_RE.test(key) || key.split('/').includes('..')) throw notFound();
    const f = await one(db, 'SELECT * FROM stored_files WHERE bucket_id=$1 AND object_key=$2', [b.id, key]);
    if (!f) throw notFound();
    let stream;
    try { stream = await storage.get(b.physical_name, key); } catch (e) { throw new AppError(404, 'NOT_FOUND', 'Resource not found'); }
    const inline = /^(image\/(png|jpe?g|gif|webp)|text\/plain|application\/pdf)$/.test(f.content_type);
    res.set({
      'Content-Type': inline ? f.content_type : 'application/octet-stream',
      'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename="${path.basename(key).replace(/[^\w.\- ]/g, '_')}"`,
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'Cross-Origin-Resource-Policy': 'cross-origin',
    });
    stream.on('error', () => res.destroy());
    stream.pipe(res);
  }));
  return r;
};
