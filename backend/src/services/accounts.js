'use strict';
const bcrypt = require('bcryptjs');
const { one } = require('../db');
const { conflict } = require('../utils/errors');
const { slugify } = require('../utils/http');
const { randomHex } = require('../utils/crypto');
const { ensureQuota } = require('./quota');

const BCRYPT_COST = process.env.NODE_ENV === 'test' ? 4 : 12;
const hashPassword = (p) => bcrypt.hash(p, BCRYPT_COST);

// Creates a user plus a personal workspace (tenant), owner membership, default quotas and a default project.
async function createUserWithWorkspace(db, { email, password, fullName, role = 'user' }) {
  email = email.trim().toLowerCase();
  const existing = await one(db, 'SELECT id FROM users WHERE email=$1', [email]);
  if (existing) throw conflict('An account with this email already exists');
  const passwordHash = await hashPassword(password);
  return db.tx(async (t) => {
    const u = (await t.query('INSERT INTO users (email,password_hash,full_name,role) VALUES ($1,$2,$3,$4) RETURNING id,email,full_name,role,status,created_at', [email, passwordHash, fullName.trim(), role])).rows[0];
    const tenant = (await t.query('INSERT INTO tenants (name,slug,owner_id) VALUES ($1,$2,$3) RETURNING *', [`${fullName.trim()}'s workspace`, `${slugify(fullName)}-${randomHex(3)}`, u.id])).rows[0];
    await t.query("INSERT INTO tenant_members (tenant_id,user_id,role) VALUES ($1,$2,'owner')", [tenant.id, u.id]);
    await ensureQuota(t, tenant.id);
    const project = (await t.query("INSERT INTO projects (tenant_id,name,slug,description,created_by) VALUES ($1,'default','default','Default project',$2) RETURNING *", [tenant.id, u.id])).rows[0];
    return { user: u, tenant, project };
  });
}
module.exports = { createUserWithWorkspace, hashPassword };
