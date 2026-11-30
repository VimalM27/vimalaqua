/* Treasure Gifts page: shows the visitor's OWN collection from /api/treasure/me. */
(function () {
  'use strict';
  var root = document.getElementById('vtRoot'); if (!root) return;
  var TIER = { bronze: { n: 'Bronze', i: '🥉' }, silver: { n: 'Silver', i: '🥈' }, gold: { n: 'Gold', i: '🥇' } };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function fd(iso) { try { return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }); } catch (e) { return ''; } }
  function left(iso) { var d = Math.ceil((new Date(iso) - Date.now()) / 86400000); return d <= 0 ? 'expires today' : d === 1 ? '1 day left' : d + ' days left'; }
  function copy(t, b) { var done = function () { var o = b.textContent; b.textContent = 'Copied!'; setTimeout(function () { b.textContent = o; }, 1600); }; if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(done, done); else { var a = document.createElement('textarea'); a.value = t; document.body.appendChild(a); a.select(); try { document.execCommand('copy'); } catch (e) {} a.remove(); done(); } }

  var HOW = '<section class="vt-panel" aria-labelledby="vtHow"><h2 id="vtHow">How to play</h2><ol class="vt-steps"><li>Explore Vimal27.in: toys, pets, aquariums, foods, accessories and more.</li><li>Look closely! Tiny golden ⭐ stars hide in headings, text and product titles.</li><li>Tap a star to open its treasure chest. Each one is Bronze, Silver or Gold.</li><li>Every treasure gives you a discount coupon. Use it at checkout before it expires.</li></ol></section>';
  var CONTINUE = '<div class="vt-cta"><a class="vt-btn" href="/index.html">Continue exploring Vimal27.in</a> <a class="vt-btn alt" href="/toys.html">Visit the toy shop</a></div>';

  function load() {
    fetch('/api/treasure/me', { credentials: 'same-origin' }).then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw new Error(j.error || 'Could not load'); return j; }); })
      .then(render).catch(function (e) { root.innerHTML = '<section class="vt-panel vt-empty"><h2>Treasure map unavailable</h2><p>' + esc(e.message || 'Please try again in a moment.') + '</p><p><button class="vt-btn" id="vtRetry" type="button">Try again</button></p></section>' + CONTINUE; var b = document.getElementById('vtRetry'); if (b) b.onclick = load; });
  }
  function render(d) {
    if (!d.enabled) { root.innerHTML = '<section class="vt-panel vt-empty"><h2>The treasure chests are resting 😴</h2><p>The Treasure Hunt is not running right now. Come back soon for a brand-new adventure!</p></section>' + HOW + CONTINUE; return; }
    if (d.status === 'disabled') { root.innerHTML = '<section class="vt-panel vt-empty"><h2>This hunt is paused</h2><p>Please contact us if you think this is a mistake.</p><p><a class="vt-btn" href="/contact.html">Contact us</a></p></section>' + CONTINUE; return; }
    if (d.reason) { root.innerHTML = '<section class="vt-panel vt-empty"><h2>Almost ready…</h2><p>We are still hiding the stars. Please check back soon!</p></section>' + CONTINUE; return; }
    var t = d.tiers || {}, pct = Math.round((d.found / d.total) * 100);
    var h = '';
    h += '<section class="vt-panel"><h2>Welcome, Treasure Hunter! ✨</h2><p>Your private hunt has <b>' + d.total + ' hidden stars</b>. Nobody else has the same ones as you!</p><div class="vt-id"><span>Your player ID</span><code id="vtId">' + esc(d.publicId) + '</code><button class="vt-btn sm" type="button" id="vtCopyId">Copy</button></div>' +
      '<div class="vt-stats"><div class="vt-stat"><b>' + d.total + '</b><span>Total treasures</span></div><div class="vt-stat"><b>' + d.found + '</b><span>Discovered</span></div><div class="vt-stat"><b>' + d.remaining + '</b><span>Still hidden</span></div></div>' +
      '<div class="vt-progress" role="progressbar" aria-label="Treasure hunt progress" aria-valuemin="0" aria-valuemax="' + d.total + '" aria-valuenow="' + d.found + '"><i id="vtFill"></i></div><p class="vt-small" style="text-align:center;margin:8px 0 0;color:#b9c9e6">' + pct + '% complete' + (d.found >= d.total ? ' 🏆 Amazing, you found them all!' : '') + '</p></section>';

    h += '<section class="vt-panel" aria-labelledby="vtColl"><h2 id="vtColl">My collection</h2><div class="vt-tiers">' + ['bronze', 'silver', 'gold'].map(function (k) {
      var x = t[k] || { total: 0, found: 0, percent: 0 }, slots = '';
      for (var i = 0; i < x.total; i++) slots += i < x.found ? '<div class="vt-slot on" title="Found!">⭐</div>' : '<div class="vt-slot off" title="Still hidden">?</div>';
      return '<div class="vt-tier ' + k + '"><h3>' + TIER[k].i + ' ' + TIER[k].n + ' collection</h3><div class="sub">' + x.found + ' of ' + x.total + ' found · ' + esc(x.percent) + '% off coupon each</div><div class="vt-slots" role="img" aria-label="' + x.found + ' of ' + x.total + ' ' + TIER[k].n + ' stars found">' + slots + '</div></div>';
    }).join('') + '</div></section>';

    var cps = d.coupons || [];
    h += '<section class="vt-panel" aria-labelledby="vtCp"><h2 id="vtCp">My discount coupons</h2>' + (cps.length ? '<div class="vt-coupons">' + cps.map(function (c) {
      var live = c.status === 'available';
      return '<div class="vt-coupon ' + esc(c.tier) + (live ? '' : ' dead') + '"><div class="pc">' + esc(c.percent) + '% OFF</div><code>' + esc(c.code) + '</code><div class="vt-small" style="color:#b9c9e6">' + TIER[c.tier].i + ' ' + TIER[c.tier].n + ' · up to ₹' + esc(c.max_discount) + ' · min order ₹' + esc(c.min_order) + '</div>' +
        '<div class="vt-small" style="color:#b9c9e6;margin:4px 0">' + (c.status === 'expired' ? 'Expired on ' + fd(c.expires_at) : c.status === 'redeemed' ? 'Used on an order' : c.status === 'unavailable' ? 'No longer available' : 'Valid until ' + fd(c.expires_at) + ' (' + left(c.expires_at) + ')') + '</div>' +
        '<span class="vt-st ' + esc(c.status) + '">' + esc(c.status === 'available' ? 'Ready to use' : c.status) + '</span> ' +
        (live ? '<button class="vt-btn sm" type="button" data-copy="' + esc(c.code) + '">Copy</button> <button class="vt-btn sm alt" type="button" data-use="' + esc(c.code) + '">Use at checkout</button>' : '') + '</div>';
    }).join('') + '</div>' + (d.campaign && d.campaign.exclude_live ? '<p class="vt-small" style="color:#b9c9e6">Coupons do not apply to live pets and fish. Your coupon is checked again at checkout.</p>' : '') : '<div class="vt-empty">No coupons yet. Find your first star to win one! ⭐</div>') + '</section>';

    var rd = d.redemptions || [];
    h += '<section class="vt-panel" aria-labelledby="vtRd"><h2 id="vtRd">Redeemed rewards</h2>' + (rd.length ? '<div class="vt-tw"><table class="vt-table"><thead><tr><th>Coupon</th><th>Level</th><th>Order</th><th>You saved</th><th>Date</th></tr></thead><tbody>' + rd.map(function (r) { return '<tr><td>' + esc(r.code) + '</td><td>' + TIER[r.tier].i + ' ' + TIER[r.tier].n + '</td><td>' + esc(r.order_no) + '</td><td>₹' + esc(r.saved) + '</td><td>' + fd(r.at) + '</td></tr>'; }).join('') + '</tbody></table></div>' : '<div class="vt-empty">Nothing redeemed yet. Your savings will show up here.</div>') + '</section>';

    var old = d.earlier_guest_coupons || [];
    if (old.length) h += '<section class="vt-panel"><h2>Coupons from your earlier guest hunt</h2><div class="vt-tw"><table class="vt-table"><thead><tr><th>Coupon</th><th>Level</th><th>%</th><th>Status</th></tr></thead><tbody>' + old.map(function (c) { return '<tr><td>' + esc(c.code) + '</td><td>' + TIER[c.tier].n + '</td><td>' + esc(c.percent) + '%</td><td>' + esc(c.status) + '</td></tr>'; }).join('') + '</tbody></table></div></section>';

    h += HOW + '<section class="vt-panel" aria-labelledby="vtSave"><h2 id="vtSave">Keep your treasures safe</h2><div class="vt-note" id="vtSaveBox">Your hunt is saved on <b>this browser</b>. If you clear cookies or use another phone or computer, a guest hunt can’t follow you. <span id="vtAcct"></span></div></section>' + CONTINUE;
    root.innerHTML = h;
    requestAnimationFrame(function () { var f = document.getElementById('vtFill'); if (f) f.style.width = pct + '%'; });
    document.getElementById('vtCopyId').onclick = function () { copy(d.publicId, this); };
    root.addEventListener('click', function (e) {
      var c = e.target.closest('[data-copy]'), u = e.target.closest('[data-use]');
      if (c) copy(c.dataset.copy, c);
      if (u) { try { localStorage.setItem('vp_pending_coupon', u.dataset.use); } catch (x) {} location.href = '/cart.html'; }   // same hand-off as your Offers page; checkout re-validates it on the server
    });
    try { account(d); } catch (e) { /* optional feature: never break the page */ }
  }

  function account(d) {
    var box = document.getElementById('vtAcct'); if (!box) return;
    if (d.linked) { box.innerHTML = '✅ <b>Your hunt is saved to your account.</b> Log in on any device to continue.'; return; }
    var sb; try { sb = typeof supabaseClient !== 'undefined' ? supabaseClient : null; } catch (e) { sb = null; }
    if (!sb || !sb.auth) return;
    sb.auth.getSession().then(function (r) {
      var s = r && r.data && r.data.session;
      if (!s) { box.innerHTML = 'Want to keep it? <a href="/login.html" style="color:#8fe9ff"><b>Log in</b></a> or <a href="/signup.html" style="color:#8fe9ff"><b>create an account</b></a>, then come back here to save your hunt. (Optional. You can keep playing as a guest.)'; return; }
      box.innerHTML = '<button class="vt-btn sm" type="button" id="vtLink">Save my hunt to my account</button> <span id="vtLinkMsg" role="status"></span>';
      document.getElementById('vtLink').onclick = function () {
        var b = this; b.disabled = true;
        fetch('/api/treasure/link', { method: 'POST', credentials: 'same-origin', headers: { Authorization: 'Bearer ' + s.access_token, 'Content-Type': 'application/json' }, body: '{}' })
          .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); })
          .then(function (x) { document.getElementById('vtLinkMsg').textContent = x.j.message || x.j.error || ''; if (x.ok) setTimeout(load, 900); else b.disabled = false; })
          .catch(function () { document.getElementById('vtLinkMsg').textContent = 'Could not save right now.'; b.disabled = false; });
      };
    }).catch(function () {});
  }
  load();
})();
