// Treasure Hunt: PUBLIC endpoints (guests included), Cloudflare version.
//   GET  /api/treasure/page?p=<page_key>   the visitor's OWN hidden stars for this page (never anyone else's, never the level)
//   POST /api/treasure/claim               { ref, ticket }  open one of the visitor's own stars
//   GET  /api/treasure/me                  the visitor's collection (Treasure Gifts page)
//   POST /api/treasure/link                optional: attach the guest hunt to a logged-in account (Bearer = Supabase login token)
// Guest identity = random 256-bit token in an HttpOnly cookie; only its SHA-256 is stored in Supabase.
import { httpErr, json, sha256, hmacHex, randomToken, safeEqual, secretOf, isHttps, clientIp, parseCookies, originOk, readJson, rpc, authUser, bearer } from './util.js';

const YEAR_S = 365 * 24 * 3600;
const MIN_TICKET_AGE_MS = 1200;                  // a star cannot be claimed in the same instant it was delivered
const MAX_TICKET_AGE_MS = 24 * 3600 * 1000;
const cookieName = (request) => (isHttps(request) ? '__Host-v27_hunt' : 'v27_hunt');       // __Host- needs HTTPS; plain http only happens on localhost
function cookieHeader(request, value, maxAge) {
  const p = [cookieName(request) + '=' + value, 'Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=' + maxAge]; if (isHttps(request)) p.push('Secure'); return p.join('; ');
}
const ipHash = async (env, request) => (await hmacHex(secretOf(env), 'ip', clientIp(request))).slice(0, 40);      // raw IPs are never stored
export async function makeTicket(env, playerId, ref, now) { const t = String(now || Date.now()); return t + '.' + (await hmacHex(secretOf(env), 'ticket', playerId + ':' + ref + ':' + t)).slice(0, 32); }
async function checkTicket(env, playerId, ref, ticket) {
  const m = /^(\d{13})\.([a-f0-9]{32})$/.exec(String(ticket || '')); if (!m) return 'bad';
  const good = (await hmacHex(secretOf(env), 'ticket', playerId + ':' + ref + ':' + m[1])).slice(0, 32);
  if (!safeEqual(good, m[2])) return 'bad';
  const age = Date.now() - Number(m[1]); if (age < MIN_TICKET_AGE_MS) return 'early'; if (age > MAX_TICKET_AGE_MS) return 'stale';
  return 'ok';
}

// Resolve (or, if allowed, create) the visitor's player from the cookie.
async function session(env, request, create) {
  secretOf(env);
  const tok = parseCookies(request)[cookieName(request)];
  const valid = typeof tok === 'string' && /^[A-Za-z0-9_-]{43}$/.test(tok);
  const fresh = !valid && create ? randomToken() : null;
  const r = await rpc(env, 'treasure_session', { p_token_hash: valid ? await sha256(tok) : null, p_new_token_hash: fresh ? await sha256(fresh) : null, p_ip_hash: await ipHash(env, request) });
  const headers = r && r.created && fresh ? { 'Set-Cookie': cookieHeader(request, fresh, YEAR_S) } : undefined;
  return { s: r || { enabled: false }, headers, tokenHash: valid ? await sha256(tok) : (fresh ? await sha256(fresh) : null) };
}

const PAGE_KEY = /^[a-z0-9][a-z0-9/_-]{0,100}$/;
export const normPage = (p) => String(p || '').toLowerCase().replace(/\.html$/, '').replace(/^\/+|\/+$/g, '');
const tooMany = (secs, msg) => httpErr(429, msg || 'Too many requests. Please try again in a little while.', { retryAfter: secs });

