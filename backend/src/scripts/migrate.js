'use strict';
const { config } = require('../config');
const { createDb } = require('../db');
const { runMigrations } = require('../db/migrate');
(async () => {
  const db = createDb(config.databaseUrl);
  const r = await runMigrations(db);
  console.log('Migrations applied:', r.migrations.length ? r.migrations.join(', ') : 'none (up to date)');
  console.log('Seeds applied:', r.seeds.length ? r.seeds.join(', ') : 'none (up to date)');
  await db.end();
})().catch((e) => { console.error(e); process.exit(1); });
