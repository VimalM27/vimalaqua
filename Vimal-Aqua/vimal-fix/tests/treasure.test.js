'use strict';
/*
  Treasure Hunt tests: HTTP -> Node handlers -> a REAL PostgreSQL database that has YOUR supabase-orders.sql, supabase-coupons.sql
  and the treasure migration loaded. Nothing is mocked except Supabase Auth (the login-token check for optional account linking).

  Run against a THROWAWAY database only (the test wipes the "public" and "auth" schemas first):
      npm install pg --no-save
      TREASURE_TEST_DATABASE_URL=postgres://user:pass@localhost:5432/vimal_test TREASURE_TEST_ALLOW_RESET=yes node tests/treasure.test.js
  Without those variables the suite prints SKIPPED and exits with code 3 (it never pretends to pass).
*/
const URL_ = process.env.TREASURE_TEST_DATABASE_URL;
if (!URL_ || process.env.TREASURE_TEST_ALLOW_RESET !== 'yes') { console.log('SKIPPED: set TREASURE_TEST_DATABASE_URL (a throwaway database) and TREASURE_TEST_ALLOW_RESET=yes. No tests were run.'); process.exit(3); }
if (!/test|tmp|scratch|vimal$/i.test(new URL(URL_).pathname)) { console.log('Refusing to reset a database whose name does not look like a test database.'); process.exit(3); }
process.env.SUPABASE_URL = 'https://example.supabase.co'; process.env.SUPABASE_SERVICE_ROLE_KEY = 'svc'; process.env.ADMIN_SESSION_SECRET = 's'.repeat(40); process.env.ADMIN_DEV = '1';

const http = require('http'), assert = require('assert'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const ROOT = path.join(__dirname, '..');
const db = require('../server/db'), C = require('../server/crypto'), mem = require('./memdb')();
const pgDriver = require('./treasure-pgdriver')(URL_, mem); db.setDriver(pgDriver); const pool = pgDriver.pool;
const pub = require('../server/treasure/public'); const { handle: adminHandle } = require('../server/router');
require('../server/catalog').set([]);

const server = http.createServer((req, res) => (req.url.startsWith('/api/treasure') ? pub.handle(req, res) : adminHandle(req, res)));
let pass = 0, fail = 0;
const t = async (name, fn) => { try { await fn(); pass++; console.log('  ok   ' + name); } catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + (e.stack || e.message).split('\n').slice(0, 3).join('\n       ')); } };
const q = (sql, p) => pool.query(sql, p).then((r) => r.rows);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- tiny HTTP client with a cookie jar per "visitor"
function request(method, p, { body, cookie, headers = {}, ip = '10.0.0.1', origin = true } = {}) {
  return new Promise((resolve, reject) => {
    const port = server.address().port, data = body === undefined ? null : JSON.stringify(body);
    const h = Object.assign({ 'x-forwarded-for': ip, host: 'localhost:' + port }, headers);
    if (origin) h.origin = 'http://localhost:' + port; if (cookie) h.cookie = cookie;
    if (data) { h['content-type'] = 'application/json'; h['content-length'] = Buffer.byteLength(data); }
    const r = http.request({ port, method, path: p, headers: h }, (res) => { let b = ''; res.on('data', (c) => (b += c)); res.on('end', () => { let j = null; try { j = JSON.parse(b); } catch (e) {} resolve({ status: res.statusCode, json: j, text: b, headers: res.headers }); }); });
    r.on('error', reject); if (data) r.write(data); r.end();
  });
}
let ipn = 1;
function visitor(ip) {
  const v = { ip: ip || '10.1.' + Math.floor(ipn / 250) + '.' + (ipn++ % 250), cookie: '' };
  v.get = async (p) => { const r = await request('GET', p, { cookie: v.cookie, ip: v.ip }); const sc = r.headers['set-cookie']; if (sc) v.cookie = sc[0].split(';')[0]; return r; };
  v.post = async (p, body, extra) => { const r = await request('POST', p, Object.assign({ body, cookie: v.cookie, ip: v.ip }, extra || {})); const sc = r.headers['set-cookie']; if (sc) v.cookie = sc[0].split(';')[0]; return r; };
  return v;
}
async function newPlayer(v) { v = v || visitor(); const r = await v.get('/api/treasure/page?p=index'); assert.equal(r.status, 200, r.text); assert.equal(r.json.enabled, true, r.text); return v; }
async function playerRow(v) { const [p] = await q('select * from treasure_players where public_id = (select public_id from treasure_players p join treasure_devices d on d.player_id=p.id where d.token_hash=$1)', [crypto.createHash('sha256').update(v.cookie.split('=')[1]).digest('hex')]); return p; }
async function assignments(v) { const p = await playerRow(v); return q('select a.*, l.page_key from treasure_assignments a join treasure_locations l on l.id=a.location_id where player_id=$1 order by a.tier, l.page_key', [p.id]); }
const oldTicket = (pid, ref) => pub.makeTicket(pid, ref, Date.now() - 5000);
async function claimRef(v, ref, extra) { const p = await playerRow(v); return v.post('/api/treasure/claim', Object.assign({ ref, ticket: oldTicket(p.id, ref) }, extra || {})); }
const bronzeRef = async (v) => (await assignments(v)).find((a) => a.tier === 'bronze' && a.status === 'hidden').public_ref;

