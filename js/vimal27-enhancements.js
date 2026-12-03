/* ============================================================
   VIMAL27 ADD-ON ENHANCEMENTS
   Additive JS layer. Existing functions remain intact.
   ============================================================ */
(function () {
  'use strict';

  const SCRIPT_SRC = (document.currentScript && document.currentScript.src) || (window.location.origin + '/js/vimal27-enhancements.js');
  function siteUrl(path) {
    try { return new URL('../' + path, SCRIPT_SRC).href; } catch (e) { return '/' + path; }
  }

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
    // note: no reduced-motion bail-out here, otherwise PCs with Windows animations switched off never see the phoenix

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
      '@media (prefers-reduced-motion:reduce){#v27-phoenix .wing{animation:v27-flap .8s ease-in-out infinite!important}}' +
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
    if (window.console && console.info) console.info('[Vimal] phoenix cursor companion active');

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

  /* ------------------------------------------------------------
     VIMAL GUIDE - the boy mascot who welcomes visitors and shows
     them how to use the site (treasure hunt, offers, pets, toys,
     checkout, queries). Click him any time to open / close the help.
     ------------------------------------------------------------ */
  function addVimalGuide() {
    if (document.getElementById('v27-guide')) return;
    if (/^(admin.*|bill|seller-dashboard|partner-dashboard|treasure-admin.*)$/i.test(ROOT.replace(/\.html$/i, ''))) return;

    const page = ROOT.replace(/\.html$/i, '').toLowerCase();
    const reduce = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    const WA = 'https://wa.me/917845452727';

    // ---- what the guide can explain -------------------------------
    const TOPICS = {
      treasure: {
        icon: '🎁', label: 'Treasure Hunt',
        title: 'Treasure Hunt 🎁',
        steps: [
          'Look around the pages - golden ⭐ stars are hidden everywhere.',
          'Tap a star when you spot it to open your treasure.',
          'Tap the “Treasures” button at the bottom-left to see how many you have found.',
          'Open Treasure Gifts to see and claim your rewards.'
        ],
        go: ['treasure-gifts.html', 'Open Treasure Gifts']
      },
      offers: {
        icon: '🏷️', label: 'Get Offers',
        title: 'Get the best offers 🏷️',
        steps: [
          'Open the Offers page to see all running deals.',
          'Copy the coupon code of the offer you like.',
          'Add your products to the cart, then paste the code in the coupon box.',
          'Check New Arrivals too - fresh products often come with launch deals.'
        ],
        go: ['offers.html', 'See today’s offers']
      },
      pets: {
        icon: '🐾', label: 'Pets & Pet Care',
        title: 'Which pet are you looking for? 🐾',
        pick: [
          ['🐠 Fish', 'fish.html'], ['🪣 Aquariums', 'aquariums.html'],
          ['🦜 Birds', 'birds.html'], ['🐶 Dogs', 'dogs.html'],
          ['🐱 Cats', 'cats.html'], ['🐹 Small pets', 'small-pets.html'],
          ['🍖 Pet food', 'foods.html'], ['🧰 Accessories', 'accessories.html']
        ],
        tip: 'Tip: read the Care Guide and Pet Purchase Policy before bringing a new pet home.',
        links: [['Care Guide', 'care-guide.html'], ['Pet Purchase Policy', 'pet-purchase-policy.html']]
      },
      toys: {
        icon: '🧸', label: 'Toys',
        title: 'Find the perfect toy 🧸',
        steps: [
          'Open Toys and pick a category - puzzles, board games, soft toys, STEM and more.',
          'Use the filters to narrow by what you like.',
          'Tap ♡ to save a toy to your wishlist for later.',
          'Visit New Arrivals to see the latest toys first.'
        ],
        go: ['toys.html', 'Browse toys']
      },
      checkout: {
        icon: '🛒', label: 'Checkout Help',
        title: 'How to place your order 🛒',
        steps: [
          'Open a product and tap Add to Cart.',
          'Open your Cart, check the items and apply a coupon if you have one.',
          'Tap Checkout and fill in your delivery details.',
          'Confirm your order. You can track it any time in My Orders.'
        ],
        go: ['cart.html', 'Go to my cart'],
        links: [['My Orders', 'my-orders.html'], ['Shipping Policy', 'shipping-policy.html']]
      },
      queries: {
        icon: '❓', label: 'Ask a Question',
        title: 'Need help? We’re here 💬',
        steps: [
          'Read the FAQ - most questions are answered there.',
          'Still stuck? Message us on WhatsApp for the fastest reply.',
          'You can also use the Contact page to reach the team.'
        ],
        go: [WA, 'Chat on WhatsApp', true],
        links: [['FAQ', 'faq.html'], ['Contact', 'contact.html']]
      }
    };

    // ---- greet according to the page the visitor is on -------------
    let greeting = 'Hi! I’m your Vimal guide 👋 What would you like to do?';
    let startTopic = null;
    if (/^(cart|checkout|order-checkout)$/.test(page)) {
      greeting = 'Ready to order? Let me walk you through it 👇';
      startTopic = 'checkout';
    } else if (/^(offers)$/.test(page)) {
      greeting = 'Great choice! Here’s how to grab the deals 👇';
      startTopic = 'offers';
    } else if (/^(treasure-gifts)$/.test(page)) {
      greeting = 'Welcome to the treasure room! Here’s how it works 👇';
      startTopic = 'treasure';
    } else if (/^(contact|faq)$/.test(page)) {
      greeting = 'Need a hand? I can help 👇';
      startTopic = 'queries';
    } else if (/^(fish|aquariums|birds|dogs|cats|small-pets|pets|foods|accessories|care-guide)$/.test(page)) {
      greeting = 'Looking for a pet or pet supplies? 🐾';
    } else if (/^(toys|new|new-arrivals)$/.test(page)) {
      greeting = 'Looking for toys? I can help 🧸';
    }

    // ---- styles ---------------------------------------------------
    const css = document.createElement('style');
    css.textContent =
      '#v27-guide{--r:74px;position:fixed;right:var(--r);bottom:0;width:128px;z-index:99985;pointer-events:none;font-family:Poppins,Arial,sans-serif}' +
      '#v27-guide .g-boy{display:block;width:100%;height:auto;pointer-events:auto;cursor:pointer;user-select:none;-webkit-user-drag:none;' +
        'filter:drop-shadow(0 6px 10px rgba(0,0,0,.28));transform:translateY(110%);transform-origin:50% 100%;' +
        'transition:transform .9s cubic-bezier(.34,1.56,.64,1)}' +
      '#v27-guide.in .g-boy{transform:none}' +
      '#v27-guide.in:not(.open):not(.min) .g-boy{animation:v27g-bob 3.6s ease-in-out 1s infinite}' +
      '#v27-guide .g-bubble{position:absolute;right:calc(12px - var(--r));bottom:calc(100% - 4px);width:min(310px,calc(100vw - 24px));box-sizing:border-box;' +
        'background:#fff;color:#0f2342;border:2px solid #f2c14e;border-radius:18px;padding:14px 14px 12px;pointer-events:auto;' +
        'box-shadow:0 16px 44px rgba(7,26,61,.32);opacity:0;visibility:hidden;transform:translateY(10px) scale(.96);transform-origin:90% 100%;' +
        'transition:opacity .25s ease,transform .25s ease,visibility .25s}' +
      '#v27-guide.open .g-bubble{opacity:1;visibility:visible;transform:none}' +
      '#v27-guide .g-bubble::after{content:"";position:absolute;bottom:-9px;right:calc(var(--r) + 46px);width:16px;height:16px;background:#fff;' +
        'border-right:2px solid #f2c14e;border-bottom:2px solid #f2c14e;transform:rotate(45deg)}' +
      '#v27-guide .g-head{display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;font-weight:800;font-size:12px;color:#c58a00;letter-spacing:.3px}' +
      '#v27-guide .g-x{border:0;background:#eef2f7;color:#334;width:26px;height:26px;border-radius:50%;font-size:16px;line-height:1;cursor:pointer}' +
      '#v27-guide .g-x:hover{background:#dde5ef}' +
      '#v27-guide .g-msg{margin:0 0 10px;font-size:14px;line-height:1.45;font-weight:600}' +
      '#v27-guide .g-grid{display:grid;grid-template-columns:1fr 1fr;gap:7px}' +
      '#v27-guide .g-opt,#v27-guide .g-btn{font:700 13px/1.2 Poppins,Arial,sans-serif;border:1.5px solid #e3e9f2;background:#f7f9fc;color:#0f2342;' +
        'border-radius:12px;padding:10px 8px;cursor:pointer;text-align:center;text-decoration:none;display:block;transition:transform .15s,background .15s,border-color .15s}' +
      '#v27-guide .g-opt:hover,#v27-guide .g-btn:hover{background:#fff6dc;border-color:#f2c14e;transform:translateY(-1px)}' +
      '#v27-guide .g-opt.wide{grid-column:1/-1}' +
      '#v27-guide ol{margin:0 0 10px;padding:0 0 0 20px;font-size:13px;line-height:1.45;font-weight:500}' +
      '#v27-guide ol li{margin-bottom:5px}' +
      '#v27-guide .g-tip{font-size:12.5px;line-height:1.4;color:#475b78;margin:0 0 10px}' +
      '#v27-guide .g-go{background:linear-gradient(135deg,#ffd24a,#ff9f1c);border-color:#ffb62e;color:#2a1700}' +
      '#v27-guide .g-go:hover{background:linear-gradient(135deg,#ffdd6e,#ffab2e);border-color:#ff9f1c}' +
      '#v27-guide .g-row{display:flex;gap:7px;flex-wrap:wrap;margin-top:8px}' +
      '#v27-guide .g-row .g-btn{flex:1 1 auto;padding:8px 10px;font-size:12px}' +
      '#v27-guide .g-back{background:transparent;border:0;color:#2a6fd6;font:700 12px Poppins,Arial,sans-serif;cursor:pointer;padding:6px 2px 0}' +
      '#v27-guide.min{width:54px;bottom:14px}' +
      '#v27-guide.min .g-boy{width:54px;height:54px;object-fit:cover;object-position:50% 20%;border-radius:50%;border:3px solid #ffd24a;background:#fff4cf;' +
        'box-shadow:0 6px 18px rgba(0,0,0,.28);box-sizing:border-box;transform:none;animation:v27g-pulse 2.6s ease-in-out infinite}' +
      '#v27-guide.min .g-bubble{bottom:calc(100% + 8px)}' +
      '#v27-guide.min .g-bubble::after{right:20px}' +
      '@keyframes v27g-bob{0%,100%{transform:translateY(0) rotate(0)}50%{transform:translateY(-4px) rotate(-1.4deg)}}' +
      '@keyframes v27g-pulse{0%,100%{box-shadow:0 6px 18px rgba(0,0,0,.28),0 0 0 0 rgba(255,210,74,.7)}50%{box-shadow:0 6px 18px rgba(0,0,0,.28),0 0 0 9px rgba(255,210,74,0)}}' +
      '@media(max-width:600px){#v27-guide{--r:70px;width:96px}#v27-guide.min{width:48px}#v27-guide.min .g-boy{width:48px;height:48px}}' +
      '@media(prefers-reduced-motion:reduce){#v27-guide .g-boy{transition:none!important;animation:none!important}#v27-guide .g-bubble{transition:none}}';
    document.head.appendChild(css);

    // ---- markup ---------------------------------------------------
    const root = document.createElement('div');
    root.id = 'v27-guide';
    root.setAttribute('role', 'complementary');
    root.setAttribute('aria-label', 'Vimal shopping guide');
    root.innerHTML =
      '<div class="g-bubble" role="dialog" aria-live="polite" aria-label="Vimal guide help">' +
      '<div class="g-head"><span>VIMAL GUIDE</span><button type="button" class="g-x" aria-label="Minimise guide">&times;</button></div>' +
      '<div class="g-content"></div></div>' +
      '<img class="g-boy" alt="Vimal guide - click for help" width="289" height="454" draggable="false" src="' + siteUrl('images/vimal-guide.png') + '">';
    document.body.appendChild(root);

    const content = root.querySelector('.g-content');
    const boy = root.querySelector('.g-boy');
    const closeBtn = root.querySelector('.g-x');

    function linkBtn(href, text, cls, external) {
      const url = /^https?:/.test(href) ? href : siteUrl(href);
      return '<a class="g-btn ' + (cls || '') + '" href="' + url + '"' + (external ? ' target="_blank" rel="noopener"' : '') + '>' + text + '</a>';
    }

    function showMenu(message) {
      let html = '<p class="g-msg">' + (message || greeting) + '</p><div class="g-grid">';
      Object.keys(TOPICS).forEach(function (key) {
        html += '<button type="button" class="g-opt" data-topic="' + key + '">' + TOPICS[key].icon + ' ' + TOPICS[key].label + '</button>';
      });
      html += '</div>';
      content.innerHTML = html;
    }

    function showTopic(key) {
      const t = TOPICS[key];
      if (!t) return showMenu();
      let html = '<p class="g-msg">' + t.title + '</p>';
      if (t.pick) {
        html += '<div class="g-grid">';
        t.pick.forEach(function (p) {
          html += linkBtn(p[1], p[0], 'g-opt');
        });
        html += '</div>';
      }
      if (t.steps) {
        html += '<ol>' + t.steps.map(function (x) { return '<li>' + x + '</li>'; }).join('') + '</ol>';
      }
      if (t.tip) html += '<p class="g-tip" style="margin-top:10px">' + t.tip + '</p>';
      if (t.go) html += linkBtn(t.go[0], t.go[1] + ' →', 'g-go', t.go[2]);
      if (t.links) {
        html += '<div class="g-row">' + t.links.map(function (l) { return linkBtn(l[1], l[0]); }).join('') + '</div>';
      }
      html += '<button type="button" class="g-back" data-back>← What else can I help with?</button>';
      content.innerHTML = html;
    }

    // ---- state ----------------------------------------------------
    function store(k, v) { try { sessionStorage.setItem(k, v); } catch (e) { /* ignore */ } }
    function load(k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } }

    function openBubble() {
      root.classList.remove('min');
      root.classList.add('open');
      store('v27g', 'open');
      boy.setAttribute('aria-expanded', 'true');
    }
    function closeBubble() {
      root.classList.remove('open');
      store('v27g', 'closed');
      boy.setAttribute('aria-expanded', 'false');
    }
    function minimise() {
      root.classList.remove('open');
      root.classList.add('min');
      store('v27g', 'min');
    }

    content.addEventListener('click', function (e) {
      const topicBtn = e.target.closest && e.target.closest('[data-topic]');
      if (topicBtn) { showTopic(topicBtn.getAttribute('data-topic')); return; }
      if (e.target.closest && e.target.closest('[data-back]')) { showMenu('What else can I help you with? 😊'); }
    });

    boy.addEventListener('click', function () {
      if (root.classList.contains('min')) {
        root.classList.remove('min');
        showMenu('I’m back! How can I help? 😊');
        openBubble();
      } else if (root.classList.contains('open')) {
        closeBubble();
      } else {
        openBubble();
      }
    });
    closeBtn.addEventListener('click', minimise);
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && root.classList.contains('open')) closeBubble();
    });

    // ---- entrance -------------------------------------------------
    const prev = load('v27g');          // null on the first page of a visit
    if (startTopic) showTopic(startTopic); else showMenu();

    if (prev === 'min') {
      root.classList.add('min');
      window.setTimeout(function () { root.classList.add('in'); }, reduce ? 0 : 600);
    } else {
      window.setTimeout(function () {
        root.classList.add('in');
        if (prev === null) {
          // first time this visit: boy walks in, then speaks
          window.setTimeout(openBubble, reduce ? 0 : 1100);
        } else if (prev === 'open') {
          window.setTimeout(openBubble, reduce ? 0 : 900);
        }
      }, reduce ? 0 : 1200);
    }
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
    addVimalGuide();

    window.addEventListener('resize', fixMobileBodyLayout, { passive: true });

    window.setTimeout(addSearchEnhancement, 700);
  });
})();
