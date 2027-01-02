#!/usr/bin/env node
'use strict';
/*
  Vimal Treasure Hunt: integration patcher.
  Run from your project root (the folder that contains index.html and server/):

      node scripts/treasure-apply-integration.js --dry-run     # show what WOULD change (changes nothing)
      node scripts/treasure-apply-integration.js               # apply
      node scripts/treasure-apply-integration.js --revert      # undo exactly what this script added
      node scripts/treasure-apply-integration.js --status      # report which pages / files are integrated

  It makes only small, exact-string insertions (no rewriting). It is idempotent: running it twice changes nothing the second time.
  Before the first change to any file, the original is copied to  .treasure-backup/<same path>.
*/
const fs = require('fs'), path = require('path');
const ROOT = process.cwd();
const args = new Set(process.argv.slice(2));
const DRY = args.has('--dry-run'), REVERT = args.has('--revert'), STATUS = args.has('--status');
const TAG = '<script src="/js/treasure-hunt.js?v=1" defer></script>';
const BACKUP = path.join(ROOT, '.treasure-backup');

if (!fs.existsSync(path.join(ROOT, 'server', 'router.js')) || !fs.existsSync(path.join(ROOT, 'index.html'))) {
  console.error('Run this from the Vimal27 project root (where index.html and server/router.js are).'); process.exit(1);
}
for (const need of ['server/treasure/public.js', 'server/treasure/admin.js', 'server/admin-ui/treasure-admin.js', 'js/treasure-hunt.js', 'css/treasure-hunt.css', 'treasure-gifts.html', 'api/treasure/[...route].js']) {
  if (!fs.existsSync(path.join(ROOT, need))) { console.error('Missing new file: ' + need + '. Extract the whole Treasure Hunt ZIP into the project root first.'); process.exit(1); }
}

const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
function backup(f) {
  const dest = path.join(BACKUP, f); if (fs.existsSync(dest)) return;
  fs.mkdirSync(path.dirname(dest), { recursive: true }); fs.copyFileSync(path.join(ROOT, f), dest);
}
const report = { changed: [], already: [], reverted: [], missing: [] };

// ---- 1. exact-string edits in the owner console (3 small insertions in router.js, 1 in admin.js, 1 in app.html)
const EDITS = [
  { file: 'server/router.js', find: "const catalog = require('./catalog');",
    add: "\nconst treasureAdmin = require('./treasure/admin');   // treasure-hunt" },
  { file: 'server/router.js', find: "  const log = (action, detail) => A.audit(req, action, detail);\n",
    add: "  if (seg[0] === 'treasure') return treasureAdmin.handle({ req, res, s, seg, q, body, ok, log, m });   // treasure-hunt (owner-only: runs after session + CSRF checks)\n" },
  { file: 'server/router.js', find: "'toys-page', 'payments', 'sellers', 'settings']);",
    replace: "'toys-page', 'payments', 'sellers', 'settings', 'treasure-hunt']);" },
  { file: 'server/router.js', find: "'assets/admin.css': 'text/css; charset=utf-8' };",
    replace: "'assets/admin.css': 'text/css; charset=utf-8', 'assets/treasure-admin.js': 'text/javascript; charset=utf-8' };" },
  { file: 'server/admin-ui/admin.js', find: "  function route() {\n",
    before: "  window.VimalAdmin = { api: api, esc: esc, inr: inr, dt: dt, toast: toast, pill: pill, table: table, modal: modal, closeModal: closeModal, busy: busy, view: view, NAV: NAV, ROUTES: ROUTES };   // treasure-hunt\n" },
  { file: 'server/admin-ui/app.html', find: '<script src="/admin/assets/admin.js"></script>',
    add: '<script src="/admin/assets/treasure-admin.js"></script>' }
];
function planEdit(e) {
  const txt = read(e.file);
  let from = e.find, to;
  if (e.add !== undefined) to = e.find + e.add; else if (e.before !== undefined) to = e.before + e.find; else to = e.replace;
  return { txt, from, to };
}
for (const e of EDITS) {
  if (!fs.existsSync(path.join(ROOT, e.file))) { report.missing.push(e.file); continue; }
  const { txt, from, to } = planEdit(e);
  if (REVERT) {
    if (txt.includes(to) && to !== from) { if (!DRY) fs.writeFileSync(path.join(ROOT, e.file), txt.replace(to, from)); report.reverted.push(e.file); }
    continue;
  }
  if (txt.includes(to)) { report.already.push(e.file); continue; }
  if (STATUS) { report.missing.push(e.file + ' (not integrated)'); continue; }
  const n = txt.split(from).length - 1;
  if (n !== 1) { console.error('Cannot patch ' + e.file + ': expected exactly 1 match for the anchor, found ' + n + '. Your file differs from the one this patch was written for; see TREASURE-HUNT-INSTALLATION.md "Manual patch".'); process.exit(2); }
  if (!DRY) { backup(e.file); fs.writeFileSync(path.join(ROOT, e.file), txt.replace(from, () => to)); }
  report.changed.push(e.file);
}

