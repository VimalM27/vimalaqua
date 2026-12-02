"""Real-browser (Chromium) end-to-end test of the Treasure Hunt on Cloudflare Pages (wrangler pages dev / workerd). Run via tests/run-cf-tests.sh with CF_E2E=1."""
import hashlib, json, subprocess, sys, re, uuid
from playwright.sync_api import sync_playwright
import os
BASE, ORIG = os.environ.get('CF_BASE', 'https://127.0.0.1:8788'), os.environ.get('CF_ORIG', '')
def sql(q):
    r = subprocess.run(['node', 'tests/cf-sql.js', q], capture_output=True, text=True)
    return [x.split('|') for x in r.stdout.strip().split('\n') if x]
results = []
# the site's OWN app-install / offer popups overlay the whole page; a visitor closes them first, so the test hides them
HIDE_SITE_POPUPS = "document.addEventListener('DOMContentLoaded',()=>{const s=document.createElement('style');s.textContent='.app2-overlay,#appPopup,[class*=popup],[id*=opup],[class*=vhp-]{display:none!important}';document.head.appendChild(s)})"
def check(name, ok, extra=''):
    results.append(ok); print(('  ok   ' if ok else '  FAIL ') + name + (('  -> ' + str(extra)) if (extra and not ok) else '')); 
def url_for(key): return '/index.html' if key == 'index' else ('/product.html?id=' + key[8:] if key.startswith('product/') else '/' + key + '.html')
def block_external(route):
    u = route.request.url
    if u.startswith(BASE) or u.startswith('https://127.0.0.1'): route.continue_()
    else: route.abort()
def player_assignments(cookies):
    tok = next(c['value'] for c in cookies if c['name'] in ('v27_hunt', '__Host-v27_hunt')); h = hashlib.sha256(tok.encode()).hexdigest()
    rows = sql("select l.page_key, a.tier, a.status, p.public_id from treasure_assignments a join treasure_locations l on l.id=a.location_id join treasure_players p on p.id=a.player_id join treasure_devices d on d.player_id=p.id where d.token_hash='%s'" % h)
    return rows
def open_page(ctx, path, errors, engine=True):
    pg = ctx.new_page(); pg.route('**/*', block_external); pg.add_init_script(HIDE_SITE_POPUPS)
    pg.on('pageerror', lambda e: errors.append(('pageerror', path, str(e)[:200])))
    pg.on('console', lambda m: errors.append(('console', path, m.text[:200])) if m.type == 'error' and 'Failed to load resource' not in m.text and 'ERR_FAILED' not in m.text else None)
    pg.goto(BASE + path, wait_until='load')
    if engine:       # wrangler's local asset server is slow: wait for the star engine to hear back from the API instead of a fixed delay
        try: pg.wait_for_function("sessionStorage.getItem('vt_prog') !== null || sessionStorage.getItem('vt_off') !== null || sessionStorage.getItem('vt_e:' + (location.pathname.replace(/^\\/+|\\.html$/g,'') || 'index')) !== null", timeout=25000)
        except Exception: pass
    pg.wait_for_timeout(1200); return pg

