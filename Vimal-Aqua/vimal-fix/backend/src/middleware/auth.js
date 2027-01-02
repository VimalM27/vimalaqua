'use strict';
const jwt = require('jsonwebtoken');
const { config } = require('../config');
const { one } = require('../db');
const { unauthorized, forbidden } = require('../utils/errors');

const authenticate = (db) => async (req, res, next) => {
  try {
    const h = req.headers.authorization || '';
    const m = /^Bearer (.+)$/.exec(h);
    if (!m) throw unauthorized();
    let payload;
    try { payload = jwt.verify(m[1], config.jwt.accessSecret, { algorithms: ['HS256'] }); } catch (_) { throw unauthorized('Invalid or expired access token'); }
    const user = await one(db, 'SELECT id,email,full_name,role,status FROM users WHERE id=$1', [payload.sub]);
    if (!user) throw unauthorized();
    if (user.status !== 'active') throw forbidden('This account has been suspended');
    req.user = user;
    next();
  } catch (e) { next(e); }
};

const requireSuperAdmin = (req, res, next) => (req.user && req.user.role === 'super_admin' ? next() : next(forbidden('Administrator access required')));

module.exports = { authenticate, requireSuperAdmin };
