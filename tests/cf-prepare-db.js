'use strict';
// TEST ONLY: wipes the given THROWAWAY database and loads: Supabase stand-ins + YOUR supabase-orders.sql + supabase-coupons.sql + the treasure migration.
const { Pool } = require('pg'), fs = require('fs'), path = require('path');
const url = process.env.CF_TEST_DATABASE_URL; if (!url || process.env.CF_TEST_ALLOW_RESET !== 'yes' || !/test|tmp|scratch/i.test(new URL(url).pathname)) { console.log('Refusing: set CF_TEST_DATABASE_URL (a throwaway database whose name contains "test") and CF_TEST_ALLOW_RESET=yes'); process.exit(3); }
(async () => {
  const pool = new Pool({ connectionString: url }); const run = (f) => pool.query(fs.readFileSync(path.join(__dirname, '..', f), 'utf8'));
  await pool.query('drop schema if exists public cascade; create schema public; drop schema if exists auth cascade; grant all on schema public to public;');
  for (const f of ['tests/treasure-pg-stubs.sql', 'supabase-orders.sql', 'supabase-coupons.sql', 'supabase-treasure-hunt.sql', 'supabase-treasure-hunt.sql']) await run(f);   // migration twice = re-runnable
  await pool.query('update treasure_settings set enabled = true'); await pool.end(); console.log('database ready');
})().catch((e) => { console.error(e.message); process.exit(1); });
