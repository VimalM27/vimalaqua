'use strict';
// Object storage abstraction. Real implementation talks to MinIO with PLATFORM credentials that never leave the backend.
function createMinioStorage(cfg) {
  const Minio = require('minio');
  const base = { accessKey: cfg.accessKey, secretKey: cfg.secretKey, region: cfg.region };
  const internal = new Minio.Client({ endPoint: cfg.endpoint, port: cfg.port, useSSL: cfg.useSSL, ...base });
  // Presigned URLs are bound to the host the browser will use, so a second client uses the public endpoint.
  const pub = new Minio.Client({ endPoint: cfg.publicEndpoint, port: cfg.publicPort, useSSL: cfg.publicUseSSL, ...base });
  return {
    async ensureBucket(name) { if (!(await internal.bucketExists(name))) await internal.makeBucket(name, cfg.region); },
    removeBucket: (name) => internal.removeBucket(name),
    put: (bucket, key, body, size, contentType) => internal.putObject(bucket, key, body, size, { 'Content-Type': contentType }),
    get: (bucket, key) => internal.getObject(bucket, key),
    remove: (bucket, key) => internal.removeObject(bucket, key),
    presignGet: (bucket, key, seconds, filename) => pub.presignedGetObject(bucket, key, seconds, {
      'response-content-disposition': `attachment; filename="${String(filename).replace(/[^\w.\- ]/g, '_')}"`,
    }),
    async ping() { await internal.listBuckets(); return true; },
  };
}
module.exports = { createMinioStorage };