// ---- 2. vercel.json: block the install guide from being downloaded (same pattern you already use for other docs)
(function vercel() {
  const f = 'vercel.json'; if (!fs.existsSync(path.join(ROOT, f))) return;
  const txt = read(f); let j; try { j = JSON.parse(txt); } catch (e) { console.warn('vercel.json is not valid JSON; skipped'); return; }
  const wanted = ['/TREASURE-HUNT-INSTALLATION.md', '/.env.treasure.example'].map((s) => ({ source: s, destination: '/', permanent: false }));
  const has = (s) => (j.redirects || []).some((r) => r.source === s);
  if (REVERT) { const before = (j.redirects || []).length; j.redirects = (j.redirects || []).filter((r) => !wanted.some((w) => w.source === r.source)); if (j.redirects.length !== before) { if (!DRY) fs.writeFileSync(path.join(ROOT, f), JSON.stringify(j, null, 2)); report.reverted.push(f); } return; }
  const missing = wanted.filter((w) => !has(w.source)); if (!missing.length) { report.already.push(f); return; }
  if (STATUS) { report.missing.push(f + ' (not integrated)'); return; }
  if (JSON.stringify(JSON.parse(txt), null, 2) !== txt.replace(/\r\n/g, '\n')) { console.warn('vercel.json has custom formatting; add these redirects by hand: ' + missing.map((m) => m.source).join(', ')); return; }
  const at = (j.redirects || []).findIndex((r) => r.source === '/DEPLOY-ADMIN-PORTAL.md'); const idx = at >= 0 ? at + 1 : j.redirects.length;
  j.redirects.splice(idx, 0, ...missing);
  if (!DRY) { backup(f); fs.writeFileSync(path.join(ROOT, f), JSON.stringify(j, null, 2) + (txt.endsWith('\n') ? '\n' : '')); }
  report.changed.push(f);
})();

// ---- 3. storefront pages: one <script defer> tag before </body>
const SKIP = new Set(['cart', 'checkout', 'order-checkout', 'success', 'my-orders', 'bill', 'login', 'signup', 'seller-login', 'seller-signup', 'seller-dashboard',
  'seller-terms', 'treasure-gifts', 'search-results', 'wishlist', 'terms-conditions', 'privacy-policy', 'shipping-policy', 'return-refund-policy', 'cancellation-policy', 'pet-purchase-policy']);
let pagesChanged = 0, pagesAlready = 0, pagesSkipped = [];
for (const name of fs.readdirSync(ROOT).filter((n) => n.endsWith('.html')).sort()) {
  const base = name.replace(/\.html$/, ''); const txt = read(name);
  if (SKIP.has(base) || base.startsWith('admin-') || !/navbar\.js/.test(txt) || !/<\/body>/i.test(txt)) { pagesSkipped.push(name); continue; }
  const has = txt.includes('js/treasure-hunt.js');
  if (REVERT) { if (has) { const eol = txt.includes('\r\n') ? '\r\n' : '\n'; const out = txt.replace(TAG + eol, '').replace(TAG, ''); if (!DRY) fs.writeFileSync(path.join(ROOT, name), out); pagesChanged++; } continue; }
  if (has) { pagesAlready++; continue; }
  if (STATUS) { pagesSkipped.push(name + ' (not integrated)'); continue; }
  const eol = txt.includes('\r\n') ? '\r\n' : '\n'; const i = txt.toLowerCase().lastIndexOf('</body>');
  if (!DRY) { backup(name); fs.writeFileSync(path.join(ROOT, name), txt.slice(0, i) + TAG + eol + txt.slice(i)); }
  pagesChanged++;
}

const verb = DRY ? 'would be ' : '';
console.log((REVERT ? 'REVERT' : STATUS ? 'STATUS' : 'APPLY') + (DRY ? ' (dry run, nothing written)' : ''));
if (!REVERT) { console.log('  console / config files ' + verb + 'changed: ' + ([...new Set(report.changed)].join(', ') || 'none')); console.log('  already integrated: ' + ([...new Set(report.already)].join(', ') || 'none')); }
else console.log('  console / config files ' + verb + 'reverted: ' + ([...new Set(report.reverted)].join(', ') || 'none'));
console.log('  storefront pages ' + verb + (REVERT ? 'reverted' : 'changed') + ': ' + pagesChanged + (REVERT ? '' : '   already integrated: ' + pagesAlready));
if (STATUS) console.log('  not integrated / skipped: ' + pagesSkipped.length + ' (' + pagesSkipped.slice(0, 8).join(', ') + (pagesSkipped.length > 8 ? ', …' : '') + ')');
