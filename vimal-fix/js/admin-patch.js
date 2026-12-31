/* Loaded right after the dashboard script: real revenue chart, Excel exports, sorting and pages. */
(function () {
  'use strict';
  var PAGE = 25;
  window.csvDownload = function (name, rows) {
    var hide = /(password|secret|token|api.?key|private.?key|otp|session)/i;
    VPX.download(name, rows.map(function (r) { var o = {}; Object.keys(r).forEach(function (k) { if (!hide.test(k)) o[k] = r[k]; }); return o; }));
  };
  window.renderChart = function () {
    var chart = document.getElementById('revenueChart'); if (!chart) return;
    var now = new Date(), months = [], paid = allPayments.filter(function (p) { return p.payment_status === 'success'; });
    for (var i = 5; i >= 0; i--) {
      var m = new Date(now.getFullYear(), now.getMonth() - i, 1);
      months.push({ label: m.toLocaleString('en-IN', { month: 'short' }), value: paid.reduce(function (s, p) { var d = new Date(p.paid_at || p.created_at); return s + (d.getFullYear() === m.getFullYear() && d.getMonth() === m.getMonth() ? Number(p.amount || 0) : 0); }, 0) });
    }
    var total = months.reduce(function (s, m) { return s + m.value; }, 0), max = Math.max.apply(null, months.map(function (m) { return m.value; }).concat([1]));
    chart.innerHTML = '<div class="chart-total">Paid sales, last 6 months: ₹' + total.toLocaleString('en-IN') + '</div><div style="display:flex;gap:10px;align-items:flex-end;height:170px">' +
      months.map(function (m) { return '<div style="flex:1;text-align:center;font-size:11px"><div>' + (m.value ? '₹' + Math.round(m.value).toLocaleString('en-IN') : '0') + '</div><div style="height:' + Math.max(2, m.value / max * 120) + 'px;background:#2f6f5e;border-radius:6px 6px 0 0"></div><div>' + m.label + '</div></div>'; }).join('') + '</div>';
  };

  /* sort by clicking a column heading, 25 rows per page; detail rows stay with their parent */
  function enhance(table) {
    var body = table.tBodies[0]; if (!body) return;
    var page = 0, sort = -1, dir = 1, busy = false;
    var nav = document.createElement('div'); nav.style.cssText = 'display:flex;gap:10px;align-items:center;justify-content:flex-end;padding:10px';
    table.parentNode.insertAdjacentElement('afterend', nav);
    function isDetail(tr) { return /^(seller-details-|items-)/.test(tr.id); }
    function groups() { var g = []; Array.from(body.rows).forEach(function (tr) { if (isDetail(tr) && g.length) g[g.length - 1].push(tr); else g.push([tr]); }); return g; }
    function key(g) { var c = g[0].cells[sort]; if (!c) return ''; var s = c.querySelector('select'); return (s ? s.value : c.textContent).trim(); }
    function num(s) { var n = s.replace(/[₹,#\s]/g, ''); return /^-?\d+(\.\d+)?$/.test(n) ? Number(n) : null; }
    function date(s) { var m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/); return m ? +new Date(m[3], m[2] - 1, m[1]) : null; }
    function apply() {
      var g = groups();
      if (sort > -1) {
        g.sort(function (a, b) { var x = key(a), y = key(b), p = date(x), q = date(y); if (p !== null && q !== null) return (p - q) * dir; p = num(x); q = num(y); return (p !== null && q !== null ? p - q : x.localeCompare(y, 'en', { numeric: true })) * dir; });
        busy = true; g.forEach(function (rows) { rows.forEach(function (tr) { body.appendChild(tr); }); });
      }
      var pages = Math.max(1, Math.ceil(g.length / PAGE)); page = Math.min(page, pages - 1);
      g.forEach(function (rows, i) { var on = i >= page * PAGE && i < (page + 1) * PAGE; rows.forEach(function (tr) { tr.classList.toggle('vp-off', !on); }); });
      nav.innerHTML = g.length > PAGE ? '<button type="button" class="refresh" data-p="-1"' + (page ? '' : ' disabled') + '>‹ Previous</button><span>Page ' + (page + 1) + ' of ' + pages + '</span><button type="button" class="refresh" data-p="1"' + (page < pages - 1 ? '' : ' disabled') + '>Next ›</button>' : '';
      setTimeout(function () { busy = false; }, 0);
    }
    nav.addEventListener('click', function (e) { var b = e.target.closest('[data-p]'); if (b) { page += Number(b.dataset.p); apply(); } });
    if (table.tHead) Array.from(table.tHead.rows[0].cells).forEach(function (th, i) {
      if (!th.textContent.trim()) return;
      th.style.cursor = 'pointer'; th.title = 'Sort';
      th.addEventListener('click', function () { dir = sort === i ? -dir : 1; sort = i; apply(); });
    });
    new MutationObserver(function () { if (!busy) { page = 0; apply(); } }).observe(body, { childList: true });
    apply();
  }
  var style = document.createElement('style'); style.textContent = 'tr.vp-off{display:none!important}'; document.head.appendChild(style);
  ['sellerBody', 'productBody', 'orderBody', 'paymentBody', 'applicationBody', 'moderationBody'].forEach(function (id) { var b = document.getElementById(id); if (b) enhance(b.closest('table')); });
  /* if the data arrived before this file, redraw with the real chart */
  if (typeof allPayments !== 'undefined' && allPayments.length) window.renderChart();
})();
