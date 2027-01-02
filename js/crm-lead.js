/* Saves website enquiries as CRM leads. Visitors can only add; they can never read leads. */
(function () {
  'use strict';
  function save(lead) {
    if (!window.supabaseClient && typeof supabaseClient === 'undefined') return Promise.resolve({ error: new Error('offline') });
    return supabaseClient.from('crm_leads').insert([lead]);
  }
  /* contact page: the existing email send is unchanged; a copy is saved as a lead */
  var mail = window.sendMail, field = document.getElementById('subject');
  if (mail && field) window.sendMail = function () {
    var v = function (id) { return document.getElementById(id).value.trim(); };
    if (v('name') && v('email') && v('message'))
      save({ name: v('name').slice(0, 120), email: v('email').slice(0, 150), phone: v('phone').slice(0, 20), message: (v('subject') + ': ' + v('message')).slice(0, 2000), source: 'website' }).then(function (r) { if (r.error) console.warn('Lead not saved:', r.error.message); });
    return mail.apply(this, arguments);
  };
})();