async function page(env, request, q) {
  const key = normPage(q.get('p')); if (!PAGE_KEY.test(key)) throw httpErr(400, 'Invalid page');
  const { s, headers } = await session(env, request, true);
  if (s.rate_limited) throw tooMany(600);
  if (!s.enabled || s.error) return json({ enabled: false });
  if (s.status === 'disabled') return json({ enabled: true, paused: true, publicId: s.public_id, stars: [], found: 0, total: 10 }, 200, headers);
  const r = await rpc(env, 'treasure_page_stars', { p_player: s.player_id, p_page: key });
  if (!r || !r.enabled) return json({ enabled: false }, 200, headers);
  const now = Date.now();
  const stars = await Promise.all((r.stars || []).map(async (st) => ({ ref: st.ref, ticket: await makeTicket(env, s.player_id, st.ref, now), placement: st.placement })));
  return json({ enabled: true, publicId: s.public_id, linked: !!s.linked, found: r.found || 0, total: r.total || 10, stars }, 200, headers);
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
async function claim(env, request) {
  if (!originOk(request)) throw httpErr(403, 'Forbidden');
  const body = await readJson(request, 2048);
  const ref = String(body.ref || ''), ticket = String(body.ticket || '');
  if (!/^[A-Z2-9]{20}$/.test(ref)) throw httpErr(400, 'Invalid star');
  const { s } = await session(env, request, false);
  if (!s.enabled) throw httpErr(409, CLAIM_MESSAGES.closed[1]);
  if (!s.player_id) throw httpErr(401, CLAIM_MESSAGES.no_player[1]);
  const ih = await ipHash(env, request);
  if (!(await rpc(env, 'treasure_rate_hit', { p_key: 'claim:' + s.player_id, p_window_seconds: 60, p_limit: 12 })) ||
      !(await rpc(env, 'treasure_rate_hit', { p_key: 'claimip:' + ih, p_window_seconds: 600, p_limit: 80 }))) throw tooMany(60, 'Slow down a little, treasure hunter! Try again in a minute.');
  const t = await checkTicket(env, s.player_id, ref, ticket);
  if (t === 'early') throw httpErr(429, 'Easy there! Take a moment to look around first.');
  if (t !== 'ok') throw httpErr(400, 'This star needs a refresh. Reloading…', { code: 'stale' });
  const r = await rpc(env, 'treasure_claim', { p_player: s.player_id, p_ref: ref, p_ip_hash: ih });
  if (!r || !r.ok) { const m = CLAIM_MESSAGES[r && r.code] || [409, 'Could not open this star.']; throw httpErr(m[0], m[1], { code: r && r.code }); }
  return json({ ok: true, tier: r.tier, percent: Number(r.percent), maxDiscount: Number(r.max_discount), minOrder: Number(r.min_order), code: r.code,
    expiresAt: r.expires_at, found: r.found, total: r.total, liveExcluded: !!r.live_excluded, categories: r.categories || null });
}

async function me(env, request) {
  const { s, headers } = await session(env, request, true);
  if (s.rate_limited) throw tooMany(600);
  if (!s.enabled || s.error) return json({ enabled: false });
  const r = await rpc(env, 'treasure_collection', { p_player: s.player_id });
  delete r.player_id;
  return json(Object.assign({ publicId: r.public_id }, r), 200, headers);
}

async function link(env, request) {
  if (!originOk(request)) throw httpErr(403, 'Forbidden');
  const token = bearer(request); if (!token) throw httpErr(401, 'Please log in to save your hunt to your account.');
  const { s, tokenHash } = await session(env, request, false);
  if (!s.player_id) throw httpErr(401, 'Play a little first, then save your hunt.');
  if (!(await rpc(env, 'treasure_rate_hit', { p_key: 'link:' + (await ipHash(env, request)), p_window_seconds: 3600, p_limit: 20 }))) throw tooMany(3600, 'Too many attempts. Try again later.');
  const user = await authUser(env, token); if (!user) throw httpErr(401, 'Your login has expired. Please log in again.');
  const r = await rpc(env, 'treasure_link_account', { p_player: s.player_id, p_token_hash: tokenHash, p_user: user.id });
  const msg = { linked: 'Saved! Log in on any device to continue your hunt.', already: 'Your hunt is already saved to your account.',
    switched: 'Welcome back! This device is now using the hunt saved on your account. Coupons you found as a guest are still valid.',
    conflict: 'This device already has a hunt saved to a different account.', blocked: 'This account’s hunt is paused. Please contact us.' }[r && r.status];
  if (!msg) throw httpErr(409, 'Could not save your hunt.');
  const bad = r.status === 'conflict' || r.status === 'blocked';
  return json({ ok: !bad, status: r.status, message: msg }, bad ? 409 : 200);
}

export async function handlePublic(env, request, route, url) {
  const m = request.method, q = url.searchParams;
  if (route === 'page' && m === 'GET') return page(env, request, q);
  if (route === 'me' && m === 'GET') return me(env, request);
  if (route === 'claim' && m === 'POST') return claim(env, request);
  if (route === 'link' && m === 'POST') return link(env, request);
  if (['page', 'me', 'claim', 'link'].includes(route)) throw httpErr(405, 'Method not allowed');
  throw httpErr(404, 'Not found');
}
