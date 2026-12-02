'use strict';
// TEST HELPER: run one SQL statement against the throwaway test database; prints rows as  a|b|c  lines (used by cf-e2e.py).
const { Pool } = require('pg'); const pool = new Pool({ connectionString: process.env.CF_TEST_DATABASE_URL });
pool.query(process.argv[2]).then((r) => { (r.rows || []).forEach((row) => console.log(Object.values(row).join('|'))); return pool.end(); }).catch((e) => { console.error(e.message); process.exit(1); });
