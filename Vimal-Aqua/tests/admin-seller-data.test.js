const test = require('node:test');
const assert = require('node:assert');
const { buildSellers } = require('../js/admin-seller-data.js');

test('one row per auth user id, every status kept', () => {
  const profiles = [
    { id: 'a', shop_name: 'A', verification_status: 'approved' },
    { id: 'b', shop_name: 'B', verification_status: 'pending' },
    { id: 'c', shop_name: 'C', verification_status: 'suspended' },
    { id: 'd', shop_name: 'D' },
    { id: 'x' }                                   // customer, not a seller
  ];
  const apps = [
    { id: '1', user_id: 'a', status: 'pending' },
    { id: '2', user_id: 'b', status: 'approved' },
    { id: '3', user_id: 'd', status: 'rejected' },
    { id: '4', user_id: 'd', status: 'pending' }, // older duplicate
    { id: '5', user_id: 'e', shop_name: 'E', status: 'pending' }
  ];
  const rows = buildSellers(profiles, apps);
  assert.deepStrictEqual(rows.map(r => [r.id, r.seller_status]),
    [['a', 'approved'], ['b', 'approved'], ['c', 'suspended'], ['d', 'rejected'], ['e', 'pending']]);
  assert.strictEqual(rows[4].status_note, 'No seller profile');
});

test('conflicting records are flagged, inputs untouched', () => {
  const profiles = [{ id: 'a', shop_name: 'A', verification_status: 'approved' }];
  const rows = buildSellers(profiles, [{ user_id: 'a', status: 'rejected' }]);
  assert.strictEqual(rows[0].status_note, 'Application says rejected');
  assert.ok(!('seller_status' in profiles[0]));
});

test('shop details come from the application (live schema)', () => {
  const rows = buildSellers([{ id: 'a', full_name: null, phone: null }],
    [{ id: '1', user_id: 'a', shop_name: 'Live', owner_name: 'O', phone: '9', status: 'approved' }]);
  assert.deepStrictEqual([rows[0].shop_name, rows[0].owner_name, rows[0].phone, rows[0].seller_status], ['Live', 'O', '9', 'approved']);
});
