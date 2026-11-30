'use strict';
const { ipOf } = require('../utils/http');

// Never throws: auditing must not break the request that is being audited.
async function audit(db, req, { action, resourceType, resourceId, tenantId, metadata, userId }) {
  try {
    await db.query(
      'INSERT INTO audit_logs (user_id, tenant_id, action, resource_type, resource_id, metadata, ip, user_agent) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',
      [
        userId !== undefined ? userId : (req && req.user ? req.user.id : null),
        tenantId || null,
        action,
        resourceType || null,
        resourceId ? String(resourceId) : null,
        metadata ? JSON.stringify(metadata) : null,
        req ? ipOf(req) : null,
        req && req.headers ? String(req.headers['user-agent'] || '').slice(0, 300) : null,
      ]
    );
  } catch (e) {
    if (process.env.NODE_ENV !== 'test') console.error('[audit] failed', e.message);
  }
}
module.exports = { audit };
