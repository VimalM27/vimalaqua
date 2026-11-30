'use strict';
// Thin wrapper so the rest of the code only depends on { query, tx, end }.
function wrap(pool) {
  return {
    query: (text, params) => pool.query(text, params),
    async tx(fn) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await fn({ query: (t, p) => client.query(t, p) });
        await client.query('COMMIT');
        return result;
      } catch (e) {
        try { await client.query('ROLLBACK'); } catch (_) { /* ignore */ }
        throw e;
      } finally {
        client.release();
      }
    },
    end: () => pool.end(),
    pool,
  };
}
function createDb(connectionString) {
  const { Pool } = require('pg');
  return wrap(new Pool({ connectionString, max: 10, idleTimeoutMillis: 30000 }));
}
const one = async (db, text, params) => (await db.query(text, params)).rows[0] || null;
const many = async (db, text, params) => (await db.query(text, params)).rows;
module.exports = { createDb, wrap, one, many };
