'use strict';
const crypto = require('crypto');
const { config } = require('../config');

const key = () => crypto.createHash('sha256').update(String(config.secretsKey)).digest();

function encrypt(plain) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const ct = Buffer.concat([c.update(String(plain), 'utf8'), c.final()]);
  return ['v1', iv.toString('base64'), c.getAuthTag().toString('base64'), ct.toString('base64')].join(':');
}
function decrypt(blob) {
  const [v, iv, tag, ct] = String(blob).split(':');
  if (v !== 'v1') throw new Error('Unsupported secret format');
  const d = crypto.createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64'));
  d.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([d.update(Buffer.from(ct, 'base64')), d.final()]).toString('utf8');
}
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
const randomToken = (bytes = 48) => crypto.randomBytes(bytes).toString('base64url');
const randomHex = (bytes = 6) => crypto.randomBytes(bytes).toString('hex');
const randomPassword = () => crypto.randomBytes(24).toString('base64url');
const uuid = () => crypto.randomUUID();
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuid = (s) => typeof s === 'string' && UUID_RE.test(s);

function encryptJson(obj) { return encrypt(JSON.stringify(obj || {})); }
function decryptJson(blob) { return blob ? JSON.parse(decrypt(blob)) : {}; }

module.exports = { encrypt, decrypt, encryptJson, decryptJson, sha256, randomToken, randomHex, randomPassword, uuid, isUuid };
