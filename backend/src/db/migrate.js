'use strict';
const fs = require('fs');
const path = require('path');

async function runDir(db, dir, table) {
  if (!fs.existsSync(dir)) return [];
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
  const applied = new Set((await db.query(`SELECT name FROM ${table}`)).rows.map((r) => r.name));
  const ran = [];
  for (const f of files) {
    if (applied.has(f)) continue;
    await db.query(fs.readFileSync(path.join(dir, f), 'utf8'));
    await db.query(`INSERT INTO ${table} (name) VALUES ($1)`, [f]);
    ran.push(f);
  }
  return ran;
}

async function runMigrations(db, root) {
  const base = root || process.env.DATABASE_DIR || path.resolve(__dirname, '../../../database');
  await db.query('CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())');
  await db.query('CREATE TABLE IF NOT EXISTS schema_seeds (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())');
  const migrations = await runDir(db, path.join(base, 'migrations'), 'schema_migrations');
  const seeds = await runDir(db, path.join(base, 'seeds'), 'schema_seeds');
  return { migrations, seeds };
}
module.exports = { runMigrations };
