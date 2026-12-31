'use strict';
// Dedicated service for user-database provisioning. It is the ONLY code that holds admin credentials
// for the separate "userdb" PostgreSQL instance. Identifiers are generated server-side and validated.
const IDENT = /^[a-z][a-z0-9_]{3,40}$/;
const SAFE_PW = /^[A-Za-z0-9_-]{16,128}$/;

function createPgProvisioner(adminUrl) {
  const { Pool } = require('pg');
  const pool = new Pool({ connectionString: adminUrl, max: 3 });
  const chk = (n) => { if (!IDENT.test(n)) throw new Error('unsafe identifier'); return n; };
  const pw = (p) => { if (!SAFE_PW.test(p)) throw new Error('unsafe password'); return p; };
  return {
    async create({ dbName, user, password }) {
      chk(dbName); chk(user); pw(password);
      await pool.query(`CREATE ROLE ${user} LOGIN PASSWORD '${password}' NOSUPERUSER NOCREATEDB NOCREATEROLE CONNECTION LIMIT 20`);
      try {
        await pool.query(`CREATE DATABASE ${dbName} OWNER ${user}`);
        await pool.query(`REVOKE ALL ON DATABASE ${dbName} FROM PUBLIC`);
      } catch (e) {
        await pool.query(`DROP ROLE IF EXISTS ${user}`).catch(() => {});
        throw e;
      }
    },
    async setPassword({ user, password }) { await pool.query(`ALTER ROLE ${chk(user)} PASSWORD '${pw(password)}'`); },
    async drop({ dbName, user }) {
      await pool.query(`DROP DATABASE IF EXISTS ${chk(dbName)} WITH (FORCE)`);
      await pool.query(`DROP ROLE IF EXISTS ${chk(user)}`);
    },
    async size(dbName) {
      const r = await pool.query('SELECT pg_database_size($1) AS s', [chk(dbName)]);
      return Number(r.rows[0].s);
    },
    async ping() { await pool.query('SELECT 1'); return true; },
    end: () => pool.end(),
  };
}
module.exports = { createPgProvisioner };
