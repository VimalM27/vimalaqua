// Treasure Hunt: ADMIN endpoints, Cloudflare version.  /api/treasure/admin/<action>
// Authorisation = YOUR existing dashboard rules: a valid Supabase login AND a row in user_roles with role = 'admin'.
// The login token travels in an Authorization header (never a cookie), so cross-site request forgery cannot ride on it; an Origin check is applied on top for every write.
import { httpErr, json, send, rpc, authUser, isAdmin, bearer, originOk, readJson } from './util.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uuid = (v) => { if (!UUID.test(String(v || ''))) throw httpErr(400, 'Invalid id'); return String(v); };

const FRIENDLY = [
  [/treasure_campaigns_check\b|bronze_count \+/i, 'Bronze + Silver + Gold quantities must add up to exactly 10.'],
  [/treasure_campaigns_slug_key/i, 'That campaign slug is already in use.'],
  [/treasure_campaigns_slug_check/i, 'Slug: 3-40 characters, lowercase letters, numbers and dashes.'],
  [/treasure_locations_code_key/i, 'That location code is already in use.'],
  [/treasure_locations_code_check/i, 'Location code: 2-49 characters, lowercase letters, numbers and dashes.'],
  [/treasure_locations_page_key_check/i, 'Page key may contain lowercase letters, numbers, dashes, underscores and "/" only (example: toys, product/koi-fish).'],
  [/_percent_check/i, 'Discount percentages must be between 1 and 90.'],
  [/_max_discount_check|_min_order_check/i, 'Amounts must be positive numbers.'],
  [/coupon_valid_days_check/i, 'Coupon validity must be 1-365 days.'],
  [/daily_claim_limit_check/i, 'Daily limit must be between 1 and 100.'],
  [/treasure_one_active_campaign/i, 'Only one campaign can be active at a time.'],
  [/ends_at/i, 'The end date must be after the start date.']
];
async function call(env, fn, args) {
  try { return await rpc(env, fn, args); } catch (e) {
    if (e.db && e.db.message) { const m = String(e.db.message); const hit = FRIENDLY.find((f) => f[0].test(m)); throw httpErr(400, hit ? hit[1] : m.split('\n')[0].slice(0, 200)); }
    throw e;
  }
}
const num = (v, name, min, max) => { if (v === '' || v == null) return undefined; const n = Number(v); if (!Number.isFinite(n) || n < min || n > max) throw httpErr(400, name + ' must be a number between ' + min + ' and ' + max + '.'); return n; };
const int = (v, name, min, max) => { const n = num(v, name, min, max); if (n !== undefined && !Number.isInteger(n)) throw httpErr(400, name + ' must be a whole number.'); return n; };
const dateStr = (v, name) => { if (v === '' || v == null) return null; const t = Date.parse(v); if (isNaN(t)) throw httpErr(400, name + ' is not a valid date.'); return new Date(t).toISOString(); };
const text = (v, max) => String(v == null ? '' : v).trim().slice(0, max);

