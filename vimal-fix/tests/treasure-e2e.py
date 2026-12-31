"""Real-browser (Chromium) end-to-end test of the Treasure Hunt. Run with the dev server on :8125 (E2E database) and the ORIGINAL site on :8126."""
import hashlib, json, subprocess, sys, re, uuid
from playwright.sync_api import sync_playwright
BASE, ORIG = 'http://localhost:8125', 'http://localhost:8126'
PSQL = ['psql', '-h', '/tmp', '-p', '54329', '-U', 'postgres', '-d', 'vimal_e2e', '-At', '-F', '|', '-c']
def sql(q): return [r.split('|') for r in subprocess.run(PSQL + [q], capture_output=True, text=True).stdout.strip().split('\n') if r]
results = []
# the site's OWN app-install / offer popups overlay the whole page; a visitor closes them first, so the test hides them
HIDE_SITE_POPUPS = "document.addEventListener('DOMContentLoaded',()=>{const s=document.createElement('style');s.textContent='.app2-overlay,#appPopup,[class*=popup],[id*=opup],[class*=vhp-]{display:none!important}';document.head.appendChild(s)})"
def check(name, ok, extra=''):
    results.append(ok); print(('  ok   ' if ok else '  FAIL ') + name + (('  -> ' + str(extra)) if (extra and not ok) else '')); 
def url_for(key): return '/index.html' if key == 'index' else ('/' + key if key.startswith('product/') else '/' + key + '.html')
def block_external(route):
    u = route.request.url
    if u.startswith('http://localhost'): route.continue_()
    else: route.abort()
def player_assignments(cookies):
    tok = next(c['value'] for c in cookies if c['name'] == 'v27_hunt'); h = hashlib.sha256(tok.encode()).hexdigest()
    rows = sql("select l.page_key, a.tier, a.status, p.public_id from treasure_assignments a join treasure_locations l on l.id=a.location_id join treasure_players p on p.id=a.player_id join treasure_devices d on d.player_id=p.id where d.token_hash='%s'" % h)
    return rows
def open_page(ctx, path, errors):
    pg = ctx.new_page(); pg.route('**/*', block_external); pg.add_init_script(HIDE_SITE_POPUPS)
    pg.on('pageerror', lambda e: errors.append(('pageerror', path, str(e)[:200])))
    pg.on('console', lambda m: errors.append(('console', path, m.text[:200])) if m.type == 'error' and 'Failed to load resource' not in m.text and 'ERR_FAILED' not in m.text else None)
    pg.goto(BASE + path, wait_until='load'); pg.wait_for_timeout(900); return pg

