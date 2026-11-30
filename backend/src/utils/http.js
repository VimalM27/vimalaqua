'use strict';
const ok = (res, data, meta, status = 200) => res.status(status).json({ success: true, data, ...(meta ? { meta } : {}) });
const created = (res, data) => ok(res, data, undefined, 201);
const slugify = (s) => String(s).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'item';
const ipOf = (req) => req.ip || (req.socket && req.socket.remoteAddress) || null;
module.exports = { ok, created, slugify, ipOf };