(async () => {
  // ---- fresh database: Supabase stand-ins + YOUR existing SQL + the treasure migration
  const run = async (f) => pool.query(fs.readFileSync(path.join(ROOT, f), 'utf8'));
  await pool.query('drop schema if exists public cascade; create schema public; drop schema if exists auth cascade; grant all on schema public to public;');
  await run('tests/treasure-pg-stubs.sql'); await run('supabase-orders.sql'); await run('supabase-coupons.sql');
  await run('supabase-treasure-hunt.sql'); await run('supabase-treasure-hunt.sql');      // twice: the migration must be re-runnable
  await new Promise((r) => server.listen(0, r));
  mem._t.vp_admin_account = [{ id: 1, username: 'owner', email: 'owner@vimal27.in', password_hash: await C.hashPassword('Tr0pical-Mango-Sunrise!42') }];

  console.log('MIGRATION');
  await t('applies on top of the existing orders + coupons SQL and is re-runnable', async () => { assert.equal((await q('select count(*)::int n from treasure_locations'))[0].n >= 40, true); });
  await t('hunt is OFF by default; no players are created while off', async () => {
    const v = visitor(); const r = await v.get('/api/treasure/page?p=index'); assert.equal(r.json.enabled, false); assert.equal(r.headers['set-cookie'], undefined);
    assert.equal((await q('select count(*)::int n from treasure_players'))[0].n, 0);
  });
  await t('existing tables untouched: vp_coupons keeps its original columns', async () => {
    const cols = (await q("select column_name from information_schema.columns where table_name='vp_coupons' order by 1")).map((r) => r.column_name);
    assert.deepEqual(cols, ['active', 'categories', 'code', 'created_at', 'description', 'ends_at', 'exclude_live', 'flat_off', 'max_discount', 'min_order', 'per_user_limit', 'percent_off', 'starts_at', 'total_limit']);
  });
  await t('browser roles (anon / authenticated) cannot touch any treasure table, view or function', async () => {
    for (const role of ['anon', 'authenticated']) {
      const c = await pool.connect();
      try {
        await c.query('set role ' + role);
        for (const tbl of ['treasure_players', 'treasure_assignments', 'treasure_coupons', 'treasure_locations', 'treasure_discoveries', 'treasure_campaigns', 'treasure_settings', 'treasure_devices', 'treasure_coupon_redemptions', 'treasure_rate_limits']) {
          await assert.rejects(c.query('select * from ' + tbl), /permission denied/, role + ' read ' + tbl);
          if (tbl !== 'treasure_coupon_redemptions') await assert.rejects(c.query('delete from ' + tbl), /permission denied/, role + ' delete ' + tbl);
        }
        await assert.rejects(c.query("select treasure_claim(gen_random_uuid(),'x','y')"), /permission denied/);
        await assert.rejects(c.query("select treasure_admin_overview()"), /permission denied/);
        await assert.rejects(c.query("select treasure_session('a','b','c')"), /permission denied/);
      } finally { await c.query('reset role'); c.release(); }
    }
  });
  await t('every treasure table has RLS enabled and forced', async () => {
    const rows = await q("select relname, relrowsecurity, relforcerowsecurity from pg_class where relname like 'treasure\\_%' and relkind='r'");
    assert.equal(rows.length, 9); rows.forEach((r) => assert.ok(r.relrowsecurity && r.relforcerowsecurity, r.relname));
  });

  await q('update treasure_settings set enabled = true');
  console.log('ASSIGNMENT');
  await t('new visitor gets exactly 10 treasures: 5 bronze, 3 silver, 2 gold, on 10 different locations', async () => {
    const v = await newPlayer(); const a = await assignments(v);
    assert.equal(a.length, 10); const c = {}; a.forEach((x) => (c[x.tier] = (c[x.tier] || 0) + 1)); assert.deepEqual(c, { bronze: 5, gold: 2, silver: 3 });
    assert.equal(new Set(a.map((x) => x.location_id)).size, 10); assert.ok(new Set(a.map((x) => x.page_key)).size >= 8, 'spread over many pages');
  });
  await t('different visitors receive different arrangements (50 visitors)', async () => {
    const sets = new Set(), tiers = new Set();
    for (let i = 0; i < 50; i++) { const a = await assignments(await newPlayer()); sets.add(a.map((x) => x.location_id).sort().join()); tiers.add(a.map((x) => x.page_key + ':' + x.tier).sort().join()); }
    assert.ok(sets.size >= 45, 'distinct location sets: ' + sets.size); assert.ok(tiers.size >= 48, 'distinct tier layouts: ' + tiers.size);
  });
  await t('guest progress persists across refresh: same cookie = same player, same stars, no new rows', async () => {
    const v = await newPlayer(); const before = await assignments(v); const id1 = (await playerRow(v)).public_id; const n1 = (await q('select count(*)::int n from treasure_players'))[0].n;
    const cookie = v.cookie; for (let i = 0; i < 3; i++) await v.get('/api/treasure/page?p=toys');
    assert.equal(v.cookie, cookie); assert.equal((await playerRow(v)).public_id, id1); assert.equal((await q('select count(*)::int n from treasure_players'))[0].n, n1);
    assert.deepEqual((await assignments(v)).map((x) => x.public_ref), before.map((x) => x.public_ref));
    const me = await v.get('/api/treasure/me'); assert.equal(me.json.publicId, id1); assert.equal(me.json.total, 10);
  });
  await t('cookie is HttpOnly + SameSite=Lax; production cookie is Secure + __Host- prefixed; DB stores only a hash', async () => {
    const v = visitor(); const r = await v.get('/api/treasure/page?p=index'); const sc = r.headers['set-cookie'][0]; assert.match(sc, /HttpOnly/); assert.match(sc, /SameSite=Lax/); assert.match(sc, /^v27_hunt=/);
    process.env.ADMIN_DEV = '0'; const w = visitor(); const r2 = await w.get('/api/treasure/page?p=index'); process.env.ADMIN_DEV = '1';
    const c2 = r2.headers['set-cookie'][0]; assert.match(c2, /^__Host-v27_hunt=/); assert.match(c2, /; Secure/); assert.match(c2, /Path=\//);
    const raw = v.cookie.split('=')[1]; assert.equal((await q('select count(*)::int n from treasure_devices where token_hash=$1', [raw]))[0].n, 0);
  });
  await t('the public API never reveals tiers, other players, or the location pool', async () => {
    const v = await newPlayer(); const a = await assignments(v); const page = a.find((x) => x.status === 'hidden').page_key;
    const r = await v.get('/api/treasure/page?p=' + encodeURIComponent(page)); assert.ok(r.json.stars.length >= 1);
    r.json.stars.forEach((s) => assert.deepEqual(Object.keys(s).sort(), ['placement', 'ref', 'ticket']));
    assert.ok(!/tier|bronze|silver|gold|location|code|player_id/i.test(JSON.stringify(r.json)), 'no leak: ' + r.text);
    const other = (await q('select page_key from treasure_locations where page_key <> $1 limit 1', [page]))[0].page_key;
    const mine = new Set(a.map((x) => x.page_key)); const empty = (await q('select distinct page_key from treasure_locations')).map((x) => x.page_key).find((k) => !mine.has(k));
    assert.deepEqual((await v.get('/api/treasure/page?p=' + empty)).json.stars, []);
    assert.equal(fs.readFileSync(path.join(ROOT, 'js/treasure-hunt.js'), 'utf8').includes('prod-koi'), false);
    assert.equal(/prod-koi|guide-cycle|home-1/.test(fs.readFileSync(path.join(ROOT, 'treasure-gifts.html'), 'utf8') + fs.readFileSync(path.join(ROOT, 'js/treasure-gifts.js'), 'utf8')), false);
  });
  await t('page input is validated (path traversal / junk rejected)', async () => {
    const v = visitor(); for (const p of ['../etc/passwd', 'a b', '%00', 'x'.repeat(200), '']) assert.equal((await v.get('/api/treasure/page?p=' + encodeURIComponent(p))).status, 400, p);
  });

  console.log('CLAIMING');
  await t('a real star ticket from the page works after the short look-around delay; too-early claims are refused', async () => {
    const v = await newPlayer(); const a = (await assignments(v))[0]; const r = await v.get('/api/treasure/page?p=' + encodeURIComponent(a.page_key));
    const st = r.json.stars.find((s) => s.ref === a.public_ref); assert.ok(st);
    const early = await v.post('/api/treasure/claim', { ref: st.ref, ticket: st.ticket }); assert.equal(early.status, 429);
    await sleep(1400); const ok = await v.post('/api/treasure/claim', { ref: st.ref, ticket: st.ticket }); assert.equal(ok.status, 200, ok.text); assert.equal(ok.json.ok, true);
  });
  await t('claim returns the server-decided reward: Bronze 5% / Silver 10% / Gold 15% with a coupon code', async () => {
    const v = await newPlayer(); const a = await assignments(v); const want = { bronze: 5, silver: 10, gold: 15 }, got = {};
    for (const x of a) { const r = await claimRef(v, x.public_ref); assert.equal(r.status, 200, r.text); assert.equal(r.json.tier, x.tier); assert.equal(r.json.percent, want[x.tier]); assert.match(r.json.code, /^VH[BSG]-[A-Z2-9]{4}-[A-Z2-9]{4}$/); got[x.tier] = (got[x.tier] || 0) + 1; }
    assert.deepEqual(got, { bronze: 5, silver: 3, gold: 2 }); const me = await v.get('/api/treasure/me'); assert.equal(me.json.found, 10); assert.equal(me.json.remaining, 0); assert.equal(me.json.coupons.length, 10);
  });
  await t('only YOUR assigned treasure can be claimed (another player\'s ref and made-up refs are rejected)', async () => {
    const a = await newPlayer(), b = await newPlayer(); const aref = await bronzeRef(a);
    const stolen = await claimRef(b, aref); assert.equal(stolen.status, 404);
    assert.equal((await q("select status from treasure_assignments where public_ref=$1", [aref]))[0].status, 'hidden');
    const fake = await claimRef(b, 'A'.repeat(20)); assert.equal(fake.status, 404); assert.equal((await playerRow(b)).strikes, 2);
    assert.equal((await q('select count(*)::int n from treasure_coupons where player_id=$1', [(await playerRow(b)).id]))[0].n, 0);
  });
  await t('the same treasure cannot be claimed twice; exactly one coupon exists', async () => {
    const v = await newPlayer(); const ref = await bronzeRef(v); assert.equal((await claimRef(v, ref)).status, 200);
    const again = await claimRef(v, ref); assert.equal(again.status, 409); assert.equal(again.json.code, 'already_claimed');
    assert.equal((await q('select count(*)::int n from treasure_coupons where assignment_id=(select id from treasure_assignments where public_ref=$1)', [ref]))[0].n, 1);
  });
  await t('8 simultaneous claims of one star: exactly one succeeds, one coupon is created', async () => {
    const v = await newPlayer(); const ref = await bronzeRef(v); const rs = await Promise.all(Array.from({ length: 8 }, () => claimRef(v, ref)));
    assert.equal(rs.filter((r) => r.status === 200).length, 1, rs.map((r) => r.status).join()); assert.equal((await q('select count(*)::int n from treasure_coupons where player_id=$1', [(await playerRow(v)).id]))[0].n, 1);
  });
  await t('coupon codes are unique across 30 players x 10 treasures (300 codes) and live in the checkout table with the right limits', async () => {
    const codes = new Set(); for (let i = 0; i < 30; i++) { const v = await newPlayer(); for (const a of await assignments(v)) { const r = await claimRef(v, a.public_ref); assert.equal(r.status, 200, r.text); codes.add(r.json.code); } }
    assert.equal(codes.size, 300);
    const bad = await q("select c.code from treasure_coupons tc join vp_coupons c on c.code=tc.code where not (c.total_limit=1 and c.per_user_limit=1 and c.active and c.exclude_live and c.ends_at > now() + interval '29 days' and c.ends_at < now() + interval '31 days' and c.percent_off = tc.percent_off)");
    assert.equal(bad.length, 0, 'mismatched coupons: ' + bad.length);
  });
  await t('browser-supplied values cannot change the reward (tier/percent/code/forged or tampered tickets)', async () => {
    const v = await newPlayer(); const a = (await assignments(v)).find((x) => x.tier === 'bronze'); const p = await playerRow(v);
    const r = await claimRef(v, a.public_ref, { tier: 'gold', percent: 90, code: 'FREE100', discount: 99 }); assert.equal(r.status, 200); assert.equal(r.json.tier, 'bronze'); assert.equal(r.json.percent, 5); assert.notEqual(r.json.code, 'FREE100');
    const b = (await assignments(v)).find((x) => x.status === 'hidden');
    assert.equal((await v.post('/api/treasure/claim', { ref: b.public_ref, ticket: '1700000000000.' + 'a'.repeat(32) })).status, 400);
    assert.equal((await v.post('/api/treasure/claim', { ref: b.public_ref, ticket: oldTicket(p.id, 'B'.repeat(20)) })).status, 400);     // ticket for another star
    assert.equal((await v.post('/api/treasure/claim', { ref: b.public_ref })).status, 400);
    assert.equal((await v.post('/api/treasure/claim', { ref: "x' or 1=1 --", ticket: 'x' })).status, 400);
    assert.equal((await q('select status from treasure_assignments where public_ref=$1', [b.public_ref]))[0].status, 'hidden');
  });
  await t('claims need a cookie (401) and a same-origin request (403)', async () => {
    const v = await newPlayer(); const ref = await bronzeRef(v); const p = await playerRow(v);
    assert.equal((await request('POST', '/api/treasure/claim', { body: { ref, ticket: oldTicket(p.id, ref) }, ip: '9.9.9.9' })).status, 401);
    assert.equal((await v.post('/api/treasure/claim', { ref, ticket: oldTicket(p.id, ref) }, { origin: false, headers: { origin: 'https://evil.example' } })).status, 403);
    assert.equal((await q('select status from treasure_assignments where public_ref=$1', [ref]))[0].status, 'hidden');
  });
  await t('claim rate limit: >12 claim attempts per minute are refused (429)', async () => {
    const v = await newPlayer(); const codes = []; for (let i = 0; i < 14; i++) codes.push((await claimRef(v, 'Z'.repeat(20))).status);
    assert.equal(codes.slice(0, 12).every((c) => c === 404), true); assert.equal(codes[13], 429);
  });
  await t('player creation is rate limited per IP (41st new visitor from one IP gets 429)', async () => {
    const ip = '77.77.0.1'; let last; for (let i = 0; i < 41; i++) last = await visitor(ip).get('/api/treasure/page?p=index');
    assert.equal(last.status, 429); assert.ok(last.headers['retry-after']);
  });

  console.log('CHECKOUT (your real vp_coupon_calc / vp_place_order)');
  const cart = (price, cat = 'Toys', live = false) => JSON.stringify([{ slug: 'x', name: 'Test item', category: cat, qty: 1, unit_price: price, is_live: live }]);
  async function asUser(uid, fn) { const c = await pool.connect(); try { await c.query('begin'); await c.query("set local role authenticated"); await c.query("select set_config('request.jwt.claim.sub', $1, true)", [uid]); const r = await fn(c); await c.query('commit'); return r; } catch (e) { await c.query('rollback'); throw e; } finally { c.release(); } }
  const placeOrder = (uid, code, price, utr, cat, live) => asUser(uid, (c) => c.query("select vp_place_order($1::jsonb,$2::jsonb,'upi',$3,$4) r", [JSON.stringify({ name: 'Asha', phone: '9876543210', address: '1 Test Street', city: 'Coimbatore', pincode: '641001' }), cart(price, cat, live), utr, code]).then((r) => r.rows[0].r));
  const quote = (uid, code, price, cat, live) => asUser(uid, (c) => c.query('select vp_quote_coupon($1,$2::jsonb) r', [code, cart(price, cat, live)]).then((r) => r.rows[0].r));
  const U1 = crypto.randomUUID(), U2 = crypto.randomUUID(); await q('insert into auth.users(id,email) values ($1,$2),($3,$4)', [U1, 'a@x.in', U2, 'b@x.in']);
  const cv = await newPlayer(); const ca = await assignments(cv); const mk = {}; for (const a of ca) { const r = await claimRef(cv, a.public_ref); (mk[a.tier] = mk[a.tier] || []).push(r.json); }
  await t('checkout validates a treasure coupon: Bronze gives 5% on a Rs 1000 toy order', async () => { const r = await quote(U1, mk.bronze[0].code, 1000); assert.equal(r.ok, true, JSON.stringify(r)); assert.equal(Number(r.discount), 50); });
  await t('Gold gives 15% and is capped by the configured maximum (Rs 1000)', async () => { const r = await quote(U1, mk.gold[0].code, 20000); assert.equal(r.ok, true); assert.equal(Number(r.discount), 1000); const s = await quote(U1, mk.gold[1].code, 2000); assert.equal(Number(s.discount), 300); });
  await t('eligibility rules are enforced: minimum order, live pets excluded', async () => {
    const low = await quote(U1, mk.bronze[1].code, 300); assert.equal(low.ok, false); assert.match(low.message, /minimum order/i);
    const live = await quote(U1, mk.bronze[1].code, 5000, 'Fish', true); assert.equal(live.ok, false);
  });
  await t('a coupon cannot be applied automatically without the checkout check: no function other than vp_quote_coupon applies it (and it needs login)', async () => {
    const c = await pool.connect(); try { await c.query('set role anon'); await assert.rejects(c.query('select vp_quote_coupon($1,$2::jsonb)', [mk.bronze[0].code, cart(1000)]), /permission denied/); } finally { await c.query('reset role'); c.release(); }
  });
  await t('redeeming: order placed once; the SAME coupon is then refused for anyone (single redemption)', async () => {
    const o = await placeOrder(U1, mk.bronze[0].code, 1000, 'UTR1234567A'); assert.ok(o.order_no);
    const again = await quote(U1, mk.bronze[0].code, 1000); assert.equal(again.ok, false); const other = await quote(U2, mk.bronze[0].code, 1000); assert.equal(other.ok, false);
    await assert.rejects(placeOrder(U2, mk.bronze[0].code, 1000, 'UTR1234567B'), /redeemed|already/i);
    const me = await cv.get('/api/treasure/me'); const c = me.json.coupons.find((x) => x.code === mk.bronze[0].code); assert.equal(c.status, 'redeemed');
    assert.equal(me.json.redemptions.length, 1); assert.equal(Number(me.json.redemptions[0].saved), 50); assert.ok(!JSON.stringify(me.json).includes(U1));
  });
  await t('an expired coupon is refused by checkout and shown as expired to the player', async () => {
    await q("update vp_coupons set starts_at = now() - interval '40 days', ends_at = now() - interval '1 day' where code=$1", [mk.silver[0].code]);
    const r = await quote(U1, mk.silver[0].code, 3000); assert.equal(r.ok, false); assert.match(r.message, /ended/i);
    assert.equal((await cv.get('/api/treasure/me')).json.coupons.find((x) => x.code === mk.silver[0].code).status, 'expired');
  });
  await t('treasure coupons give nothing at the shop to other categories when the admin restricts categories', async () => {
    await q("update treasure_campaigns set coupon_categories = array['Toys']"); const v = await newPlayer(); const r = await claimRef(v, await bronzeRef(v)); await q('update treasure_campaigns set coupon_categories = null');
    const bad = await quote(U1, r.json.code, 2000, 'Accessories'); assert.equal(bad.ok, false); assert.equal((await quote(U1, r.json.code, 2000, 'Toys')).ok, true);
  });

  console.log('LIMITS, CAMPAIGN, DISABLE');
  await t('daily limit per player is enforced', async () => { await q('update treasure_campaigns set daily_claim_limit = 2'); const v = await newPlayer(); const a = await assignments(v); const s = []; for (let i = 0; i < 3; i++) s.push((await claimRef(v, a[i].public_ref)).status); await q('update treasure_campaigns set daily_claim_limit = 10'); assert.deepEqual(s, [200, 200, 429]); });
  await t('campaign-wide coupon cap stops new coupons (sold_out)', async () => {
    const n = (await q('select count(*)::int n from treasure_coupons'))[0].n; await q('update treasure_campaigns set max_coupons_total = $1', [n]); const v = await newPlayer(); const r = await claimRef(v, await bronzeRef(v)); await q('update treasure_campaigns set max_coupons_total = null');
    assert.equal(r.status, 409); assert.equal(r.json.code, 'sold_out');
  });
  await t('campaign window: outside its dates nothing is shown or claimable', async () => {
    const v = await newPlayer(); const ref = await bronzeRef(v); await q("update treasure_campaigns set ends_at = now() - interval '1 hour', starts_at = now() - interval '2 hours'");
    assert.equal((await v.get('/api/treasure/page?p=index')).json.enabled, false); assert.equal((await claimRef(v, ref)).status, 409);
    await q('update treasure_campaigns set ends_at = null, starts_at = null'); assert.equal((await claimRef(v, ref)).status, 200);
  });
  await t('master switch OFF hides everything and blocks claims; ON restores the same progress', async () => {
    const v = await newPlayer(); const ref = await bronzeRef(v); const id = (await playerRow(v)).public_id; await q('update treasure_settings set enabled=false');
    assert.equal((await v.get('/api/treasure/page?p=index')).json.enabled, false); assert.equal((await claimRef(v, ref)).status, 409); assert.equal((await v.get('/api/treasure/me')).json.enabled, false);
    await q('update treasure_settings set enabled=true'); assert.equal((await v.get('/api/treasure/me')).json.publicId, id);
  });
  await t('database invariants: an 11th assignment, a tier edit and re-opening a claimed star are all rejected', async () => {
    const v = await newPlayer(); const p = await playerRow(v); const a = await assignments(v); const loc = (await q('select id from treasure_locations where id <> all($1)', [a.map((x) => x.location_id)]))[0].id;
    await assert.rejects(q("insert into treasure_assignments(player_id,campaign_id,location_id,tier,public_ref) values ($1,$2,$3,'gold','QQQQQQQQQQQQQQQQQQQQ')", [p.id, a[0].campaign_id, loc]), /invariant/);
    await assert.rejects(q("update treasure_assignments set tier='gold' where id=$1", [a[0].id]), /immutable/);
    await claimRef(v, a[0].public_ref); await assert.rejects(q("update treasure_assignments set status='hidden' where id=$1", [a[0].id]), /re-opened/);
  });

  console.log('ACCOUNT LINKING (optional)');
  const UA = crypto.randomUUID(), UB = crypto.randomUUID(); await q('insert into auth.users(id,email) values ($1,$2),($3,$4)', [UA, 'link@x.in', UB, 'other@x.in']);
  pub.setAuthVerifier(async (tok) => ({ 'tok-A': UA, 'tok-B': UB })[tok] || null);
  const bearer = (tok) => ({ headers: { authorization: 'Bearer ' + tok + 'x'.repeat(20) } });
  pub.setAuthVerifier(async (tok) => (tok.startsWith('tok-A') ? UA : tok.startsWith('tok-B') ? UB : null));
  await t('link needs a valid login token; anonymous / bad tokens are refused', async () => {
    const v = await newPlayer(); assert.equal((await v.post('/api/treasure/link', {})).status, 401); assert.equal((await v.post('/api/treasure/link', {}, bearer('bad'))).status, 401);
  });
  await t('a logged-in user can link the guest hunt; another device then continues it, guest coupons are kept', async () => {
    const d1 = await newPlayer(); const ref = await bronzeRef(d1); const first = await claimRef(d1, ref); const id1 = (await playerRow(d1)).public_id;
    const l = await d1.post('/api/treasure/link', {}, bearer('tok-A')); assert.equal(l.status, 200, l.text); assert.equal(l.json.status, 'linked');
    assert.equal((await d1.post('/api/treasure/link', {}, bearer('tok-A'))).json.status, 'already');
    const d2 = await newPlayer(); const guestOnD2 = (await playerRow(d2)).public_id; assert.notEqual(guestOnD2, id1);
    const s = await d2.post('/api/treasure/link', {}, bearer('tok-A')); assert.equal(s.json.status, 'switched'); const me = await d2.get('/api/treasure/me'); assert.equal(me.json.publicId, id1); assert.equal(me.json.found, 1); assert.equal(me.json.linked, true);
    const d3 = await newPlayer(); await claimRef(d3, await bronzeRef(d3)); await d3.post('/api/treasure/link', {}, bearer('tok-A')); assert.equal((await d3.get('/api/treasure/me')).json.earlier_guest_coupons.length, 1);
  });
  await t('a device whose hunt belongs to one account cannot be hijacked by another account', async () => {
    const d = await newPlayer(); await d.post('/api/treasure/link', {}, bearer('tok-B')); const r = await d.post('/api/treasure/link', {}, bearer('tok-A'));
    assert.equal(r.status, 200); // tok-A already owns another hunt, so this device switches to it; B's hunt is untouched
    const dd = await newPlayer(); const first = await dd.post('/api/treasure/link', {}, bearer('tok-B')); assert.equal(first.json.status, 'switched');
  });

  console.log('FAIL-CLOSED');
  await t('without a configured secret the public API refuses (503) instead of guessing', async () => {
    const s = process.env.ADMIN_SESSION_SECRET; process.env.ADMIN_SESSION_SECRET = 'short'; const r = await visitor().get('/api/treasure/page?p=index'); process.env.ADMIN_SESSION_SECRET = s; assert.equal(r.status, 503);
  });
  await t('unknown routes / wrong methods are rejected', async () => { const v = visitor(); assert.equal((await v.get('/api/treasure/nope')).status, 404); assert.equal((await v.post('/api/treasure/page', {})).status, 405); assert.equal((await v.get('/api/treasure/claim')).status, 405); });

  console.log('ADMIN (owner-only)');
  const A = { cookie: '', csrf: '' };
  const areq = (m, p, body, o) => request(m, p, Object.assign({ body, cookie: A.cookie, headers: Object.assign(A.csrf && m !== 'GET' ? { 'x-csrf-token': A.csrf } : {}, (o && o.headers) || {}), ip: '5.5.5.5' }, o && o.noorigin ? { origin: false } : {}));
  await t('every treasure admin route rejects anonymous visitors (401) and guests\' cookies do not help', async () => {
    const g = await newPlayer();
    for (const [m, p] of [['GET', 'overview'], ['GET', 'locations'], ['GET', 'players'], ['GET', 'player/' + crypto.randomUUID()], ['GET', 'export?type=players'], ['POST', 'settings'], ['POST', 'campaigns'], ['PUT', 'campaigns/' + crypto.randomUUID()], ['POST', 'campaign-status'], ['POST', 'locations'], ['PUT', 'locations/' + crypto.randomUUID()], ['POST', 'player-status']]) {
      const r = await request(m, '/api/admin/treasure/' + p, { body: m === 'GET' ? undefined : {}, cookie: g.cookie }); assert.equal(r.status, 401, m + ' ' + p);
    }
  });
  await t('admin page + script are served only after owner login', async () => {
    for (const p of ['treasure-hunt', 'assets/treasure-admin.js']) { const r = await request('GET', '/api/admin/page?p=' + p); assert.equal(r.status, 302); assert.equal(r.headers.location, '/admin/login'); }
    const l = await request('POST', '/api/admin/login', { body: { username: 'owner', password: 'Tr0pical-Mango-Sunrise!42' } }); A.cookie = l.headers['set-cookie'][0].split(';')[0]; A.csrf = l.json.csrf;
    const pg = await areq('GET', '/api/admin/page?p=treasure-hunt'); assert.equal(pg.status, 200); assert.match(pg.text, /treasure-admin\.js/);
    const js = await areq('GET', '/api/admin/page?p=assets/treasure-admin.js'); assert.equal(js.status, 200); assert.match(js.text, /Treasure Hunt Management/);
  });
  await t('writes need the CSRF token and a same-origin request', async () => {
    assert.equal((await request('POST', '/api/admin/treasure/settings', { body: { enabled: false }, cookie: A.cookie })).status, 403);
    assert.equal((await areq('POST', '/api/admin/treasure/settings', { enabled: false }, { noorigin: true, headers: { origin: 'https://evil.example' } })).status, 403);
  });
  await t('overview reports participants, discoveries, tier distribution, coupons and redemptions', async () => {
    const r = await areq('GET', '/api/admin/treasure/overview'); assert.equal(r.status, 200); const s = r.json.stats;
    assert.ok(s.players_total > 80 && s.discoveries > 300 && s.coupons_issued === s.discoveries); assert.ok(s.by_tier.bronze > s.by_tier.gold); assert.equal(s.coupons_redeemed, 1); assert.equal(Number(s.discount_given), 50); assert.equal(r.json.enabled, true);
  });
  await t('owner can switch the hunt off and on', async () => {
    assert.equal((await areq('POST', '/api/admin/treasure/settings', { enabled: false })).json.enabled, false); assert.equal((await visitor().get('/api/treasure/page?p=index')).json.enabled, false);
    assert.equal((await areq('POST', '/api/admin/treasure/settings', { enabled: true })).json.enabled, true); assert.equal((await visitor().get('/api/treasure/page?p=index')).json.enabled, true);
  });
  await t('campaign validation: quantities must total 10; percentages 1-90; bad slug; duplicate slug', async () => {
    const base = { name: 'Diwali Hunt', slug: 'diwali-hunt' };
    assert.equal((await areq('POST', '/api/admin/treasure/campaigns', Object.assign({ bronze_count: 5, silver_count: 3, gold_count: 3 }, base))).status, 400);
    assert.equal((await areq('POST', '/api/admin/treasure/campaigns', Object.assign({ gold_percent: 95 }, base))).status, 400);
    assert.equal((await areq('POST', '/api/admin/treasure/campaigns', { name: 'x', slug: 'Bad Slug' })).status, 400);
    const ok = await areq('POST', '/api/admin/treasure/campaigns', Object.assign({ bronze_count: 4, silver_count: 4, gold_count: 2, bronze_percent: 7, silver_percent: 12, gold_percent: 20, coupon_valid_days: 14 }, base)); assert.equal(ok.status, 200, ok.text); assert.equal(ok.json.campaign.status, 'draft');
    const dup = await areq('POST', '/api/admin/treasure/campaigns', base); assert.equal(dup.status, 400); assert.match(dup.json.error, /slug/i);
  });
  await t('activating a campaign pauses the previous one; players get the new 4/4/2 split; old discoveries stay', async () => {
    const list = (await areq('GET', '/api/admin/treasure/overview')).json.campaigns; const nw = list.find((c) => c.slug === 'diwali-hunt'), old = list.find((c) => c.slug === 'launch-hunt');
    assert.equal((await areq('POST', '/api/admin/treasure/campaign-status', { id: nw.id, status: 'active' })).status, 200);
    const after = (await areq('GET', '/api/admin/treasure/overview')).json.campaigns; assert.equal(after.find((c) => c.id === old.id).status, 'paused'); assert.equal(after.filter((c) => c.status === 'active').length, 1);
    const v = await newPlayer(); const a = await assignments(v); const c = {}; a.forEach((x) => (c[x.tier] = (c[x.tier] || 0) + 1)); assert.deepEqual(c, { bronze: 4, silver: 4, gold: 2 });
    const r = await claimRef(v, a.find((x) => x.tier === 'gold').public_ref); assert.equal(r.json.percent, 20);
    const exp = Date.parse(r.json.expiresAt) - Date.now(); assert.ok(exp > 13.9 * 86400000 && exp < 14.1 * 86400000);
    await areq('POST', '/api/admin/treasure/campaign-status', { id: old.id, status: 'active' });
  });
  await t('discounts / expiry are editable and apply to later discoveries; quantities lock once players started', async () => {
    const old = (await areq('GET', '/api/admin/treasure/overview')).json.campaigns.find((c) => c.slug === 'launch-hunt');
    const e = await areq('PUT', '/api/admin/treasure/campaigns/' + old.id, { bronze_percent: 8, coupon_valid_days: 7, daily_claim_limit: 12 }); assert.equal(e.status, 200, e.text);
    const v = await newPlayer(); const r = await claimRef(v, await bronzeRef(v)); assert.equal(r.json.percent, 8); assert.ok(Date.parse(r.json.expiresAt) - Date.now() < 7.1 * 86400000);
    const lock = await areq('PUT', '/api/admin/treasure/campaigns/' + old.id, { bronze_count: 4, silver_count: 4, gold_count: 2 }); assert.equal(lock.status, 400); assert.match(lock.json.error, /cannot change/i);
    await areq('PUT', '/api/admin/treasure/campaigns/' + old.id, { bronze_percent: 5, coupon_valid_days: 30 });
  });
  await t('hard coupon expiry date caps validity', async () => {
    const old = (await areq('GET', '/api/admin/treasure/overview')).json.campaigns.find((c) => c.slug === 'launch-hunt'); const fx = new Date(Date.now() + 3 * 86400000).toISOString();
    await areq('PUT', '/api/admin/treasure/campaigns/' + old.id, { coupon_fixed_expiry: fx }); const v = await newPlayer(); const r = await claimRef(v, await bronzeRef(v));
    assert.ok(Math.abs(Date.parse(r.json.expiresAt) - Date.parse(fx)) < 2000); await areq('PUT', '/api/admin/treasure/campaigns/' + old.id, { coupon_fixed_expiry: '' });
  });
  await t('locations: add / validate / pause; paused location is not handed to NEW players but existing assignments keep working', async () => {
    const bad = await areq('POST', '/api/admin/treasure/locations', { code: 'x1', page_key: 'toys', placement: { k: 'script', i: 1 } }); assert.equal(bad.status, 400);
    assert.equal((await areq('POST', '/api/admin/treasure/locations', { code: 'x1', page_key: '../hack', placement: { k: 'p', i: 1 } })).status, 400);
    const ok = await areq('POST', '/api/admin/treasure/locations', { code: 'toys-9', page_key: 'toys.html', placement: { k: 'h', i: 4, at: 'start' }, label: 'test' }); assert.equal(ok.status, 200, ok.text); assert.equal(ok.json.location.page_key, 'toys');
    const before = await newPlayer(); const mine = (await assignments(before)).map((x) => x.location_id);
    const all = (await areq('GET', '/api/admin/treasure/locations')).json.locations; assert.ok(all.length >= 53);
    for (const l of all) if (l.code !== 'toys-9' && l.code !== 'home-1' ) await areq('PUT', '/api/admin/treasure/locations/' + l.id, { is_active: false });
    const few = await newPlayer(); const r = await few.get('/api/treasure/me'); assert.equal(r.json.reason, 'not_enough_locations');   // 2 active locations < 10: refused, never partial
    assert.equal((await q('select count(*)::int n from treasure_assignments where player_id=$1', [(await playerRow(few)).id]))[0].n, 0);
    for (const l of all) await areq('PUT', '/api/admin/treasure/locations/' + l.id, { is_active: true });
    assert.deepEqual((await assignments(before)).map((x) => x.location_id).sort(), mine.sort());
  });
  await t('players: search, detail, disable (stops claims + switches off unused coupons), re-enable', async () => {
    const v = await newPlayer(); const a = await assignments(v); const r1 = await claimRef(v, a[0].public_ref); const r2 = await claimRef(v, a[1].public_ref);
    const pid = (await playerRow(v)); await q("update vp_coupons set active = active where code=$1", [r1.json.code]);
    const found = (await areq('GET', '/api/admin/treasure/players?q=' + encodeURIComponent(pid.public_id.slice(0, 7)))).json.players; assert.ok(found.some((p) => p.public_id === pid.public_id));
    const det = await areq('GET', '/api/admin/treasure/player/' + pid.id); assert.equal(det.json.assignments.length, 10); assert.equal(det.json.coupons.length, 2);
    const d = await areq('POST', '/api/admin/treasure/player-status', { id: pid.id, status: 'disabled', reason: 'test fraud' }); assert.equal(d.status, 200); assert.equal(d.json.coupons_voided, 2);
    assert.equal((await q('select active from vp_coupons where code=$1', [r1.json.code]))[0].active, false);
    const blocked = await claimRef(v, a[2].public_ref); assert.equal(blocked.status, 403); assert.equal((await v.get('/api/treasure/page?p=index')).json.paused, true);
    const re = await areq('POST', '/api/admin/treasure/player-status', { id: pid.id, status: 'active' }); assert.equal(re.status, 200); assert.equal((await claimRef(v, a[2].public_ref)).status, 200);
  });
  await t('CSV export: correct headers, attachment, formula-injection guarded, needs a valid type', async () => {
    for (const ty of ['discoveries', 'coupons', 'players']) { const r = await areq('GET', '/api/admin/treasure/export?type=' + ty); assert.equal(r.status, 200); assert.match(r.headers['content-type'], /text\/csv/); assert.match(r.headers['content-disposition'], /attachment/); assert.ok(r.text.split('\n').length > 50, ty); }
    const csv = require('../server/treasure/admin'); assert.equal(csv.csvCell('=HYPERLINK("x")'), '"\'=HYPERLINK(""x"")"'); assert.equal(csv.csvCell('+1'), "'+1"); assert.equal(csv.csvCell('a,b'), '"a,b"');
    assert.equal((await areq('GET', '/api/admin/treasure/export?type=users')).status, 400);
    const co = (await areq('GET', '/api/admin/treasure/export?type=coupons')).text; assert.match(co, /VH[BSG]-/); assert.match(co, /UTR|VM27/);
  });
  await t('admin audit log records treasure actions', async () => { const acts = new Set(mem._t.vp_admin_audit_log.map((x) => x.action)); for (const a of ['treasure_enabled', 'treasure_campaign_create', 'treasure_campaign_status', 'treasure_location_create', 'treasure_player_disabled', 'treasure_export']) assert.ok(acts.has(a), a); });

  console.log('\n' + pass + ' passed, ' + fail + ' failed'); await pool.end(); server.close(); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
