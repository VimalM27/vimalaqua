'use strict';
// Treasure Hunt: PUBLIC endpoints (guests included).
//   GET  /api/treasure/page?p=<page_key>   the visitor's OWN hidden stars for this page (never anyone else's, never the tier)
//   POST /api/treasure/claim               { ref, ticket }  open one of the visitor's own stars
//   GET  /api/treasure/me                  the visitor's collection (Treasure Gifts page)
//   POST /api/treasure/link                optional: attach the guest hunt to a logged-in Vimal27 account (Bearer token)
// The guest identity is a random 256-bit token in an HttpOnly cookie; only its SHA-256 is stored.
const nodeCrypto = require('crypto');
const { cfg } = require('../config');
const db = require('../db');
const H = require('../http');
const { httpErr } = H;

const COOKIE = () => (cfg.dev ? 'v27_hunt' : '__Host-v27_hunt');
const YEAR_S = 365 * 24 * 3600;
const MIN_TICKET_AGE_MS = 1200;          // a star cannot be claimed in the same instant it was delivered
const MAX_TICKET_AGE_MS = 24 * 3600 * 1000;

function secret() {
  const s = process.env.TREASURE_SECRET || process.env.ADMIN_SESSION_SECRET || '';
  if (s.length < 32) { const e = new Error('Treasure Hunt not configured: set TREASURE_SECRET (>= 32 chars)'); e.status = 503; e.public = 'The treasure hunt is not available right now.'; throw e; }
  return s;
}
const sha256 = (s) => nodeCrypto.createHash('sha256').update(String(s)).digest('hex');
const hmac = (label, s) => nodeCrypto.createHmac('sha256', secret()).update(label + ':' + s).digest('hex');
const ipHash = (req) => hmac('ip', H.clientIp(req)).slice(0, 40);            // raw IPs are never stored
const makeTicket = (playerId, ref, now) => { const t = String(now || Date.now()); return t + '.' + hmac('ticket', playerId + ':' + ref + ':' + t).slice(0, 32); };
function checkTicket(playerId, ref, ticket) {
  const m = /^(\d{13})\.([a-f0-9]{32})$/.exec(String(ticket || '')); if (!m) return 'bad';
  const good = hmac('ticket', playerId + ':' + ref + ':' + m[1]).slice(0, 32);
  const a = Buffer.from(good), b = Buffer.from(m[2]); if (a.length !== b.length || !nodeCrypto.timingSafeEqual(a, b)) return 'bad';
  const age = Date.now() - Number(m[1]); if (age < MIN_TICKET_AGE_MS) return 'early'; if (age > MAX_TICKET_AGE_MS) return 'stale';
  return 'ok';
}
function cookieHeader(value, maxAge) {
  const p = [COOKIE() + '=' + value, 'Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=' + maxAge]; if (!cfg.dev) p.push('Secure'); return p.join('; ');
}
async function rpc(fn, args) { return db.rpc(fn, args); }

// Resolve (or, if allowed, create) the visitor's player from the cookie.
async function session(req, create) {
  secret();
  const tok = H.parseCookies(req)[COOKIE()];
  const valid = typeof tok === 'string' && /^[A-Za-z0-9_-]{43}$/.test(tok);
  const fresh = !valid && create ? nodeCrypto.randomBytes(32).toString('base64url') : null;
  const r = await rpc('treasure_session', { p_token_hash: valid ? sha256(tok) : null, p_new_token_hash: fresh ? sha256(fresh) : null, p_ip_hash: ipHash(req) });
  const headers = r && r.created && fresh ? { 'Set-Cookie': cookieHeader(fresh, YEAR_S) } : undefined;
  return { s: r || { enabled: false }, headers, tokenHash: valid ? sha256(tok) : (fresh ? sha256(fresh) : null) };
}

const PAGE_KEY = /^[a-z0-9][a-z0-9/_-]{0,100}$/;
const normPage = (p) => String(p || '').toLowerCase().replace(/\.html$/, '').replace(/^\/+|\/+$/g, '');

async function page(req, res, q) {
  const key = normPage(q.p); if (!PAGE_KEY.test(key)) throw httpErr(400, 'Invalid page');
  const { s, headers } = await session(req, true);
  if (s.rate_limited) throw Object.assign(httpErr(429, 'Too many requests. Please try again in a little while.'), { retryAfter: 600 });
  if (!s.enabled || s.error) return H.json(res, 200, { enabled: false });
  if (s.status === 'disabled') return H.json(res, 200, { enabled: true, paused: true, publicId: s.public_id, stars: [], found: 0, total: 10 }, headers);
  const r = await rpc('treasure_page_stars', { p_player: s.player_id, p_page: key });
  if (!r || !r.enabled) return H.json(res, 200, { enabled: false }, headers);
  const now = Date.now();
  return H.json(res, 200, { enabled: true, publicId: s.public_id, linked: !!s.linked, found: r.found || 0, total: r.total || 10,
    stars: (r.stars || []).map((st) => ({ ref: st.ref, ticket: makeTicket(s.player_id, st.ref, now), placement: st.placement })) }, headers);
}