export function campaignInput(b, creating) {
  b = b || {}; const d = {};
  if (creating || b.name !== undefined) { d.name = text(b.name, 80); if (!d.name) throw httpErr(400, 'Give the campaign a name.'); }
  if (creating) { d.slug = text(b.slug, 40).toLowerCase(); if (!/^[a-z0-9][a-z0-9-]{2,39}$/.test(d.slug)) throw httpErr(400, 'Slug: 3-40 characters, lowercase letters, numbers and dashes.'); }
  for (const t of ['bronze', 'silver', 'gold']) {
    const c = int(b[t + '_count'], t + ' quantity', 0, 10); if (c !== undefined) d[t + '_count'] = c;
    const p = num(b[t + '_percent'], t + ' discount %', 1, 90); if (p !== undefined) d[t + '_percent'] = p;
    const mx = num(b[t + '_max_discount'], t + ' max discount', 1, 1000000); if (mx !== undefined) d[t + '_max_discount'] = mx;
    const mn = num(b[t + '_min_order'], t + ' minimum order', 0, 1000000); if (mn !== undefined) d[t + '_min_order'] = mn;
  }
  const cnt = ['bronze_count', 'silver_count', 'gold_count'].filter((k) => d[k] !== undefined).length;
  if (cnt && cnt !== 3) throw httpErr(400, 'Send all three quantities together.');
  if (cnt && d.bronze_count + d.silver_count + d.gold_count !== 10) throw httpErr(400, 'Bronze + Silver + Gold quantities must add up to exactly 10.');
  const v = int(b.coupon_valid_days, 'Coupon validity (days)', 1, 365); if (v !== undefined) d.coupon_valid_days = v;
  const dl = int(b.daily_claim_limit, 'Daily limit', 1, 100); if (dl !== undefined) d.daily_claim_limit = dl;
  for (const k of ['starts_at', 'ends_at', 'coupon_fixed_expiry']) if (b[k] !== undefined) d[k] = dateStr(b[k], k);
  for (const k of ['max_coupons_total', 'max_players']) if (b[k] !== undefined) d[k] = (b[k] === '' || b[k] === null) ? null : int(b[k], k, 1, 100000000);
  if (b.exclude_live !== undefined) d.exclude_live = b.exclude_live === true || b.exclude_live === 'true';
  if (b.coupon_categories !== undefined) {
    const arr = Array.isArray(b.coupon_categories) ? b.coupon_categories : String(b.coupon_categories || '').split(',');
    d.coupon_categories = arr.map((x) => text(x, 40)).filter(Boolean).slice(0, 20);
  }
  return d;
}
export function locationInput(b, creating) {
  b = b || {}; const d = {};
  if (creating) { d.code = text(b.code, 49).toLowerCase(); if (!/^[a-z0-9][a-z0-9-]{1,48}$/.test(d.code)) throw httpErr(400, 'Location code: 2-49 characters, lowercase letters, numbers and dashes.'); }
  if (creating || b.page_key !== undefined) { d.page_key = text(b.page_key, 101).toLowerCase().replace(/\.html$/, '').replace(/^\/+|\/+$/g, ''); if (!/^[a-z0-9][a-z0-9/_-]{0,100}$/.test(d.page_key)) throw httpErr(400, 'Page key may contain lowercase letters, numbers, dashes, underscores and "/" only (example: toys, product/koi-fish).'); }
  if (b.placement !== undefined) {
    const p = b.placement || {}; if (!['h', 'p', 'card', 'foot'].includes(p.k)) throw httpErr(400, 'Placement type must be h, p, card or foot.');
    const i = int(p.i, 'Placement number', 0, 999); if (i === undefined) throw httpErr(400, 'Placement number is required.');
    if (p.at !== undefined && p.at !== null && !['start', 'end'].includes(p.at)) throw httpErr(400, 'Placement "at" must be start or end.');
    d.placement = { k: p.k, i, at: p.at || undefined };
  }
  if (b.label !== undefined) d.label = text(b.label, 80);
  if (b.is_active !== undefined) d.is_active = b.is_active === true;
  return d;
}

const CSV_TYPES = { discoveries: ['discovered_at', 'player_id', 'campaign', 'tier', 'page', 'coupon'],
  coupons: ['code', 'player_id', 'tier', 'percent', 'max_discount', 'min_order', 'issued_at', 'expires_at', 'status', 'redeemed_order', 'discount_given'],
  players: ['player_id', 'status', 'linked_account', 'strikes', 'created_at', 'last_seen_at', 'found'] };
