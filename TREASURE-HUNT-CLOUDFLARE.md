# Vimal Treasure Hunt on Cloudflare Pages

**What was wrong:** the first package was built for Vercel (`api/` functions, `server/router.js`, the old owner console). Your site runs on **Cloudflare Pages**, where `api/` and `server/` are just static files, so nothing answered `/api/treasure/*` and the stars silently never appeared. And your real admin is `admin-dashboard.html` (Supabase login + `user_roles`), not the owner console I had patched.

**What this package does:** a rewrite of the backend as **Cloudflare Pages Functions**, and the Treasure Hunt section added to your real `admin-dashboard.html`. Your Supabase SQL is already installed. **Do not run it again.**

---

## 1. Files

### New
| File | Purpose |
|---|---|
| `functions/api/treasure/[[path]].js` | The Pages Function for everything under `/api/treasure/*` |
| `functions/_lib/treasure/util.js` | Web-Crypto helpers, Supabase rpc/auth/role check |
| `functions/_lib/treasure/public.js` | Guest endpoints: `page`, `claim`, `me`, `link` |
| `functions/_lib/treasure/admin.js` | Admin endpoints under `/api/treasure/admin/*` |
| `js/treasure-admin-dashboard.js` | The "★ Treasure Hunt" admin section |
| `_routes.json` | Runs Functions only for `/api/treasure/*` (static pages stay free and fast) |
| `_redirects` | Keeps the guide, SQL files, function source and tests from being downloadable |
| `TREASURE-HUNT-CLOUDFLARE.md`, `.dev.vars.example` | This guide, local-testing template |
| `tests/cf*.js`, `tests/cf-e2e.py`, `tests/run-cf-tests.sh`, `tests/treasure-pg-stubs.sql` | Automated tests (never deployed as code) |

### Modified
| File | Change |
|---|---|
| `admin-dashboard.html` | **3 lines added**: the sidebar button `★ Treasure Hunt` (right after Payments), an empty `<section id="treasure-hunt">`, and `<script src="js/treasure-admin-dashboard.js?v=1">` |
| 116 storefront `.html` pages | 1 line each before `</body>`: `<script src="/js/treasure-hunt.js?v=1" defer></script>` (same pages as before; none of cart / checkout / login / seller / policy pages) |
| `.gitignore` | append 2 lines (`.dev.vars`, `.wrangler/`); the command is in step 3. The ZIP does not overwrite your file |

### Included unchanged from the first package
`treasure-gifts.html`, `css/treasure-hunt.css`, `js/treasure-hunt.js`, `js/treasure-gifts.js`, `supabase-treasure-hunt.sql` (+ rollback). Same `/api/treasure/...` URLs, so the front-end needed no new API paths.

### Vercel leftovers (harmless on Cloudflare)
If you copied the first package into your repo, `api/treasure/`, `server/treasure/`, `server/admin-ui/treasure-admin.js` and `scripts/treasure-apply-integration.js` are inert here. Leave them, or delete later. **Do not** run the old script's `--revert` (it would remove the star tags from your pages).

---

## 2. Cloudflare environment variables

Cloudflare dashboard → **Workers & Pages** → **vimalaqua** → **Settings** → **Variables and secrets** → **Add**. Add each for **Production** (and **Preview** if you use previews):

| Name | Type | Value |
|---|---|---|
| `SUPABASE_URL` | Text | `https://YOUR-PROJECT.supabase.co` (Supabase → Project Settings → API) |
| `SUPABASE_SERVICE_ROLE_KEY` | **Secret** | the **service_role / secret** key from the same page. Never put it in any file or in GitHub |
| `TREASURE_SECRET` | **Secret** | 48+ random characters. Generate in Git Bash: `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"` |
| `ADMIN_SESSION_SECRET` | **Secret** (optional) | Only a fallback for `TREASURE_SECRET`. Add it if you like; not needed when `TREASURE_SECRET` is set |
| `SUPABASE_ANON_KEY` | Text (optional) | Only if admin login checks ever fail with new-style Supabase keys; your publishable/anon key |

**Variables only apply to a NEW deployment**, so deploy (step 3) after saving them.

Admin authorization uses what your dashboard already uses: a valid Supabase login **and** a row in `user_roles` with `role = 'admin'`. There is no second login, and the login token travels in a header (never a cookie), so cross-site request forgery cannot ride on it; an Origin check is applied to every write.

---

## 3. Deploy (Git Bash)

Cloudflare settings stay as they are (build command `exit 0`, output directory `/`). Pages finds `functions/` at the repo root by itself.

```bash
cd /c/path/to/vimalaqua               # your project folder (the one with index.html)

# extract the ZIP over the project (say "yes" to merge/overwrite when asked), e.g.:
unzip -o /c/Users/YOU/Downloads/Vimal27-Cloudflare-Treasure-Hunt-OVERLAY.zip

# keep local test secrets out of Git (appends 2 lines to your existing .gitignore):
printf '\n.dev.vars\n.wrangler/\n' >> .gitignore

git status                            # you should see ~120 modified/new files, nothing unexpected
git add -A
git commit -m "Add Treasure Hunt: Cloudflare Pages Functions + admin dashboard section"
git push origin main
```
Cloudflare builds automatically (about a minute). If `unzip` is missing in Git Bash, extract with Windows Explorer (Extract All into the project folder).

