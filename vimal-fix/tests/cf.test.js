'use strict';
/*
  Cloudflare Pages Functions tests. The Functions run in the REAL Workers runtime (workerd, via `wrangler pages dev`), talking to a Supabase
  stand-in (tests/cf-mock-supabase.js) that sits on a REAL PostgreSQL database holding YOUR orders + coupons SQL and the treasure migration.
  Run through:  bash tests/run-cf-tests.sh      (see TREASURE-HUNT-CLOUDFLARE.md)
*/
const BASE = process.env.CF_BASE, BASE_NOSECRET = process.env.CF_BASE_NOSECRET, SECRET = process.env.CF_TREASURE_SECRET, DB = process.env.CF_TEST_DATABASE_URL;
if (!BASE || !SECRET || !DB) { console.log('SKIPPED: run via tests/run-cf-tests.sh. No tests were run.'); process.exit(3); }
const assert = require('assert'), crypto = require('crypto'), { Pool } = require('pg');
const pool = new Pool({ connectionString: DB, max: 8 });
const q = (sql, p) => pool.query(sql, p).then((r) => r.rows), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const t = async (name, fn) => { try { await fn(); pass++; console.log('  ok   ' + name); } catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + (e.stack || e.message).split('\n').slice(0, 3).join('\n       ')); } };
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const hm = (label, s) => crypto.createHmac('sha256', SECRET).update(label + ':' + s).digest('hex');
const ticketAt = (pid, ref, ms) => ms + '.' + hm('ticket', pid + ':' + ref + ':' + ms).slice(0, 32);
const oldTicket = (pid, ref) => ticketAt(pid, ref, Date.now() - 5000);

async function req(method, base, path, { body, cookie, headers = {}, origin = true, ip, follow } = {}) {
  const h = Object.assign({}, headers); if (origin === true) h.Origin = base; else if (origin) h.Origin = origin; if (cookie) h.Cookie = cookie; if (ip) h['CF-Connecting-IP'] = ip;
  if (body !== undefined) h['Content-Type'] = 'application/json';
  const r = await fetch(base + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body), redirect: follow ? 'follow' : 'manual' });
  const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch (e) {}
  return { status: r.status, json, text, headers: r.headers, setCookie: r.headers.getSetCookie ? r.headers.getSetCookie() : [] };
}
function visitor() {
  const v = { cookie: '' };
  const wrap = (m) => async (p, body, o) => { const r = await req(m, BASE, p, Object.assign({ body, cookie: v.cookie }, o || {})); if (r.setCookie.length) v.cookie = r.setCookie[0].split(';')[0]; return r; };
  v.get = wrap('GET'); v.post = wrap('POST'); return v;
}
const resetLimits = () => q('truncate treasure_rate_limits');
async function newPlayer(v, keep) { if (!keep) await resetLimits(); v = v || visitor(); const r = await v.get('/api/treasure/page?p=index'); assert.equal(r.status, 200, r.text); assert.equal(r.json.enabled, true, r.text); return v; }
async function playerRow(v) { const tok = v.cookie.split('=')[1]; return (await q('select p.* from treasure_players p join treasure_devices d on d.player_id=p.id where d.token_hash=$1', [sha(tok)]))[0]; }
async function assignments(v) { const p = await playerRow(v); return q('select a.*, l.page_key from treasure_assignments a join treasure_locations l on l.id=a.location_id where player_id=$1 order by a.tier, l.page_key', [p.id]); }
async function claimRef(v, ref, extra) { const p = await playerRow(v); return v.post('/api/treasure/claim', Object.assign({ ref, ticket: oldTicket(p.id, ref) }, extra || {})); }
const bronzeRef = async (v) => (await assignments(v)).find((a) => a.tier === 'bronze' && a.status === 'hidden').public_ref;

