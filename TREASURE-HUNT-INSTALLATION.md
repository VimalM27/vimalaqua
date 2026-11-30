# Vimal Treasure Hunt: Installation Guide

**Discover the Hidden Stars!** An additional, independent module for Vimal27.in. Nothing in your shop is replaced.
It is **OFF by default** after installation; you switch it on from the owner console when you are ready.

What your site looked like when I inspected it: static HTML pages on **Vercel**, one serverless function for the owner console (`api/admin/[...route].js`), **Supabase** reached with the service-role key from the server only, customers log in with Supabase Auth, and checkout validates coupons in the database (`vp_coupons`, `vp_quote_coupon`, `vp_place_order`). The Treasure Hunt plugs into exactly those pieces instead of adding a second backend.

---

## 0. How it works (30 seconds)

* A visitor (guest, no login) gets a random private ID in an `HttpOnly` cookie. The database stores only a hash of it.
* The server hands that visitor **10 treasures** (5 Bronze, 3 Silver, 2 Gold by default) hidden at 10 different places chosen at random from a pool of 52 locations that lives **only in the database**.
* The browser only ever receives that visitor's own stars **for the page being viewed**, and never learns their level.
* Clicking a star calls the server. In one atomic database transaction it locks the star, checks the rules, creates a unique coupon **in your existing `vp_coupons` table** (single use, expiry date, minimum order, category rules) and records the discovery.
* At checkout, **your existing `vp_quote_coupon` / `vp_place_order` decide** whether the coupon is valid. Nothing is auto-applied. The Treasure Gifts page only hands the code to your checkout (same `vp_pending_coupon` hand-off your Offers page uses), and checkout validates it.

---

## 1. Which files are NEW (copy from the ZIP, same folder names)

| File | Where it belongs | Purpose |
|---|---|---|
| `treasure-gifts.html` | project root | The Treasure Gifts page (uses your own nav/search/mobile menu) |
| `css/treasure-hunt.css` | `css/` | All styling (every class is prefixed `vt-`) |
| `js/treasure-hunt.js` | `js/` | Star engine, reward animation, progress chip |
| `js/treasure-gifts.js` | `js/` | Treasure Gifts page logic |
| `api/treasure/[...route].js` | `api/treasure/` | The one new public Vercel function |
| `server/treasure/public.js` | `server/treasure/` | Public API (page / claim / me / link) |
| `server/treasure/admin.js` | `server/treasure/` | Owner-only API behind your existing admin login |
| `server/admin-ui/treasure-admin.js` | `server/admin-ui/` | "Treasure Hunt Management" section of the owner console |
| `supabase-treasure-hunt.sql` | project root | Database migration (additive, re-runnable) |
| `supabase-treasure-hunt-rollback.sql` | project root | Database rollback |
| `scripts/treasure-apply-integration.js` | `scripts/` | Safe patcher (dry-run, apply, revert) |
| `.env.treasure.example` | project root | Environment variable template |
| `TREASURE-HUNT-INSTALLATION.md` | project root | This guide |
| `tests/treasure.test.js`, `tests/treasure-pgdriver.js`, `tests/treasure-pg-stubs.sql`, `tests/treasure-devserver.js`, `tests/treasure-e2e.py` | `tests/` | Automated tests (never deployed) |

## 2. Which EXISTING files are modified

Only through `scripts/treasure-apply-integration.js`, which inserts small exact snippets (no rewriting), is idempotent, backs up each original to `.treasure-backup/` and can `--revert`.

| Existing file | Change |
|---|---|
| `server/router.js` | 4 insertions: `require('./treasure/admin')`; one line routing `treasure/...` to it **after** your owner-session + CSRF checks; `'treasure-hunt'` added to the allowed admin pages; `treasure-admin.js` added to the private-assets list |
| `server/admin-ui/admin.js` | 1 line exposing your console helpers (`window.VimalAdmin`) so the new section can use them |
| `server/admin-ui/app.html` | 1 `<script>` tag for `treasure-admin.js` |
| `vercel.json` | 2 redirects so this guide and the env example cannot be downloaded (same pattern you use for your other docs) |
| 116 storefront `.html` pages | 1 line before `</body>`: `<script src="/js/treasure-hunt.js?v=1" defer></script>` |

The tag is **not** added to: cart, checkout, order-checkout, success, my-orders, bill, login, signup, seller pages, wishlist, search-results, legal/policy pages, `treasure-gifts` (it has its own scripts). The engine also refuses to run on those pages by itself.

Not modified at all: `vp_place_order`, `vp_coupon_calc`, `vp_quote_coupon`, `vp_coupons` structure, `package.json`, existing policies, login, checkout JavaScript.

---

## 3. Install, step by step

### Step 1: Back up
Commit your current project in Git (`git add -A && git commit -m "before treasure hunt"`). Optionally take a Supabase backup.