export function csvCell(v) {
  let s = v == null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;                      // spreadsheet formula-injection guard
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
export function toCsv(cols, rows) { return '\ufeff' + [cols.join(',')].concat(rows.map((r) => cols.map((c) => csvCell(r[c])).join(','))).join('\r\n') + '\r\n'; }

export async function handleAdmin(env, request, route, url) {
  // ---- authentication + authorisation (existing dashboard rules)
  const token = bearer(request); if (!token) throw httpErr(401, 'Please log in.');
  const user = await authUser(env, token); if (!user) throw httpErr(401, 'Your session has expired. Please log in again.');
  if (!(await isAdmin(env, user.id))) throw httpErr(403, 'Admins only.');
  const m = request.method;
  if (m !== 'GET' && !originOk(request)) throw httpErr(403, 'Forbidden');

  const seg = route.split('/'); const sub = seg[0] || '', id = seg[1], q = url.searchParams;
  const body = m === 'GET' ? {} : await readJson(request, 20000);
  const log = (action, detail) => console.log(JSON.stringify({ treasure_admin: action, by: user.id, detail }));      // visible in Cloudflare real-time logs
  const ok = (data) => json(data);

  switch (m + ' ' + sub) {
    case 'GET me': return ok({ ok: true, email: user.email });
    case 'GET overview': return ok(await call(env, 'treasure_admin_overview'));
    case 'POST settings': { const r = await call(env, 'treasure_admin_set_enabled', { p_enabled: body.enabled === true }); log('enabled', { enabled: r.enabled }); return ok(r); }
    case 'POST campaigns': { const c = await call(env, 'treasure_admin_save_campaign', { p_id: null, p_data: campaignInput(body, true) }); log('campaign_create', { id: c.id }); return ok({ campaign: c }); }
    case 'PUT campaigns': { const c = await call(env, 'treasure_admin_save_campaign', { p_id: uuid(id), p_data: campaignInput(body, false) }); log('campaign_update', { id: c.id }); return ok({ campaign: c }); }
    case 'POST campaign-status': {
      const st = String(body.status || ''); if (!['draft', 'active', 'paused', 'ended'].includes(st)) throw httpErr(400, 'Invalid status');
      const c = await call(env, 'treasure_admin_set_campaign_status', { p_id: uuid(body.id), p_status: st }); log('campaign_status', { id: c.id, status: st }); return ok({ campaign: c });
    }
    case 'GET locations': return ok({ locations: await call(env, 'treasure_admin_locations') });
    case 'POST locations': { const l = await call(env, 'treasure_admin_save_location', { p_id: null, p_data: locationInput(body, true) }); log('location_create', { code: l.code }); return ok({ location: l }); }
    case 'PUT locations': { const l = await call(env, 'treasure_admin_save_location', { p_id: uuid(id), p_data: locationInput(body, false) }); log('location_update', { id: l.id }); return ok({ location: l }); }
    case 'GET players': return ok({ players: await call(env, 'treasure_admin_players', { p_q: text(q.get('q'), 40), p_limit: int(q.get('limit'), 'limit', 1, 200) || 50, p_offset: int(q.get('offset'), 'offset', 0, 1000000) || 0 }) });
    case 'GET player': return ok(await call(env, 'treasure_admin_player', { p_player: uuid(id) }));
    case 'POST player-status': {
      const st = String(body.status || ''); if (!['active', 'disabled'].includes(st)) throw httpErr(400, 'Invalid status');
      const r = await call(env, 'treasure_admin_set_player_status', { p_player: uuid(body.id), p_status: st, p_reason: text(body.reason, 300) });
      log('player_' + st, { id: body.id, couponsVoided: r.coupons_voided }); return ok(r);
    }
    case 'GET export': {
      const type = String(q.get('type') || ''); if (!CSV_TYPES[type]) throw httpErr(400, 'Unknown report');
      const rows = await call(env, 'treasure_admin_export', { p_type: type }); log('export', { type, rows: rows.length });
      return send(toCsv(CSV_TYPES[type], rows), 200, 'text/csv; charset=utf-8', { 'Content-Disposition': 'attachment; filename="treasure-' + type + '-' + new Date().toISOString().slice(0, 10) + '.csv"' });
    }
  }
  throw httpErr(404, 'Not found');
}
