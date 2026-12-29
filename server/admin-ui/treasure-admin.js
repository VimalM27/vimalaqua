/* Treasure Hunt Management: a self-contained section for the owner console.
   Served ONLY after the owner has logged in (private asset). Uses the console's own helpers via window.VimalAdmin. */
(function () {
  'use strict';
  var A = window.VimalAdmin; if (!A) return;
  var esc = A.esc, api = A.api, toast = A.toast, pill = A.pill, table = A.table, modal = A.modal, closeModal = A.closeModal, busy = A.busy, dt = A.dt, inr = A.inr;
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var TABS = [['overview', 'Overview'], ['campaigns', 'Campaigns'], ['locations', 'Star locations'], ['players', 'Players'], ['reports', 'Reports']];
  var tab = 'overview', S = {}; // S = cached overview
  var TIER = { bronze: '🥉 Bronze', silver: '🥈 Silver', gold: '🥇 Gold' };

  A.NAV.splice(A.NAV.length - 1, 0, ['/admin/treasure-hunt', 'Treasure Hunt', '★']);
  A.ROUTES['/admin/treasure-hunt'] = ['Treasure Hunt Management', page];

  function localVal(iso) { if (!iso) return ''; var d = new Date(iso); if (isNaN(d)) return ''; var p = function (n) { return String(n).padStart(2, '0'); }; return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T' + p(d.getHours()) + ':' + p(d.getMinutes()); }
  function isoVal(v) { return v ? new Date(v).toISOString() : ''; }
  function shell(inner) {
    A.view.innerHTML = '<div class="tools" role="tablist">' + TABS.map(function (t) { return '<button class="btn sm ' + (t[0] === tab ? '' : 'ghost') + '" role="tab" aria-selected="' + (t[0] === tab) + '" data-tt="' + t[0] + '">' + t[1] + '</button>'; }).join('') + '</div><div id="tbody">' + inner + '</div>';
  }
  function page() {
    return api('GET', 'treasure/overview').then(function (o) { S = o; draw(); });
  }
  function draw() { ({ overview: vOverview, campaigns: vCampaigns, locations: vLocations, players: vPlayers, reports: vReports })[tab](); }
  A.view.addEventListener('click', function (e) {
    var t = e.target.closest('[data-tt]'); if (t && $('#tbody')) { tab = t.dataset.tt; draw(); }
  });

  /* ---------------- overview ---------------- */
  function stat(l, v, s, cls) { return '<div class="card stat ' + (cls || '') + '"><div class="l">' + l + '</div><div class="v">' + v + '</div><div class="s">' + (s || '') + '</div></div>'; }
  function vOverview() {
    var st = S.stats || {}, bt = st.by_tier || {}, total = (bt.bronze || 0) + (bt.silver || 0) + (bt.gold || 0);
    var active = (S.campaigns || []).filter(function (c) { return c.id === S.active_campaign_id; })[0];
    var ready = S.active_locations >= 10;
    shell(
      '<div class="card" style="margin-bottom:16px"><div style="display:flex;gap:16px;align-items:center;flex-wrap:wrap"><label class="sw" title="Turn the whole treasure hunt on or off"><input type="checkbox" id="tmaster" aria-label="Enable treasure hunt"' + (S.enabled ? ' checked' : '') + '><s></s></label>' +
      '<div style="flex:1;min-width:240px"><h3 style="margin:0">Treasure Hunt is ' + (S.enabled ? '<span style="color:var(--ok)">ON</span>' : '<span style="color:var(--bad)">OFF</span>') + '</h3>' +
      '<div class="mut">' + (S.enabled ? 'Visitors can find hidden stars right now.' : 'No stars are shown to visitors. Nothing is deleted when you switch it off.') + '</div></div>' +
      '<div>' + (active ? 'Active campaign: <b>' + esc(active.name) + '</b>' : '<span class="pill warn">No active campaign</span>') + '</div></div>' +
      (!ready ? '<div class="note" style="margin-top:12px">You need at least <b>10 active star locations</b> (you have ' + S.active_locations + '). Add more in “Star locations”.</div>' : '') +
      (!active ? '<div class="note" style="margin-top:12px">Activate a campaign in “Campaigns” so players can receive their 10 stars.</div>' : '') + '</div>' +
      '<div class="grid cards">' + stat('Participants', st.players_total || 0, (st.players_today || 0) + ' new today', 'gold') + stat('Stars discovered', st.discoveries || 0, (st.completed_hunts || 0) + ' completed all 10') +
      stat('Coupons issued', st.coupons_issued || 0, (st.coupons_redeemed || 0) + ' redeemed at checkout') + stat('Discount given', inr(st.discount_given || 0), 'from redeemed coupons') +
      stat('Disabled / flagged', (st.players_disabled || 0) + ' / ' + (st.players_flagged || 0), 'players') + '</div>' +
      '<div class="grid eq" style="margin-top:16px"><div class="card"><h3>Reward distribution</h3>' + ['bronze', 'silver', 'gold'].map(function (k) { var n = bt[k] || 0, p = total ? Math.round(n / total * 100) : 0; return '<div style="margin:10px 0"><div style="display:flex;justify-content:space-between"><b>' + TIER[k] + '</b><span>' + n + ' (' + p + '%)</span></div><div style="height:10px;background:#eef2f8;border-radius:6px;overflow:hidden"><i style="display:block;height:100%;width:' + p + '%;background:' + ({ bronze: '#b87333', silver: '#9aa5b1', gold: '#D4AF37' })[k] + '"></i></div></div>'; }).join('') + '</div>' +
      '<div class="card"><h3>Coverage</h3><p>Active star locations: <b>' + S.active_locations + '</b> across <b>' + S.pages_covered + '</b> pages.</p><p class="mut">Each player gets 10 of these at random, spread over as many different pages as possible. Players never see the full list.</p></div></div>');
    $('#tmaster').onchange = function () {
      var on = this.checked, el = this;
      if (on && !confirm('Turn the Treasure Hunt ON for all visitors?')) { el.checked = false; return; }
      busy(el, api('POST', 'treasure/settings', { enabled: on })).then(function () { toast(on ? 'Treasure Hunt is ON' : 'Treasure Hunt is OFF', 'ok'); page(); }).catch(function () { el.checked = !on; });
    };
  }

  /* ---------------- campaigns ---------------- */
  function vCampaigns() {
    var rows = S.campaigns || [];
    shell('<div class="tools"><button class="btn gold" id="cnew">+ New campaign</button></div><div class="card">' + table([
      { h: 'Campaign', f: function (c) { return '<b>' + esc(c.name) + '</b><div class="mut">' + esc(c.slug) + '</div>'; } },
      { h: 'Status', f: function (c) { return pill(c.status === 'active' ? 'active' : c.status); } },
      { h: 'Rewards', f: function (c) { return '🥉 ' + c.bronze_count + '×' + c.bronze_percent + '% · 🥈 ' + c.silver_count + '×' + c.silver_percent + '% · 🥇 ' + c.gold_count + '×' + c.gold_percent + '%'; } },
      { h: 'Runs', f: function (c) { return dt(c.starts_at) + ' → ' + (c.ends_at ? dt(c.ends_at) : 'open'); } },
      { h: '', f: function (c) { return '<button class="btn sm ghost" data-edit="' + c.id + '">Edit</button> ' + (c.status !== 'active' ? '<button class="btn sm" data-set="active:' + c.id + '">Activate</button>' : '<button class="btn sm ghost" data-set="paused:' + c.id + '">Pause</button>') + (c.status !== 'ended' ? ' <button class="btn sm red" data-set="ended:' + c.id + '">End</button>' : ''); } }
    ], rows) + '</div>');
    $('#cnew').onclick = function () { campaignForm(null); };
    $('#tbody').onclick = function (e) {
      var ed = e.target.closest('[data-edit]'), st = e.target.closest('[data-set]');
      if (ed) campaignForm(rows.filter(function (c) { return c.id === ed.dataset.edit; })[0]);
      if (st) { var p = st.dataset.set.split(':'); if (p[0] === 'ended' && !confirm('End this campaign? Players can no longer find stars in it. Existing coupons stay valid until they expire.')) return; if (p[0] === 'active' && !confirm('Activate this campaign? Any other active campaign will be paused.')) return;
        busy(st, api('POST', 'treasure/campaign-status', { id: p[1], status: p[0] })).then(function () { toast('Campaign updated', 'ok'); page(); }); }
    };
  }
  function num(id) { var v = $('#' + id).value; return v === '' ? '' : Number(v); }
  function campaignForm(c) {
    var n = !c; c = c || { name: '', slug: '', bronze_count: 5, silver_count: 3, gold_count: 2, bronze_percent: 5, silver_percent: 10, gold_percent: 15, bronze_max_discount: 300, silver_max_discount: 600, gold_max_discount: 1000, bronze_min_order: 499, silver_min_order: 799, gold_min_order: 1199, coupon_valid_days: 30, exclude_live: true, daily_claim_limit: 10 };
    var tier = function (t) { return '<div class="mini"><b>' + TIER[t] + '</b><div class="row3" style="margin-top:8px"><div class="fld"><label for="c_' + t + '_count">Stars per player</label><input class="f" id="c_' + t + '_count" type="number" min="0" max="10" value="' + c[t + '_count'] + '"></div>' +
      '<div class="fld"><label for="c_' + t + '_percent">Discount %</label><input class="f" id="c_' + t + '_percent" type="number" min="1" max="90" step="0.5" value="' + c[t + '_percent'] + '"></div>' +
      '<div class="fld"><label for="c_' + t + '_max_discount">Max discount (₹)</label><input class="f" id="c_' + t + '_max_discount" type="number" min="1" value="' + c[t + '_max_discount'] + '"></div></div>' +
      '<div class="fld"><label for="c_' + t + '_min_order">Minimum order (₹)</label><input class="f" id="c_' + t + '_min_order" type="number" min="0" value="' + c[t + '_min_order'] + '"></div></div>'; };
    modal('<h2 style="margin-bottom:14px">' + (n ? 'New campaign' : 'Edit campaign') + '</h2>' +
      '<div class="row2"><div class="fld"><label for="c_name">Name</label><input class="f" id="c_name" maxlength="80" value="' + esc(c.name) + '"></div>' + (n ? '<div class="fld"><label for="c_slug">Slug (short id)</label><input class="f" id="c_slug" maxlength="40" placeholder="diwali-hunt" value=""></div>' : '<div class="fld"><label>Slug</label><div class="mut" style="padding:9px 0">' + esc(c.slug) + '</div></div>') + '</div>' +
      '<div class="row2"><div class="fld"><label for="c_start">Starts (optional)</label><input class="f" id="c_start" type="datetime-local" value="' + localVal(c.starts_at) + '"></div><div class="fld"><label for="c_end">Ends (optional)</label><input class="f" id="c_end" type="datetime-local" value="' + localVal(c.ends_at) + '"></div></div>' +
      '<p class="mut" id="c_sum" style="margin:4px 0 8px"></p>' + tier('bronze') + tier('silver') + tier('gold') +
      '<div class="row3"><div class="fld"><label for="c_coupon_valid_days">Coupon valid for (days)</label><input class="f" id="c_coupon_valid_days" type="number" min="1" max="365" value="' + c.coupon_valid_days + '"></div>' +
      '<div class="fld"><label for="c_fixed">Hard expiry date (optional)</label><input class="f" id="c_fixed" type="datetime-local" value="' + localVal(c.coupon_fixed_expiry) + '"></div>' +
      '<div class="fld"><label for="c_daily_claim_limit">Daily limit per player</label><input class="f" id="c_daily_claim_limit" type="number" min="1" max="100" value="' + c.daily_claim_limit + '"></div></div>' +
      '<div class="row2"><div class="fld"><label for="c_max_coupons_total">Campaign coupon cap (optional)</label><input class="f" id="c_max_coupons_total" type="number" min="1" value="' + (c.max_coupons_total || '') + '" placeholder="no cap"></div><div class="fld"><label for="c_max_players">Max players (optional)</label><input class="f" id="c_max_players" type="number" min="1" value="' + (c.max_players || '') + '" placeholder="unlimited"></div></div>' +
      '<div class="fld"><label for="c_cats">Coupon works on categories (comma separated, blank = all)</label><input class="f" id="c_cats" value="' + esc((c.coupon_categories || []).join(', ')) + '" placeholder="Toys, Accessories, Pet Foods"><div class="mut">Catalogue categories: Dogs, Cats, Birds, Small Pets, Fish, Aquariums, Plants, Pet Foods, Accessories, Toys</div></div>' +
      '<div class="fld"><label><input type="checkbox" id="c_live"' + (c.exclude_live ? ' checked' : '') + '> Never discount live pets and fish</label></div>' +
      (n ? '' : '<div class="note">Star quantities are locked once players have started the campaign. Discounts, limits and expiry can change anytime and apply to stars found afterwards.</div>') +
      '<p><button class="btn gold" id="c_save">' + (n ? 'Create campaign' : 'Save changes') + '</button></p>');
    var sum = function () { var s = (Number($('#c_bronze_count').value) || 0) + (Number($('#c_silver_count').value) || 0) + (Number($('#c_gold_count').value) || 0); $('#c_sum').innerHTML = 'Stars per player: <b style="color:' + (s === 10 ? 'var(--ok)' : 'var(--bad)') + '">' + s + ' / 10</b>' + (s === 10 ? '' : ' (must be exactly 10)'); };
    ['bronze', 'silver', 'gold'].forEach(function (t) { $('#c_' + t + '_count').oninput = sum; }); sum();
    $('#c_save').onclick = function () {
      var b = { name: $('#c_name').value, starts_at: isoVal($('#c_start').value), ends_at: isoVal($('#c_end').value), coupon_fixed_expiry: isoVal($('#c_fixed').value), coupon_valid_days: num('c_coupon_valid_days'), daily_claim_limit: num('c_daily_claim_limit'),
        max_coupons_total: num('c_max_coupons_total'), max_players: num('c_max_players'), coupon_categories: $('#c_cats').value, exclude_live: $('#c_live').checked };
      ['bronze', 'silver', 'gold'].forEach(function (t) { ['count', 'percent', 'max_discount', 'min_order'].forEach(function (f) { b[t + '_' + f] = num('c_' + t + '_' + f); }); });
      if (n) b.slug = $('#c_slug').value;
      busy(this, n ? api('POST', 'treasure/campaigns', b) : api('PUT', 'treasure/campaigns/' + c.id, b)).then(function () { closeModal(); toast('Saved', 'ok'); page(); });
    };
  }

  /* ---------------- locations ---------------- */
  function vLocations() {
    shell('<div class="note">A <b>location</b> is one possible hiding spot. Each player is given 10 of them at random, so the more you add the more different every hunt feels. <b>Type</b>: <code>h</code> after a heading · <code>p</code> end of a paragraph · <code>card</code> product/category card title · <code>foot</code> footer text. <b>Number</b> picks which one on the page (it wraps around). Product pages use the page key <code>product/&lt;slug&gt;</code>.</div>' +
      '<div class="tools"><button class="btn gold" id="lnew">+ Add location</button><input id="lq" class="f" placeholder="Filter by page…" style="width:220px"></div><div class="card" id="ltable">Loading…</div>');
    api('GET', 'treasure/locations').then(function (r) {
      var rows = r.locations;
      function paint() { var q = ($('#lq').value || '').toLowerCase(); $('#ltable').innerHTML = table([
        { h: 'Page', f: function (l) { return '<b>' + esc(l.page_key) + '</b>'; } }, { h: 'Code', f: function (l) { return esc(l.code); } },
        { h: 'Placement', f: function (l) { return '<code>' + esc(l.placement.k) + ' #' + esc(l.placement.i) + (l.placement.at ? ' ' + esc(l.placement.at) : '') + '</code>'; } },
        { h: 'Given / found', r: 1, f: function (l) { return l.assigned + ' / ' + l.found; } },
        { h: 'Active', f: function (l) { return '<label class="sw"><input type="checkbox" data-lact="' + l.id + '"' + (l.is_active ? ' checked' : '') + ' aria-label="Active"><s></s></label>'; } },
        { h: '', f: function (l) { return '<button class="btn sm ghost" data-ledit="' + l.id + '">Edit</button>'; } }
      ], rows.filter(function (l) { return !q || l.page_key.indexOf(q) >= 0 || l.code.indexOf(q) >= 0; })); }
      paint(); $('#lq').oninput = paint; $('#lnew').onclick = function () { locForm(null); };
      $('#ltable').onchange = function (e) { var id = e.target.dataset && e.target.dataset.lact; if (!id) return; var on = e.target.checked; api('PUT', 'treasure/locations/' + id, { is_active: on }).then(function () { toast(on ? 'Location active' : 'Location paused (players who already have it keep it)', 'ok'); }).catch(function (x) { toast(x.message, 'bad'); e.target.checked = !on; }); };
      $('#ltable').onclick = function (e) { var b = e.target.closest('[data-ledit]'); if (b) locForm(rows.filter(function (l) { return l.id === b.dataset.ledit; })[0]); };
    });
  }
  function locForm(l) {
    var n = !l; l = l || { code: '', page_key: '', placement: { k: 'p', i: 0 }, label: '' };
    modal('<h2 style="margin-bottom:14px">' + (n ? 'Add location' : 'Edit location') + '</h2><div class="row2"><div class="fld"><label for="l_code">Code</label>' + (n ? '<input class="f" id="l_code" placeholder="toys-4" maxlength="49">' : '<div class="mut" style="padding:9px 0">' + esc(l.code) + '</div>') + '</div>' +
      '<div class="fld"><label for="l_page">Page key</label><input class="f" id="l_page" placeholder="toys  or  product/koi-fish" value="' + esc(l.page_key) + '" maxlength="101"></div></div>' +
      '<div class="row3"><div class="fld"><label for="l_k">Type</label><select class="f" id="l_k">' + ['h', 'p', 'card', 'foot'].map(function (k) { return '<option' + (l.placement.k === k ? ' selected' : '') + '>' + k + '</option>'; }).join('') + '</select></div>' +
      '<div class="fld"><label for="l_i">Number</label><input class="f" id="l_i" type="number" min="0" max="999" value="' + esc(l.placement.i) + '"></div>' +
      '<div class="fld"><label for="l_at">Position</label><select class="f" id="l_at">' + ['end', 'start'].map(function (k) { return '<option' + ((l.placement.at || 'end') === k ? ' selected' : '') + '>' + k + '</option>'; }).join('') + '</select></div></div>' +
      '<div class="fld"><label for="l_label">Note (only you see this)</label><input class="f" id="l_label" maxlength="80" value="' + esc(l.label || '') + '"></div><p><button class="btn gold" id="l_save">Save</button></p>');
    $('#l_save').onclick = function () {
      var b = { page_key: $('#l_page').value, placement: { k: $('#l_k').value, i: Number($('#l_i').value), at: $('#l_at').value }, label: $('#l_label').value };
      if (n) b.code = $('#l_code').value;
      busy(this, n ? api('POST', 'treasure/locations', b) : api('PUT', 'treasure/locations/' + l.id, b)).then(function () { closeModal(); toast('Saved', 'ok'); page(); });
    };
  }

  /* ---------------- players ---------------- */
  function vPlayers() {
    shell('<div class="tools"><input id="pq" class="f" placeholder="Search player ID (e.g. VT-AB12)…" style="width:280px"><button class="btn" id="pgo">Search</button></div><div class="card" id="ptab">Loading…</div>');
    function load() { api('GET', 'treasure/players?limit=100&q=' + encodeURIComponent($('#pq').value)).then(function (r) {
      $('#ptab').innerHTML = table([{ h: 'Player', f: function (p) { return '<b>' + esc(p.public_id) + '</b>'; } }, { h: 'Status', f: function (p) { return pill(p.status === 'active' ? 'active' : 'disabled'); } },
        { h: 'Found', r: 1, f: function (p) { return p.found + ' / 10'; } }, { h: 'Coupons', r: 1, f: function (p) { return p.coupons + ' (' + p.redeemed + ' used)'; } }, { h: 'Strikes', r: 1, f: function (p) { return p.strikes >= 10 ? '<b style="color:var(--bad)">' + p.strikes + '</b>' : p.strikes; } },
        { h: 'Account', f: function (p) { return p.linked ? 'linked' : 'guest'; } }, { h: 'Joined', f: function (p) { return dt(p.created_at); } }], r.players, { click: true });
      $('#ptab').onclick = function (e) { var tr = e.target.closest('tr[data-row]'); if (tr) playerDetail(r.players[Number(tr.dataset.row)]); };
    }); }
    $('#pgo').onclick = load; $('#pq').onkeydown = function (e) { if (e.key === 'Enter') load(); }; load();
  }
  function playerDetail(p) {
    api('GET', 'treasure/player/' + p.id).then(function (d) {
      var pl = d.player, dis = pl.status === 'disabled';
      modal('<h2 style="margin-bottom:6px">' + esc(pl.public_id) + ' ' + pill(dis ? 'disabled' : 'active') + '</h2><p class="mut">Joined ' + dt(pl.created_at) + ' · last seen ' + dt(pl.last_seen_at) + ' · ' + pl.devices + ' device(s) · ' + (pl.linked ? 'linked to an account' : 'guest') + ' · strikes ' + pl.strikes + (dis && pl.disabled_reason ? '<br>Reason: ' + esc(pl.disabled_reason) : '') + '</p>' +
        '<h3 style="margin:14px 0 6px">Treasures</h3>' + table([{ h: 'Tier', f: function (a) { return TIER[a.tier]; } }, { h: 'Page', f: function (a) { return esc(a.page); } }, { h: 'Status', f: function (a) { return pill(a.status === 'claimed' ? 'found' : 'hidden'); } }, { h: 'Found at', f: function (a) { return dt(a.claimed_at); } }], d.assignments) +
        '<h3 style="margin:14px 0 6px">Coupons</h3>' + table([{ h: 'Code', f: function (c) { return '<b>' + esc(c.code) + '</b>'; } }, { h: 'Tier', f: function (c) { return TIER[c.tier]; } }, { h: '%', r: 1, f: function (c) { return esc(c.percent); } }, { h: 'Expires', f: function (c) { return dt(c.expires_at); } }, { h: 'State', f: function (c) { return pill(c.redeemed ? 'redeemed' : c.status === 'void' ? 'void' : 'issued'); } }], d.coupons) +
        '<div class="fld" style="margin-top:16px"><label for="p_reason">' + (dis ? 'Re-enable this player' : 'Disable this player (stops claims, switches off their unused coupons)') + '</label>' + (dis ? '' : '<input class="f" id="p_reason" maxlength="300" placeholder="Reason (kept in the audit log)">') + '</div>' +
        '<button class="btn ' + (dis ? 'gold' : 'red') + '" id="p_toggle">' + (dis ? 'Re-enable player' : 'Disable player') + '</button>');
      $('#p_toggle').onclick = function () {
        if (!confirm(dis ? 'Re-enable this player? (Coupons that were switched off stay off.)' : 'Disable this player and switch off their unused coupons?')) return;
        busy(this, api('POST', 'treasure/player-status', { id: pl.id, status: dis ? 'active' : 'disabled', reason: dis ? '' : ($('#p_reason').value || 'disabled by owner') })).then(function (r) { closeModal(); toast(dis ? 'Player re-enabled' : 'Player disabled · ' + (r.coupons_voided || 0) + ' coupon(s) switched off', 'ok'); vPlayers(); });
      };
    }).catch(function (e) { toast(e.message, 'bad'); });
  }

  /* ---------------- reports ---------------- */
  function vReports() {
    shell('<div class="card"><h3>Export reports (Excel)</h3><p class="mut">Player IDs are the anonymous VT- codes; no personal details are included.</p><div class="tools">' +
      [['discoveries', 'All discoveries'], ['coupons', 'Coupons & redemptions'], ['players', 'Players']].map(function (r) { return '<button class="btn" data-exp="' + r[0] + '">⬇ ' + r[1] + '</button>'; }).join('') + '</div></div>');
    $('#tbody').onclick = function (e) {
      var b = e.target.closest('[data-exp]'); if (!b) return; b.disabled = true;
      fetch('/api/admin/treasure/export?type=' + encodeURIComponent(b.dataset.exp), { credentials: 'same-origin' }).then(function (r) { if (!r.ok) throw new Error('Export failed'); return r.text(); }).then(function (text) {
        VPX.download('treasure-' + b.dataset.exp, parseCsv(text.replace(/^\ufeff/, '')));
      }).catch(function (x) { toast(x.message, 'bad'); }).then(function () { b.disabled = false; });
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
})();
