/* ============================================================
   VIMAL27 ADD-ON ENHANCEMENTS
   Additive JS layer. Existing functions remain intact.
   ============================================================ */
(function () {
  'use strict';

  const ROOT = window.location.pathname.split('/').pop() || 'index.html';
  const isHome = ROOT === '' || ROOT.toLowerCase() === 'index.html';

  function ready(fn) {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', fn, { once: true });
    } else {
      fn();
    }
  }

  function escapeHtml(value) {
    return String(value).replace(/[&<>'"]/g, function (char) {
      return {
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        "'": '&#39;',
        '"': '&quot;'
      }[char];
    });
  }

  function addSkipLink() {
    if (document.querySelector('.v27-skip-link')) return;

    const main = document.querySelector('main') ||
      document.querySelector('#main') ||
      document.querySelector('section');

    if (!main) return;
    if (!main.id) main.id = 'vimal-main-content';

    const link = document.createElement('a');
    link.className = 'v27-skip-link';
    link.href = '#' + main.id;
    link.textContent = 'Skip to content';
    document.body.prepend(link);
  }

  function addBreadcrumb() {
    if (
      isHome ||
      document.querySelector('.v27-breadcrumb') ||
      document.body.classList.contains('no-breadcrumb')
    ) return;

    const nav = document.querySelector('nav.navbar');
    if (!nav) return;

    const path = ROOT.replace(/\.html$/i, '').replace(/[-_]/g, ' ');
    if (!path || path.toLowerCase() === 'index') return;

    const label = path.replace(/\b\w/g, function (match) {
      return match.toUpperCase();
    });

    const breadcrumb = document.createElement('div');
    breadcrumb.className = 'v27-breadcrumb';

    const homeLink = document.createElement('a');
    homeLink.href = 'index.html';
    homeLink.textContent = 'Home';

    const separator = document.createElement('span');
    separator.textContent = '  ›  ';

    const current = document.createElement('span');
    current.textContent = escapeHtml(label);

    breadcrumb.append(homeLink, separator, current);
    nav.insertAdjacentElement('afterend', breadcrumb);
  }

  function addQuickShop() {
    if (!isHome || document.querySelector('.v27-quick-shop')) return;

    const hero = document.querySelector('.hero');
    if (!hero) return;

    const wrap = document.createElement('section');
    wrap.className = 'v27-quick-shop';
    wrap.setAttribute('aria-label', 'Quick shopping links');

    wrap.innerHTML = `
      <div class="v27-quick-shop-inner">
        <a href="toys.html"><span>🧸</span><span>Toys<small>Explore all toys</small></span></a>
        <a href="dogs.html"><span>🐶</span><span>Dogs &amp; Cats<small>Find your pet</small></span></a>
        <a href="fish.html"><span>🐠</span><span>Fish &amp; Aquariums<small>Fish, tanks &amp; care</small></span></a>
        <a href="foods.html"><span>🥣</span><span>Pet Food<small>Everyday essentials</small></span></a>
      </div>
    `;

    hero.insertAdjacentElement('afterend', wrap);
  }

  function addTopButton() {
    if (document.querySelector('.v27-top')) return;

    const button = document.createElement('button');
    button.className = 'v27-top';
    button.type = 'button';
    button.textContent = '↑';
    button.setAttribute('aria-label', 'Back to top');

    button.addEventListener('click', function () {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });

    document.body.appendChild(button);

    const sync = function () {
      button.classList.toggle('show', window.scrollY > 500);
    };

    window.addEventListener('scroll', sync, { passive: true });
    sync();
  }

  function improveImages() {
    document.querySelectorAll('img').forEach(function (img, index) {
      if (!img.hasAttribute('loading') && index > 2) {
        img.setAttribute('loading', 'lazy');
      }
      if (!img.hasAttribute('decoding')) {
        img.setAttribute('decoding', 'async');
      }
    });
  }

  function improveA11y() {
    document.querySelectorAll('.dropdown > a').forEach(function (link) {
      if (!link.hasAttribute('aria-haspopup')) {
        link.setAttribute('aria-haspopup', 'true');
      }
      if (!link.hasAttribute('aria-expanded')) {
        link.setAttribute('aria-expanded', 'false');
      }
    });

    document.addEventListener('click', function (event) {
      const target = event.target instanceof Element ? event.target : null;
      const link = target ? target.closest('.dropdown > a') : null;

      if (link) {
        const expanded = link.getAttribute('aria-expanded') === 'true';
        link.setAttribute('aria-expanded', String(!expanded));
      }
    });

    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && typeof window.closeMenu === 'function') {
        window.closeMenu();
      }
    });
  }

  function syncCounts() {
    try {
      let cartCount = 0;
      const raw = localStorage.getItem('cart');

      if (raw) {
        const data = JSON.parse(raw);

        if (Array.isArray(data)) {
          cartCount = data.reduce(function (total, item) {
            return total + (Number(item.quantity) || Number(item.qty) || 1);
          }, 0);
        } else if (data && typeof data === 'object') {
          cartCount = Number(data.count) || 0;
        }
      }

      document.querySelectorAll('#cartCount').forEach(function (element) {
        element.textContent = String(cartCount);
      });
    } catch (error) {
      // Leave the existing cart display unchanged if stored data is invalid.
    }
  }

  function addSearchEnhancement() {
    const input = document.getElementById('searchInput');
    if (!input || input.dataset.v27Enhanced) return;

    input.dataset.v27Enhanced = '1';
    input.setAttribute('aria-autocomplete', 'list');

    input.addEventListener('input', function () {
      const query = input.value.trim().toLowerCase();
      let box = document.getElementById('v27-search-suggestions');

      if (!box) {
        box = document.createElement('div');
        box.id = 'v27-search-suggestions';
        box.style.cssText =
          'position:fixed;z-index:100001;background:#fff;border:1px solid #e5eaf0;' +
          'border-radius:10px;box-shadow:0 12px 30px rgba(7,26,61,.16);' +
          'display:none;overflow:hidden;';
        document.body.appendChild(box);
      }

      if (!query) {
        box.style.display = 'none';
        return;
      }

      const items = [
        ['Toys', 'toys.html', '🧸'],
        ['Dogs', 'dogs.html', '🐶'],
        ['Cats', 'cats.html', '🐱'],
        ['Fish', 'fish.html', '🐠'],
        ['Birds', 'birds.html', '🦜'],
        ['Small Pets', 'small-pets.html', '🐹'],
        ['Pet Food', 'foods.html', '🥣'],
        ['Accessories', 'accessories.html', '🎯'],
        ['Aquariums', 'aquariums.html', '🐟'],
        ['Pet Care Guide', 'care-guide.html', '📚']
      ].filter(function (item) {
        return item[0].toLowerCase().includes(query);
      }).slice(0, 6);

      if (!items.length) {
        box.style.display = 'none';
        return;
      }

      box.innerHTML = items.map(function (item) {
        return `<a href="${item[1]}" style="display:block;padding:11px 14px;` +
          `text-decoration:none;color:#122033;font-size:13px;` +
          `border-bottom:1px solid #eef2f5">${item[2]}&nbsp; ${item[0]}</a>`;
      }).join('');

      const rect = input.getBoundingClientRect();
      box.style.left = rect.left + 'px';
      box.style.top = (rect.bottom + 6) + 'px';
      box.style.width = Math.min(rect.width, 360) + 'px';
      box.style.display = 'block';
    });

    document.addEventListener('click', function (event) {
      const box = document.getElementById('v27-search-suggestions');
      const target = event.target instanceof Element ? event.target : null;

      if (
        box &&
        target &&
        !target.closest('#searchInput') &&
        !target.closest('#v27-search-suggestions')
      ) {
        box.style.display = 'none';
      }
    });
  }

  function fixMobileBodyLayout() {
    if (window.innerWidth > 900) return;

    document.querySelectorAll('body > nav.navbar').forEach(function (nav) {
      nav.style.flex = '0 0 auto';
    });

    document.querySelectorAll(
      'body > section, body > main, body > .wishlist-wrap, ' +
      'body > .cart-section, body > .dashboard-wrap, body > footer'
    ).forEach(function (element) {
      element.style.maxWidth = '100%';
      element.style.minWidth = '0';
    });
  }

  /* ------------------------------------------------------------
     PHOENIX COMPANION for the V cursor
     A small fire-bird flies alongside the V cursor, flapping its
     wings and turning to face the direction of travel.
     Desktop / mouse only. Skipped for touch and reduced-motion.
     ------------------------------------------------------------ */
  function addPhoenixCompanion() {
    if (document.getElementById('v27-phoenix')) return;
    if (!window.matchMedia) return;
    if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    const css = document.createElement('style');
    css.textContent =
      '#v27-phoenix{position:fixed;top:0;left:0;width:76px;height:54px;margin:-27px 0 0 -38px;' +
      'pointer-events:none;z-index:2147483646;opacity:0;transition:opacity .3s ease;will-change:transform;' +
      'filter:drop-shadow(0 0 6px rgba(255,150,30,.65))}' +
      '#v27-phoenix.on{opacity:1}' +
      '#v27-phoenix svg{width:100%;height:100%;overflow:visible;display:block}' +
      '#v27-phoenix .wing{transform-box:view-box;transform-origin:58px 40px;animation:v27-flap .55s ease-in-out infinite}' +
      '#v27-phoenix .wing.back{animation-delay:-.08s;opacity:.85}' +
      '#v27-phoenix.fast .wing{animation-duration:.34s}' +
      '#v27-phoenix .tail{transform-box:view-box;transform-origin:44px 46px;animation:v27-tail 1.1s ease-in-out infinite}' +
      '@keyframes v27-flap{0%,100%{transform:rotate(8deg)}50%{transform:rotate(-62deg)}}' +
      '@keyframes v27-tail{0%,100%{transform:rotate(-4deg)}50%{transform:rotate(7deg)}}';
    document.head.appendChild(css);

    const bird = document.createElement('div');
    bird.id = 'v27-phoenix';
    bird.setAttribute('aria-hidden', 'true');
    bird.innerHTML =
      '<svg viewBox="0 0 120 84" xmlns="http://www.w3.org/2000/svg">' +
      '<defs>' +
      '<linearGradient id="v27pw" x1="0" y1="0" x2="1" y2="1">' +
      '<stop offset="0" stop-color="#ffe27a"/><stop offset=".55" stop-color="#ff9a1f"/><stop offset="1" stop-color="#d63a0a"/></linearGradient>' +
      '<linearGradient id="v27pb" x1="0" y1="0" x2="1" y2="0">' +
      '<stop offset="0" stop-color="#d63a0a"/><stop offset="1" stop-color="#ffc233"/></linearGradient>' +
      '<linearGradient id="v27pt" x1="1" y1="0" x2="0" y2="0">' +
      '<stop offset="0" stop-color="#ffb62e"/><stop offset=".6" stop-color="#ff6a14"/><stop offset="1" stop-color="#c8200a" stop-opacity=".25"/></linearGradient>' +
      '</defs>' +
      '<g class="tail">' +
      '<path d="M46 44 C34 44 22 52 6 74 C20 66 24 68 28 66 C18 74 22 78 8 82 C30 80 34 70 40 62 C46 56 48 50 50 46 Z" fill="url(#v27pt)"/>' +
      '<path d="M46 42 C32 40 18 40 2 48 C18 48 22 50 26 50 C20 54 22 58 12 62 C32 58 40 52 50 46 Z" fill="url(#v27pt)" opacity=".8"/>' +
      '</g>' +
      '<path class="wing back" d="M58 40 C52 26 38 14 16 8 L24 18 L12 20 L26 28 L16 34 L34 38 L28 46 L48 44 Z" fill="#e0560f"/>' +
      '<path d="M44 38 C44 30 56 28 66 32 C74 34 82 36 88 34 L98 30 L92 38 C88 46 76 50 62 50 C50 50 44 46 44 38 Z" fill="url(#v27pb)"/>' +
      '<path d="M86 33 C88 26 92 22 98 22 C103 22 106 25 106 29 L114 31 L105 33 C102 37 96 38 91 37 Z" fill="#ffb62e"/>' +
      '<path d="M96 23 L94 14 L100 20 L102 11 L104 21 Z" fill="#ff7a18"/>' +
      '<path d="M105 28 L116 31 L105 33 Z" fill="#ffd34d"/>' +
      '<circle cx="100" cy="27" r="1.6" fill="#3a0d00"/>' +
      '<path class="wing" d="M58 40 C52 26 38 14 16 8 L24 18 L12 20 L26 28 L16 34 L34 38 L28 46 L48 44 Z" fill="url(#v27pw)"/>' +
      '</svg>';
    document.body.appendChild(bird);

    let mx = -200, my = -200;      // mouse position
    let bx = -200, by = -200;      // bird position
    let facing = 1;                // 1 = right, -1 = left
    let tilt = 0;
    let seen = false;
    let fast = false;
    let t0 = performance.now();

    // Bird hovers just above-right of the V cursor
    const OFFSET_X = 34;
    const OFFSET_Y = -26;

    document.addEventListener('mousemove', function (event) {
      mx = event.clientX;
      my = event.clientY;
      if (!seen) {
        seen = true;
        bx = mx + OFFSET_X;
        by = my + OFFSET_Y;
        bird.classList.add('on');
      }
    }, { passive: true });

    document.addEventListener('mouseleave', function () {
      bird.classList.remove('on');
      seen = false;
    });

    function frame(now) {
      if (seen) {
        // flip side when the cursor moves to the other side of the bird
        const side = (mx - bx) >= 0 ? 1 : -1;
        const tx = mx + OFFSET_X * side;
        const bob = Math.sin((now - t0) / 260) * 4;
        const ty = my + OFFSET_Y + bob;

        const vx = (tx - bx) * 0.11;
        const vy = (ty - by) * 0.11;
        bx += vx;
        by += vy;

        const speed = Math.sqrt(vx * vx + vy * vy);
        if (Math.abs(vx) > 0.35) facing = vx > 0 ? 1 : -1;
        const targetTilt = Math.max(-28, Math.min(28, vy * 2.2)) * facing;
        tilt += (targetTilt - tilt) * 0.12;

        const nowFast = speed > 1.6;
        if (nowFast !== fast) {
          fast = nowFast;
          bird.classList.toggle('fast', fast);
        }

        bird.style.transform =
          'translate3d(' + bx.toFixed(1) + 'px,' + by.toFixed(1) + 'px,0) ' +
          'scaleX(' + facing + ') rotate(' + tilt.toFixed(1) + 'deg)';
      }
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }

  ready(function () {
    document.documentElement.dataset.vimal27Enhanced = 'true';

    addSkipLink();
    addBreadcrumb();
    addQuickShop();
    addTopButton();
    improveImages();
    improveA11y();
    syncCounts();
    addSearchEnhancement();
    fixMobileBodyLayout();
    addPhoenixCompanion();

    window.addEventListener('resize', fixMobileBodyLayout, { passive: true });

    window.setTimeout(addSearchEnhancement, 700);
  });
})();