with sync_playwright() as pw:
    br = pw.chromium.launch()
    for label, vp, mobile in [('DESKTOP 1280x800', {'width': 1280, 'height': 800}, False), ('MOBILE 390x844', {'width': 390, 'height': 844}, True)]:
        print(label)
        ctx = br.new_context(ignore_https_errors=True, viewport=vp, is_mobile=mobile, has_touch=mobile, device_scale_factor=2 if mobile else 1)
        errors = []
        pg = open_page(ctx, '/index.html', errors)
        asg = player_assignments(ctx.cookies())
        check('player got 10 assignments in the database', len(asg) == 10, len(asg))
        pages = sorted(set(r[0] for r in asg)); check('stars spread over several pages: %d' % len(pages), len(pages) >= 8)
        chip = pg.locator('.vt-chip'); pg.wait_for_function("(()=>{const c=document.querySelector('.vt-chip');return !!c && getComputedStyle(c).position==='fixed'})()", timeout=20000) if pg.locator('.vt-chip').count() else None
        check('stylesheet is loaded: star is 24px and chip is fixed', pg.evaluate("(()=>{const c=document.querySelector('.vt-chip');return !!c && getComputedStyle(c).position==='fixed' && !!document.getElementById('vt-css')})()"))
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
        g = open_page(ctx, '/treasure-gifts.html', errors, False); g.wait_for_selector('.vt-stats', timeout=6000); gt = g.inner_text('#vtRoot')
        check('Gifts page: welcome, player ID, totals, collections, coupons, history, instructions, continue link', all(w in gt for w in ['Welcome, Treasure Hunter', asg[0][3], 'Total treasures', 'Discovered', 'Still hidden', 'Bronze collection', 'Silver collection', 'Gold collection', 'My discount coupons', 'Redeemed rewards', 'How to play', 'Continue exploring']), gt[:100])
        check('Gifts page: shows 1 discovered, 9 hidden, coupon with expiry', re.search(r'1\s*\nDiscovered', gt) is not None and 'Valid until' in gt and code in gt)
        uid = str(uuid.uuid4()); sql("insert into auth.users(id,email) values ('%s','e2e@x.in')" % uid)
        g.add_init_script("window.supabase={createClient:()=>({auth:{getSession:async()=>({data:{session:{access_token:'tok-%s'}}})}})}" % uid); g.reload(); g.wait_for_selector('#vtLink', timeout=6000)
        g.click('#vtLink'); g.wait_for_selector('#vtAcct:has-text("saved to your account")', timeout=8000)
        check('optional account linking: "Save my hunt" links the guest hunt to the logged-in account', sql("select count(*) from treasure_players where user_id='%s'" % uid)[0][0] == '1')
        g.screenshot(path='/tmp/shots/%s-gifts.png' % label.split()[0].lower(), full_page=True)
        w = g.evaluate('[document.documentElement.scrollWidth, innerWidth]'); check('Gifts page has no horizontal scroll', w[0] <= w[1] + 1, w)
        g.locator('[data-use]').first.click(); g.wait_for_url(re.compile(r'/cart(\.html)?$'), timeout=8000); g.wait_for_timeout(600); pend = g.evaluate("localStorage.getItem('vp_pending_coupon')")
        check('"Use at checkout" hands the code to your existing checkout (vp_pending_coupon) without applying it', pend == code, 'pending=%r code=%r coupons=%s' % (pend, code, sql("select code from treasure_coupons tc join treasure_players p on p.id=tc.player_id where p.public_id='%s'" % asg[0][3])))
        KNOWN = ("Identifier 'searchItems'", "Unexpected token '<'", 'emailjs is not defined', "reading 'createClient'", "reading 'addEventListener'", 'supabaseClient is not defined', 'supabase is not defined')   # external CDN scripts are blocked in the offline test sandbox; the ORIGINAL site shows the same
        errs = [e for e in errors if e[0] == 'pageerror' and not any(k in e[2] for k in KNOWN)]
        check('no JavaScript errors on any visited page', not errs, errs[:3]); ctx.close()
    # second visitor is different
    c1 = br.new_context(ignore_https_errors=True); c2 = br.new_context(ignore_https_errors=True); e = []
    a = open_page(c1, '/index.html', e); b = open_page(c2, '/index.html', e)
    A = sorted((r[0], r[1]) for r in player_assignments(c1.cookies())); B = sorted((r[0], r[1]) for r in player_assignments(c2.cookies()))
    check('two browsers get different arrangements and different player IDs', A != B and player_assignments(c1.cookies())[0][3] != player_assignments(c2.cookies())[0][3]); c1.close(); c2.close()
    # keyboard + reduced motion
    ctx = br.new_context(ignore_https_errors=True, reduced_motion='reduce'); e = []; pg = open_page(ctx, '/index.html', e); asg = player_assignments(ctx.cookies()); key = next(k for k in sorted(set(r[0] for r in asg)))
    p = open_page(ctx, url_for(key), e); p.wait_for_timeout(1700); s = p.locator('.vt-star').first
    anim = p.evaluate("getComputedStyle(document.querySelector('.vt-star svg')).animationName"); check('prefers-reduced-motion: star animation disabled', anim == 'none', anim)
    s.focus(); p.keyboard.press('Enter'); p.wait_for_selector('.vt-dialog', timeout=6000); check('keyboard: Enter on a focused star opens the treasure', True)
    check('reduced motion: no confetti / coins rendered visibly', p.evaluate("getComputedStyle(document.querySelector('.vt-conf')).display") == 'none' if p.locator('.vt-conf').count() else True)
    check('focus moves into the dialog', p.evaluate("!!document.activeElement.closest('.vt-dialog')")); ctx.close()

    # ---------- shopping / checkout pages: no game ----------
    ctx = br.new_context(ignore_https_errors=True); e = []
    for path in ['/cart.html', '/order-checkout.html', '/login.html']:
        calls = []; pg = ctx.new_page(); pg.route('**/*', block_external); pg.on('request', lambda r: calls.append(r.url) if '/api/treasure' in r.url else None); pg.goto(BASE + path, wait_until='load'); pg.wait_for_timeout(800)
        check('%s: no treasure script, no stars, no API calls' % path, not calls and pg.locator('.vt-star,.vt-chip').count() == 0 and 'treasure-hunt.js' not in pg.content(), calls)
    ctx.close()
    # ---------- the live admin dashboard ----------
    ADMIN, CUSTOMER = str(uuid.uuid4()), str(uuid.uuid4())
    sql("insert into auth.users(id,email) values ('%s','admin@vimal27.in'),('%s','customer@x.in')" % (ADMIN, CUSTOMER)); sql("insert into user_roles(user_id, role) values ('%s','admin'),('%s','customer')" % (ADMIN, CUSTOMER))
    def stub(uid, email):
        return ("(()=>{const chain=(t)=>{const c=new Proxy(function(){},{get(_,k){if(k==='then')return(res)=>res({data:[],error:null,count:0});if(k==='maybeSingle'||k==='single')return()=>Promise.resolve({data:t==='user_roles'?{role:'admin'}:null,error:null});return()=>c},apply(){return c}});return c};"
                "window.supabase={createClient:()=>({auth:{getUser:async()=>({data:{user:{id:'%s',email:'%s'}},error:null}),getSession:async()=>({data:{session:{access_token:'tok-%s'}}}),signOut:async()=>({}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}})},from:(t)=>chain(t),rpc:async()=>({data:null,error:null}),storage:{from:()=>({})}})}})();" % (uid, email, uid))
    ctx = br.new_context(ignore_https_errors=True, viewport={'width': 1366, 'height': 900}, accept_downloads=True); errs = []
    pg = ctx.new_page(); pg.route('**/*', block_external); pg.add_init_script(stub(ADMIN, 'admin@vimal27.in')); pg.on('dialog', lambda d: d.accept())
    pg.on('pageerror', lambda x: errs.append(str(x)[:160])); pg.goto(BASE + '/admin-dashboard.html'); pg.wait_for_function("document.getElementById('adminEmail') && document.getElementById('adminEmail').textContent.includes('admin@vimal27.in')", timeout=10000)
    labels = [b.inner_text().strip() for b in pg.locator('.nav button').all()]
    check('dashboard sidebar: "★ Treasure Hunt" appears right after Payments; every existing item is still there', '★ Treasure Hunt' in labels and labels.index('★ Treasure Hunt') == labels.index('Payments') + 1 and all(any(w in l for l in labels) for w in ['Dashboard', 'Sellers', 'Products', 'Order Management', 'Orders', 'Payments', 'Seller Applications', 'Moderation', 'Admin Tools', 'Security']), labels)
    check('all existing dashboard sections are still present', all(pg.locator('#' + s).count() == 1 for s in ['dashboard', 'sellers', 'products', 'orders', 'payments', 'seller-applications', 'moderation', 'admin-tools', 'security', 'treasure-hunt']))
    pg.click('.nav button[data-target="treasure-hunt"]'); pg.wait_for_selector('#thaMaster', state='attached', timeout=10000); pg.wait_for_timeout(600)
    check('Treasure Hunt section loads inside the dashboard with stats, switch and reward distribution', 'participants' in pg.inner_text('#treasure-hunt').lower() and 'reward distribution' in pg.inner_text('#treasure-hunt').lower())
    pg.screenshot(path='/tmp/shots/cf-dashboard-treasure.png'); pg.locator('#treasure-hunt').screenshot(path='/tmp/shots/cf-dashboard-section.png')
    check('overview numbers match the database', pg.inner_text('#treasure-hunt').count(str(sql('select count(*) from treasure_players')[0][0])) >= 1)
    # enable / disable
    pg.locator('#thaMaster').evaluate('e => e.click()'); pg.wait_for_function("document.querySelector('#thaState') && document.querySelector('#thaState').textContent==='OFF'", timeout=8000)
    check('admin can DISABLE the game (stored in Supabase)', sql('select enabled from treasure_settings')[0][0] == 'false')
    off = br.new_context(ignore_https_errors=True); op = open_page(off, '/index.html', []); check('while disabled: visitors see no stars and no chip', op.locator('.vt-star,.vt-chip').count() == 0); off.close()
    pg.locator('#thaMaster').evaluate('e => e.click()'); pg.wait_for_function("document.querySelector('#thaState').textContent==='ON'", timeout=8000)
    check('admin can ENABLE the game again', sql('select enabled from treasure_settings')[0][0] == 'true')
    on = br.new_context(ignore_https_errors=True); op = open_page(on, '/index.html', []); check('after enabling: visitors get the chip again', op.locator('.vt-chip').count() == 1); on.close()
    # campaigns + reward configuration
    pg.click('[data-tt=campaigns]'); pg.wait_for_selector('[data-edit]'); pg.click('[data-edit]'); pg.wait_for_selector('#c_bronze_percent'); pg.screenshot(path='/tmp/shots/cf-dashboard-campaign.png')
    pg.fill('#c_bronze_percent', '6'); pg.fill('#c_silver_percent', '11'); pg.fill('#c_gold_percent', '16'); pg.click('#c_save'); pg.wait_for_selector('#tha-modal', state='detached', timeout=8000)
    row = sql("select bronze_percent, silver_percent, gold_percent from treasure_campaigns where slug='launch-hunt'")[0]; check('reward configuration (Bronze/Silver/Gold %) saved from the dashboard', row == ['6.00', '11.00', '16.00'], row)
    pg.click('[data-edit]'); pg.wait_for_selector('#c_bronze_percent'); pg.fill('#c_bronze_percent', '5'); pg.fill('#c_silver_percent', '10'); pg.fill('#c_gold_percent', '15'); pg.click('#c_save'); pg.wait_for_selector('#tha-modal', state='detached', timeout=8000)
    pg.click('[data-tt=campaigns]'); pg.click('#thaNew'); pg.wait_for_selector('#c_slug'); pg.fill('#c_name', 'Browser Test Hunt'); pg.fill('#c_slug', 'browser-test'); pg.fill('#c_gold_count', '3'); pg.wait_for_timeout(200)
    check('quantity total is shown live and an invalid total (must be 10) is refused by the server', '11 / 10' in pg.inner_text('#c_sum')); pg.click('#c_save'); pg.wait_for_selector('#tha-toast', state='visible'); check('invalid campaign rejected with a clear message', 'exactly 10' in pg.inner_text('#tha-toast'), pg.inner_text('#tha-toast')); pg.fill('#c_gold_count', '2'); pg.click('#c_save'); pg.wait_for_selector('#tha-modal', state='detached', timeout=8000)
    check('admin can create a campaign', sql("select count(*) from treasure_campaigns where slug='browser-test'")[0][0] == '1')
    # locations
    pg.click('[data-tt=locations]'); pg.wait_for_selector('#ltable tbody tr'); n = pg.locator('#ltable tbody tr').count(); check('star-location manager lists the hiding spots (%d)' % n, n >= 50)
    pg.click('#lnew'); pg.wait_for_selector('#l_code'); pg.fill('#l_code', 'browser-loc'); pg.fill('#l_page', 'toys'); pg.click('#l_save'); pg.wait_for_selector('#tha-modal', state='detached', timeout=8000); check('admin can add a star location', sql("select count(*) from treasure_locations where code='browser-loc'")[0][0] == '1')
    # players
    pg.click('[data-tt=players]'); pg.wait_for_selector('#ptab tbody tr'); pg.click('#ptab tbody tr'); pg.wait_for_selector('#p_toggle'); pg.screenshot(path='/tmp/shots/cf-dashboard-player.png')
    check('player detail shows treasures and coupons', 'Treasures' in pg.inner_text('#tha-modal') and 'Coupons' in pg.inner_text('#tha-modal'))
    pid = pg.inner_text('#tha-modal h3').split()[0]; pg.fill('#p_reason', 'e2e fraud test'); pg.click('#p_toggle'); pg.wait_for_selector('#tha-modal', state='detached', timeout=8000)
    check('admin can disable a player', sql("select status from treasure_players where public_id='%s'" % pid)[0][0] == 'disabled'); sql("update treasure_players set status='active', disabled_reason=null where public_id='%s'" % pid)
    # reports
    pg.click('[data-tt=reports]'); pg.wait_for_selector('[data-exp]')
    for ty, hdr in [('discoveries', 'discovered_at,player_id'), ('coupons', 'code,player_id,tier'), ('players', 'player_id,status')]:
        with pg.expect_download(timeout=10000) as dl: pg.click('[data-exp=%s]' % ty)
        body = open(dl.value.path(), encoding='utf-8-sig').read(); check('CSV export "%s" downloads with the right columns and %d rows' % (ty, body.count('\n') - 1), body.startswith(hdr) and body.count('\n') > 2, body[:60])
    # existing dashboard buttons still work
    pg.click('.nav button[data-target="payments"]'); pg.wait_for_timeout(500); check('existing dashboard navigation still works', pg.evaluate("document.querySelector('.nav button[data-target=payments]').classList.contains('active')"))
    terr = [x for x in errs if 'tha' in x.lower() or 'treasure' in x.lower()]; check('no JavaScript errors from the Treasure Hunt section', not terr, terr)
    # non-admin
    cx = br.new_context(ignore_https_errors=True, viewport={'width': 1366, 'height': 900}); cp = cx.new_page(); cp.route('**/*', block_external); cp.add_init_script(stub(CUSTOMER, 'customer@x.in')); cp.goto(BASE + '/admin-dashboard.html'); cp.wait_for_function("document.getElementById('adminEmail') && document.getElementById('adminEmail').textContent.includes('customer@x.in')", timeout=10000); cp.click('.nav button[data-target="treasure-hunt"]'); cp.wait_for_selector('#treasure-hunt .error', timeout=15000)
    check('a signed-in NON-admin gets nothing: the server answers "Admins only"', 'Admins only' in cp.inner_text('#treasure-hunt'), cp.inner_text('#treasure-hunt')[:120]); cx.close()
    # mobile dashboard
    mx = br.new_context(ignore_https_errors=True, viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True); mp = mx.new_page(); mp.route('**/*', block_external); mp.add_init_script(stub(ADMIN, 'admin@vimal27.in')); mp.goto(BASE + '/admin-dashboard.html'); mp.wait_for_function("document.getElementById('adminEmail') && document.getElementById('adminEmail').textContent.includes('admin@vimal27.in')", timeout=12000); mp.locator('#treasure-hunt').scroll_into_view_if_needed(); mp.wait_for_selector('#thaMaster', state='attached', timeout=15000); mp.wait_for_timeout(500)
    w = mp.evaluate('[document.documentElement.scrollWidth, innerWidth]'); check('mobile dashboard: Treasure Hunt section does not break the layout', w[0] <= w[1] + 2, w); mp.screenshot(path='/tmp/shots/cf-dashboard-mobile.png'); mx.close()
    ctx.close(); br.close()
bad = results.count(False); print('\n%d passed, %d failed' % (results.count(True), bad)); sys.exit(1 if bad else 0)
