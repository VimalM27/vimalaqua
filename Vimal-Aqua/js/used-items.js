(function () {
  'use strict';
  var grid = document.getElementById('usedGrid');
  var items = window.VPW_USED || [];
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; }
  function wa(text) { return 'https://wa.me/917845452727?text=' + encodeURIComponent(text); }

  function show(type) {
    grid.textContent = '';
    var list = items.filter(function (i) { return type === 'All' || i.type === type; });
    if (!list.length) { grid.appendChild(el('div', 'used-empty', 'No used ' + (type === 'All' ? 'items' : type.toLowerCase()) + ' listed right now.')); return; }
    list.forEach(function (i) {
      var card = el('article', 'used-card');
      var img = el('img'); img.src = i.image || 'images/vimallogo.png'; img.alt = 'Used ' + i.name; img.loading = 'lazy';
      var buy = el('a', 'used-btn', 'Buy on WhatsApp');
      buy.href = wa('Hi, I want to buy this used item from vimal27.in: ' + i.name + ' (₹' + i.price + ').'); buy.target = '_blank'; buy.rel = 'noopener';
      card.append(img, el('h2', '', i.name), el('p', 'used-price', '₹' + Number(i.price).toLocaleString('en-IN')),
        el('p', '', [i.condition, i.city].filter(Boolean).join(' · ')), buy);
      grid.appendChild(card);
    });
  }

  document.getElementById('usedFilters').addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b) return;
    [].forEach.call(this.children, function (x) { x.classList.toggle('on', x === b); });
    show(b.dataset.type);
  });

  document.getElementById('sellForm').addEventListener('submit', function (e) {
    e.preventDefault();
    function v(id) { return document.getElementById(id).value.trim(); }
    var text = 'Hi, I want to sell a used item on vimal27.in.\nType: ' + v('sType') + '\nItem: ' + v('sName') +
      '\nCondition: ' + v('sCondition') + '\nExpected price: ₹' + v('sPrice') + '\nCity: ' + v('sCity') + '\nI will send photos here.';
    window.open(wa(text), '_blank', 'noopener');
  });

  show('All');
})();
