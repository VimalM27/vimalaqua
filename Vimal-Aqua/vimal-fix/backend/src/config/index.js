'use strict';
const e = process.env;
const int = (k, d) => (e[k] !== undefined && e[k] !== '' ? parseInt(e[k], 10) : d);
const bool = (k, d) => (e[k] === undefined || e[k] === '' ? d : e[k] === 'true');
const list = (k, d) => (e[k] ? e[k].split(',').map((s) => s.trim()).filter(Boolean) : d);

const MB = 1024 * 1024;
const GB = 1024 * MB;

const config = {
  env: e.NODE_ENV || 'development',
  port: int('PORT', 4000),
  databaseUrl: e.DATABASE_URL || 'postgres://unifiedcloud:unifiedcloud@localhost:5432/unifiedcloud',
  userDbAdminUrl: e.USER_DB_ADMIN_URL || '',
  userDb: {
    internalHost: e.USER_DB_INTERNAL_HOST || 'userdb',
    internalPort: int('USER_DB_INTERNAL_PORT', 5432),
    publicHost: e.USER_DB_PUBLIC_HOST || 'localhost',
    publicPort: int('USER_DB_PUBLIC_PORT', 5433),
  },
  redisUrl: e.REDIS_URL || 'redis://localhost:6379',
  jwt: {
    accessSecret: e.JWT_ACCESS_SECRET || '',
    accessTtlSeconds: int('JWT_ACCESS_TTL_SECONDS', 900),
    refreshTtlDays: int('JWT_REFRESH_TTL_DAYS', 14),
  },
  secretsKey: e.SECRETS_KEY || '',
  cookieSecure: bool('COOKIE_SECURE', false),
  corsOrigins: list('CORS_ORIGINS', ['http://console.localhost:8000', 'http://localhost:3000', 'http://localhost:5173']),
  rateLimit: {
    windowMs: 15 * 60 * 1000,
    max: int('RATE_LIMIT_MAX', 600),
    authMax: int('RATE_LIMIT_AUTH_MAX', 30),
  },
  minio: {
    endpoint: e.MINIO_ENDPOINT || 'localhost',
    port: int('MINIO_PORT', 9000),
    useSSL: bool('MINIO_USE_SSL', false),
    accessKey: e.MINIO_ACCESS_KEY || '',
    secretKey: e.MINIO_SECRET_KEY || '',
    publicEndpoint: e.MINIO_PUBLIC_ENDPOINT || 'localhost',
    publicPort: int('MINIO_PUBLIC_PORT', 9000),
    publicUseSSL: bool('MINIO_PUBLIC_USE_SSL', false),
    region: e.MINIO_REGION || 'us-east-1',
    systemBucket: e.MINIO_SYSTEM_BUCKET || 'uc-system',
  },
  limits: {
    maxUploadBytes: int('MAX_UPLOAD_MB', 50) * MB,
    maxSourceZipBytes: int('MAX_SOURCE_ZIP_MB', 50) * MB,
    maxExtractedBytes: int('MAX_EXTRACTED_MB', 300) * MB,
    maxExtractedFiles: int('MAX_EXTRACTED_FILES', 8000),
    maxSignedUrlSeconds: 7 * 24 * 3600,
  },
  defaultQuota: {
    maxProjects: int('QUOTA_MAX_PROJECTS', 5),
    maxStorageBytes: int('QUOTA_MAX_STORAGE_MB', 1024) * MB,
    maxBuckets: int('QUOTA_MAX_BUCKETS', 10),
    maxDeployments: int('QUOTA_MAX_DEPLOYMENTS', 3),
    maxComputeInstances: int('QUOTA_MAX_COMPUTE', 3),
    maxDatabases: int('QUOTA_MAX_DATABASES', 2),
  },
  apps: {
    domain: e.APPS_DOMAIN || 'apps.localhost',
    publicPort: int('APPS_PUBLIC_PORT', 8000),
    scheme: bool('TLS_ENABLED', false) ? 'https' : 'http',
    network: e.APPS_NETWORK || 'unifiedcloud_apps',
    tlsEnabled: bool('TLS_ENABLED', false),
    certResolver: e.TRAEFIK_CERT_RESOLVER || 'letsencrypt',
    defaultMemoryMb: int('APP_MEMORY_MB', 256),
    defaultCpus: parseFloat(e.APP_CPUS || '0.5'),
    buildMemoryMb: int('BUILD_MEMORY_MB', 1024),
    buildTimeoutMs: int('BUILD_TIMEOUT_MS', 10 * 60 * 1000),
    pipelineTimeoutMs: int('DEPLOY_TIMEOUT_MS', 15 * 60 * 1000),
    healthTimeoutMs: int('HEALTH_TIMEOUT_MS', 60 * 1000),
    npmIgnoreScripts: bool('NPM_IGNORE_SCRIPTS', true),
  },
  compute: {
    imageAllowlist: list('COMPUTE_IMAGE_ALLOWLIST', [
      'nginxinc/nginx-unprivileged:1.27-alpine',
      'node:20-alpine',
      'python:3.12-alpine',
      'redis:7-alpine',
      'busybox:1.36',
    ]),
  },
  docker: {
    host: e.DOCKER_HOST_PROXY || 'docker-proxy',
    port: int('DOCKER_HOST_PROXY_PORT', 2375),
  },
  prometheusUrl: e.PROMETHEUS_URL || '',
  workerStatsIntervalMs: int('WORKER_STATS_INTERVAL_MS', 20000),
  workerUsageIntervalMs: int('WORKER_USAGE_INTERVAL_MS', 300000),
  isProd: (e.NODE_ENV || 'development') === 'production',
  isTest: (e.NODE_ENV || '') === 'test',
};

function assertSafe(c = config) {
  const problems = [];
  const weak = (v) => !v || v.length < 32 || /change[-_ ]?me/i.test(v);
  if (weak(c.jwt.accessSecret)) problems.push('JWT_ACCESS_SECRET must be set to a random value of at least 32 characters');
  if (weak(c.secretsKey)) problems.push('SECRETS_KEY must be set to a random value of at least 32 characters');
  if (!c.minio.accessKey || !c.minio.secretKey || /change[-_ ]?me/i.test(c.minio.secretKey)) problems.push('MINIO_ACCESS_KEY / MINIO_SECRET_KEY must be set (no shared defaults)');
  if (c.isProd && !c.cookieSecure) problems.push('COOKIE_SECURE must be true in production (serve the console over HTTPS)');
  if (problems.length) {
    const err = new Error('Unsafe configuration:\n - ' + problems.join('\n - '));
    err.code = 'UNSAFE_CONFIG';
    throw err;
  }
}

module.exports = { config, assertSafe, MB, GB };
