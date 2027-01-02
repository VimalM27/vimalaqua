(function () {
  'use strict';
  var grid = document.getElementById('adoptGrid');
  var products = window.VPW_PRODUCTS || [];
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; }
  function wa(text) { return 'https://wa.me/917845452727?text=' + encodeURIComponent(text); }
  function button(label, href) { var a = el('a', 'adopt-btn', label); a.href = href; a.target = '_blank'; a.rel = 'noopener'; return a; }

  var shown = 0;
  (window.VPW_ADOPT || []).forEach(function (item) {
    var p = products.filter(function (x) { return x.slug === item.slug && x.type === 'pet'; })[0];
    if (!p) return;
    var fee = Number(item.deliveryCharge);
    var feeText = item.deliveryCharge != null && fee >= 0 ? 'Delivery charge: ₹' + fee.toLocaleString('en-IN') : 'Delivery charge confirmed on WhatsApp';
    var card = el('article', 'adopt-card');
    var img = el('img'); img.src = (p.images && p.images[0]) || 'images/vimallogo.png'; img.alt = p.name + ' available for adoption'; img.loading = 'lazy';
    card.append(img, el('h2', '', p.name), el('p', 'adopt-free', 'Free to adopt'), el('p', '', feeText),
      button('🐾 Adopt ' + p.name, wa('Hi, I would like to adopt the ' + p.name + ' listed on vimal27.in. Please confirm it is available and the delivery charge.')));
    grid.appendChild(card); shown++;
  });

  if (!shown) {
    var box = el('div', 'adopt-empty');
    box.append(el('p', '', 'No pets are listed for adoption right now. Message us to hear when one is available.'),
      button('Ask on WhatsApp', wa('Hi, please tell me when a pet is available for adoption.')));
    grid.appendChild(box);
  }
})();