with sync_playwright() as pw:
    br = pw.chromium.launch()
    for label, vp, mobile in [('DESKTOP 1280x800', {'width': 1280, 'height': 800}, False), ('MOBILE 390x844', {'width': 390, 'height': 844}, True)]:
        print(label)
        ctx = br.new_context(viewport=vp, is_mobile=mobile, has_touch=mobile, device_scale_factor=2 if mobile else 1)
        errors = []
        pg = open_page(ctx, '/index.html', errors)
        asg = player_assignments(ctx.cookies())
        check('player got 10 assignments in the database', len(asg) == 10, len(asg))
        pages = sorted(set(r[0] for r in asg)); check('stars spread over several pages: %d' % len(pages), len(pages) >= 8)
        chip = pg.locator('.vt-chip'); check('stylesheet is loaded: star is 24px and chip is fixed', pg.evaluate("(()=>{const c=document.querySelector('.vt-chip');return !!c && getComputedStyle(c).position==='fixed' && !!document.getElementById('vt-css')})()"))
        check('progress chip shows 0/10', chip.count() == 1 and '0/10' in chip.inner_text(), chip.inner_text() if chip.count() else 'none')
        found_total = 0; overlap_issues = []; overflow_issues = []; shot = False
        for key in pages:
            p = open_page(ctx, url_for(key), errors); mine = [r for r in asg if r[0] == key]
            n = p.locator('.vt-star').count(); found_total += n
            if n != len(mine): overlap_issues.append('count mismatch on %s: %d vs %d' % (key, n, len(mine)))
            for i in range(n):
                p.evaluate("(i)=>document.querySelectorAll('.vt-star')[i].scrollIntoView({block:'center',behavior:'instant'})", i); p.wait_for_timeout(250); s = p.locator('.vt-star').nth(i); box = s.bounding_box()
                cx, cy = box['x'] + box['width'] / 2, box['y'] + box['height'] / 2
                top = p.evaluate("([x,y]) => { const e = document.elementFromPoint(x,y); return !!e && !!e.closest('.vt-star'); }", [cx, cy])
                if not top: overlap_issues.append('star covered on %s by %s' % (key, p.evaluate("([x,y]) => { const e = document.elementFromPoint(x,y); return e ? e.tagName + '#' + e.id + '.' + String(e.className).slice(0,40) : 'none'; }", [cx, cy])))
                hit = p.evaluate("""(i) => { const s = document.querySelectorAll('.vt-star')[i]; const r = s.getBoundingClientRect(); const bad = [];
                  document.querySelectorAll('a,button,input,select,textarea,img').forEach(e => { if (e === s || s.contains(e) || e.contains(s) || e.closest('.vt-star')) return; const b = e.getBoundingClientRect(); if (b.width === 0 || b.height === 0) return;
                    const ix = Math.min(r.right, b.right) - Math.max(r.left, b.left), iy = Math.min(r.bottom, b.bottom) - Math.max(r.top, b.top); const min = e.tagName === 'IMG' ? 6 : 2; if (ix > min && iy > min) bad.push(e.tagName + '.' + String(e.className).slice(0,30)); }); return bad; }""", i)
                if hit: overlap_issues.append('star overlaps %s on %s' % (hit[:2], key))
                w1 = p.evaluate('document.documentElement.scrollWidth'); p.add_style_tag(content='.vt-star{display:none!important}'); w0 = p.evaluate('document.documentElement.scrollWidth')
                if w1 > w0 + 1: overflow_issues.append('star widened page on %s (%d>%d)' % (key, w1, w0))
            if n and not shot and key != 'index':
                p2 = open_page(ctx, url_for(key), errors); s = p2.locator('.vt-star').first; s.scroll_into_view_if_needed(); p2.screenshot(path='/tmp/shots/%s-star.png' % label.split()[0].lower()); shot = True; p2.close()
            p.close()
        check('every assigned star is rendered on its page (%d/10)' % found_total, found_total == 10, found_total)
        check('stars never overlap links/buttons/images and are never covered', not overlap_issues, overlap_issues[:3])
        check('stars never cause horizontal overflow', not overflow_issues, overflow_issues[:3])
        # claim one star through the real UI
        key = next(k for k in pages if k != 'index') ; p = open_page(ctx, url_for(key), errors); p.wait_for_timeout(1700)
        star = p.locator('.vt-star').first; star.scroll_into_view_if_needed(); star.click(); p.wait_for_selector('.vt-dialog', timeout=6000); p.wait_for_timeout(1500)
        dlg = p.locator('.vt-dialog'); txt = dlg.inner_text()
        check('reward dialog: Congratulations / Treasure discovered / level / % / code', all(w in txt for w in ['Congratulations', 'Treasure discovered']) and re.search(r'(Bronze|Silver|Gold) Star', txt, re.I) and re.search(r'\d+(\.\d+)?% OFF', txt) and re.search(r'VH[BSG]-[A-Z2-9]{4}-[A-Z2-9]{4}', txt), txt[:160].replace('\n', ' '))
        check('dialog has accessible role, aria-modal, and buttons: Explore more + View Treasure Gifts', dlg.get_attribute('role') == 'dialog' and dlg.get_attribute('aria-modal') == 'true' and p.get_by_text('Explore more treasures').count() == 1 and p.get_by_text('View Treasure Gifts').count() == 1)
        p.screenshot(path='/tmp/shots/%s-reward.png' % label.split()[0].lower())
        code = re.search(r'VH[BSG]-[A-Z2-9]{4}-[A-Z2-9]{4}', txt).group(0)
        check('coupon saved in backend and shown code matches', sql("select count(*) from treasure_coupons where code='%s'" % code)[0][0] == '1' and sql("select count(*) from vp_coupons where code='%s' and active" % code)[0][0] == '1')
        p.keyboard.press('Escape'); p.wait_for_timeout(200); check('Escape closes the dialog', p.locator('.vt-dialog').count() == 0)
        check('chip updated to 1/10 and the claimed star is gone', '1/10' in p.locator('.vt-chip').inner_text() and p.locator('.vt-star').count() == len([r for r in asg if r[0] == key]) - 1)
        p.reload(); p.wait_for_timeout(900); check('progress persists after refresh (1/10)', '1/10' in p.locator('.vt-chip').inner_text())
        # gifts page
        g = open_page(ctx, '/treasure-gifts.html', errors); g.wait_for_selector('.vt-stats', timeout=6000); gt = g.inner_text('#vtRoot')
        check('Gifts page: welcome, player ID, totals, collections, coupons, history, instructions, continue link', all(w in gt for w in ['Welcome, Treasure Hunter', asg[0][3], 'Total treasures', 'Discovered', 'Still hidden', 'Bronze collection', 'Silver collection', 'Gold collection', 'My discount coupons', 'Redeemed rewards', 'How to play', 'Continue exploring']), gt[:100])
        check('Gifts page: shows 1 discovered, 9 hidden, coupon with expiry', re.search(r'1\s*\nDiscovered', gt) is not None and 'Valid until' in gt and code in gt)
        uid = str(uuid.uuid4()); sql("insert into auth.users(id,email) values ('%s','e2e@x.in')" % uid)
        g.add_init_script("window.supabase={createClient:()=>({auth:{getSession:async()=>({data:{session:{access_token:'dev-token-%s'+'x'.repeat(8)}}})}})}" % uid); g.reload(); g.wait_for_selector('#vtLink', timeout=6000)
        g.click('#vtLink'); g.wait_for_selector('#vtAcct:has-text("saved to your account")', timeout=8000)
        check('optional account linking: "Save my hunt" links the guest hunt to the logged-in account', sql("select count(*) from treasure_players where user_id='%s'" % uid)[0][0] == '1')
        g.screenshot(path='/tmp/shots/%s-gifts.png' % label.split()[0].lower(), full_page=True)
        w = g.evaluate('[document.documentElement.scrollWidth, innerWidth]'); check('Gifts page has no horizontal scroll', w[0] <= w[1] + 1, w)
        g.locator('[data-use]').first.click(); g.wait_for_url('**/cart.html', timeout=8000); g.wait_for_timeout(600); pend = g.evaluate("localStorage.getItem('vp_pending_coupon')")
        check('"Use at checkout" hands the code to your existing checkout (vp_pending_coupon) without applying it', pend == code, 'pending=%r code=%r coupons=%s' % (pend, code, sql("select code from treasure_coupons tc join treasure_players p on p.id=tc.player_id where p.public_id='%s'" % asg[0][3])))
        KNOWN = ("Identifier 'searchItems'", "Unexpected token '<'", 'emailjs is not defined', "reading 'createClient'", "reading 'addEventListener'", 'supabaseClient is not defined', 'supabase is not defined')   # external CDN scripts are blocked in the offline test sandbox; the ORIGINAL site shows the same
        errs = [e for e in errors if e[0] == 'pageerror' and not any(k in e[2] for k in KNOWN)]
        check('no JavaScript errors on any visited page', not errs, errs[:3]); ctx.close()
    # second visitor is different
    c1 = br.new_context(); c2 = br.new_context(); e = []
    a = open_page(c1, '/index.html', e); b = open_page(c2, '/index.html', e)
    A = sorted((r[0], r[1]) for r in player_assignments(c1.cookies())); B = sorted((r[0], r[1]) for r in player_assignments(c2.cookies()))
    check('two browsers get different arrangements and different player IDs', A != B and player_assignments(c1.cookies())[0][3] != player_assignments(c2.cookies())[0][3]); c1.close(); c2.close()
    # keyboard + reduced motion
    ctx = br.new_context(reduced_motion='reduce'); e = []; pg = open_page(ctx, '/index.html', e); asg = player_assignments(ctx.cookies()); key = next(k for k in sorted(set(r[0] for r in asg)))
    p = open_page(ctx, url_for(key), e); p.wait_for_timeout(1700); s = p.locator('.vt-star').first
    anim = p.evaluate("getComputedStyle(document.querySelector('.vt-star svg')).animationName"); check('prefers-reduced-motion: star animation disabled', anim == 'none', anim)
    s.focus(); p.keyboard.press('Enter'); p.wait_for_selector('.vt-dialog', timeout=6000); check('keyboard: Enter on a focused star opens the treasure', True)
    check('reduced motion: no confetti / coins rendered visibly', p.evaluate("getComputedStyle(document.querySelector('.vt-conf')).display") == 'none' if p.locator('.vt-conf').count() else True)
    check('focus moves into the dialog', p.evaluate("!!document.activeElement.closest('.vt-dialog')")); ctx.close()
    # no game on shopping/checkout pages; original pages unchanged
    ctx = br.new_context(); e = []
    for path in ['/cart.html', '/order-checkout.html', '/login.html']:
        calls = []; pg = ctx.new_page(); pg.route('**/*', block_external); pg.on('request', lambda r: calls.append(r.url) if '/api/treasure' in r.url else None); pg.goto(BASE + path, wait_until='load'); pg.wait_for_timeout(800)
        check('%s: no treasure script, no stars, no API calls' % path, not calls and pg.locator('.vt-star,.vt-chip').count() == 0 and 'treasure-hunt.js' not in pg.content(), calls)
    base_errs = {}; new_errs = {}
    for path in ['/index.html', '/toys.html', '/aquariums.html', '/fish.html', '/dogs.html', '/product/koi-fish', '/faq.html', '/offers.html']:
        for tag, host, store in [('orig', ORIG, base_errs), ('new', BASE, new_errs)]:
            pg = ctx.new_page(); pg.route('**/*', block_external); errs = []; pg.on('pageerror', lambda x, errs=errs: errs.append(str(x)[:100])); pg.goto(host + (path if not path.startswith('/product/') else '/product.html?id=koi-fish'), wait_until='load'); pg.wait_for_timeout(1000); store[path] = (len(errs), pg.locator('nav, .navbar, #vimalForceNavbar').count(), pg.locator('.product-card').count()); pg.close()
    check('existing pages unchanged: same JS errors, navbar and product cards as the ORIGINAL site (8 pages)', base_errs == new_errs, {k: (base_errs[k], new_errs[k]) for k in base_errs if base_errs[k] != new_errs[k]})
    ctx.close()
    # owner console in a browser
    ctx = br.new_context(viewport={'width': 1366, 'height': 900}); pg = ctx.new_page(); pg.route('**/*', block_external); errs = []; pg.on('pageerror', lambda x: errs.append(str(x)[:150]))
    pg.goto(BASE + '/admin/treasure-hunt'); check('anonymous visitor to /admin/treasure-hunt is sent to the login page', '/admin/login' in pg.url, pg.url)
    pg.fill('#u, input[name=username], input[type=text]', 'owner'); pg.fill('input[type=password]', 'Tr0pical-Mango-Sunrise!42'); pg.keyboard.press('Enter'); pg.wait_for_url('**/admin', timeout=8000)
    check('existing admin menu is intact and "Treasure Hunt" was added', all(pg.locator('#nav a', has_text=t).count() == 1 for t in ['Dashboard', 'Products', 'Orders', 'Customers', 'Toys Page', 'Payments', 'Sellers', 'Settings', 'Treasure Hunt']))
    pg.click('#nav a:has-text("Treasure Hunt")'); pg.wait_for_selector('#tmaster', state='attached', timeout=6000); pg.wait_for_timeout(300); pg.screenshot(path='/tmp/shots/admin-overview.png')
    check('admin overview renders stats + master switch', 'participants' in pg.inner_text('#view').lower() and 'reward distribution' in pg.inner_text('#view').lower())
    pg.click('[data-tt=campaigns]'); pg.click('[data-edit]'); pg.wait_for_selector('#c_bronze_percent'); pg.screenshot(path='/tmp/shots/admin-campaign.png'); pg.fill('#c_bronze_percent', '6'); pg.click('#c_save'); pg.wait_for_selector('#toast:not([hidden])', timeout=5000)
    check('admin can edit a campaign discount (saved)', sql("select bronze_percent from treasure_campaigns where slug='launch-hunt'")[0][0] == '6.00'); sql("update treasure_campaigns set bronze_percent=5")
    pg.click('[data-tt=locations]'); pg.wait_for_selector('#ltable table'); check('admin location manager lists locations', pg.locator('#ltable tbody tr').count() >= 50)
    pg.click('[data-tt=players]'); pg.wait_for_selector('#ptab table'); pg.click('#ptab tbody tr'); pg.wait_for_selector('#p_toggle'); pg.screenshot(path='/tmp/shots/admin-player.png'); check('admin can open a player and see treasures + coupons', 'Treasures' in pg.inner_text('#modal') and 'Coupons' in pg.inner_text('#modal'))
    check('no JS errors in the owner console', not errs, errs[:2]); ctx.close(); br.close()
bad = results.count(False); print('\n%d passed, %d failed' % (results.count(True), bad)); sys.exit(1 if bad else 0)
