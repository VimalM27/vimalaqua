'use strict';
// LOCAL DEV / E2E ONLY (never deployed): serves the static site + /api/treasure + owner console, backed by a real Postgres.
//   TREASURE_DEV_DATABASE_URL=postgres://... node tests/treasure-devserver.js [port]
process.env.SUPABASE_URL = 'https://example.supabase.co'; process.env.SUPABASE_SERVICE_ROLE_KEY = 'svc'; process.env.ADMIN_SESSION_SECRET = 's'.repeat(40); process.env.ADMIN_DEV = '1';
const http = require('http'), fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..'), PORT = Number(process.argv[2]) || 8125;
const db = require('../server/db'), C = require('../server/crypto'), mem = require('./memdb')();
db.setDriver(require('./treasure-pgdriver')(process.env.TREASURE_DEV_DATABASE_URL, mem));
const pub = require('../server/treasure/public'), { handle } = require('../server/router');
// DEV ONLY: pretend Supabase Auth accepts tokens of the form dev-token-<uuid>
pub.setAuthVerifier(async (t) => { const m = /^dev-token-([0-9a-f-]{36})/.exec(t); return m ? m[1] : null; });
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.jpg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml', '.mp4': 'video/mp4', '.json': 'application/json' };
(async () => {
  mem._t.vp_admin_account = [{ id: 1, username: 'owner', email: 'owner@vimal27.in', password_hash: await C.hashPassword('Tr0pical-Mango-Sunrise!42') }];
  http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x'); let p = decodeURIComponent(u.pathname);
    if (p === '/admin' || p.startsWith('/admin/')) { req.url = '/api/admin/page?p=' + encodeURIComponent(p.replace(/^\/admin\/?/, '')); return handle(req, res); }
    if (p.startsWith('/api/admin/')) return handle(req, res);
    if (p.startsWith('/api/treasure')) return pub.handle(req, res);
    if (p.startsWith('/product/')) p = '/product.html';
    if (p === '/') p = '/index.html';
    const f = path.join(ROOT, p);
    if (!f.startsWith(ROOT) || /\/(server|scripts|tests)\//.test(p) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.statusCode = 404; return res.end('not found'); }
    res.setHeader('Content-Type', MIME[path.extname(f)] || 'application/octet-stream'); res.end(fs.readFileSync(f));
  }).listen(PORT, () => console.log('dev server on ' + PORT));
})();