(async () => {
  console.log('CLOUDFLARE ROUTING');
  await t('static site is still served by Cloudflare Pages (index.html, dashboard) and functions only answer /api/treasure/*', async () => {
    for (const p of ['/index.html', '/admin-dashboard.html', '/treasure-gifts.html', '/js/treasure-hunt.js', '/css/treasure-hunt.css', '/js/treasure-admin-dashboard.js']) { const r = await req('GET', BASE, p, { follow: true }); assert.equal(r.status, 200, p); }       // Cloudflare Pages 308-redirects /x.html to /x (pretty URLs)
    assert.match((await req('GET', BASE, '/admin-dashboard.html', { follow: true })).text, /data-target="treasure-hunt">★ Treasure Hunt/);
  });
  await t('_redirects keeps internals private (guide, SQL, function source, tests)', async () => {
    for (const p of ['/TREASURE-HUNT-CLOUDFLARE.md', '/supabase-treasure-hunt.sql', '/supabase-treasure-hunt-rollback.sql', '/.dev.vars.example', '/functions/_lib/treasure/util.js', '/functions/api/treasure/%5B%5Bpath%5D%5D.js', '/tests/cf.test.js']) { const r = await req('GET', BASE, p); assert.equal(r.status, 302, p + ' -> ' + r.status); }
  });
  await t('OPTIONS gets no CORS headers (same-origin only); unknown routes 404; wrong method 405', async () => {
    const o = await req('OPTIONS', BASE, '/api/treasure/claim'); assert.equal(o.status, 204); assert.equal(o.headers.get('access-control-allow-origin'), null);
    assert.equal((await req('GET', BASE, '/api/treasure/nope')).status, 404); assert.equal((await req('POST', BASE, '/api/treasure/page', { body: {} })).status, 405); assert.equal((await req('GET', BASE, '/api/treasure/claim')).status, 405);
  });

  console.log('GAME: ASSIGNMENT');
  await q('update treasure_settings set enabled = false');
  await t('hunt OFF: nothing shown, no cookie, no player created', async () => {
    const v = visitor(); const r = await v.get('/api/treasure/page?p=index'); assert.equal(r.json.enabled, false); assert.equal(r.setCookie.length, 0); assert.equal((await q('select count(*)::int n from treasure_players'))[0].n, 0);
  });
  await q('update treasure_settings set enabled = true');
  await t('visitor gets exactly 10 treasures: 5 bronze, 3 silver, 2 gold, on 10 different locations over many pages', async () => {
    const v = await newPlayer(); const a = await assignments(v); assert.equal(a.length, 10); const c = {}; a.forEach((x) => (c[x.tier] = (c[x.tier] || 0) + 1)); assert.deepEqual(c, { bronze: 5, gold: 2, silver: 3 });
    assert.equal(new Set(a.map((x) => x.location_id)).size, 10); assert.ok(new Set(a.map((x) => x.page_key)).size >= 8);
  });
  await t('different visitors get different arrangements (40 visitors)', async () => {
    const sets = new Set(); for (let i = 0; i < 40; i++) sets.add((await assignments(await newPlayer())).map((x) => x.location_id).sort().join()); assert.ok(sets.size >= 36, 'distinct: ' + sets.size);
  });
  await t('guest progress persists: same cookie = same player and stars after refreshes', async () => {
    const v = await newPlayer(); const before = (await assignments(v)).map((x) => x.public_ref); const id = (await playerRow(v)).public_id; const n = (await q('select count(*)::int n from treasure_players'))[0].n;
    for (let i = 0; i < 3; i++) await v.get('/api/treasure/page?p=toys'); assert.equal((await playerRow(v)).public_id, id); assert.equal((await q('select count(*)::int n from treasure_players'))[0].n, n); assert.deepEqual((await assignments(v)).map((x) => x.public_ref), before);
    const me = await v.get('/api/treasure/me'); assert.equal(me.json.publicId, id); assert.equal(me.json.total, 10);
  });
  await t('cookie: __Host- prefix, Secure, HttpOnly, SameSite=Lax, Path=/, no Domain; DB stores only a hash', async () => {
    const v = visitor(); const r = await v.get('/api/treasure/page?p=index'); const c = r.setCookie[0]; assert.match(c, /^__Host-v27_hunt=[A-Za-z0-9_-]{43};/); assert.match(c, /; Secure/); assert.match(c, /HttpOnly/); assert.match(c, /SameSite=Lax/); assert.match(c, /Path=\//); assert.ok(!/Domain=/i.test(c));
    assert.equal((await q('select count(*)::int n from treasure_devices where token_hash=$1', [v.cookie.split('=')[1]]))[0].n, 0);
  });
  await t('API never reveals levels / other players / the location pool; responses are not cacheable', async () => {
    const v = await newPlayer(); const a = await assignments(v); const page = a.find((x) => x.status === 'hidden').page_key; const r = await v.get('/api/treasure/page?p=' + encodeURIComponent(page));
    assert.ok(r.json.stars.length >= 1); r.json.stars.forEach((s) => assert.deepEqual(Object.keys(s).sort(), ['placement', 'ref', 'ticket']));
    assert.ok(!/tier|bronze|silver|gold|location|code|player_id/i.test(JSON.stringify(r.json)), r.text); assert.match(r.headers.get('cache-control'), /no-store/);
    const mine = new Set(a.map((x) => x.page_key)); const none = (await q('select distinct page_key from treasure_locations')).map((x) => x.page_key).find((k) => !mine.has(k)); assert.deepEqual((await v.get('/api/treasure/page?p=' + none)).json.stars, []);
  });
  await t('page input is validated', async () => { const v = visitor(); for (const p of ['../etc/passwd', 'a b', '%00', 'x'.repeat(200), '']) assert.equal((await v.get('/api/treasure/page?p=' + encodeURIComponent(p))).status, 400, p); });

  console.log('GAME: CLAIMING');
  await t('a real ticket from the page works after the look-around delay; too early is refused', async () => {
    const v = await newPlayer(); const a = (await assignments(v))[0]; const r = await v.get('/api/treasure/page?p=' + encodeURIComponent(a.page_key)); const st = r.json.stars.find((s) => s.ref === a.public_ref); assert.ok(st);
    assert.equal((await v.post('/api/treasure/claim', { ref: st.ref, ticket: st.ticket })).status, 429); await sleep(1400); const ok = await v.post('/api/treasure/claim', { ref: st.ref, ticket: st.ticket }); assert.equal(ok.status, 200, ok.text);
  });
  await t('server decides the reward: Bronze 5% / Silver 10% / Gold 15% and a coupon code; all 10 claimable', async () => {
    const v = await newPlayer(); const want = { bronze: 5, silver: 10, gold: 15 }; for (const x of await assignments(v)) { const r = await claimRef(v, x.public_ref); assert.equal(r.status, 200, r.text); assert.equal(r.json.tier, x.tier); assert.equal(r.json.percent, want[x.tier]); assert.match(r.json.code, /^VH[BSG]-[A-Z2-9]{4}-[A-Z2-9]{4}$/); }
    const me = await v.get('/api/treasure/me'); assert.equal(me.json.found, 10); assert.equal(me.json.coupons.length, 10);
  });
  await t('only YOUR star can be claimed (another player\'s ref and made-up refs rejected)', async () => {
    const a = await newPlayer(), b = await newPlayer(); const aref = await bronzeRef(a); assert.equal((await claimRef(b, aref)).status, 404); assert.equal((await q('select status from treasure_assignments where public_ref=$1', [aref]))[0].status, 'hidden');
    assert.equal((await claimRef(b, 'A'.repeat(20))).status, 404); assert.equal((await playerRow(b)).strikes, 2);
  });
  await t('duplicate claim rejected; 8 simultaneous claims create exactly one coupon', async () => {
    const v = await newPlayer(); const ref = await bronzeRef(v); assert.equal((await claimRef(v, ref)).status, 200); const again = await claimRef(v, ref); assert.equal(again.status, 409); assert.equal(again.json.code, 'already_claimed');
    const w = await newPlayer(); const ref2 = await bronzeRef(w); const rs = await Promise.all(Array.from({ length: 8 }, () => claimRef(w, ref2))); assert.equal(rs.filter((r) => r.status === 200).length, 1, rs.map((r) => r.status).join());
    assert.equal((await q('select count(*)::int n from treasure_coupons where player_id=$1', [(await playerRow(w)).id]))[0].n, 1);
  });
  await t('coupon codes unique over 20 players x 10 treasures; stored in vp_coupons single-use with correct values', async () => {
    const codes = new Set(); for (let i = 0; i < 20; i++) { const v = await newPlayer(); for (const a of await assignments(v)) codes.add((await claimRef(v, a.public_ref)).json.code); } assert.equal(codes.size, 200);
    const bad = await q("select c.code from treasure_coupons tc join vp_coupons c on c.code=tc.code where not (c.total_limit=1 and c.per_user_limit=1 and c.active and c.exclude_live and c.ends_at > now() + interval '29 days' and c.percent_off = tc.percent_off)"); assert.equal(bad.length, 0);
  });
  await t('browser-supplied values cannot change the reward; forged/tampered tickets refused', async () => {
    const v = await newPlayer(); const a = (await assignments(v)).find((x) => x.tier === 'bronze'); const p = await playerRow(v);
    const r = await claimRef(v, a.public_ref, { tier: 'gold', percent: 90, code: 'FREE100' }); assert.equal(r.json.tier, 'bronze'); assert.equal(r.json.percent, 5); assert.notEqual(r.json.code, 'FREE100');
    const b = (await assignments(v)).find((x) => x.status === 'hidden');
    assert.equal((await v.post('/api/treasure/claim', { ref: b.public_ref, ticket: '1700000000000.' + 'a'.repeat(32) })).status, 400); assert.equal((await v.post('/api/treasure/claim', { ref: b.public_ref, ticket: oldTicket(p.id, 'B'.repeat(20)) })).status, 400);
    assert.equal((await v.post('/api/treasure/claim', { ref: b.public_ref })).status, 400); assert.equal((await v.post('/api/treasure/claim', { ref: "x' or 1=1 --", ticket: 'x' })).status, 400);
    assert.equal((await v.post('/api/treasure/claim', { ref: b.public_ref, ticket: ticketAt(p.id, b.public_ref, Date.now() - 2 * 86400000) })).status, 400);       // expired ticket
    assert.equal((await q('select status from treasure_assignments where public_ref=$1', [b.public_ref]))[0].status, 'hidden');
  });
  await t('claims need a cookie (401), a same-origin request (403), and a small JSON body', async () => {
    const v = await newPlayer(); const ref = await bronzeRef(v); const p = await playerRow(v); const tk = oldTicket(p.id, ref);
    assert.equal((await req('POST', BASE, '/api/treasure/claim', { body: { ref, ticket: tk } })).status, 401);
    assert.equal((await v.post('/api/treasure/claim', { ref, ticket: tk }, { origin: 'https://evil.example' })).status, 403); assert.equal((await v.post('/api/treasure/claim', { ref, ticket: tk }, { origin: false })).status, 403);
    assert.equal((await v.post('/api/treasure/claim', { ref, ticket: tk, pad: 'x'.repeat(5000) })).status, 413); assert.equal((await q('select status from treasure_assignments where public_ref=$1', [ref]))[0].status, 'hidden');
  });
  await t('claim rate limit: attempts beyond 12/minute are refused (429)', async () => { const v = await newPlayer(); const s = []; for (let i = 0; i < 14; i++) s.push((await claimRef(v, 'Z'.repeat(20))).status); assert.equal(s.slice(0, 12).every((c) => c === 404), true); assert.equal(s[13], 429); });
  await t('new-player creation is rate limited per IP (41st gets 429 + Retry-After)', async () => {
    await resetLimits(); let last; for (let i = 0; i < 41; i++) last = await visitor().get('/api/treasure/page?p=index'); assert.equal(last.status, 429); assert.ok(last.headers.get('retry-after'));
  });

  console.log('CHECKOUT (your real vp_coupon_calc / vp_place_order)');
  const cart = (price, cat = 'Toys', live = false) => JSON.stringify([{ slug: 'x', name: 'Test item', category: cat, qty: 1, unit_price: price, is_live: live }]);
  async function asUser(uid, fn) { const c = await pool.connect(); try { await c.query('begin'); await c.query('set local role authenticated'); await c.query("select set_config('request.jwt.claim.sub', $1, true)", [uid]); const r = await fn(c); await c.query('commit'); return r; } catch (e) { await c.query('rollback'); throw e; } finally { c.release(); } }
  const placeOrder = (uid, code, price, utr) => asUser(uid, (c) => c.query("select vp_place_order($1::jsonb,$2::jsonb,'upi',$3,$4) r", [JSON.stringify({ name: 'Asha', phone: '9876543210', address: '1 Test Street', city: 'Coimbatore', pincode: '641001' }), cart(price), utr, code]).then((r) => r.rows[0].r));
  const quote = (uid, code, price, cat, live) => asUser(uid, (c) => c.query('select vp_quote_coupon($1,$2::jsonb) r', [code, cart(price, cat, live)]).then((r) => r.rows[0].r));
  const U1 = crypto.randomUUID(), U2 = crypto.randomUUID(); await q('insert into auth.users(id,email) values ($1,$2),($3,$4)', [U1, 'a@x.in', U2, 'b@x.in']);
  const cv = await newPlayer(); const mk = {}; for (const a of await assignments(cv)) { const r = await claimRef(cv, a.public_ref); (mk[a.tier] = mk[a.tier] || []).push(r.json); }
  await t('checkout accepts a treasure coupon: Bronze 5% of Rs 1000 = 50; Gold 15% capped at Rs 1000', async () => { assert.equal(Number((await quote(U1, mk.bronze[0].code, 1000)).discount), 50); assert.equal(Number((await quote(U1, mk.gold[0].code, 20000)).discount), 1000); });
  await t('eligibility enforced by checkout: minimum order, live pets excluded', async () => { const low = await quote(U1, mk.bronze[1].code, 300); assert.equal(low.ok, false); assert.match(low.message, /minimum order/i); assert.equal((await quote(U1, mk.bronze[1].code, 5000, 'Fish', true)).ok, false); });
  await t('redeeming: one order uses the coupon, then it is refused for everyone; player page shows it redeemed', async () => {
    assert.ok((await placeOrder(U1, mk.bronze[0].code, 1000, 'UTR1234567A')).order_no); assert.equal((await quote(U1, mk.bronze[0].code, 1000)).ok, false); assert.equal((await quote(U2, mk.bronze[0].code, 1000)).ok, false);
    await assert.rejects(placeOrder(U2, mk.bronze[0].code, 1000, 'UTR1234567B'), /redeemed|already/i);
    const me = await cv.get('/api/treasure/me'); assert.equal(me.json.coupons.find((x) => x.code === mk.bronze[0].code).status, 'redeemed'); assert.equal(me.json.redemptions.length, 1); assert.ok(!JSON.stringify(me.json).includes(U1));
  });
  await t('expired coupon refused by checkout and shown as expired', async () => {
    await q("update vp_coupons set starts_at = now() - interval '40 days', ends_at = now() - interval '1 day' where code=$1", [mk.silver[0].code]); const r = await quote(U1, mk.silver[0].code, 3000); assert.equal(r.ok, false); assert.match(r.message, /ended/i);
    assert.equal((await cv.get('/api/treasure/me')).json.coupons.find((x) => x.code === mk.silver[0].code).status, 'expired');
  });

  console.log('GAME: LIMITS / SWITCH');
  await t('daily limit per player; campaign cap; campaign window; master switch', async () => {
    await q('update treasure_campaigns set daily_claim_limit = 2'); let v = await newPlayer(); let a = await assignments(v); const s = []; for (let i = 0; i < 3; i++) s.push((await claimRef(v, a[i].public_ref)).status); await q('update treasure_campaigns set daily_claim_limit = 10'); assert.deepEqual(s, [200, 200, 429]);
    const n = (await q('select count(*)::int n from treasure_coupons'))[0].n; await q('update treasure_campaigns set max_coupons_total = $1', [n]); v = await newPlayer(); const so = await claimRef(v, await bronzeRef(v)); await q('update treasure_campaigns set max_coupons_total = null'); assert.equal(so.json.code, 'sold_out');
    v = await newPlayer(); const ref = await bronzeRef(v); await q("update treasure_campaigns set ends_at = now() - interval '1 hour', starts_at = now() - interval '2 hours'"); assert.equal((await v.get('/api/treasure/page?p=index')).json.enabled, false); assert.equal((await claimRef(v, ref)).status, 409); await q('update treasure_campaigns set ends_at = null, starts_at = null'); assert.equal((await claimRef(v, ref)).status, 200);
    v = await newPlayer(); const id = (await playerRow(v)).public_id; await q('update treasure_settings set enabled=false'); assert.equal((await v.get('/api/treasure/me')).json.enabled, false); await q('update treasure_settings set enabled=true'); assert.equal((await v.get('/api/treasure/me')).json.publicId, id);
  });

  console.log('ACCOUNT LINKING');
  const UA = crypto.randomUUID(), UB = crypto.randomUUID(); await q('insert into auth.users(id,email) values ($1,$2),($3,$4)', [UA, 'link@x.in', UB, 'other@x.in']);
  const bear = (u) => ({ headers: { Authorization: 'Bearer tok-' + u } });
  await t('link needs a valid Supabase login token (none / junk / unknown user refused)', async () => {
    const v = await newPlayer(); assert.equal((await v.post('/api/treasure/link', {})).status, 401); assert.equal((await v.post('/api/treasure/link', {}, { headers: { Authorization: 'Bearer junkjunkjunkjunkjunkjunk' } })).status, 401); assert.equal((await v.post('/api/treasure/link', {}, bear(crypto.randomUUID()))).status, 401);
    assert.equal((await v.post('/api/treasure/link', {}, Object.assign({ origin: 'https://evil.example' }, bear(UA)))).status, 403);
  });
  await t('guest hunt can be saved to an account; another device continues it; guest coupons are kept; accounts cannot hijack each other', async () => {
    const d1 = await newPlayer(); await claimRef(d1, await bronzeRef(d1)); const id1 = (await playerRow(d1)).public_id;
    const l = await d1.post('/api/treasure/link', {}, bear(UA)); assert.equal(l.status, 200, l.text); assert.equal(l.json.status, 'linked'); assert.equal((await d1.post('/api/treasure/link', {}, bear(UA))).json.status, 'already');
    const d2 = await newPlayer(); assert.equal((await d2.post('/api/treasure/link', {}, bear(UA))).json.status, 'switched'); const me = await d2.get('/api/treasure/me'); assert.equal(me.json.publicId, id1); assert.equal(me.json.found, 1); assert.equal(me.json.linked, true);
    const d3 = await newPlayer(); await claimRef(d3, await bronzeRef(d3)); await d3.post('/api/treasure/link', {}, bear(UA)); assert.equal((await d3.get('/api/treasure/me')).json.earlier_guest_coupons.length, 1);
    const d4 = await newPlayer(); await d4.post('/api/treasure/link', {}, bear(UB)); assert.equal((await d4.post('/api/treasure/link', {}, bear(UA))).status, 200);    // UA owns another hunt -> device switches to it; UB's hunt untouched
  });

  console.log('ADMIN (Supabase login + user_roles admin)');
  const ADM = crypto.randomUUID(), NONADM = crypto.randomUUID(); await q('insert into auth.users(id,email) values ($1,$2),($3,$4)', [ADM, 'admin@vimal27.in', NONADM, 'customer@x.in']); await q("insert into user_roles(user_id, role) values ($1,'admin'), ($2,'customer')", [ADM, NONADM]);
  const A = (m, p, body, o) => req(m, BASE, '/api/treasure/admin/' + p, Object.assign({ body }, o || {}, { headers: Object.assign({ Authorization: 'Bearer tok-' + ADM }, (o && o.headers) || {}) }));
  await t('every admin route refuses: no token (401), junk/unknown token (401), signed-in NON-admin customer (403)', async () => {
    const id = crypto.randomUUID();
    for (const [m, p] of [['GET', 'overview'], ['GET', 'locations'], ['GET', 'players'], ['GET', 'player/' + id], ['GET', 'export?type=players'], ['GET', 'me'], ['POST', 'settings'], ['POST', 'campaigns'], ['PUT', 'campaigns/' + id], ['POST', 'campaign-status'], ['POST', 'locations'], ['PUT', 'locations/' + id], ['POST', 'player-status']]) {
      const body = m === 'GET' ? undefined : {};
      assert.equal((await req(m, BASE, '/api/treasure/admin/' + p, { body })).status, 401, 'no token ' + m + ' ' + p);
      assert.equal((await req(m, BASE, '/api/treasure/admin/' + p, { body, headers: { Authorization: 'Bearer junkjunkjunkjunkjunkjunk' } })).status, 401, 'junk ' + m + ' ' + p);
      assert.equal((await req(m, BASE, '/api/treasure/admin/' + p, { body, headers: { Authorization: 'Bearer tok-' + NONADM } })).status, 403, 'customer ' + m + ' ' + p);
    }
    const g = await newPlayer(); assert.equal((await req('GET', BASE, '/api/treasure/admin/overview', { cookie: g.cookie })).status, 401);        // a guest cookie is not an admin
  });
  await t('admin writes need a same-origin request', async () => { assert.equal((await A('POST', 'settings', { enabled: false }, { origin: 'https://evil.example' })).status, 403); assert.equal((await A('POST', 'settings', { enabled: false }, { origin: false })).status, 403); assert.equal((await q('select enabled from treasure_settings'))[0].enabled, true); });
  await t('admin can read overview (participants, discoveries, tier distribution, coupons issued/redeemed, discount given)', async () => {
    const r = await A('GET', 'overview'); assert.equal(r.status, 200); const s = r.json.stats; const db = (await q('select (select count(*)::int from treasure_players) p, (select count(*)::int from treasure_discoveries) d, (select count(*)::int from treasure_coupons) c, (select count(*)::int from treasure_discoveries where tier=$1) b, (select count(*)::int from treasure_discoveries where tier=$2) g', ['bronze', 'gold']))[0]; assert.equal(s.players_total, db.p); assert.equal(s.discoveries, db.d); assert.equal(s.coupons_issued, db.c); assert.equal(s.by_tier.bronze, db.b); assert.equal(s.by_tier.gold, db.g); assert.ok(s.discoveries > 200 && s.by_tier.bronze > s.by_tier.gold); assert.equal(s.coupons_redeemed, 1); assert.equal(Number(s.discount_given), 50); assert.equal((await A('GET', 'me')).json.email, 'admin@vimal27.in');
  });
  await t('admin can switch the hunt off and on (visitors see it immediately)', async () => {
    assert.equal((await A('POST', 'settings', { enabled: false })).json.enabled, false); assert.equal((await newPlayer(visitor(), false).catch(() => ({ failed: true }))).failed, true);
    assert.equal((await A('POST', 'settings', { enabled: true })).json.enabled, true); await newPlayer();
  });
  await t('campaigns: validation (total 10, % range, slug), create, activate (pauses the other), 4/4/2 split + 20% gold + 14-day expiry', async () => {
    const base = { name: 'Diwali Hunt', slug: 'diwali-hunt' };
    assert.equal((await A('POST', 'campaigns', Object.assign({ bronze_count: 5, silver_count: 3, gold_count: 3 }, base))).status, 400); assert.equal((await A('POST', 'campaigns', Object.assign({ gold_percent: 95 }, base))).status, 400); assert.equal((await A('POST', 'campaigns', { name: 'x', slug: 'Bad Slug' })).status, 400);
    const ok = await A('POST', 'campaigns', Object.assign({ bronze_count: 4, silver_count: 4, gold_count: 2, bronze_percent: 7, silver_percent: 12, gold_percent: 20, coupon_valid_days: 14 }, base)); assert.equal(ok.status, 200, ok.text); assert.match((await A('POST', 'campaigns', base)).json.error, /slug/i);
    const list = (await A('GET', 'overview')).json.campaigns; const nw = list.find((c) => c.slug === 'diwali-hunt'), old = list.find((c) => c.slug === 'launch-hunt');
    assert.equal((await A('POST', 'campaign-status', { id: nw.id, status: 'active' })).status, 200); const after = (await A('GET', 'overview')).json.campaigns; assert.equal(after.find((c) => c.id === old.id).status, 'paused'); assert.equal(after.filter((c) => c.status === 'active').length, 1);
    await resetLimits(); const v = await newPlayer(); const a = await assignments(v); const c = {}; a.forEach((x) => (c[x.tier] = (c[x.tier] || 0) + 1)); assert.deepEqual(c, { bronze: 4, silver: 4, gold: 2 });
    const r = await claimRef(v, a.find((x) => x.tier === 'gold').public_ref); assert.equal(r.json.percent, 20); const exp = Date.parse(r.json.expiresAt) - Date.now(); assert.ok(exp > 13.9 * 86400000 && exp < 14.1 * 86400000);
    await A('POST', 'campaign-status', { id: old.id, status: 'active' });
  });
  await t('reward configuration is editable and applies to later stars; quantities lock once players started; hard expiry caps validity', async () => {
    const old = (await A('GET', 'overview')).json.campaigns.find((c) => c.slug === 'launch-hunt'); assert.equal((await A('PUT', 'campaigns/' + old.id, { bronze_percent: 8, coupon_valid_days: 7, daily_claim_limit: 12 })).status, 200);
    let v = await newPlayer(); let r = await claimRef(v, await bronzeRef(v)); assert.equal(r.json.percent, 8); assert.ok(Date.parse(r.json.expiresAt) - Date.now() < 7.1 * 86400000);
    const lock = await A('PUT', 'campaigns/' + old.id, { bronze_count: 4, silver_count: 4, gold_count: 2 }); assert.equal(lock.status, 400); assert.match(lock.json.error, /cannot change/i);
    const fx = new Date(Date.now() + 3 * 86400000).toISOString(); await A('PUT', 'campaigns/' + old.id, { bronze_percent: 5, coupon_valid_days: 30, coupon_fixed_expiry: fx }); v = await newPlayer(); r = await claimRef(v, await bronzeRef(v)); assert.ok(Math.abs(Date.parse(r.json.expiresAt) - Date.parse(fx)) < 2000); await A('PUT', 'campaigns/' + old.id, { coupon_fixed_expiry: '' });
  });
  await t('star locations: validation, add, pause (new players only), and never partial assignments', async () => {
    assert.equal((await A('POST', 'locations', { code: 'x1', page_key: 'toys', placement: { k: 'script', i: 1 } })).status, 400); assert.equal((await A('POST', 'locations', { code: 'x1', page_key: '../hack', placement: { k: 'p', i: 1 } })).status, 400);
    const ok = await A('POST', 'locations', { code: 'toys-9', page_key: 'toys.html', placement: { k: 'h', i: 4, at: 'start' }, label: 'test' }); assert.equal(ok.status, 200, ok.text); assert.equal(ok.json.location.page_key, 'toys');
    await resetLimits(); const before = await newPlayer(); const mine = (await assignments(before)).map((x) => x.location_id); const all = (await A('GET', 'locations')).json.locations; assert.ok(all.length >= 53);
    for (const l of all) if (l.code !== 'toys-9' && l.code !== 'home-1') await A('PUT', 'locations/' + l.id, { is_active: false });
    await resetLimits(); const few = await newPlayer(); assert.equal((await few.get('/api/treasure/me')).json.reason, 'not_enough_locations'); assert.equal((await q('select count(*)::int n from treasure_assignments where player_id=$1', [(await playerRow(few)).id]))[0].n, 0);
    for (const l of all) await A('PUT', 'locations/' + l.id, { is_active: true }); assert.deepEqual((await assignments(before)).map((x) => x.location_id).sort(), mine.sort());
  });
  await t('players: search, detail, disable (blocks claims, switches off unused coupons), re-enable', async () => {
    await resetLimits(); const v = await newPlayer(); const a = await assignments(v); const r1 = await claimRef(v, a[0].public_ref); await claimRef(v, a[1].public_ref); const pid = await playerRow(v);
    assert.ok((await A('GET', 'players?q=' + encodeURIComponent(pid.public_id.slice(0, 7)))).json.players.some((p) => p.public_id === pid.public_id)); const det = await A('GET', 'player/' + pid.id); assert.equal(det.json.assignments.length, 10); assert.equal(det.json.coupons.length, 2);
    const d = await A('POST', 'player-status', { id: pid.id, status: 'disabled', reason: 'test fraud' }); assert.equal(d.json.coupons_voided, 2); assert.equal((await q('select active from vp_coupons where code=$1', [r1.json.code]))[0].active, false);
    assert.equal((await claimRef(v, a[2].public_ref)).status, 403); assert.equal((await v.get('/api/treasure/page?p=index')).json.paused, true);
    assert.equal((await A('POST', 'player-status', { id: pid.id, status: 'active' })).status, 200); assert.equal((await claimRef(v, a[2].public_ref)).status, 200);
  });
  await t('CSV exports (discoveries, coupons & redemptions, players): text/csv attachment, formula-injection guarded; bad type 400', async () => {
    for (const ty of ['discoveries', 'coupons', 'players']) { const r = await A('GET', 'export?type=' + ty); assert.equal(r.status, 200); assert.match(r.headers.get('content-type'), /text\/csv/); assert.match(r.headers.get('content-disposition'), /attachment/); assert.ok(r.text.split('\n').length > 50, ty); }
    const m = await import('../functions/_lib/treasure/admin.js'); assert.equal(m.csvCell('=HYPERLINK("x")'), '"\'=HYPERLINK(""x"")"'); assert.equal(m.csvCell('+1'), "'+1"); assert.equal(m.csvCell('a,b'), '"a,b"'); assert.equal((await A('GET', 'export?type=users')).status, 400);
    assert.match((await A('GET', 'export?type=coupons')).text, /VH[BSG]-/);
  });

  console.log('FAIL-CLOSED (separate Worker without the secrets)');
  if (BASE_NOSECRET) await t('without TREASURE_SECRET / ADMIN_SESSION_SECRET the public game answers 503 and never guesses (admin, which uses Supabase login, is unaffected)', async () => { const r = await req('GET', BASE_NOSECRET, '/api/treasure/page?p=index'); assert.equal(r.status, 503); assert.ok(!/secret|key/i.test(r.text.replace(/not available right now/, ''))); const a = await req('GET', BASE_NOSECRET, '/api/treasure/admin/overview', { headers: { Authorization: 'Bearer tok-' + ADM } }); assert.equal(a.status, 200); });       // admin auth is Supabase login + user_roles and does not depend on TREASURE_SECRET
  await t('no secret value appears in any browser-loaded file or API response', async () => {
    for (const p of ['/js/treasure-hunt.js', '/js/treasure-gifts.js', '/js/treasure-admin-dashboard.js', '/treasure-gifts.html', '/admin-dashboard.html']) { const r = await req('GET', BASE, p); assert.ok(!r.text.includes(SECRET) && !/service_role|SERVICE_ROLE|test-service-role/.test(r.text), p); }
    const v = await newPlayer(); assert.ok(!(await v.get('/api/treasure/me')).text.includes(SECRET));
  });

  console.log('\n' + pass + ' passed, ' + fail + ' failed'); await pool.end(); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
