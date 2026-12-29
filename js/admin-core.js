/* Dashboard data from the tables checkout actually writes to (vp_orders, vp_order_items). */
window.vpData = (function () {
  'use strict';
  var cache;
  function orders() { return cache || (cache = supabaseClient.from('vp_orders').select('*').order('created_at', { ascending: false }).then(function (r) { setTimeout(function () { cache = null; }, 0); return r; })); }
  async function mapped(fn) { var r = await orders(); return { data: (r.data || []).map(fn), error: r.error }; }
  return {
    orders: function () { return mapped(function (o) { return { id: o.id, order_no: o.order_no, customer_name: o.customer_name, customer_phone: o.phone, total_amount: o.total, status: o.order_status, payment_status: o.payment_status, created_at: o.created_at }; }); },
    payments: async function () {
      var r = await mapped(function (o) { return { order_no: o.order_no, amount: o.total, payment_status: o.payment_status === 'paid' ? 'success' : o.payment_status, transaction_id: o.payment_reference, payment_method: o.payment_method, paid_at: o.paid_at, created_at: o.created_at }; });
      r.data = r.data.filter(function (p) { return p.payment_status !== 'unpaid' || p.transaction_id; });
      return r;
    },
    items: async function () {
      var r = await supabaseClient.from('vp_order_items').select('*');
      return { data: (r.data || []).map(function (i) { return { order_id: i.order_id, product_name: i.name, quantity: i.qty, price: i.unit_price, subtotal: i.line_total }; }), error: r.error };
    }
  };
})();
