/* Small dependency-free Excel (.xlsx) writer and reader. Text is written as text cells, so values
   that start with = + - @ can never run as formulas. */
(function (root) {
  'use strict';
  var enc = new TextEncoder(), table = [];
  for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; table[n] = c >>> 0; }
  function crc(b) { var c = 0xFFFFFFFF; for (var i = 0; i < b.length; i++) c = table[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
  function zip(files) {
    var parts = [], central = [], off = 0;
    function head(len) { var a = new Uint8Array(len); return { a: a, v: new DataView(a.buffer) }; }
    files.forEach(function (f) {
      var name = enc.encode(f[0]), data = enc.encode(f[1]), sum = crc(data);
      var l = head(30); l.v.setUint32(0, 0x04034b50, true); l.v.setUint16(4, 20, true); l.v.setUint32(14, sum, true);
      l.v.setUint32(18, data.length, true); l.v.setUint32(22, data.length, true); l.v.setUint16(26, name.length, true);
      var d = head(46); d.v.setUint32(0, 0x02014b50, true); d.v.setUint16(4, 20, true); d.v.setUint16(6, 20, true); d.v.setUint32(16, sum, true);
      d.v.setUint32(20, data.length, true); d.v.setUint32(24, data.length, true); d.v.setUint16(28, name.length, true); d.v.setUint32(42, off, true);
      parts.push(l.a, name, data); central.push(d.a, name); off += 30 + name.length + data.length;
    });
    var size = central.reduce(function (s, a) { return s + a.length; }, 0), e = head(22);
    e.v.setUint32(0, 0x06054b50, true); e.v.setUint16(8, files.length, true); e.v.setUint16(10, files.length, true);
    e.v.setUint32(12, size, true); e.v.setUint32(16, off, true);
    return parts.concat(central, [e.a]);
  }
  function x(s) { return String(s).replace(/[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function col(i) { var s = ''; for (i++; i; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + (i - 1) % 26) + s; return s; }
  /* rows: array of objects, or array of arrays with the header first */
  function build(rows, sheet) {
    if (rows.length && !Array.isArray(rows[0])) {
      var keys = []; rows.forEach(function (r) { Object.keys(r).forEach(function (k) { if (keys.indexOf(k) < 0) keys.push(k); }); });
      rows = [keys].concat(rows.map(function (r) { return keys.map(function (k) { return r[k]; }); }));
    }
    var xml = rows.map(function (r, i) {
      return '<row r="' + (i + 1) + '">' + r.map(function (v, j) {
        var ref = ' r="' + col(j) + (i + 1) + '"';
        if (v === null || v === undefined || v === '') return '';
        if (typeof v === 'number' && isFinite(v)) return '<c' + ref + '><v>' + v + '</v></c>';
        if (typeof v === 'object') v = JSON.stringify(v);
        return '<c' + ref + ' t="inlineStr"' + (i ? '' : ' s="1"') + '><is><t xml:space="preserve">' + x(String(v).slice(0, 32767)) + '</t></is></c>';
      }).join('') + '</row>';
    }).join('');
    var ns = 'http://schemas.openxmlformats.org/', ct = 'application/vnd.openxmlformats-officedocument.spreadsheetml.';
    return zip([
      ['[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="' + ns + 'package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="' + ct + 'sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="' + ct + 'worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="' + ct + 'styles+xml"/></Types>'],
      ['_rels/.rels', '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="' + ns + 'package/2006/relationships"><Relationship Id="rId1" Type="' + ns + 'officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
      ['xl/workbook.xml', '<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="' + ns + 'spreadsheetml/2006/main" xmlns:r="' + ns + 'officeDocument/2006/relationships"><sheets><sheet name="' + x((sheet || 'Data').replace(/[\\\/?*\[\]:]/g, ' ').slice(0, 31)) + '" sheetId="1" r:id="rId1"/></sheets></workbook>'],
      ['xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="' + ns + 'package/2006/relationships"><Relationship Id="rId1" Type="' + ns + 'officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="' + ns + 'officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'],
      ['xl/styles.xml', '<?xml version="1.0" encoding="UTF-8"?><styleSheet xmlns="' + ns + 'spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf/><xf fontId="1" applyFont="1"/></cellXfs></styleSheet>'],
      ['xl/worksheets/sheet1.xml', '<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="' + ns + 'spreadsheetml/2006/main"><sheetData>' + xml + '</sheetData></worksheet>']
    ]);
  }
  function download(filename, rows) {
    if (!rows || !rows.length) { alert('No data to export.'); return; }
    var name = filename.replace(/\.(csv|xlsx)$/i, '') + '.xlsx';
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(build(rows, name.slice(0, -5)), { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
  }
  /* reads the first worksheet into an array of rows of strings */
  async function read(buffer) {
    var u = new Uint8Array(buffer), v = new DataView(buffer), e = u.length - 22;
    while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) throw new Error('This is not a valid .xlsx file.');
    var files = {}, p = v.getUint32(e + 16, true);
    for (var i = 0; i < v.getUint16(e + 10, true); i++) {
      var nl = v.getUint16(p + 28, true), lo = v.getUint32(p + 42, true);
      files[new TextDecoder().decode(u.subarray(p + 46, p + 46 + nl))] = { m: v.getUint16(p + 10, true), size: v.getUint32(p + 20, true), start: lo + 30 + v.getUint16(lo + 26, true) + v.getUint16(lo + 28, true) };
      p += 46 + nl + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
    }
    async function text(n) {
      var f = files[n]; if (!f) return '';
      var d = u.slice(f.start, f.start + f.size);
      if (f.m === 0) return new TextDecoder().decode(d);
      return new Response(new Blob([d]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
    }
    function xml(s) { return new DOMParser().parseFromString(s, 'application/xml'); }
    var all = function (node, tag) { return Array.from(node.getElementsByTagName(tag)); };
    var shared = all(xml(await text('xl/sharedStrings.xml') || '<a/>'), 'si').map(function (si) { return all(si, 't').map(function (t) { return t.textContent; }).join(''); });
    var sheet = Object.keys(files).filter(function (n) { return /^xl\/worksheets\/.*\.xml$/.test(n); }).sort()[0];
    if (!sheet) throw new Error('No worksheet found.');
    return all(xml(await text(sheet)), 'row').map(function (row) {
      var out = [];
      all(row, 'c').forEach(function (c) {
        var letters = (c.getAttribute('r') || '').replace(/\d/g, ''), at = out.length;
        if (letters) at = letters.split('').reduce(function (s, ch) { return s * 26 + ch.charCodeAt(0) - 64; }, 0) - 1;
        if (at > 200) return;
        var t = c.getAttribute('t'), val = t === 'inlineStr' ? all(c, 't').map(function (n) { return n.textContent; }).join('') : (all(c, 'v')[0] || {}).textContent || '';
        out[at] = t === 's' ? shared[+val] || '' : val;
      });
      return Array.from(out, function (z) { return z === undefined ? '' : z; });
    }).filter(function (r) { return r.some(function (z) { return String(z).trim(); }); });
  }
  root.VPX = { build: build, download: download, read: read };
})(typeof window !== 'undefined' ? window : globalThis);