### Step 2: Extract the ZIP into the **project root** (the folder with `index.html`)
Choose "merge" if asked. No existing file is overwritten by the ZIP.

### Step 3: Preview, then apply the patch
```bash
node scripts/treasure-apply-integration.js --dry-run   # shows what WOULD change
node scripts/treasure-apply-integration.js             # applies
node scripts/treasure-apply-integration.js --status    # shows what is integrated
```
If it says "expected exactly 1 match for the anchor", your file differs from the version I inspected. Make the matching edit by hand (the anchors and snippets are readable at the top of the script) or send me the file.

### Step 4: Database migration
1. Supabase → **SQL Editor** → New query.
2. Paste the whole of `supabase-treasure-hunt.sql` → **Run**. You should see: *"Treasure Hunt installed. It is currently DISABLED"*.
3. Prerequisite: `supabase-orders.sql` and `supabase-coupons.sql` must already have been run (they were for your checkout). The migration stops with a clear message if not.

The migration creates 9 tables (`treasure_settings, _campaigns, _locations, _players, _devices, _assignments, _coupons, _discoveries, _rate_limits`), one view (`treasure_coupon_redemptions`, read straight from your orders), and the `treasure_*` functions. All tables have RLS enabled **with no policies** and every privilege revoked from `anon`/`authenticated`, and the functions can only be executed by `service_role`. It seeds one campaign and 52 star locations across 32 pages.