---

## 4. Check that it works on the live site

1. Open `https://vimal27.in/api/treasure/page?p=index`.
   * `{"enabled":false}` → the Function is live and talking to Supabase (the game is still OFF). 
   * `{"error":"The treasure hunt is not available right now."}` (503) → an environment variable is missing or was added after the last deploy; check section 2 and redeploy.
   * `{"error":"Something went wrong"}` (502) → Supabase URL/key wrong, or the SQL migration is missing. In Supabase SQL Editor run `select enabled from treasure_settings;` (should return a row), and `notify pgrst, 'reload schema';`.
   * a 404 page → `functions/` was not deployed (check the file is in the repo at `functions/api/treasure/[[path]].js`).
2. Open `https://vimal27.in/admin-dashboard` (log in as your admin). In the left menu click **★ Treasure Hunt**. Turn the switch **ON**. Check "Active campaign" is *Hidden Stars - Launch Hunt* and there are 52 locations.
3. Open the shop in a private window: a **0/10 ⭐** badge appears bottom-left; look for tiny golden stars in headings, text and product titles (they are hidden on purpose, each visitor has different ones).
4. Find one, click it, then go to `https://vimal27.in/treasure-gifts`, press **Use at checkout**, and place a real test order to confirm your own checkout accepts the coupon.

Cloudflare note: Pages turns `/page.html` into `/page` automatically; the game handles both.

---

## 5. Tests I actually ran (and what they do NOT prove)

* **Cloudflare Functions on the real Workers runtime** (`workerd`, through `wrangler pages dev`; this runtime has no Node APIs, so Node-only code fails there): **37 backend tests passed**, 0 failed. They talk to a Supabase stand-in sitting on a **real PostgreSQL 16** with *your* `supabase-orders.sql` / `supabase-coupons.sql` + the treasure migration. Covered: routing (`_routes.json`, `_redirects`), exactly 10 treasures (5/3/2), different arrangements, persistence, cookie flags (`__Host-`, Secure, HttpOnly), duplicate and 8-way simultaneous claims, tampered/forged/expired tickets, origin checks, rate limits, coupon uniqueness, **your real `vp_quote_coupon` / `vp_place_order`** (value, minimum order, live-pet exclusion, single redemption, expiry), account linking, every admin route (no token 401, customer 403, admin 200), write origin checks, campaigns/rewards/locations/players, CSV exports, fail-closed without secrets, no secret in any browser file.
* **Real Chromium (desktop + mobile) on those Workers: 69 browser checks passed, 0 failed** (68 in the full run plus the mobile-dashboard check, which I re-ran on its own after fixing a timing issue in the test itself, not in the product).
  It ran against **your actual `admin-dashboard.html`**: the stars, reward dialog, Gifts page, account-link button, no stars on cart/checkout/login, accessibility/reduced motion; the dashboard sidebar item, section, ON/OFF switch (and visitors really stop seeing stars), reward configuration, campaign validation, locations, players, three CSV downloads, existing dashboard navigation unchanged, a non-admin refused.
* Your earlier Vercel tests (51 backend + 52 browser) also passed for the previous version; the shared SQL and front-end code are the same.

**Not proven:** I could not run against your real Supabase project, real Supabase Auth, real Cloudflare network (only the local Workers runtime), Safari or physical phones. The dashboard tests used a stubbed Supabase JS login (the CDN is blocked in my sandbox); the server-side login/role check was exercised against the stand-in that follows Supabase's documented API. Please do the live checks in section 4.

---

## 6. Things to know

1. **Cloudflare free plan** allows 100,000 Function requests/day. Each shop page view makes one small call (pages with no star are remembered for 5 minutes per tab). Busy days could approach it; watch usage in the Cloudflare dashboard.
2. **No database audit log** for admin actions in this version (the old one belonged to the Vercel owner console). Actions are written to Cloudflare's real-time logs (Workers & Pages → vimalaqua → Logs). Ask me if you want an `admin audit` table added by a small additive SQL.
3. **Coupons are bearer codes** (anyone holding a code can use it once) because `vp_coupons` has no owner column. Default values (5/10/15 %, min orders ₹499/799/1199, 30 days, live pets excluded) are my suggestions; edit them in the dashboard.
4. **Your repo already serves other SQL/docs publicly** (Cloudflare Pages serves every file). `_redirects` here blocks only the Treasure Hunt files plus `/functions/*` and `/tests/*`. Consider blocking your other `supabase-*.sql` files too.
5. Pre-existing issues noticed (unchanged): `cats.html` loads `js/script.js` twice; `product.html` has two relative script paths.
6. **Rollback:** Dashboard → ★ Treasure Hunt → switch OFF (instant, nothing deleted). To remove the code: `git revert` the commit. Database: `supabase-treasure-hunt-rollback.sql` (export reports first).

## 7. Run the tests yourself (Git Bash)
```bash
npm install --no-save wrangler@3 pg
# needs a THROWAWAY PostgreSQL database (the test wipes its public + auth schemas):
CF_TEST_DATABASE_URL=postgres://user:pass@localhost:5432/vimal_cftest CF_TEST_ALLOW_RESET=yes bash tests/run-cf-tests.sh
# add CF_E2E=1 for the browser tests (pip install playwright && playwright install chromium)
```
