/* ★ Treasure Hunt: admin section for admin-dashboard.html.
   Uses the dashboard's own Supabase login (supabaseClient) - the access token is sent to /api/treasure/admin/*,
   where the server checks it and requires a user_roles row with role = 'admin'. No second login, no secrets in this file. */
(function () {
  'use strict';
  var root = document.getElementById('treasure-hunt'); if (!root) return;
  var TABS = [['overview', 'Overview'], ['campaigns', 'Campaigns'], ['locations', 'Star locations'], ['players', 'Players'], ['reports', 'Reports']];
  var TIER = { bronze: '🥉 Bronze', silver: '🥈 Silver', gold: '🥇 Gold' };
  var tab = 'overview', S = {}, started = false;

  var css = document.createElement('style');
  css.textContent = '' +
    '#treasure-hunt .tha-tabs{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:16px}' +
    '#treasure-hunt .tha-tab{border:1px solid var(--border);background:var(--card);padding:8px 14px;border-radius:9px;font-weight:700;font-size:13px;color:var(--meadow-dark)}' +
    '#treasure-hunt .tha-tab[aria-selected=true]{background:var(--meadow);color:#fff;border-color:var(--meadow)}' +
    '#treasure-hunt .tha-card{border:1px solid var(--border);border-radius:12px;padding:16px;margin-bottom:16px;background:var(--card)}' +
    '#treasure-hunt .tha-row{display:flex;gap:16px;align-items:center;flex-wrap:wrap}' +
    '#treasure-hunt .tha-sw{position:relative;width:52px;height:28px;flex:none;display:inline-block}#treasure-hunt .tha-sw input{position:absolute;opacity:0;inset:0;width:100%;height:100%;cursor:pointer;margin:0;z-index:1}' +
    '#treasure-hunt .tha-sw s{position:absolute;inset:0;border-radius:99px;background:#cfd6d2;transition:.2s}#treasure-hunt .tha-sw s:after{content:"";position:absolute;left:3px;top:3px;width:22px;height:22px;border-radius:50%;background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.3);transition:.2s}' +
    '#treasure-hunt .tha-sw input:checked+s{background:var(--meadow)}#treasure-hunt .tha-sw input:checked+s:after{left:27px}#treasure-hunt .tha-sw input:focus-visible+s{outline:2px solid var(--meadow);outline-offset:2px}' +
    '#treasure-hunt .tha-bar{height:10px;background:var(--cloud);border-radius:6px;overflow:hidden;border:1px solid var(--border)}#treasure-hunt .tha-bar i{display:block;height:100%}' +
    '#treasure-hunt .tha-note{background:var(--marigold-light);border:1px solid #f0d9ad;border-radius:10px;padding:11px 14px;font-size:13px;line-height:1.6;margin-bottom:14px;color:#6b4a10}' +
    '#treasure-hunt .tha-btn{border:1px solid var(--border);background:var(--card);padding:8px 13px;border-radius:9px;color:var(--meadow-dark);font-weight:700;font-size:13px}#treasure-hunt .tha-btn:hover{background:var(--meadow);color:#fff;border-color:var(--meadow)}' +
    '#treasure-hunt .tha-btn.primary{background:var(--meadow);color:#fff;border-color:var(--meadow)}#treasure-hunt .tha-btn.danger{color:var(--danger);border-color:#e6c1b8}#treasure-hunt .tha-btn.danger:hover{background:var(--danger);color:#fff}#treasure-hunt .tha-btn:disabled{opacity:.55;cursor:wait}' +
    '#treasure-hunt .tha-f{width:100%;border:1px solid var(--border);border-radius:9px;padding:9px 11px;background:var(--cloud);font-size:13.5px}#treasure-hunt label.tha-l{display:block;font-size:12px;font-weight:700;color:#596860;margin:10px 0 4px}' +
    '#treasure-hunt .tha-g2{display:grid;grid-template-columns:1fr 1fr;gap:12px}#treasure-hunt .tha-g3{display:grid;grid-template-columns:1fr 1fr 1fr;gap:12px}' +
    '.tha-modal{position:fixed;inset:0;z-index:9999;background:rgba(19,36,32,.55);display:flex;align-items:flex-start;justify-content:center;padding:4vh 14px;overflow:auto}' +
    '.tha-dlg{background:#fff;border-radius:14px;width:min(720px,100%);padding:22px;position:relative;box-shadow:0 20px 60px rgba(0,0,0,.35);color:var(--ink)}.tha-dlg h3{font-family:var(--font-display);margin-bottom:12px}.tha-x{position:absolute;right:12px;top:10px;border:0;background:none;font-size:22px;cursor:pointer;color:var(--muted)}' +
    '.tha-mini{border:1px solid var(--border);border-radius:10px;padding:10px 12px;margin:10px 0;background:var(--cloud)}' +
    '#tha-toast{position:fixed;right:18px;bottom:18px;z-index:10000;background:var(--canopy);color:#fff;padding:11px 16px;border-radius:10px;font-size:13.5px;box-shadow:0 10px 30px rgba(0,0,0,.3);display:none}#tha-toast.bad{background:var(--danger)}' +
    '@media(max-width:700px){#treasure-hunt .tha-g2,#treasure-hunt .tha-g3{grid-template-columns:1fr}}';
  document.head.appendChild(css);

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function $(s, r) { return (r || root).querySelector(s); }
  function dt(iso) { if (!iso) return '–'; var d = new Date(iso); return isNaN(d) ? '–' : d.toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }); }
  function inr(n) { return '₹' + Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 }); }
  function toast(msg, bad) { var t = document.getElementById('tha-toast'); if (!t) { t = document.createElement('div'); t.id = 'tha-toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); } t.textContent = msg; t.className = bad ? 'bad' : ''; t.style.display = 'block'; clearTimeout(t._t); t._t = setTimeout(function () { t.style.display = 'none'; }, 3500); }
  function badge(text, kind) { return '<span class="badge ' + kind + '">' + esc(text) + '</span>'; }

  function token() { return supabaseClient.auth.getSession().then(function (r) { var s = r && r.data && r.data.session; if (!s) throw new Error('Please log in again.'); return s.access_token; }); }
  function api(method, path, body, raw) {
    return token().then(function (t) {
      return fetch('/api/treasure/admin/' + path, { method: method, credentials: 'omit', headers: Object.assign({ Authorization: 'Bearer ' + t }, body ? { 'Content-Type': 'application/json' } : {}), body: body ? JSON.stringify(body) : undefined });
    }).then(function (r) {
      if (raw && r.ok) return r.blob();
      return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw new Error(j.error || ('Request failed (' + r.status + ')')); return j; });
    });
  }
  function busy(btn, p) { if (btn) btn.disabled = true; return p.then(function (v) { if (btn) btn.disabled = false; return v; }, function (e) { if (btn) btn.disabled = false; toast(e.message, true); throw e; }); }
  function table(cols, rows, rowAttr) {
    if (!rows.length) return '<div class="empty">Nothing here yet.</div>';
    return '<div class="table-wrap"><table style="min-width:0"><thead><tr>' + cols.map(function (c) { return '<th>' + c.h + '</th>'; }).join('') + '</tr></thead><tbody>' +
      rows.map(function (r, i) { return '<tr' + (rowAttr ? ' data-row="' + i + '" style="cursor:pointer"' : '') + '>' + cols.map(function (c) { return '<td>' + c.f(r) + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table></div>';
  }
  function modal(inner) {
    closeModal(); var m = document.createElement('div'); m.className = 'tha-modal'; m.id = 'tha-modal';
    m.innerHTML = '<div class="tha-dlg" role="dialog" aria-modal="true"><button class="tha-x" aria-label="Close" type="button">×</button>' + inner + '</div>';
    document.body.appendChild(m); m.querySelector('.tha-x').onclick = closeModal; m.addEventListener('mousedown', function (e) { if (e.target === m) closeModal(); });
    m.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeModal(); }); return m;
  }
  function closeModal() { var m = document.getElementById('tha-modal'); if (m) m.remove(); }
  function localVal(iso) { if (!iso) return ''; var d = new Date(iso); if (isNaN(d)) return ''; var p = function (n) { return String(n).padStart(2, '0'); }; return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T' + p(d.getHours()) + ':' + p(d.getMinutes()); }
  function isoVal(v) { return v ? new Date(v).toISOString() : ''; }

  function shell(inner) {
    root.innerHTML = '<div class="section-head"><h2>★ Treasure Hunt Management</h2><span class="count-pill" id="thaState">…</span></div>' +
      '<div class="tha-tabs" role="tablist">' + TABS.map(function (t) { return '<button type="button" class="tha-tab" role="tab" aria-selected="' + (t[0] === tab) + '" data-tt="' + t[0] + '">' + t[1] + '</button>'; }).join('') + '</div><div id="thaBody">' + inner + '</div>';
    var st = $('#thaState'); if (st) st.textContent = S.enabled ? 'ON' : (S.enabled === false ? 'OFF' : '…');
    root.querySelectorAll('[data-tt]').forEach(function (b) { b.onclick = function () { tab = b.dataset.tt; draw(); }; });
  }
  function load() {
    return api('GET', 'overview').then(function (o) { S = o; draw(); }).catch(function (e) {
      root.innerHTML = '<div class="section-head"><h2>★ Treasure Hunt Management</h2></div><div class="error">Could not load the Treasure Hunt: ' + esc(e.message) + '<br><small>If this says "Admins only", sign in with an account that has the admin role. If it says "not available", check the Cloudflare environment variables.</small></div><p style="text-align:center"><button class="tha-btn" id="thaRetry" type="button">Try again</button></p>';
      var b = $('#thaRetry'); if (b) b.onclick = load;
    });
  }
  function draw() { ({ overview: vOverview, campaigns: vCampaigns, locations: vLocations, players: vPlayers, reports: vReports })[tab](); }

  function stat(l, v, s, cls) { return '<div class="stat ' + (cls || '') + '"><h4>' + l + '</h4><div class="num">' + v + '</div><small>' + s + '</small></div>'; }
  function vOverview() {
    var st = S.stats || {}, bt = st.by_tier || {}, total = (bt.bronze || 0) + (bt.silver || 0) + (bt.gold || 0);
    var active = (S.campaigns || []).filter(function (c) { return c.id === S.active_campaign_id; })[0], ready = S.active_locations >= 10;
    shell('<div class="tha-card"><div class="tha-row"><label class="tha-sw" title="Turn the whole treasure hunt on or off"><input type="checkbox" id="thaMaster" aria-label="Enable Treasure Hunt"' + (S.enabled ? ' checked' : '') + '><s></s></label>' +
      '<div style="flex:1;min-width:220px"><b style="font-size:16px">Treasure Hunt is ' + (S.enabled ? '<span style="color:var(--success)">ON</span>' : '<span style="color:var(--danger)">OFF</span>') + '</b><div style="color:var(--muted);font-size:13px;margin-top:3px">' + (S.enabled ? 'Visitors can find hidden stars right now.' : 'No stars are shown to visitors. Nothing is deleted when you switch it off.') + '</div></div>' +
      '<div>' + (active ? 'Active campaign: <b>' + esc(active.name) + '</b>' : badge('No active campaign', 'warning')) + '</div></div>' +
      (!ready ? '<div class="tha-note" style="margin-top:12px">You need at least <b>10 active star locations</b> (you have ' + S.active_locations + '). Add more in “Star locations”.</div>' : '') +
      (!active ? '<div class="tha-note" style="margin-top:12px">Activate a campaign in “Campaigns” so players can receive their 10 stars.</div>' : '') + '</div>' +
      '<div class="stats">' + stat('Participants', st.players_total || 0, (st.players_today || 0) + ' new today', 'c-products') + stat('Stars discovered', st.discoveries || 0, (st.completed_hunts || 0) + ' completed all 10', 'c-sellers') +
      stat('Coupons issued', st.coupons_issued || 0, (st.coupons_redeemed || 0) + ' redeemed at checkout', 'c-payments') + stat('Discount given', inr(st.discount_given), 'from redeemed coupons', 'c-revenue') + '</div>' +
      '<div class="tha-g2"><div class="tha-card"><b>Reward distribution</b>' + ['bronze', 'silver', 'gold'].map(function (k) { var n = bt[k] || 0, p = total ? Math.round(n / total * 100) : 0; return '<div style="margin:12px 0"><div style="display:flex;justify-content:space-between;font-size:13.5px"><b>' + TIER[k] + '</b><span>' + n + ' (' + p + '%)</span></div><div class="tha-bar"><i style="width:' + p + '%;background:' + ({ bronze: '#b87333', silver: '#9aa5b1', gold: '#d4af37' })[k] + '"></i></div></div>'; }).join('') + '</div>' +
      '<div class="tha-card"><b>Coverage &amp; safety</b><p style="margin:10px 0;font-size:13.5px">Active star locations: <b>' + S.active_locations + '</b> across <b>' + S.pages_covered + '</b> pages.</p><p style="color:var(--muted);font-size:13px;line-height:1.6">Disabled / flagged players: ' + (st.players_disabled || 0) + ' / ' + (st.players_flagged || 0) + '. Each player gets 10 spots at random; the full list is never sent to a browser.</p></div></div>');
    $('#thaMaster').onchange = function () {
      var el = this, on = el.checked;
      if (on && !confirm('Turn the Treasure Hunt ON for all visitors?')) { el.checked = false; return; }
      busy(el, api('POST', 'settings', { enabled: on })).then(function () { toast(on ? 'Treasure Hunt is ON' : 'Treasure Hunt is OFF'); load(); }).catch(function () { el.checked = !on; });
    };
  }

  function vCampaigns() {
    var rows = S.campaigns || [];
    shell('<div class="toolbar"><button class="tha-btn primary" id="thaNew" type="button">+ New campaign</button></div>' + table([
      { h: 'Campaign', f: function (c) { return '<b>' + esc(c.name) + '</b><div class="mono">' + esc(c.slug) + '</div>'; } },
      { h: 'Status', f: function (c) { return badge(c.status, c.status === 'active' ? 'success' : c.status === 'ended' ? 'danger' : 'warning'); } },
      { h: 'Rewards', f: function (c) { return '🥉 ' + c.bronze_count + '×' + c.bronze_percent + '% · 🥈 ' + c.silver_count + '×' + c.silver_percent + '% · 🥇 ' + c.gold_count + '×' + c.gold_percent + '%'; } },
      { h: 'Runs', f: function (c) { return dt(c.starts_at) + ' → ' + (c.ends_at ? dt(c.ends_at) : 'open'); } },
      { h: '', f: function (c) { return '<button class="tha-btn" data-edit="' + c.id + '" type="button">Edit</button> ' + (c.status !== 'active' ? '<button class="tha-btn primary" data-set="active:' + c.id + '" type="button">Activate</button>' : '<button class="tha-btn" data-set="paused:' + c.id + '" type="button">Pause</button>') + (c.status !== 'ended' ? ' <button class="tha-btn danger" data-set="ended:' + c.id + '" type="button">End</button>' : ''); } }
    ], rows));
    $('#thaNew').onclick = function () { campaignForm(null); };
    $('#thaBody').onclick = function (e) {
      var ed = e.target.closest('[data-edit]'), st = e.target.closest('[data-set]');
      if (ed) campaignForm(rows.filter(function (c) { return c.id === ed.dataset.edit; })[0]);
      if (st) { var p = st.dataset.set.split(':'); if (p[0] === 'ended' && !confirm('End this campaign? Players can no longer find stars in it. Existing coupons stay valid until they expire.')) return; if (p[0] === 'active' && !confirm('Activate this campaign? Any other active campaign will be paused.')) return;
        busy(st, api('POST', 'campaign-status', { id: p[1], status: p[0] })).then(function () { toast('Campaign updated'); load(); }); }
    };
  }
  function nv(id) { var v = $('#' + id, document.getElementById('tha-modal')).value; return v === '' ? '' : Number(v); }
  function campaignForm(c) {
    var n = !c; c = c || { name: '', bronze_count: 5, silver_count: 3, gold_count: 2, bronze_percent: 5, silver_percent: 10, gold_percent: 15, bronze_max_discount: 300, silver_max_discount: 600, gold_max_discount: 1000, bronze_min_order: 499, silver_min_order: 799, gold_min_order: 1199, coupon_valid_days: 30, exclude_live: true, daily_claim_limit: 10 };
    var tier = function (t) { return '<div class="tha-mini"><b>' + TIER[t] + '</b><div class="tha-g3"><div><label class="tha-l" for="c_' + t + '_count">Stars per player</label><input class="tha-f" id="c_' + t + '_count" type="number" min="0" max="10" value="' + c[t + '_count'] + '"></div>' +
      '<div><label class="tha-l" for="c_' + t + '_percent">Discount %</label><input class="tha-f" id="c_' + t + '_percent" type="number" min="1" max="90" step="0.5" value="' + c[t + '_percent'] + '"></div>' +
      '<div><label class="tha-l" for="c_' + t + '_max_discount">Max discount (₹)</label><input class="tha-f" id="c_' + t + '_max_discount" type="number" min="1" value="' + c[t + '_max_discount'] + '"></div></div>' +
      '<label class="tha-l" for="c_' + t + '_min_order">Minimum order (₹)</label><input class="tha-f" id="c_' + t + '_min_order" type="number" min="0" value="' + c[t + '_min_order'] + '"></div>'; };
    var m = modal('<h3>' + (n ? 'New campaign' : 'Edit campaign') + '</h3>' +
      '<div class="tha-g2"><div><label class="tha-l" for="c_name">Name</label><input class="tha-f" id="c_name" maxlength="80" value="' + esc(c.name) + '"></div>' + (n ? '<div><label class="tha-l" for="c_slug">Slug (short id)</label><input class="tha-f" id="c_slug" maxlength="40" placeholder="diwali-hunt"></div>' : '<div><label class="tha-l">Slug</label><div class="mono" style="padding:9px 0">' + esc(c.slug) + '</div></div>') + '</div>' +
      '<div class="tha-g2"><div><label class="tha-l" for="c_start">Starts (optional)</label><input class="tha-f" id="c_start" type="datetime-local" value="' + localVal(c.starts_at) + '"></div><div><label class="tha-l" for="c_end">Ends (optional)</label><input class="tha-f" id="c_end" type="datetime-local" value="' + localVal(c.ends_at) + '"></div></div>' +
      '<p class="mono" id="c_sum" style="margin:10px 0 0"></p>' + tier('bronze') + tier('silver') + tier('gold') +
      '<div class="tha-g3"><div><label class="tha-l" for="c_coupon_valid_days">Coupon valid (days)</label><input class="tha-f" id="c_coupon_valid_days" type="number" min="1" max="365" value="' + c.coupon_valid_days + '"></div>' +
      '<div><label class="tha-l" for="c_fixed">Hard expiry (optional)</label><input class="tha-f" id="c_fixed" type="datetime-local" value="' + localVal(c.coupon_fixed_expiry) + '"></div>' +
      '<div><label class="tha-l" for="c_daily_claim_limit">Daily limit / player</label><input class="tha-f" id="c_daily_claim_limit" type="number" min="1" max="100" value="' + c.daily_claim_limit + '"></div></div>' +
      '<div class="tha-g2"><div><label class="tha-l" for="c_max_coupons_total">Campaign coupon cap (optional)</label><input class="tha-f" id="c_max_coupons_total" type="number" min="1" value="' + (c.max_coupons_total || '') + '" placeholder="no cap"></div><div><label class="tha-l" for="c_max_players">Max players (optional)</label><input class="tha-f" id="c_max_players" type="number" min="1" value="' + (c.max_players || '') + '" placeholder="unlimited"></div></div>' +
      '<label class="tha-l" for="c_cats">Coupon works on categories (comma separated, blank = all)</label><input class="tha-f" id="c_cats" value="' + esc((c.coupon_categories || []).join(', ')) + '" placeholder="Toys, Accessories, Pet Foods"><div class="mono" style="margin-top:4px">Dogs, Cats, Birds, Small Pets, Fish, Aquariums, Plants, Pet Foods, Accessories, Toys</div>' +
      '<label class="tha-l"><input type="checkbox" id="c_live"' + (c.exclude_live ? ' checked' : '') + '> Never discount live pets and fish</label>' +
      (n ? '' : '<div class="tha-note">Star quantities lock once players have started the campaign. Discounts, limits and expiry can change anytime and apply to stars found afterwards.</div>') +
      '<p style="margin-top:14px"><button class="tha-btn primary" id="c_save" type="button">' + (n ? 'Create campaign' : 'Save changes') + '</button></p>');
    var sum = function () { var s = (Number($('#c_bronze_count', m).value) || 0) + (Number($('#c_silver_count', m).value) || 0) + (Number($('#c_gold_count', m).value) || 0); $('#c_sum', m).innerHTML = 'Stars per player: <b style="color:' + (s === 10 ? 'var(--success)' : 'var(--danger)') + '">' + s + ' / 10</b>' + (s === 10 ? '' : ' (must be exactly 10)'); };
    ['bronze', 'silver', 'gold'].forEach(function (t) { $('#c_' + t + '_count', m).oninput = sum; }); sum();
    $('#c_save', m).onclick = function () {
      var b = { name: $('#c_name', m).value, starts_at: isoVal($('#c_start', m).value), ends_at: isoVal($('#c_end', m).value), coupon_fixed_expiry: isoVal($('#c_fixed', m).value), coupon_valid_days: nv('c_coupon_valid_days'), daily_claim_limit: nv('c_daily_claim_limit'),
        max_coupons_total: nv('c_max_coupons_total'), max_players: nv('c_max_players'), coupon_categories: $('#c_cats', m).value, exclude_live: $('#c_live', m).checked };
      ['bronze', 'silver', 'gold'].forEach(function (t) { ['count', 'percent', 'max_discount', 'min_order'].forEach(function (f) { b[t + '_' + f] = nv('c_' + t + '_' + f); }); });
      if (n) b.slug = $('#c_slug', m).value;
      busy(this, n ? api('POST', 'campaigns', b) : api('PUT', 'campaigns/' + c.id, b)).then(function () { closeModal(); toast('Saved'); load(); });
    };
  }

  function vLocations() {
    shell('<div class="tha-note">A <b>location</b> is one possible hiding spot. Each player is given 10 of them at random. <b>Type</b>: <code>h</code> after a heading · <code>p</code> end of a paragraph · <code>card</code> product/category card title · <code>foot</code> footer text. <b>Number</b> picks which one on the page (it wraps around). Product pages use the key <code>product/&lt;slug&gt;</code>.</div>' +
      '<div class="toolbar"><button class="tha-btn primary" id="lnew" type="button">+ Add location</button><div class="search-wrap" style="max-width:280px"><input id="lq" class="search" style="padding-left:12px" placeholder="Filter by page…"></div></div><div id="ltable"><div class="empty">Loading…</div></div>');
    api('GET', 'locations').then(function (r) {
      var rows = r.locations;
      function paint() { var q = ($('#lq').value || '').toLowerCase(); $('#ltable').innerHTML = table([
        { h: 'Page', f: function (l) { return '<b>' + esc(l.page_key) + '</b>'; } }, { h: 'Code', f: function (l) { return '<span class="mono">' + esc(l.code) + '</span>'; } },
        { h: 'Placement', f: function (l) { return '<code>' + esc(l.placement.k) + ' #' + esc(l.placement.i) + (l.placement.at ? ' ' + esc(l.placement.at) : '') + '</code>'; } },
        { h: 'Given / found', f: function (l) { return l.assigned + ' / ' + l.found; } },
        { h: 'Active', f: function (l) { return '<label class="tha-sw" style="transform:scale(.8);transform-origin:left"><input type="checkbox" data-lact="' + l.id + '"' + (l.is_active ? ' checked' : '') + ' aria-label="Active"><s></s></label>'; } },
        { h: '', f: function (l) { return '<button class="tha-btn" data-ledit="' + l.id + '" type="button">Edit</button>'; } }
      ], rows.filter(function (l) { return !q || l.page_key.indexOf(q) >= 0 || l.code.indexOf(q) >= 0; })); }
      paint(); $('#lq').oninput = paint; $('#lnew').onclick = function () { locForm(null); };
      $('#ltable').onchange = function (e) { var id = e.target.dataset && e.target.dataset.lact; if (!id) return; var on = e.target.checked; api('PUT', 'locations/' + id, { is_active: on }).then(function () { toast(on ? 'Location active' : 'Location paused (players who already have it keep it)'); }).catch(function (x) { toast(x.message, true); e.target.checked = !on; }); };
      $('#ltable').onclick = function (e) { var b = e.target.closest('[data-ledit]'); if (b) locForm(rows.filter(function (l) { return l.id === b.dataset.ledit; })[0]); };
    }).catch(function (e) { $('#ltable').innerHTML = '<div class="error">' + esc(e.message) + '</div>'; });
  }
  function locForm(l) {
    var n = !l; l = l || { code: '', page_key: '', placement: { k: 'p', i: 0 }, label: '' };
    var m = modal('<h3>' + (n ? 'Add location' : 'Edit location') + '</h3><div class="tha-g2"><div><label class="tha-l" for="l_code">Code</label>' + (n ? '<input class="tha-f" id="l_code" placeholder="toys-4" maxlength="49">' : '<div class="mono" style="padding:9px 0">' + esc(l.code) + '</div>') + '</div>' +
      '<div><label class="tha-l" for="l_page">Page key</label><input class="tha-f" id="l_page" placeholder="toys  or  product/koi-fish" value="' + esc(l.page_key) + '" maxlength="101"></div></div>' +
      '<div class="tha-g3"><div><label class="tha-l" for="l_k">Type</label><select class="tha-f" id="l_k">' + ['h', 'p', 'card', 'foot'].map(function (k) { return '<option' + (l.placement.k === k ? ' selected' : '') + '>' + k + '</option>'; }).join('') + '</select></div>' +
      '<div><label class="tha-l" for="l_i">Number</label><input class="tha-f" id="l_i" type="number" min="0" max="999" value="' + esc(l.placement.i) + '"></div>' +
      '<div><label class="tha-l" for="l_at">Position</label><select class="tha-f" id="l_at">' + ['end', 'start'].map(function (k) { return '<option' + ((l.placement.at || 'end') === k ? ' selected' : '') + '>' + k + '</option>'; }).join('') + '</select></div></div>' +
      '<label class="tha-l" for="l_label">Note (only you see this)</label><input class="tha-f" id="l_label" maxlength="80" value="' + esc(l.label || '') + '"><p style="margin-top:14px"><button class="tha-btn primary" id="l_save" type="button">Save</button></p>');
    $('#l_save', m).onclick = function () {
      var b = { page_key: $('#l_page', m).value, placement: { k: $('#l_k', m).value, i: Number($('#l_i', m).value), at: $('#l_at', m).value }, label: $('#l_label', m).value };
      if (n) b.code = $('#l_code', m).value;
      busy(this, n ? api('POST', 'locations', b) : api('PUT', 'locations/' + l.id, b)).then(function () { closeModal(); toast('Saved'); load(); });
    };
  }

  function vPlayers() {
    shell('<div class="toolbar"><div class="search-wrap" style="max-width:320px"><input id="pq" class="search" style="padding-left:12px" placeholder="Search player ID (e.g. VT-AB12)…"></div><button class="tha-btn primary" id="pgo" type="button">Search</button></div><div id="ptab"><div class="empty">Loading…</div></div>');
    function go() { api('GET', 'players?limit=100&q=' + encodeURIComponent($('#pq').value)).then(function (r) {
      $('#ptab').innerHTML = table([{ h: 'Player', f: function (p) { return '<b>' + esc(p.public_id) + '</b>'; } }, { h: 'Status', f: function (p) { return badge(p.status, p.status === 'active' ? 'success' : 'danger'); } },
        { h: 'Found', f: function (p) { return p.found + ' / 10'; } }, { h: 'Coupons', f: function (p) { return p.coupons + ' (' + p.redeemed + ' used)'; } }, { h: 'Strikes', f: function (p) { return p.strikes >= 10 ? '<b style="color:var(--danger)">' + p.strikes + '</b>' : p.strikes; } },
        { h: 'Account', f: function (p) { return p.linked ? 'linked' : 'guest'; } }, { h: 'Joined', f: function (p) { return dt(p.created_at); } }], r.players, true);
      $('#ptab').onclick = function (e) { var tr = e.target.closest('tr[data-row]'); if (tr) playerDetail(r.players[Number(tr.dataset.row)]); };
    }).catch(function (e) { $('#ptab').innerHTML = '<div class="error">' + esc(e.message) + '</div>'; }); }
    $('#pgo').onclick = go; $('#pq').onkeydown = function (e) { if (e.key === 'Enter') go(); }; go();
  }
  function playerDetail(p) {
    api('GET', 'player/' + p.id).then(function (d) {
      var pl = d.player, dis = pl.status === 'disabled';
      var m = modal('<h3>' + esc(pl.public_id) + ' ' + badge(pl.status, dis ? 'danger' : 'success') + '</h3><p class="mono">Joined ' + dt(pl.created_at) + ' · last seen ' + dt(pl.last_seen_at) + ' · ' + pl.devices + ' device(s) · ' + (pl.linked ? 'linked to an account' : 'guest') + ' · strikes ' + pl.strikes + (dis && pl.disabled_reason ? '<br>Reason: ' + esc(pl.disabled_reason) : '') + '</p>' +
        '<h4 style="margin:14px 0 6px">Treasures</h4>' + table([{ h: 'Level', f: function (a) { return TIER[a.tier]; } }, { h: 'Page', f: function (a) { return esc(a.page); } }, { h: 'Status', f: function (a) { return badge(a.status === 'claimed' ? 'found' : 'hidden', a.status === 'claimed' ? 'success' : 'warning'); } }, { h: 'Found at', f: function (a) { return dt(a.claimed_at); } }], d.assignments) +
        '<h4 style="margin:14px 0 6px">Coupons</h4>' + table([{ h: 'Code', f: function (c) { return '<b class="mono">' + esc(c.code) + '</b>'; } }, { h: 'Level', f: function (c) { return TIER[c.tier]; } }, { h: '%', f: function (c) { return esc(c.percent); } }, { h: 'Expires', f: function (c) { return dt(c.expires_at); } }, { h: 'State', f: function (c) { return badge(c.redeemed ? 'redeemed' : c.status === 'void' ? 'void' : 'issued', c.redeemed ? 'info' : c.status === 'void' ? 'danger' : 'success'); } }], d.coupons) +
        '<div style="margin-top:16px">' + (dis ? '' : '<label class="tha-l" for="p_reason">Reason (kept in the log)</label><input class="tha-f" id="p_reason" maxlength="300" placeholder="e.g. automated claiming">') +
        '<p style="margin-top:10px"><button class="tha-btn ' + (dis ? 'primary' : 'danger') + '" id="p_toggle" type="button">' + (dis ? 'Re-enable player' : 'Disable player (stops claims, switches off unused coupons)') + '</button></p></div>');
      $('#p_toggle', m).onclick = function () {
        if (!confirm(dis ? 'Re-enable this player? (Coupons that were switched off stay off.)' : 'Disable this player and switch off their unused coupons?')) return;
        busy(this, api('POST', 'player-status', { id: pl.id, status: dis ? 'active' : 'disabled', reason: dis ? '' : (($('#p_reason', m) || {}).value || 'disabled by admin') })).then(function (r) { closeModal(); toast(dis ? 'Player re-enabled' : 'Player disabled · ' + (r.coupons_voided || 0) + ' coupon(s) switched off'); vPlayers(); });
      };
    }).catch(function (e) { toast(e.message, true); });
  }

  function vReports() {
    shell('<div class="tha-card"><b>Export reports (Excel)</b><p style="color:var(--muted);font-size:13px;margin:8px 0 14px">Player IDs are the anonymous VT- codes; no personal details are included.</p><div class="toolbar">' +
      [['discoveries', 'All discoveries'], ['coupons', 'Coupons & redemptions'], ['players', 'Players']].map(function (r) { return '<button class="tha-btn" data-exp="' + r[0] + '" type="button">⬇ ' + r[1] + '</button>'; }).join('') + '</div></div>');
    $('#thaBody').onclick = function (e) {
      var b = e.target.closest('[data-exp]'); if (!b) return;
      busy(b, api('GET', 'export?type=' + encodeURIComponent(b.dataset.exp), null, true)).then(async function (blob) {
        VPX.download('treasure-' + b.dataset.exp, parseCsv((await blob.text()).replace(/^\ufeff/, '')));
      });
    };
  }

  function parseCsv(t) {
    var rows = [], row = [], cell = '', q = false;
    for (var i = 0; i < t.length; i++) {
      var c = t[i];
      if (q) { if (c === '"') { if (t[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
      else if (c === '"') q = true; else if (c === ',') { row.push(cell); cell = ''; }
      else if (c === '\n') { row.push(cell.replace(/\r$/, '')); rows.push(row); row = []; cell = ''; } else cell += c;
    }
    if (cell || row.length) { row.push(cell); rows.push(row); }
    return rows;
  }
  // load once the dashboard has confirmed the admin session (its own checkAdmin redirects everyone else away)
  function start() { if (started) return; started = true; load(); }
  var nav = document.querySelector('.nav button[data-target="treasure-hunt"]');
  if (nav) nav.addEventListener('click', function () { if (started) load(); else start(); });
  if ('IntersectionObserver' in window) { var io = new IntersectionObserver(function (en) { if (en[0].isIntersecting) { io.disconnect(); start(); } }, { rootMargin: '200px' }); io.observe(root); } else { start(); }
})();