const CLAIM_MESSAGES = {
  already_claimed: [409, 'You already found this star!'],
  not_found: [404, 'That star is not part of your hunt.'],
  closed: [409, 'The treasure hunt is resting right now. Please come back soon!'],
  daily_limit: [429, "You've found lots of stars today! Come back tomorrow for more."],
  sold_out: [409, 'All the rewards for this hunt have been given out. Thank you for playing!'],
  player_disabled: [403, 'This hunt has been paused. Please contact us if you think this is a mistake.'],
  no_player: [401, 'Please reload the page and try again.']
};
async function claim(req, res) {
  if (!H.originOk(req)) throw httpErr(403, 'Forbidden');
  const body = await H.readJson(req, 2048);
  const ref = String((body && body.ref) || ''), ticket = String((body && body.ticket) || '');
  if (!/^[A-Z2-9]{20}$/.test(ref)) throw httpErr(400, 'Invalid star');
  const { s } = await session(req, false);
  if (!s.enabled) throw httpErr(409, CLAIM_MESSAGES.closed[1]);
  if (!s.player_id) throw httpErr(401, CLAIM_MESSAGES.no_player[1]);
  if (!(await rpc('treasure_rate_hit', { p_key: 'claim:' + s.player_id, p_window_seconds: 60, p_limit: 12 })) ||
      !(await rpc('treasure_rate_hit', { p_key: 'claimip:' + ipHash(req), p_window_seconds: 600, p_limit: 80 }))) {
    throw Object.assign(httpErr(429, 'Slow down a little, treasure hunter! Try again in a minute.'), { retryAfter: 60 });
  }
  const t = checkTicket(s.player_id, ref, ticket);
  if (t === 'early') throw httpErr(429, 'Easy there! Take a moment to look around first.');
  if (t !== 'ok') { const e = httpErr(400, 'This star needs a refresh. Reloading…'); e.code = 'stale'; throw e; }
  const r = await rpc('treasure_claim', { p_player: s.player_id, p_ref: ref, p_ip_hash: ipHash(req) });
  if (!r || !r.ok) { const m = CLAIM_MESSAGES[r && r.code] || [409, 'Could not open this star.']; const e = httpErr(m[0], m[1]); e.code = r && r.code; throw e; }
  return H.json(res, 200, { ok: true, tier: r.tier, percent: Number(r.percent), maxDiscount: Number(r.max_discount), minOrder: Number(r.min_order), code: r.code,
    expiresAt: r.expires_at, found: r.found, total: r.total, liveExcluded: !!r.live_excluded, categories: r.categories || null });
}

async function me(req, res) {
  const { s, headers } = await session(req, true);
  if (s.rate_limited) throw Object.assign(httpErr(429, 'Too many requests. Please try again in a little while.'), { retryAfter: 600 });
  if (!s.enabled || s.error) return H.json(res, 200, { enabled: false });
  const r = await rpc('treasure_collection', { p_player: s.player_id });
  delete r.player_id;
  return H.json(res, 200, Object.assign({ publicId: r.public_id }, r), headers);
}

// default verifier asks Supabase Auth who owns this access token (the token is the user's own, sent by the browser)
let verifyUser = async (token) => {
  const res = await fetch(cfg.supabaseUrl + '/auth/v1/user', { headers: { apikey: cfg.serviceKey, Authorization: 'Bearer ' + token } });
  if (!res.ok) return null; const u = await res.json(); return u && /^[0-9a-f-]{36}$/i.test(u.id || '') ? u.id : null;
};
async function link(req, res) {
  if (!H.originOk(req)) throw httpErr(403, 'Forbidden');
  const auth = String(req.headers.authorization || ''); const m = /^Bearer ([A-Za-z0-9._~+\/-]{20,4000})$/.exec(auth);
  if (!m) throw httpErr(401, 'Please log in to save your hunt to your account.');
  const { s, tokenHash } = await session(req, false);
  if (!s.player_id) throw httpErr(401, 'Play a little first, then save your hunt.');
  if (!(await rpc('treasure_rate_hit', { p_key: 'link:' + ipHash(req), p_window_seconds: 3600, p_limit: 20 }))) throw Object.assign(httpErr(429, 'Too many attempts. Try again later.'), { retryAfter: 3600 });
  const uid = await verifyUser(m[1]); if (!uid) throw httpErr(401, 'Your login has expired. Please log in again.');
  const r = await rpc('treasure_link_account', { p_player: s.player_id, p_token_hash: tokenHash, p_user: uid });
  const msg = { linked: 'Saved! Log in on any device to continue your hunt.', already: 'Your hunt is already saved to your account.',
    switched: 'Welcome back! This device is now using the hunt saved on your account. Coupons you found as a guest are still valid.',
    conflict: 'This device already has a hunt saved to a different account.', blocked: 'This account’s hunt is paused. Please contact us.' }[r.status];
  if (!msg) throw httpErr(409, 'Could not save your hunt.');
  return H.json(res, r.status === 'conflict' || r.status === 'blocked' ? 409 : 200, { ok: r.status !== 'conflict' && r.status !== 'blocked', status: r.status, message: msg });
}

async function handle(req, res) {
  try {
    const u = new URL(req.url, 'http://x'); const route = u.pathname.replace(/^\/api\/treasure\/?/, '').replace(/\/+$/, '');
    const q = Object.fromEntries(u.searchParams); const m = req.method;
    if (route === 'page' && m === 'GET') return await page(req, res, q);
    if (route === 'me' && m === 'GET') return await me(req, res);
    if (route === 'claim' && m === 'POST') return await claim(req, res);
    if (route === 'link' && m === 'POST') return await link(req, res);
    if (['page', 'me', 'claim', 'link'].includes(route)) throw httpErr(405, 'Method not allowed');
    throw httpErr(404, 'Not found');
  } catch (e) {
    const status = e.status && e.status < 600 ? e.status : 500;
    if (status >= 500) console.error('[treasure]', e && e.message);
    if (!res.headersSent) H.json(res, status, { error: e.public || (status >= 500 ? 'Something went wrong' : 'Request failed'), code: e.code }, e.retryAfter ? { 'Retry-After': String(e.retryAfter) } : undefined);
  }
}
module.exports = { handle, makeTicket, checkTicket, setAuthVerifier(fn) { verifyUser = fn; }, normPage, _ipHash: ipHash };
