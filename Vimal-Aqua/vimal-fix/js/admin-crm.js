/* CRM for admins. Every table is protected by database rules; this page only presents it. */
(function () {
  'use strict';
  var sb = supabaseClient, PAGE = 20;
  var $ = function (i) { return document.getElementById(i); };
  var esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var money = function (n) { return '₹' + Number(n || 0).toLocaleString('en-IN'); };
  var today = function () { var d = new Date(); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
  /* field: [key, label, type, options|ref] ; * marks required */
  var M = {
    leads: { title: 'Leads', table: 'crm_leads', filter: 'status', fields: [['name', 'Name*'], ['phone', 'Phone', 'tel'], ['email', 'Email', 'email'], ['source', 'Source', 'select', ['manual', 'website', 'chatbot', 'whatsapp', 'phone', 'walk-in', 'import']], ['status', 'Status', 'select', ['new', 'contacted', 'qualified', 'converted', 'lost']], ['message', 'Message', 'area'], ['notes', 'Notes', 'area']], cols: ['name', 'phone', 'email', 'source', 'status', 'created_at'] },
    contacts: { title: 'Contacts', table: 'crm_contacts', filter: 'type', fields: [['name', 'Name*'], ['type', 'Type', 'select', ['customer', 'contact', 'vendor', 'supplier']], ['company_id', 'Company', 'ref', 'companies'], ['phone', 'Phone', 'tel'], ['email', 'Email', 'email'], ['city', 'City'], ['notes', 'Notes', 'area']], cols: ['name', 'type', 'company_id', 'phone', 'email', 'city'] },
    companies: { title: 'Companies', table: 'crm_companies', filter: 'city', fields: [['name', 'Name*'], ['industry', 'Industry'], ['phone', 'Phone', 'tel'], ['email', 'Email', 'email'], ['website', 'Website'], ['city', 'City'], ['notes', 'Notes', 'area']], cols: ['name', 'industry', 'phone', 'email', 'city'] },
    deals: { title: 'Deals', table: 'crm_deals', filter: 'stage', fields: [['title', 'Title*'], ['contact_id', 'Contact', 'ref', 'contacts'], ['company_id', 'Company', 'ref', 'companies'], ['value', 'Value (₹)', 'number'], ['stage', 'Stage', 'select', ['new', 'proposal', 'negotiation', 'won', 'lost']], ['expected_close', 'Expected close', 'date'], ['notes', 'Notes', 'area']], cols: ['title', 'contact_id', 'value', 'stage', 'expected_close'] },
    tasks: { title: 'Tasks', table: 'crm_tasks', filter: 'status', fields: [['title', 'Title*'], ['due_date', 'Due date', 'date'], ['priority', 'Priority', 'select', ['normal', 'high', 'low']], ['status', 'Status', 'select', ['open', 'done']], ['contact_id', 'Contact', 'ref', 'contacts'], ['deal_id', 'Deal', 'ref', 'deals'], ['notes', 'Notes', 'area']], cols: ['title', 'due_date', 'priority', 'status', 'contact_id'] },
    activities: { title: 'Activity', table: 'crm_activities', filter: 'kind', fields: [['kind', 'Type', 'select', ['note', 'call', 'whatsapp', 'email', 'meeting']], ['summary', 'Summary*', 'area'], ['contact_id', 'Contact', 'ref', 'contacts']], cols: ['created_at', 'kind', 'summary', 'contact_id'] }
  };
  var D = {}, orders = [], errors = {}, tab = 'overview', S = {};
  function state() { return S[tab] || (S[tab] = { q: '', f: '', sort: tab === 'tasks' ? 'due_date' : 'created_at', dir: tab === 'tasks' ? 1 : -1, page: 0 }); }
  function labelOf(ref, id) { var r = (D[ref] || []).filter(function (x) { return x.id === id; })[0]; return r ? r.name || r.title : ''; }
  function field(mod, k) { return M[mod].fields.filter(function (f) { return f[0] === k; })[0]; }
  function head(mod, k) { var f = field(mod, k); return f ? f[1].replace('*', '') : 'Added'; }
  function cell(mod, k, r) {
    var f = field(mod, k), v = r[k];
    if (f && f[2] === 'ref') return labelOf(f[3], v);
    if (k === 'created_at') return v ? new Date(v).toLocaleDateString('en-IN') : '';
    if (k === 'value') return money(v);
    return v == null ? '' : v;
  }

  async function load() {
    var keys = Object.keys(M);
    var res = await Promise.all(keys.map(function (k) { return sb.from(M[k].table).select('*').order('created_at', { ascending: false }).limit(1000); })
      .concat([sb.from('vp_orders').select('*').order('created_at', { ascending: false }).limit(1000)]));
    errors = {};
    keys.forEach(function (k, i) { D[k] = res[i].data || []; if (res[i].error) errors[k] = res[i].error.message; });
    var o = res[keys.length]; orders = o.data || []; if (o.error) errors.orders = o.error.message;
    render();
  }

  function customers() {
    var by = {};
    orders.forEach(function (o) {
      var key = String(o.phone || o.email || o.customer_name).replace(/\D/g, '').slice(-10) || o.email;
      var c = by[key] || (by[key] = { name: o.customer_name, phone: o.phone, email: o.email || '', city: o.city || '', orders: 0, spent: 0, last: o.created_at });
      c.orders++; if (o.payment_status === 'paid') c.spent += Number(o.total || 0);
    });
    return Object.keys(by).map(function (k) { return by[k]; });
  }
  function dueTasks() { return (D.tasks || []).filter(function (t) { return t.status === 'open' && t.due_date && t.due_date <= today(); }); }

  function alerts() {
    var h = '';
    if (Object.keys(errors).length) h += '<div class="msg bad">Some data could not be loaded. If CRM tables are missing, run supabase-crm.sql in Supabase. ' + esc(Object.keys(errors).map(function (k) { return k + ': ' + errors[k]; }).join(' | ')) + '</div>';
    var due = dueTasks(), fresh = (D.leads || []).filter(function (l) { return l.status === 'new'; }).length;
    if (due.length) h += '<div class="msg warn">⏰ ' + due.length + ' task(s) due or overdue: ' + esc(due.slice(0, 4).map(function (t) { return t.title; }).join(', ')) + '</div>';
    if (fresh) h += '<div class="msg">🔔 ' + fresh + ' new lead(s) waiting for a reply.</div>';
    $('alerts').innerHTML = h;
  }
  function bars(title, rows, fmt) {
    var max = Math.max.apply(null, rows.map(function (r) { return r[1]; }).concat([1]));
    return '<div class="card chart"><strong>' + title + '</strong>' + rows.map(function (r) { return '<div class="row"><span>' + esc(r[0]) + '</span><span><i style="width:' + (r[1] / max * 100) + '%"></i></span><span>' + (fmt ? fmt(r[1]) : r[1]) + '</span></div>'; }).join('') + '</div>';
  }
  function overview() {
    var deals = D.deals || [], leads = D.leads || [], paid = orders.filter(function (o) { return o.payment_status === 'paid'; });
    var sum = function (a, k) { return a.reduce(function (s, x) { return s + Number(x[k] || 0); }, 0); };
    var months = [], now = new Date();
    for (var i = 5; i >= 0; i--) {
      var m = new Date(now.getFullYear(), now.getMonth() - i, 1);
      months.push([m.toLocaleString('en-IN', { month: 'short', year: '2-digit' }), sum(paid.filter(function (o) { var d = new Date(o.paid_at || o.created_at); return d.getFullYear() === m.getFullYear() && d.getMonth() === m.getMonth(); }), 'total')]);
    }
    var cards = [['Customers', customers().length], ['Open leads', leads.filter(function (l) { return !/converted|lost/.test(l.status); }).length],
      ['Pipeline value', money(sum(deals.filter(function (d) { return !/won|lost/.test(d.stage); }), 'value'))], ['Won deals', money(sum(deals.filter(function (d) { return d.stage === 'won'; }), 'value'))],
      ['Tasks due', dueTasks().length], ['Paid sales', money(sum(paid, 'total'))]];
    return '<div class="cards">' + cards.map(function (c) { return '<div class="card"><span>' + c[0] + '</span><b>' + c[1] + '</b></div>'; }).join('') + '</div>' +
      bars('Paid sales, last 6 months', months, money) +
      bars('Leads by status', field('leads', 'status')[3].map(function (s) { return [s, leads.filter(function (l) { return l.status === s; }).length]; })) +
      bars('Deal value by stage', field('deals', 'stage')[3].map(function (s) { return [s, sum(deals.filter(function (d) { return d.stage === s; }), 'value')]; }), money);
  }

  function shape() {
    if (tab === 'customers') return { rows: customers(), cols: ['name', 'phone', 'email', 'city', 'orders', 'spent', 'last'], head: function (k) { return { name: 'Name', phone: 'Phone', email: 'Email', city: 'City', orders: 'Orders', spent: 'Paid (₹)', last: 'Last order' }[k]; }, cell: function (k, r) { return k === 'last' ? new Date(r.last).toLocaleDateString('en-IN') : k === 'spent' ? money(r.spent) : r[k]; } };
    return { rows: D[tab] || [], cols: M[tab].cols, head: function (k) { return head(tab, k); }, cell: function (k, r) { return cell(tab, k, r); } };
  }
  function filtered(t) {
    var s = state(), q = s.q.trim().toLowerCase(), fk = M[tab] && M[tab].filter;
    return t.rows.filter(function (r) {
      if (s.f && String(r[fk]) !== s.f) return false;
      return !q || t.cols.concat(['message', 'notes']).some(function (k) { return String(t.cell(k, r) || '').toLowerCase().indexOf(q) > -1; });
    }).sort(function (a, b) {
      var x = a[s.sort], y = b[s.sort];
      if (x == null || x === '') return 1; if (y == null || y === '') return -1;
      return (typeof x === 'number' && typeof y === 'number' ? x - y : String(t.cell(s.sort, a)).length && /date|_at|last/.test(s.sort) ? String(x).localeCompare(String(y)) : String(t.cell(s.sort, a)).localeCompare(String(t.cell(s.sort, b)), 'en', { numeric: true })) * s.dir;
    });
  }
  function table() {
    var t = shape(), s = state(), rows = filtered(t), pages = Math.max(1, Math.ceil(rows.length / PAGE));
    s.page = Math.min(s.page, pages - 1);
    var edit = !!M[tab];
    $('list').innerHTML = rows.length ? '<div class="wrap"><table><thead><tr>' + t.cols.map(function (k) { return '<th data-sort="' + k + '">' + t.head(k) + (s.sort === k ? (s.dir > 0 ? ' ▲' : ' ▼') : '') + '</th>'; }).join('') + '<th>Actions</th></tr></thead><tbody>' +
      rows.slice(s.page * PAGE, (s.page + 1) * PAGE).map(function (r) {
        var act = edit ? '<button data-act="edit" data-id="' + r.id + '">Edit</button><button class="danger" data-act="del" data-id="' + r.id + '">Delete</button>' : '';
        if (tab === 'leads' && r.status !== 'converted') act += '<button data-act="convert" data-id="' + r.id + '">Convert</button>';
        if (tab === 'tasks' && r.status === 'open') act += '<button data-act="done" data-id="' + r.id + '">Done</button>';
        var ph = String(r.phone || '').replace(/\D/g, '');
        if (ph.length >= 10) act += '<a class="btn" style="padding:4px 9px;font-size:12px" target="_blank" rel="noopener" href="https://wa.me/' + (ph.length === 10 ? '91' + ph : ph) + '">WhatsApp</a>';
        return '<tr>' + t.cols.map(function (k) { return '<td>' + esc(t.cell(k, r)) + '</td>'; }).join('') + '<td><div class="act">' + act + '</div></td></tr>';
      }).join('') + '</tbody></table></div>' : '<div class="msg">Nothing to show.</div>';
    $('pager').innerHTML = '<button data-act="prev"' + (s.page ? '' : ' disabled') + '>‹ Previous</button><span>Page ' + (s.page + 1) + ' of ' + pages + ' · ' + rows.length + ' record(s)</span><button data-act="next"' + (s.page < pages - 1 ? '' : ' disabled') + '>Next ›</button>';
  }
  function render() {
    alerts();
    var tabs = [['overview', 'Overview'], ['customers', 'Customers']].concat(Object.keys(M).map(function (k) { return [k, M[k].title]; }));
    $('tabs').innerHTML = tabs.map(function (t) { return '<button data-tab="' + t[0] + '"' + (tab === t[0] ? ' class="on"' : '') + '>' + t[1] + '</button>'; }).join('');
    if (tab === 'overview') { $('view').innerHTML = overview(); return; }
    var s = state(), m = M[tab], opts = '';
    if (m) {
      var values = (field(tab, m.filter) || [])[3] || Array.from(new Set((D[tab] || []).map(function (r) { return r[m.filter]; }).filter(Boolean)));
      if (tab === 'activities') values = values.concat('system');
      opts = '<select id="flt" aria-label="Filter"><option value="">All</option>' + values.map(function (v) { return '<option' + (s.f === v ? ' selected' : '') + '>' + esc(v) + '</option>'; }).join('') + '</select>';
    }
    $('view').innerHTML = '<div class="bar"><input id="q" type="search" placeholder="Search" aria-label="Search" value="' + esc(s.q) + '">' + opts +
      (m ? '<button class="solid" data-act="add">+ Add</button>' : '') + '<button data-act="export">Export Excel</button>' +
      (m && tab !== 'activities' ? '<button data-act="import">Import Excel</button><button data-act="template">Template</button><input type="file" id="file" accept=".xlsx" hidden>' : '') + '</div><div id="list"></div><div class="bar" id="pager"></div>';
    table();
  }

  /* ---- validation shared by the form and the import ---- */
  function clean(mod, raw) {
    var out = {}, bad = [];
    M[mod].fields.forEach(function (f) {
      var k = f[0], label = f[1].replace('*', ''), v = String(raw[k] == null ? '' : raw[k]).trim(), type = f[2];
      if (!v) { if (/\*$/.test(f[1])) bad.push(label + ' is required'); out[k] = type === 'number' ? 0 : type === 'select' ? f[3][0] : null; return; }
      if (type === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) bad.push(label + ' is not a valid email');
      if (type === 'tel' && !/^\+?[\d\s-]{10,16}$/.test(v)) bad.push(label + ' must be 10 digits or more');
      if (type === 'number') { if (!(Number(v) >= 0)) bad.push(label + ' must be 0 or more'); v = Number(v); }
      if (type === 'date') { if (/^\d{5}$/.test(v)) v = new Date(Date.UTC(1899, 11, 30) + v * 86400000).toISOString().slice(0, 10); if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || isNaN(Date.parse(v))) bad.push(label + ' must be YYYY-MM-DD'); }
      if (type === 'select') { v = v.toLowerCase(); if (f[3].indexOf(v) < 0) bad.push(label + ' must be one of: ' + f[3].join(', ')); }
      out[k] = v;
    });
    return { row: out, errors: bad };
  }
  function openForm(rec) {
    var m = M[tab], form = $('form');
    form.dataset.id = rec ? rec.id : '';
    form.innerHTML = '<h2>' + (rec ? 'Edit ' : 'Add ') + esc(m.title) + '</h2><div id="ferr"></div>' + m.fields.map(function (f) {
      var k = f[0], v = rec ? rec[k] : '', a = ' id="x_' + k + '" name="' + k + '"', input;
      if (f[2] === 'select') input = '<select' + a + '>' + f[3].map(function (o) { return '<option' + (v === o ? ' selected' : '') + '>' + o + '</option>'; }).join('') + '</select>';
      else if (f[2] === 'ref') input = '<select' + a + '><option value="">None</option>' + (D[f[3]] || []).map(function (o) { return '<option value="' + o.id + '"' + (v === o.id ? ' selected' : '') + '>' + esc(o.name || o.title) + '</option>'; }).join('') + '</select>';
      else if (f[2] === 'area') input = '<textarea' + a + ' rows="3" maxlength="' + (k === 'summary' ? 500 : 2000) + '">' + esc(v) + '</textarea>';
      else input = '<input' + a + ' type="' + (f[2] || 'text') + '" maxlength="150"' + (f[2] === 'number' ? ' min="0" step="any"' : '') + ' value="' + esc(v) + '">';
      return '<label for="x_' + k + '">' + f[1] + '</label>' + input;
    }).join('') + '<div class="bar"><button class="solid" type="submit">Save</button><button type="button" data-act="cancel">Cancel</button></div>';
    $('dlg').showModal();
  }
  function fail(r) { if (r.error) alert('Could not save: ' + r.error.message); return !!r.error; }

  $('form').addEventListener('submit', async function (e) {
    e.preventDefault();
    var c = clean(tab, Object.fromEntries(new FormData(this))), id = this.dataset.id;
    if (c.errors.length) { $('ferr').innerHTML = '<div class="msg bad">' + c.errors.map(esc).join('<br>') + '</div>'; return; }
    var t = sb.from(M[tab].table), r = id ? await t.update(c.row).eq('id', id) : await t.insert([c.row]);
    if (fail(r)) return;
    $('dlg').close(); await load();
  });

  async function act(a, id) {
    var rec = (D[tab] || []).filter(function (r) { return r.id === id; })[0], s = state();
    if (a === 'add') return openForm();
    if (a === 'edit') return openForm(rec);
    if (a === 'cancel') return $('dlg').close();
    if (a === 'prev') { s.page--; return table(); }
    if (a === 'next') { s.page++; return table(); }
    if (a === 'del') { if (!confirm('Delete "' + (rec.name || rec.title || rec.summary) + '"? This cannot be undone.')) return; if (fail(await sb.from(M[tab].table).delete().eq('id', id))) return; return load(); }
    if (a === 'done') { if (fail(await sb.from('crm_tasks').update({ status: 'done' }).eq('id', id))) return; return load(); }
    if (a === 'convert') {
      if (!confirm('Create a contact and a deal from this lead?')) return;
      var c = await sb.from('crm_contacts').insert([{ name: rec.name, phone: rec.phone, email: rec.email, type: 'customer' }]).select().single();
      if (fail(c)) return;
      if (fail(await sb.from('crm_deals').insert([{ title: 'Enquiry from ' + rec.name, contact_id: c.data.id, notes: rec.message }]))) return;
      if (fail(await sb.from('crm_leads').update({ status: 'converted' }).eq('id', id))) return;
      return load();
    }
    if (a === 'export') { var t = shape(); return VPX.download('vimal-crm-' + tab, filtered(t).map(function (r) { var o = {}; t.cols.concat(M[tab] ? M[tab].fields.map(function (f) { return f[0]; }) : []).forEach(function (k) { o[t.head(k)] = k === 'value' || k === 'spent' ? Number(r[k] || 0) : t.cell(k, r); }); return o; })); }
    if (a === 'template') return VPX.download('vimal-crm-' + tab + '-template', [M[tab].fields.filter(function (f) { return f[2] !== 'ref'; }).map(function (f) { return f[1].replace('*', ''); }), M[tab].fields.filter(function (f) { return f[2] !== 'ref'; }).map(function (f) { return f[2] === 'select' ? f[3][0] : /\*$/.test(f[1]) ? 'Example (delete this row)' : ''; })]);
    if (a === 'import') return $('file').click();
  }
  async function importFile(file) {
    try {
      if (file.size > 2 * 1024 * 1024) throw new Error('The file must be under 2 MB.');
      var grid = await VPX.read(await file.arrayBuffer()), fields = M[tab].fields.filter(function (f) { return f[2] !== 'ref'; });
      var keys = (grid[0] || []).map(function (h) { var f = fields.filter(function (x) { return x[1].replace('*', '').toLowerCase() === String(h).trim().toLowerCase(); })[0]; return f && f[0]; });
      if (grid.length < 2) throw new Error('The file has no data rows.');
      if (grid.length > 501) throw new Error('Import at most 500 rows at a time.');
      var rows = [], bad = [];
      grid.slice(1).forEach(function (g, i) {
        var raw = {}; keys.forEach(function (k, j) { if (k) raw[k] = g[j]; });
        var c = clean(tab, raw); if (c.errors.length) bad.push('Row ' + (i + 2) + ': ' + c.errors.join('; '));
        M[tab].fields.forEach(function (f) { if (f[2] === 'ref') delete c.row[f[0]]; });
        rows.push(c.row);
      });
      if (bad.length) throw new Error('Nothing was imported.\n' + bad.slice(0, 10).join('\n'));
      if (!confirm('Import ' + rows.length + ' record(s)?')) return;
      var r = await sb.from(M[tab].table).insert(rows); if (fail(r)) return;
      await load();
    } catch (e) { alert(e.message); }
  }

  document.addEventListener('click', function (e) {
    var t = e.target.closest('[data-tab]'); if (t) { tab = t.dataset.tab; return render(); }
    var h = e.target.closest('[data-sort]'); if (h) { var s = state(); s.dir = s.sort === h.dataset.sort ? -s.dir : 1; s.sort = h.dataset.sort; return table(); }
    var a = e.target.closest('[data-act]'); if (a) act(a.dataset.act, a.dataset.id);
  });
  document.addEventListener('input', function (e) { var s = state(); if (e.target.id === 'q') { s.q = e.target.value; s.page = 0; table(); } if (e.target.id === 'flt') { s.f = e.target.value; s.page = 0; table(); } });
  document.addEventListener('change', function (e) { if (e.target.id === 'file' && e.target.files[0]) { importFile(e.target.files[0]); e.target.value = ''; } });
  $('logout').onclick = async function () { await sb.auth.signOut(); location.replace('login.html'); };

  (async function () {
    var u = (await sb.auth.getUser()).data.user;
    if (!u) return location.replace('login.html');
    var role = await sb.from('user_roles').select('role').eq('user_id', u.id).eq('role', 'admin').maybeSingle();
    if (role.error || !role.data) { $('view').innerHTML = '<div class="msg bad">Access denied. Admins only.</div>'; return; }
    $('who').textContent = u.email;
    await load();
  })();
})();
