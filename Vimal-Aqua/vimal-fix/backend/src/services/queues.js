'use strict';
// BullMQ wiring. Both the API (producer) and the worker (consumer) use the same queue names.
const QUEUE_NAMES = { deployments: 'uc-deployments', compute: 'uc-compute' };

function createRedis(url) {
  const IORedis = require('ioredis');
  return new IORedis(url, { maxRetriesPerRequest: null, enableReadyCheck: true });
}
function createQueues(connection) {
  const { Queue } = require('bullmq');
  const opts = { connection, defaultJobOptions: { removeOnComplete: 200, removeOnFail: 500, attempts: 1 } };
  return { deployments: new Queue(QUEUE_NAMES.deployments, opts), compute: new Queue(QUEUE_NAMES.compute, opts) };
}
module.exports = { QUEUE_NAMES, createRedis, createQueues };
