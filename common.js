// Shared by the converter and the passport photo maker
const $ = id => document.getElementById(id);
const loadImage = url => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('unreadable')); i.src = url; });
const blobOf = (c, type, q) => new Promise((ok, no) => c.toBlob(b => !b ? no(new Error('This browser ran out of memory. Try a smaller size.')) : b.type !== type ? no(new Error('This browser can’t save that format.')) : ok(b), type, q));
const bytes = async b => new Uint8Array(await b.arrayBuffer());
function toPdf(pages) {
  const enc = new TextEncoder(), parts = [], at = [];
  let len = 0;
  const put = d => { const b = typeof d === 'string' ? enc.encode(d) : d; parts.push(b); len += b.length; };
  const obj = (n, ...body) => { at[n] = len; put(`${n} 0 obj\n`); body.forEach(put); put('\nendobj\n'); };
  put('%PDF-1.4\n');
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}] >>`);
  pages.forEach((p, i) => {
    // 96 pixels to the inch unless told otherwise, within the largest page a PDF allows
    const n = 3 + i * 3, k = Math.min(72 / (p.dpi || 96), 14400 / Math.max(p.w, p.h)), w = (p.w * k).toFixed(2), h = (p.h * k).toFixed(2), draw = `q ${w} 0 0 ${h} 0 0 cm /I Do Q`;
    obj(n, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Contents ${n + 1} 0 R /Resources << /XObject << /I ${n + 2} 0 R >> >> >>`);
    obj(n + 1, `<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`);
    obj(n + 2, `<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpg.length} >>\nstream\n`, p.jpg, '\nendstream');
  });
  const start = len, n = at.length;
  put(`xref\n0 ${n}\n0000000000 65535 f \n${at.slice(1).map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size ${n} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`);
  return new Blob(parts, { type: 'application/pdf' });
}
const size = n => n < 1000 ? n + ' bytes' : n < 1e6 ? (n / 1e3).toFixed(n < 1e4 ? 1 : 0) + ' KB' : (n / 1e6).toFixed(1) + ' MB';
function save(blob, name) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
// Writes the print resolution into a JPG, so it comes out at the right size on paper
async function withDpi(blob, dpi) {
  const b = await bytes(blob);
  if (b[2] !== 0xff || b[3] !== 0xe0 || b[6] !== 0x4a) return blob;
  b[13] = 1; b[14] = b[16] = dpi >> 8; b[15] = b[17] = dpi & 255;
  return new Blob([b], { type: 'image/jpeg' });
}
const CRC = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ n >>> 1 : n >>> 1; return n; });
async function zip(list) {
  const parts = [], dir = [], enc = new TextEncoder(), now = new Date();
  const time = now.getHours() << 11 | now.getMinutes() << 5 | now.getSeconds() >> 1, date = now.getFullYear() - 1980 << 9 | now.getMonth() + 1 << 5 | now.getDate();
  let at = 0, dirLen = 0;
  for (const { name, blob } of list) {
    const n = enc.encode(name), d = await bytes(blob);
    let crc = -1; for (let i = 0; i < d.length; i++) crc = CRC[(crc ^ d[i]) & 255] ^ crc >>> 8; crc = ~crc >>> 0;
    const common = v => { v.setUint16(2, 0x800, true); v.setUint16(6, time, true); v.setUint16(8, date, true); v.setUint32(10, crc, true); v.setUint32(14, d.length, true); v.setUint32(18, d.length, true); v.setUint16(22, n.length, true); v.setUint16(0, 20, true); };
    const l = new Uint8Array(30), c = new Uint8Array(46);
    new DataView(l.buffer).setUint32(0, 0x04034b50, true); common(new DataView(l.buffer, 4));
    const cv = new DataView(c.buffer); cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); common(new DataView(c.buffer, 6)); cv.setUint32(42, at, true);
    parts.push(l, n, d); dir.push(c, n); at += 30 + n.length + d.length; dirLen += 46 + n.length;
  }
  const e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, list.length, true); e.setUint16(10, list.length, true); e.setUint32(12, dirLen, true); e.setUint32(16, at, true);
  return new Blob([...parts, ...dir, e], { type: 'application/zip' });
}
