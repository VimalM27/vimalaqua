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
    ADMIN = str(uuid.uuid4()); sql("insert into auth.users(id,email) values ('%s','admin@vimal27.in')" % ADMIN); sql("insert into user_roles(user_id, role) values ('%s','admin')" % ADMIN)
    def stub(uid, email):
        return ("(()=>{const chain=(t)=>{const c=new Proxy(function(){},{get(_,k){if(k==='then')return(res)=>res({data:[],error:null,count:0});if(k==='maybeSingle'||k==='single')return()=>Promise.resolve({data:t==='user_roles'?{role:'admin'}:null,error:null});return()=>c},apply(){return c}});return c};"
                "window.supabase={createClient:()=>({auth:{getUser:async()=>({data:{user:{id:'%s',email:'%s'}},error:null}),getSession:async()=>({data:{session:{access_token:'tok-%s'}}}),signOut:async()=>({}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}})},from:(t)=>chain(t),rpc:async()=>({data:null,error:null}),storage:{from:()=>({})}})}})();" % (uid, email, uid))
    mx = br.new_context(ignore_https_errors=True, viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True); mp = mx.new_page(); mp.route('**/*', block_external); mp.add_init_script(stub(ADMIN, 'admin@vimal27.in'))
    mp.goto(BASE + '/admin-dashboard.html'); mp.wait_for_function("document.getElementById('adminEmail') && document.getElementById('adminEmail').textContent.includes('admin@vimal27.in')", timeout=12000); mp.locator('#treasure-hunt').scroll_into_view_if_needed(); mp.wait_for_selector('#thaMaster', state='attached', timeout=15000); mp.wait_for_timeout(500)
    w = mp.evaluate('[document.documentElement.scrollWidth, innerWidth]'); check('mobile dashboard: Treasure Hunt section loads and does not break the layout', w[0] <= w[1] + 2, w); mp.screenshot(path='/tmp/shots/cf-dashboard-mobile.png'); br.close()
bad = results.count(False); print('\n%d passed, %d failed' % (results.count(True), bad)); sys.exit(1 if bad else 0)