### Step 5: Environment variables (Vercel → Settings → Environment Variables)
You already have `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `ADMIN_SESSION_SECRET`. Add one more (see `.env.treasure.example`):
```
TREASURE_SECRET = <48+ random characters>     # node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
```
If missing it falls back to `ADMIN_SESSION_SECRET`. If **both** are missing/short, the public API answers 503 and the game stays hidden (it fails closed). The service-role key is only ever read by server code, never put in an HTML/JS file.

### Step 6: Deploy
Commit and push (or `vercel --prod`). The new function `api/treasure/[...route].js` is detected automatically; no `vercel.json` change is needed. It adds **one** function to your project (you now have 3).

### Step 7: Switch it on
Owner console → **Treasure Hunt** → turn the switch **ON**. Check that "Active campaign" shows *Hidden Stars - Launch Hunt* and "Active star locations: 52".
Then open the shop in a private window, find a star, and confirm it end to end (including a real test order with the coupon at checkout).

---

## 4. Using the admin section (owner console → "Treasure Hunt")

* **Overview**: on/off switch, participants, discoveries, reward distribution (Bronze/Silver/Gold), coupons issued/redeemed, total discount given, completed hunts, disabled/flagged players.
* **Campaigns**: create/edit; quantities (must total 10), discount %, maximum ₹ discount and minimum order per level, coupon validity in days, optional hard expiry date, allowed categories, "never discount live pets/fish" (on by default), daily limit per player, campaign coupon cap, max players, start/end dates. Activating a campaign pauses any other active one. Quantities lock once players started (create a new campaign instead); discounts/expiry can change anytime and apply to stars found afterwards.
* **Star locations**: add/pause the hiding spots. Types: `h` after a heading, `p` end of a paragraph, `card` product/category card title, `foot` footer text, plus a number saying which one. Product pages use the key `product/<slug>`. Pausing a location only stops it being given to **new** players.
* **Players**: search by player ID, see all 10 treasures and coupons, **disable** (blocks claims and switches off unused coupons) or re-enable.
* **Reports**: CSV exports (discoveries, coupons & redemptions, players). Anonymous VT- IDs only; formula-injection guarded.

All of this is behind your existing owner login, session and CSRF protection, and actions are written to your existing audit log.

---

## 5. Guest progress, cookies and optional account linking

A guest's progress is kept on the server and tied to a cookie in **that browser**. If the visitor clears cookies or uses another phone/computer, a guest hunt cannot follow them (the Treasure Gifts page says so). Coupons already earned remain valid; the codes are shown in the browser while the cookie lasts, so tell children/parents to note codes they care about.

Because your site supports Supabase login, the Treasure Gifts page offers **"Save my hunt to my account"** to logged-in visitors. Once saved, logging in on any device continues the same hunt. If the account already has a hunt, the device switches to it and the guest coupons are listed as "earlier guest coupons". Linking is optional; nobody is forced to register.

---

## 6. Testing

### Tests I ran (results are in the final report)
* `tests/treasure.test.js`: **51 tests**: HTTP → Node → a **real PostgreSQL 16** database loaded with *your* `supabase-orders.sql` and `supabase-coupons.sql` plus the migration. Covers assignment, uniqueness, persistence, claiming, duplicates (including 8 simultaneous claims), tampering, rate limits, checkout validation via your real `vp_quote_coupon`/`vp_place_order` (expiry, minimum order, live pets, single redemption), account linking, campaigns, admin routes, CSRF, CSV, audit log, role permissions.
* `tests/treasure-e2e.py`: **52 browser checks** in real Chromium (desktop 1280×800 and mobile 390×844 touch): stars render and never overlap controls, the reward dialog, keyboard and reduced-motion, the Gifts page, account linking, no stars on cart/checkout/login, existing pages unchanged versus your original, owner console.
* Your existing `npm test` (28 admin tests) still passes with the patch applied.

### Run them yourself
```bash
# 1. a THROWAWAY Postgres (the test wipes the public + auth schemas of the database you give it!)
docker run -d --name vt-pg -e POSTGRES_PASSWORD=pw -e POSTGRES_DB=vimal_test -p 54329:5432 postgres:16
npm install pg --no-save
TREASURE_TEST_DATABASE_URL=postgres://postgres:pw@localhost:54329/vimal_test TREASURE_TEST_ALLOW_RESET=yes node tests/treasure.test.js
npm test                      # your existing tests
```
Without those variables the suite prints `SKIPPED` and exits 3. It never pretends to pass.

### Try the game locally
```bash
# prepare a local database once (run in this order against a fresh DB, e.g. vimal_dev):
#   tests/treasure-pg-stubs.sql, supabase-orders.sql, supabase-coupons.sql, supabase-treasure-hunt.sql
psql postgres://postgres:pw@localhost:54329/vimal_dev -c "update treasure_settings set enabled = true"
TREASURE_DEV_DATABASE_URL=postgres://postgres:pw@localhost:54329/vimal_dev node tests/treasure-devserver.js 8125
# open http://localhost:8125/index.html   (owner console: http://localhost:8125/admin, user "owner" / password in tests/treasure-devserver.js)
```
(`tests/treasure-devserver.js` is a development convenience; it is never deployed. In production Vercel serves everything.) For the browser tests also run `pip install playwright && playwright install chromium`, then `python3 tests/treasure-e2e.py` with the dev server and a copy of your original site on port 8126.

---

## 7. Rolling back

| What | How |
|---|---|
| Hide the game right now (no deploy) | Owner console → Treasure Hunt → switch **OFF**. Nothing is shown or claimable; nothing is deleted. |
| Remove the website changes | `node scripts/treasure-apply-integration.js --revert` (removes exactly what was added; originals are also in `.treasure-backup/`). Or `git revert`. Then delete the new files if you want. |
| Remove the database objects | Export reports first, then run `supabase-treasure-hunt-rollback.sql`. It deletes every `treasure_*` object and deletes **unused** treasure coupons from `vp_coupons`. Coupons that were used on an order stay, so order history remains valid. |
| Emergency (a bad deploy) | Vercel → Deployments → redeploy the previous one. The game is independent from checkout, so checkout is unaffected either way. |

---

## 8. Things you should know / still need manual decisions

1. **Not yet exercised on your live stack.** I tested against a real PostgreSQL 16 and a local Node server, not against your actual Supabase project, PostgREST, Supabase Auth, or Vercel. Please run the "Step 7" smoke test (including one real order with a treasure coupon) before announcing the game.
2. **Coupons are "bearer" codes.** Your `vp_coupons` has no owner column, so anyone who has a code can use it once (`total_limit = 1`). Binding a coupon to one customer would require changing `vp_coupon_calc` (an existing function), so I did not.
3. **Default values are my suggestions**: 5/10/15 %, maximum ₹300/₹600/₹1000, minimum order ₹499/₹799/₹1199, valid 30 days, live pets and fish excluded. Change them in Campaigns.
4. **Cancelled orders free the coupon again**, because your existing checkout does not count cancelled/refunded orders against a coupon's limit.
5. **Children's privacy.** Guests give no personal data; IPs are stored only as a keyed hash. Because the audience is children, please have your privacy policy mention the cookie and the game, and review local rules (India DPDP Act rules on children's data) with a professional.
6. **Rate limits are conservative defaults** and live in the SQL (e.g. 40 new players/hour/IP, 12 claims/minute/player). Schools or mobile carriers sharing one IP could hit the new-player limit.
7. **Pre-existing issues I noticed (not caused by this feature, not changed):** `cats.html` loads `js/script.js` twice (console error `searchItems already declared`), and `product.html` uses two relative script paths (`js/vimal27-enhancements.js`, `js/vp-search.js`) that break under the `/product/<slug>` URL form.
8. **Your site's own popups** (app-install and offer popups) can sit on top of the page, including above stars, exactly as they cover everything else; visitors close them as usual.
9. To keep a page without stars, add its name to `SKIP` in `scripts/treasure-apply-integration.js` before applying, and remove the `<script>` line from that page.
