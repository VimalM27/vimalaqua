'use strict';
// Test-only: a db driver that sends rpc() calls to a REAL PostgreSQL (same call shape as Supabase PostgREST rpc).
const { Pool } = require('pg');
module.exports = function pgDriver(url, base) {
  const pool = new Pool({ connectionString: url, max: 12 });
  return {
    pool, base,
    async rpc(fn, args) {
      const keys = Object.keys(args || {});
      const sql = 'select public.' + fn + '(' + keys.map((k, i) => k + ' => $' + (i + 1)).join(', ') + ') as r';
      const vals = keys.map((k) => { const v = args[k]; return v !== null && typeof v === 'object' && !Array.isArray(v) ? JSON.stringify(v) : v; });
      try { const r = await pool.query(sql, vals); return r.rows[0].r; }
      catch (e) { const err = new Error(e.message); err.status = 502; err.db = { message: e.message }; throw err; }
    },
    select: (...a) => base.select(...a), insert: (...a) => base.insert(...a), update: (...a) => base.update(...a),
    upsert: (...a) => base.upsert(...a), storageUpload: (...a) => base.storageUpload(...a), authUsers: (...a) => base.authUsers(...a)
  };
};
