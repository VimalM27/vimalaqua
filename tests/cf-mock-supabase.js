'use strict';
// TEST ONLY: a small stand-in for Supabase (PostgREST rpc + Auth /user + user_roles) backed by a REAL PostgreSQL.
// It enforces what the real gateway enforces: the apikey decides the database role (service key -> service_role, anon key -> anon), so a
// function granted only to service_role is rejected for anything else; Auth only accepts tokens of users that exist in auth.users.
const http = require('http'), { Pool } = require('pg');
const SERVICE_KEY = 'test-service-role-key-0123456789abcdef', ANON_KEY = 'test-anon-key-0123456789abcdef';
function start(port, dbUrl) {
  const pool = new Pool({ connectionString: dbUrl, max: 10 });
  const roleOf = (req) => { const k = req.headers.apikey; return k === SERVICE_KEY ? 'service_role' : k === ANON_KEY ? 'anon' : null; };
  const send = (res, code, body) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
  const srv = http.createServer(async (req, res) => {
    try {
      const u = new URL(req.url, 'http://x'); let body = ''; for await (const c of req) body += c;
      const role = roleOf(req); if (!role) return send(res, 401, { message: 'No API key found in request', hint: 'No `apikey` request header or url param was found.' });
      if (u.pathname.startsWith('/rest/v1/rpc/') && req.method === 'POST') {
        const fn = u.pathname.slice('/rest/v1/rpc/'.length); if (!/^[a-z_0-9]+$/.test(fn)) return send(res, 404, { message: 'bad function' });
        const args = body ? JSON.parse(body) : {}; const keys = Object.keys(args);
        const vals = keys.map((k) => { const v = args[k]; return v !== null && typeof v === 'object' && !Array.isArray(v) ? JSON.stringify(v) : v; });
        const c = await pool.connect();
        try {
          await c.query('begin'); await c.query('set local role ' + role);
          const r = await c.query('select public.' + fn + '(' + keys.map((k, i) => k + ' => $' + (i + 1)).join(', ') + ') as r', vals); await c.query('commit');
          return send(res, 200, r.rows[0].r);
        } catch (e) { await c.query('rollback').catch(() => {}); return send(res, /permission denied/.test(e.message) ? 403 : 400, { code: e.code, message: e.message, details: null, hint: null }); }
        finally { c.release(); }
      }
      if (u.pathname === '/auth/v1/user' && req.method === 'GET') {
        const m = /^Bearer tok-([0-9a-f-]{36})$/.exec(req.headers.authorization || ''); if (!m) return send(res, 401, { msg: 'invalid JWT', code: 401 });
        const r = await pool.query('select id, email from auth.users where id = $1', [m[1]]); if (!r.rows.length) return send(res, 401, { msg: 'invalid JWT: user not found', code: 401 });
        return send(res, 200, { id: r.rows[0].id, email: r.rows[0].email, aud: 'authenticated', role: 'authenticated' });
      }
      if (u.pathname === '/rest/v1/user_roles' && req.method === 'GET') {
        if (role !== 'service_role') return send(res, 200, []);                    // RLS: browser keys cannot list roles
        const uid = /^eq\.(.+)$/.exec(u.searchParams.get('user_id') || ''), rl = /^eq\.(.+)$/.exec(u.searchParams.get('role') || '');
        const r = await pool.query('select role from public.user_roles where ($1::uuid is null or user_id = $1) and ($2::text is null or role = $2) limit 1', [uid ? uid[1] : null, rl ? rl[1] : null]);
        return send(res, 200, r.rows);
      }
      return send(res, 404, { message: 'not found' });
    } catch (e) { return send(res, 500, { message: String(e.message) }); }
  });
  return new Promise((resolve) => srv.listen(port, '127.0.0.1', () => resolve({ srv, pool })));
}
module.exports = { start, SERVICE_KEY, ANON_KEY };
if (require.main === module) start(Number(process.argv[2]) || 54330, process.env.CF_TEST_DATABASE_URL).then(() => console.log('mock supabase on ' + (process.argv[2] || 54330)));
