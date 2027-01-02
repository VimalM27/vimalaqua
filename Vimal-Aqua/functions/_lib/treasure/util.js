// Treasure Hunt: shared helpers for Cloudflare Pages Functions (Workers runtime: Web APIs only, no Node built-ins).
// Secrets come ONLY from Cloudflare environment bindings (context.env); nothing secret is ever returned to a browser.

export class HttpError extends Error {
  constructor(status, message, extra) { super(message); this.status = status; this.public = message; Object.assign(this, extra || {}); }
}
export const httpErr = (status, message, extra) => new HttpError(status, message, extra);

const SECURITY_HEADERS = {
  'Cache-Control': 'no-store, max-age=0',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'X-Robots-Tag': 'noindex, nofollow'
};
export function json(body, status = 200, headers) {
  const h = new Headers(Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, SECURITY_HEADERS));
  if (headers) for (const [k, v] of Object.entries(headers)) h.append(k, v);
  return new Response(JSON.stringify(body), { status, headers: h });
}
export function send(body, status, contentType, headers) {
  const h = new Headers(Object.assign({ 'Content-Type': contentType }, SECURITY_HEADERS));
  if (headers) for (const [k, v] of Object.entries(headers)) h.append(k, v);
  return new Response(body, { status, headers: h });
}

const enc = new TextEncoder();
const toHex = (buf) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
export async function sha256(s) { return toHex(await crypto.subtle.digest('SHA-256', enc.encode(String(s)))); }
const keyCache = new Map();
async function hmacKey(secret) {
  let k = keyCache.get(secret);
  if (!k) { k = crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']); keyCache.set(secret, k); }
  return k;
}
export async function hmacHex(secret, label, s) { return toHex(await crypto.subtle.sign('HMAC', await hmacKey(secret), enc.encode(label + ':' + s))); }
export function randomToken() {            // 32 random bytes -> 43 url-safe characters
  const b = crypto.getRandomValues(new Uint8Array(32)); let s = '';
  for (const x of b) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function safeEqual(a, b) {
  a = String(a); b = String(b); if (a.length !== b.length) return false;
  let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0;
}

export function secretOf(env) {
  const s = (env && (env.TREASURE_SECRET || env.ADMIN_SESSION_SECRET)) || '';
  if (s.length < 32) throw httpErr(503, 'The treasure hunt is not available right now.', { log: 'TREASURE_SECRET (or ADMIN_SESSION_SECRET) must be set to >= 32 characters' });
  return s;
}
export function supabaseOf(env) {
  const url = String((env && env.SUPABASE_URL) || '').trim().replace(/\/+$/, ''),
      key = String((env && env.SUPABASE_SERVICE_ROLE_KEY) || '').trim();
        if (!/^https?:\/\//.test(url) || key.length < 20) throw httpErr(503, 'The treasure hunt is not available right now.', { log: 'SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY are not configured' });
  return { url, key, anon: String(env.SUPABASE_ANON_KEY || '') };
}

export const isHttps = (request) => new URL(request.url).protocol === 'https:';
export const clientIp = (request) => request.headers.get('CF-Connecting-IP') || '0.0.0.0';       // set by Cloudflare itself; not client-controllable
export function parseCookies(request) {
  const out = {}; const raw = request.headers.get('Cookie') || '';
  for (const part of raw.split(';')) { const i = part.indexOf('='); if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim(); }
  return out;
}
// state-changing requests must come from our own site (browsers always send Origin on fetch POST/PUT)
export function originOk(request) {
  const o = request.headers.get('Origin'); if (!o) return false;
  try { return new URL(o).origin === new URL(request.url).origin; } catch (e) { return false; }
}
export async function readJson(request, maxBytes) {
  const len = Number(request.headers.get('Content-Length') || 0);
  if (len > maxBytes) throw httpErr(413, 'Request too large');
  const text = await request.text(); if (text.length > maxBytes) throw httpErr(413, 'Request too large');
  if (!text) return {};
  try { const v = JSON.parse(text); return v && typeof v === 'object' ? v : {}; } catch (e) { throw httpErr(400, 'Invalid JSON'); }
}

// ---- Supabase (server side only): PostgREST rpc, Auth user lookup, admin role check
function authHeaders(key) {
  const cleanKey = String(key || '').replace(/[\r\n\t]/g, '').trim();
  const h = { apikey: cleanKey, Accept: 'application/json' };
  if (cleanKey.startsWith('eyJ')) h.Authorization = 'Bearer ' + cleanKey;
  return h;
}
export async function rpc(env, fn, args) {
  const { url, key } = supabaseOf(env); let res;
  try { res = await fetch(url + '/rest/v1/rpc/' + fn, { method: 'POST', headers: Object.assign(authHeaders(key), { 'Content-Type': 'application/json' }), body: JSON.stringify(args || {}), signal: AbortSignal.timeout(9000) }); }
  catch (e) { throw httpErr(502, 'Something went wrong', { log: 'supabase unreachable: ' + (e && e.message) }); }
  const text = await res.text(); let data = null; try { data = text ? JSON.parse(text) : null; } catch (e) { /* non-JSON */ }
  if (!res.ok) { const err = httpErr(502, 'Something went wrong', { log: 'rpc ' + fn + ' failed ' + res.status }); err.db = { message: (data && data.message) || text.slice(0, 200) }; throw err; }
  return data;
}
// Who owns this Supabase login token? (the token is the visitor's own, sent by their browser)
export async function authUser(env, token) {
  const { url, key, anon } = supabaseOf(env);
  try {
    const res = await fetch(url + '/auth/v1/user', { headers: { apikey: anon || key, Authorization: 'Bearer ' + token, Accept: 'application/json' }, signal: AbortSignal.timeout(9000) });
    if (!res.ok) return null; const u = await res.json();
    return u && /^[0-9a-f-]{36}$/i.test(u.id || '') ? { id: u.id, email: u.email || '' } : null;
  } catch (e) { return null; }
}
// Same rule your admin dashboard uses: a row in user_roles with role = 'admin'
export async function isAdmin(env, uid) {
  const { url, key } = supabaseOf(env);
  try {
    const res = await fetch(url + '/rest/v1/user_roles?select=role&role=eq.admin&user_id=eq.' + encodeURIComponent(uid) + '&limit=1', { headers: authHeaders(key), signal: AbortSignal.timeout(9000) });
    if (!res.ok) return false; const rows = await res.json(); return Array.isArray(rows) && rows.length === 1;
  } catch (e) { return false; }
}
export function bearer(request) {
  const m = /^Bearer ([A-Za-z0-9._~+\/-]{20,4000})$/.exec(request.headers.get('Authorization') || ''); return m ? m[1] : null;
}
