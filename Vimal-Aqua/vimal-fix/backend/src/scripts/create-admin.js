'use strict';
// Usage: docker compose exec -e ADMIN_EMAIL=you@example.com -e ADMIN_PASSWORD='long-password' -e ADMIN_NAME='Your Name' backend node src/scripts/create-admin.js
const { config } = require('../config');
const { createDb, one } = require('../db');
const { createUserWithWorkspace } = require('../services/accounts');

(async () => {
  const email = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD || '';
  const name = process.env.ADMIN_NAME || 'Platform Administrator';
  if (!email || password.length < 12) {
    console.error('Set ADMIN_EMAIL and ADMIN_PASSWORD (min 12 chars) in the environment. Nothing was created.');
    process.exit(1);
  }
  const db = createDb(config.databaseUrl);
  const existing = await one(db, 'SELECT id, role FROM users WHERE email=$1', [email]);
  if (existing) {
    await db.query("UPDATE users SET role='super_admin', status='active' WHERE id=$1", [existing.id]);
    console.log(`Existing user ${email} promoted to super_admin.`);
  } else {
    await createUserWithWorkspace(db, { email, password, fullName: name, role: 'super_admin' });
    console.log(`Super administrator ${email} created.`);
  }
  await db.end();
})().catch((e) => { console.error(e.message); process.exit(1); });
