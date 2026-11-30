/* Vimal Treasure Hunt: hidden-star engine (loaded on storefront pages). Never throws into the host page.
   The browser only ever receives the visitor's OWN stars for the CURRENT page, and never their tier. Claims are decided by the server. */
(function () {
  'use strict';
  if (window.__vtLoaded) return; window.__vtLoaded = true;
  var SKIP = /^(cart|checkout|order-checkout|success|my-orders|bill|login|signup|seller-[a-z]+|treasure-gifts|search-results|wishlist|admin.*)$/;
  var RM = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  var STAR_SVG = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"><defs><linearGradient id="vtg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff7b0"/><stop offset="1" stop-color="#ffb400"/></linearGradient></defs><path fill="url(#vtg)" stroke="#b07a00" stroke-width="1" stroke-linejoin="round" d="M12 2.2l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17l-5.9 3.3 1.3-6.6L2.5 9.1l6.6-.8z"/></svg>';
  var TIER_LABEL = { bronze: 'Bronze', silver: 'Silver', gold: 'Gold' };
  var state = { found: 0, total: 10, stars: [], placed: {}, busy: false, fetchedAt: 0 };

  function pageKey() {
    var p = decodeURIComponent(location.pathname).toLowerCase().replace(/^\/+|\/+$/g, '').replace(/\.html$/, '');
    if (p === '' || p === 'index') return 'index';
    if (p === 'product' || p.indexOf('product/') === 0) {
      var slug = p.indexOf('product/') === 0 ? p.slice(8) : (new URLSearchParams(location.search).get('id') || '');
      slug = String(slug).toLowerCase().replace(/[^a-z0-9-]/g, '');
      return slug ? 'product/' + slug : null;
    }
    return /^[a-z0-9][a-z0-9\/_-]{0,100}$/.test(p) ? p : null;
  }
  var KEY = pageKey(); var BASE = (KEY || '').split('/')[0];
  if (!KEY || SKIP.test(BASE)) return;

  function ss(get, k, v) { try { return get ? sessionStorage.getItem(k) : sessionStorage.setItem(k, v); } catch (e) { return null; } }
  function http(method, url, body) {
    return fetch(url, { method: method, credentials: 'same-origin', headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) { var e = new Error(j.error || 'Request failed'); e.status = r.status; e.code = j.code; throw e; } return j; }); });
  }
  function el(tag, cls, html) { var e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }

  /* ---------- placement ---------- */
  var BAD = 'nav,header,a,button,label,select,textarea,input,script,style,noscript,svg,#mobileMenu,.navbar,.mobile-menu,.mega-menu,.dropdown-content,#vimalForceNavbar,.vt-modal,.vt-star,[hidden],[aria-hidden="true"]';
  function usable(n, allowFooter) {
    if (!n || n.closest(BAD)) return false; if (!allowFooter && n.closest('footer')) return false;
    var r = n.getClientRects(); return r.length > 0 && r[0].width > 0;
  }
  function targets(kind) {
    var q = { h: 'h1,h2,h3,h4', p: 'p,li', card: '.product-card h2,.product-card h3,.pet-card h2,.pet-card h3,.category-card h3,.cat-card h3,.toy-card h3,[class*="card"] h3', foot: 'footer p,footer li,footer h4' }[kind];
    var out = [], seen = new Set();
    Array.prototype.forEach.call(document.querySelectorAll(q), function (n) {
      if (seen.has(n) || !usable(n, kind === 'foot')) return; seen.add(n);
      if ((kind === 'p') && n.textContent.trim().length < 20) return;
      if (kind === 'h' && n.textContent.trim().length < 3) return;
      out.push(n);
    });
    return out;
  }
  // candidates for one placement, in order of preference (the wanted one first, then the same kind, then simpler kinds)
  function candidates(pl) {
    var out = [], chain = [pl.k, 'p', 'h', 'foot'].filter(function (k, i, a) { return a.indexOf(k) === i; });
    chain.forEach(function (k) {
      var list = targets(k).filter(function (n) { return !n.querySelector(':scope > .vt-star') && !n.closest('[data-vt-host]'); });
      var start = list.length ? (Number(pl.i) || 0) % list.length : 0;
      for (var j = 0; j < list.length && j < 14; j++) out.push(list[(start + j) % list.length]);
    });
    return out;
  }
  // a star that is clipped by an overflow:hidden / line-clamped ancestor would be invisible, so it must fit inside every clipping ancestor
  function visibleOK(b) {
    var r = b.getBoundingClientRect(); if (!r.width || !r.height) return false;
    for (var e = b.parentElement; e && e !== document.documentElement; e = e.parentElement) {
      var cs = getComputedStyle(e);
      if (cs.display === 'none' || cs.visibility === 'hidden') return false;
      if (e === document.body) break;
      if (cs.overflowX !== 'visible' || cs.overflowY !== 'visible') {
        var c = e.getBoundingClientRect();
        if (r.left < c.left - 1 || r.right > c.right + 1 || r.top < c.top - 1 || r.bottom > c.bottom + 1) return false;
      }
    }
    return true;
  }
  function place(st) {
    if (state.placed[st.ref] && document.contains(state.placed[st.ref])) return true;
    var pl = st.placement || {}, list = candidates(pl);
    for (var i = 0; i < list.length; i++) {
      var host = list[i];
      var b = el('button', 'vt-star', STAR_SVG); b.type = 'button'; b.setAttribute('aria-label', 'A hidden treasure star! Press to open it.'); b.title = 'Treasure!';
      b.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); open(st, e.currentTarget); });
      if (pl.at === 'start') host.insertBefore(b, host.firstChild); else host.appendChild(b);
      if (!visibleOK(b)) { b.remove(); continue; }
      host.setAttribute('data-vt-host', '1'); state.placed[st.ref] = b; return true;
    }
    return false;
  }
  function placeAll() {
    var left = 0; state.stars.forEach(function (s) { if (!place(s)) left++; }); return left;
  }
  function watch() {
    var tries = 0, t = null;
    var run = function () {
      t = null;
      Object.keys(state.placed).forEach(function (ref) { var b = state.placed[ref]; if (b && document.contains(b) && !visibleOK(b)) { var h = b.parentElement; b.remove(); if (h) h.removeAttribute('data-vt-host'); delete state.placed[ref]; } });
      var left = placeAll(); if (!left && tries > 3) return; tries++;
    };
    var mo = new MutationObserver(function () { if (!t) t = setTimeout(run, 300); });
    mo.observe(document.body, { childList: true, subtree: true });
    [0, 600, 1500, 3500, 7000].forEach(function (d) { setTimeout(run, d); });
    setTimeout(function () { mo.disconnect(); }, 20000);
  }

  /* ---------- chip ---------- */
  var chip = null;
  function updateChip() {
    if (!chip) { chip = el('a', 'vt-chip'); chip.href = '/treasure-gifts.html'; document.body.appendChild(chip); }
    var done = state.found >= state.total;
    chip.innerHTML = (done ? '🏆' : STAR_SVG) + ' <b>' + state.found + '/' + state.total + '</b>';
    chip.setAttribute('aria-label', 'Treasure Hunt: ' + state.found + ' of ' + state.total + ' stars found. Open my treasures.');
    chip.title = 'My treasures';
  }
  function intro() {
    if (ss(true, 'vt_intro') || (function () { try { return localStorage.getItem('vt_intro'); } catch (e) { return null; } })()) return;
    try { localStorage.setItem('vt_intro', '1'); } catch (e) {} ss(false, 'vt_intro', '1');
    var tip = el('div', 'vt-tip', '⭐ <b>Treasure Hunt!</b> Tiny golden stars are hidden around Vimal27. Find them all to win discounts.'); tip.setAttribute('role', 'status'); document.body.appendChild(tip);
    setTimeout(function () { tip.remove(); }, 9000); tip.addEventListener('click', function () { tip.remove(); });
  }

  /* ---------- claim + reward dialog ---------- */
  function open(st, btn) {
    if (state.busy) return; state.busy = true; btn.classList.add('vt-opening'); btn.disabled = true;
    var wait = Math.max(0, 1500 - (Date.now() - state.fetchedAt));            // the server asks for a short look-around before a star can open
    setTimeout(function () {
      http('POST', '/api/treasure/claim', { ref: st.ref, ticket: st.ticket }).then(function (r) {
        btn.remove(); delete state.placed[st.ref]; state.stars = state.stars.filter(function (s) { return s.ref !== st.ref; });
        state.found = r.found; state.total = r.total; ss(false, 'vt_prog', r.found + '/' + r.total); updateChip(); ss(false, 'vt_e:' + KEY, ''); reward(r);
      }).catch(function (e) {
        btn.classList.remove('vt-opening'); btn.disabled = false;
        if (e.code === 'already_claimed' || e.code === 'not_found') { btn.remove(); delete state.placed[st.ref]; }
        if (e.code === 'stale') { message('Almost there!', 'Please try the star again.'); load(true); return; }
        message(e.code === 'already_claimed' ? 'Already found!' : 'Oops!', e.message || 'Something went wrong. Please try again.');
      }).then(function () { state.busy = false; });
    }, wait);
  }
  var lastFocus = null;
  function modal(inner, label) {
    closeModal(); lastFocus = document.activeElement;
    var m = el('div', 'vt-modal'); var d = el('div', 'vt-dialog'); d.setAttribute('role', 'dialog'); d.setAttribute('aria-modal', 'true'); d.setAttribute('aria-label', label); d.tabIndex = -1;
    var x = el('button', 'vt-x', '✕'); x.type = 'button'; x.setAttribute('aria-label', 'Close'); x.onclick = closeModal;
    d.appendChild(x); d.insertAdjacentHTML('beforeend', inner); m.appendChild(d); document.body.appendChild(m);
    m.addEventListener('mousedown', function (e) { if (e.target === m) closeModal(); });
    m.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { closeModal(); return; }
      if (e.key !== 'Tab') return; var f = d.querySelectorAll('button,a[href]'); if (!f.length) return;
      var a = f[0], z = f[f.length - 1]; if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); } else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
    });
    d.focus(); return d;
  }
  function closeModal() { var m = document.querySelector('.vt-modal'); if (m) m.remove(); if (lastFocus && lastFocus.focus && document.contains(lastFocus)) try { lastFocus.focus(); } catch (e) {} lastFocus = null; }
  function message(title, text) {
    var d = modal('<div class="vt-msg"><h2>' + esc(title) + '</h2><p>' + esc(text) + '</p><div class="vt-actions"><button class="vt-btn" type="button" data-c>OK</button></div></div>', title);
    d.querySelector('[data-c]').onclick = closeModal; d.querySelector('[data-c]').focus();
  }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function fmtDate(iso) { try { return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }); } catch (e) { return ''; } }
  var CHEST = '<svg class="vt-chest" viewBox="0 0 150 130" width="150" height="130" aria-hidden="true"><ellipse cx="75" cy="122" rx="55" ry="7" fill="#0006"/><rect x="18" y="58" width="114" height="60" rx="10" fill="#8a4b1c" stroke="#4d2609" stroke-width="3"/><rect x="18" y="74" width="114" height="8" fill="#ffc400"/><g class="vt-lid"><path d="M18 58 Q18 22 75 22 Q132 22 132 58Z" fill="#a95f26" stroke="#4d2609" stroke-width="3"/><rect x="18" y="52" width="114" height="8" fill="#ffc400"/></g><rect x="64" y="66" width="22" height="26" rx="5" fill="#ffd24a" stroke="#7a5200" stroke-width="2.5"/><circle cx="75" cy="77" r="4" fill="#7a5200"/></svg>';
  function reward(r) {
    var colors = ['#ffd24a', '#00B4D8', '#ff5c9a', '#7cf', '#9b6bff', '#63dfac'], conf = '', coins = '';
    if (!RM) {
      for (var i = 0; i < 34; i++) conf += '<i style="--x:' + Math.round(Math.random() * 100) + '%;--c:' + colors[i % 6] + ';--d:' + (1.8 + Math.random() * 1.6).toFixed(2) + 's;--w:' + (Math.random() * 0.9).toFixed(2) + 's;--r:' + Math.round(Math.random() * 720 - 360) + 'deg"></i>';
      for (var k = 0; k < 8; k++) coins += '<span class="vt-coin" style="--cx:' + Math.round(k * 28 - 100 + Math.random() * 14) + 'px;--w:' + (0.5 + k * 0.07).toFixed(2) + 's"></span>';
    }
    var live = r.liveExcluded ? ' Live pets and fish are not included.' : '';
    var d = modal('<div class="vt-conf" aria-hidden="true">' + conf + '</div><div class="vt-glow" aria-hidden="true"></div>' + coins + CHEST +
      '<h2>Congratulations!</h2><p>Treasure discovered!</p><span class="vt-badge ' + esc(r.tier) + '">' + esc(TIER_LABEL[r.tier] || r.tier) + ' Star</span>' +
      '<div class="vt-off">' + esc(r.percent) + '% OFF</div>' +
      '<div class="vt-code"><code id="vtCode">' + esc(r.code) + '</code><button class="vt-btn sm" type="button" data-copy>Copy</button></div>' +
      '<p class="vt-small">Up to ₹' + esc(r.maxDiscount) + ' off · minimum order ₹' + esc(r.minOrder) + ' · use before ' + esc(fmtDate(r.expiresAt)) + '.' + live + ' Applied and checked at checkout.</p>' +
      '<div class="vt-bar" role="progressbar" aria-valuemin="0" aria-valuemax="' + r.total + '" aria-valuenow="' + r.found + '" aria-label="Stars found"><i style="width:' + Math.round(r.found / r.total * 100) + '%"></i></div>' +
      '<p><b>' + r.found + ' of ' + r.total + '</b> stars found' + (r.found >= r.total ? ' 🎉 You found them all!' : '') + '</p>' +
      '<div class="vt-actions"><button class="vt-btn" type="button" data-more>Explore more treasures</button><a class="vt-btn alt" href="/treasure-gifts.html">View Treasure Gifts</a></div>', 'Treasure discovered');
    var live2 = el('div', 'vt-sr'); live2.setAttribute('role', 'status'); live2.textContent = 'Congratulations! You found a ' + r.tier + ' star worth ' + r.percent + ' percent off. Coupon code ' + r.code; d.appendChild(live2);
    d.querySelector('[data-more]').onclick = closeModal; d.querySelector('[data-more]').focus();
    d.querySelector('[data-copy]').onclick = function () {
      var b = this, done = function () { b.textContent = 'Copied!'; setTimeout(function () { b.textContent = 'Copy'; }, 1800); };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(r.code).then(done, function () { fallbackCopy(r.code); done(); }); else { fallbackCopy(r.code); done(); }
    };
  }
  function fallbackCopy(t) { var a = document.createElement('textarea'); a.value = t; a.style.position = 'fixed'; a.style.opacity = '0'; document.body.appendChild(a); a.select(); try { document.execCommand('copy'); } catch (e) {} a.remove(); }

  function css() {
    if (document.getElementById('vt-css')) return;
    var l = document.createElement('link'); l.id = 'vt-css'; l.rel = 'stylesheet'; l.href = '/css/treasure-hunt.css?v=1'; document.head.appendChild(l);
  }
  /* ---------- boot ---------- */
  function load(force) {
    var off = ss(true, 'vt_off'); if (!force && off && Date.now() - Number(off) < 120000) return;
    var empty = ss(true, 'vt_e:' + KEY);
    if (!force && empty && Date.now() - Number(empty) < 300000) { var pr = (ss(true, 'vt_prog') || '').split('/'); if (pr.length === 2) { state.found = +pr[0]; state.total = +pr[1]; updateChip(); } return; }
    http('GET', '/api/treasure/page?p=' + encodeURIComponent(KEY)).then(function (r) {
      if (!r.enabled) { ss(false, 'vt_off', String(Date.now())); return; }
      state.found = r.found || 0; state.total = r.total || 10; state.stars = r.stars || []; state.fetchedAt = Date.now();
      if (r.paused) return;
      css();
      if (!state.stars.length) ss(false, 'vt_e:' + KEY, String(Date.now()));
      ss(false, 'vt_prog', state.found + '/' + state.total); updateChip(); if (state.found === 0) intro();
      if (state.stars.length) watch();
    }).catch(function () { /* the game must never disturb the shop */ });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { load(false); }); else load(false);
  window.VimalTreasure = { refresh: function () { load(true); } };
})();
