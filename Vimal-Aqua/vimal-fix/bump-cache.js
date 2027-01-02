// Run from the project root:  node bump-cache.js
// Adds/updates ?v=<number> on the vimal27-enhancements.js script tag of every .html page,
// so browsers and Cloudflare fetch the new file instead of an old cached copy.
const fs = require('fs');
const path = require('path');
const v = Date.now();
const skip = new Set(['node_modules', '.git', 'android-app', '.treasure-backup']);
let changed = 0;
(function walk(dir) {
  for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
    if (f.isDirectory()) { if (!skip.has(f.name)) walk(path.join(dir, f.name)); continue; }
    if (!f.name.endsWith('.html')) continue;
    const p = path.join(dir, f.name);
    const s = fs.readFileSync(p, 'utf8');
    const t = s.replace(/(js\/vimal27-enhancements\.js)(\?v=[^"']*)?(["'])/g, '$1?v=' + v + '$3');
    if (t !== s) { fs.writeFileSync(p, t); changed++; }
  }
})('.');
console.log('Updated ' + changed + ' pages with ?v=' + v);
