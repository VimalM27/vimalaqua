'use strict';
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const rateLimit = require('express-rate-limit');
const { config } = require('./config');
const { authenticate, requireSuperAdmin } = require('./middleware/auth');
const { notFoundHandler, errorHandler } = require('./middleware/errors');
const { ok } = require('./utils/http');
const { createMetrics } = require('./services/metrics');
const openapi = require('./openapi');

// All collaborators are injected so the same app runs against real services or in-memory fakes in tests.
function createApp(deps) {
  const { db } = deps;
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(helmet());
  app.use(cors({ origin: config.corsOrigins, credentials: true }));
  app.use(express.json({ limit: '256kb' }));

  const metrics = createMetrics(db);
  app.use(metrics.middleware);
  app.get('/metrics', async (req, res) => { res.set('Content-Type', metrics.registry.contentType); res.end(await metrics.registry.metrics()); });

  const api = express.Router();
  api.use(rateLimit({ windowMs: config.rateLimit.windowMs, limit: config.rateLimit.max, standardHeaders: true, legacyHeaders: false, message: { success: false, error: { code: 'RATE_LIMITED', message: 'Too many requests. Slow down and retry shortly.' } } }));
  const authLimiter = rateLimit({ windowMs: config.rateLimit.windowMs, limit: config.rateLimit.authMax, standardHeaders: true, legacyHeaders: false, message: { success: false, error: { code: 'RATE_LIMITED', message: 'Too many attempts. Try again later.' } } });

  api.get('/health', async (req, res) => {
    const check = async (fn) => { try { await fn(); return 'up'; } catch (_) { return 'down'; } };
    const checks = {
      database: await check(() => db.query('SELECT 1')),
      redis: deps.redis ? await check(() => deps.redis.ping()) : 'not_configured',
      storage: await check(() => deps.storage.ping()),
      userDatabaseService: await check(() => deps.provisioner.ping()),
    };
    const healthy = Object.values(checks).every((v) => v === 'up' || v === 'not_configured');
    res.status(healthy ? 200 : 503).json({ success: healthy, data: { status: healthy ? 'ok' : 'degraded', checks, time: new Date().toISOString() } });
  });
  api.get('/openapi.json', (req, res) => res.json(openapi));

  api.use('/auth/login', authLimiter);
  api.use('/auth/register', authLimiter);
  api.use('/auth/password-reset', authLimiter);
  api.use('/auth', require('./modules/auth/routes')(deps));
  api.use(require('./modules/storage/routes').publicRoutes(deps));

  const secured = express.Router();
  secured.use(authenticate(db));
  secured.use(require('./modules/users/routes')(deps));
  secured.use(require('./modules/tenants/routes')(deps));
  secured.use(require('./modules/projects/routes')(deps));
  secured.use(require('./modules/storage/routes')(deps));
  secured.use(require('./modules/compute/routes')(deps));
  secured.use(require('./modules/deployments/routes')(deps));
  secured.use(require('./modules/databases/routes')(deps));
  secured.use(require('./modules/networking/routes')(deps));
  secured.use(require('./modules/monitoring/routes')(deps));
  secured.use('/admin', requireSuperAdmin, require('./modules/admin/routes')(deps));
  api.use(secured);

  app.use('/api/v1', api);
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
module.exports = { createApp };
