const $ = id => document.getElementById(id);
const NS = 'http://www.w3.org/2000/svg';
const FORMATS = {
  png: ['PNG', 'image/png', 'Keeps every pixel. Good for screenshots and see-through pictures.'],
  jpg: ['JPG', 'image/jpeg', 'Small files that open everywhere. Best for photos.'],
  webp: ['WebP', 'image/webp', 'Usually the smallest. Made for websites.'],
  svg: ['SVG', 'image/svg+xml', 'Redraws the picture as shapes that stay sharp at any size.'],
  pdf: ['PDF', 'application/pdf', 'One picture per page, ready to print or send.'],
  ico: ['ICO', 'image/x-icon', 'A browser tab icon holding 16, 32, 48 and 256 pixel sizes.'],
  bmp: ['BMP', 'image/bmp', 'A large, simple format for older Windows programs.']
};
const MAX_SIDE = 12000, MAX_AREA = 40e6;
let files = [], current = null, turn = 0, flipX = false, flipY = false, version = 0, working = false, nextId = 1;

/* ---------- Reading pictures ---------- */
const loadImage = url => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('unreadable')); i.src = url; });
function sizedSvg(text, w, h) {
  const root = new DOMParser().parseFromString(text, 'image/svg+xml').documentElement;
  if (root.localName !== 'svg') throw new Error('unreadable');
  const num = v => /^\s*[\d.]+(px)?\s*$/.test(v || '') ? parseFloat(v) : 0;
  const box = (root.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number);
  let ow = num(root.getAttribute('width')), oh = num(root.getAttribute('height'));
  if (box.length === 4 && box[2] > 0 && box[3] > 0) {
    if (ow && !oh) oh = ow * box[3] / box[2]; else if (oh && !ow) ow = oh * box[2] / box[3];
    else if (!ow) { ow = box[2]; oh = box[3]; }
  } else { ow = ow || 300; oh = oh || 150; root.setAttribute('viewBox', `0 0 ${ow} ${oh}`); }
  root.setAttribute('width', w || ow); root.setAttribute('height', h || oh);
  if (!root.getAttribute('xmlns')) root.setAttribute('xmlns', NS);
  return { text: new XMLSerializer().serializeToString(root), w: ow, h: oh };
}
async function addFiles(list) {
  const added = [];
  for (const file of list) {
    const item = { id: nextId++, name: file.name || 'picture.png', size: file.size, file };
    files.push(item); added.push(item);
    try {
      if (file.type === 'image/svg+xml' || /\.svg$/i.test(item.name)) {
        const s = sizedSvg(await file.text());
        item.svg = s.text; item.w = Math.max(1, Math.round(s.w)); item.h = Math.max(1, Math.round(s.h));
        item.url = URL.createObjectURL(new Blob([s.text], { type: 'image/svg+xml' }));
        item.img = await loadImage(item.url);
      } else {
        item.url = URL.createObjectURL(file);
        item.img = await loadImage(item.url);
        item.w = item.img.naturalWidth; item.h = item.img.naturalHeight;
      }
    } catch (e) {
      item.error = /\.hei[cf]$/i.test(item.name) ? 'This browser can’t open HEIC photos. Try Safari.' : 'This file couldn’t be read as a picture.';
    }
  }
  if (!added.length) return;
  current = added.find(f => !f.error) || current || added[0];
  $('start').hidden = true; $('work').hidden = false; $('add').hidden = false;
  refresh();
}

/* ---------- Drawing with the chosen options ---------- */
const format = () => document.querySelector('[name=format]:checked').value;
const opaque = f => ['jpg', 'pdf', 'bmp'].includes(f);
function target(item) {
  const side = turn % 180 !== 0, w = side ? item.h : item.w, h = side ? item.w : item.h;
  const k = $('scale').value === 'custom' ? Math.max(1, Math.min(MAX_SIDE, +$('width').value || w)) / w : +$('scale').value;
  return [Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))];
}
async function draw(item, w, h, fill, grey = $('grey').checked) {
  if (w > MAX_SIDE || h > MAX_SIDE || w * h > MAX_AREA) throw new Error('That size is too big for a browser. Choose a smaller one.');
  const side = turn % 180 !== 0, dw = side ? h : w, dh = side ? w : h;
  let img = item.img, url;
  // SVGs are redrawn at the final size, so they stay sharp when enlarged
  if (item.svg) { url = URL.createObjectURL(new Blob([sizedSvg(item.svg, dw, dh).text], { type: 'image/svg+xml' })); img = await loadImage(url); }
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d', { willReadFrequently: true });
  if (!x) throw new Error('This browser ran out of memory. Try a smaller size.');
  if (fill) { x.fillStyle = fill; x.fillRect(0, 0, w, h); }
  x.imageSmoothingQuality = 'high';
  x.translate(w / 2, h / 2); x.scale(flipX ? -1 : 1, flipY ? -1 : 1); x.rotate(turn * Math.PI / 180);
  x.drawImage(img, -dw / 2, -dh / 2, dw, dh);
  if (url) URL.revokeObjectURL(url);
  if (grey) {
    const d = x.getImageData(0, 0, w, h), p = d.data;
    for (let i = 0; i < p.length; i += 4) p[i] = p[i + 1] = p[i + 2] = p[i] * .2126 + p[i + 1] * .7152 + p[i + 2] * .0722;
    x.putImageData(d, 0, 0);
  }
  return c;
}
const blobOf = (c, type, q) => new Promise((ok, no) => c.toBlob(b => !b ? no(new Error('This browser ran out of memory. Try a smaller size.')) : b.type !== type ? no(new Error('This browser can’t save that format.')) : ok(b), type, q));
const bytes = async b => new Uint8Array(await b.arrayBuffer());

/* ---------- Writing each format ---------- */
let worker, jobs = new Map(), jobId = 0;
function runTrace(image, options) {
  const local = () => new Promise(ok => setTimeout(() => ok(traceImage(image, options)), 20));
  if (worker === undefined) {
    try { worker = new Worker('trace.js'); worker.onmessage = e => { const j = jobs.get(jobId); jobs.delete(jobId); j && (e.data.ok ? j.ok(e.data.ok) : j.no(new Error('This picture couldn’t be traced.'))); }; }
    catch (e) { worker = null; }
  }
  if (!worker) return local();
  return new Promise((ok, no) => {
    jobs.set(++jobId, { ok, no });
    // Opened straight from a folder, browsers block workers, so trace on the page instead
    worker.onerror = () => { worker = null; jobs.clear(); local().then(ok, no); };
    worker.postMessage({ image, options });
  });
}
async function toSvg(item, w, h, fill) {
  const style = $('style').value, plain = !turn && !flipX && !flipY && !fill && !$('grey').checked;
  if (item.svg && plain) return { blob: new Blob([sizedSvg(item.svg, w, h).text], { type: 'image/svg+xml' }), note: 'Already an SVG, so its shapes were kept' };
  const wrap = body => new Blob([`<svg xmlns="${NS}" width="${w}" height="${h}" viewBox="0 0 ${body.w} ${body.h}">\n${body.s}\n</svg>\n`], { type: 'image/svg+xml' });
  if (style === 'embed') {
    const c = await draw(item, w, h, fill), b = await blobOf(c, 'image/png');
    const data = await new Promise(ok => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(b); });
    return { blob: wrap({ w, h, s: `<image width="${w}" height="${h}" href="${data}"/>` }), note: 'The photo is stored inside the SVG' };
  }
  // Trace at a size that is detailed but quick. Tiny pictures are enlarged first for smoother curves
  const k = Math.min(4, (style === 'photo' ? 900 : 1100) / Math.max(w, h));
  const tw = Math.max(1, Math.round(w * (k > 1 ? Math.max(1, Math.floor(k)) : k))), th = Math.max(1, Math.round(h * (k > 1 ? Math.max(1, Math.floor(k)) : k)));
  const c = await draw(item, tw, th, fill), d = c.getContext('2d').getImageData(0, 0, tw, th);
  const r = await runTrace({ width: tw, height: th, data: d.data }, { colors: +$('colours').value, detail: [0, .4, .65, 1, 1.4, 2][+$('detail').value], mono: style === 'mono' });
  return { blob: wrap({ w: tw, h: th, s: r.body }), note: `${r.shapes.toLocaleString()} shapes in ${r.colors} colours` };
}
function toPdf(pages) {
  const enc = new TextEncoder(), parts = [], at = [];
  let len = 0;
  const put = d => { const b = typeof d === 'string' ? enc.encode(d) : d; parts.push(b); len += b.length; };
  const obj = (n, ...body) => { at[n] = len; put(`${n} 0 obj\n`); body.forEach(put); put('\nendobj\n'); };
  put('%PDF-1.4\n');
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}] >>`);
  pages.forEach((p, i) => {
    // 96 pixels to the inch, within the largest page a PDF allows
    const n = 3 + i * 3, k = Math.min(.75, 14400 / Math.max(p.w, p.h)), w = (p.w * k).toFixed(2), h = (p.h * k).toFixed(2), draw = `q ${w} 0 0 ${h} 0 0 cm /I Do Q`;
    obj(n, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Contents ${n + 1} 0 R /Resources << /XObject << /I ${n + 2} 0 R >> >> >>`);
    obj(n + 1, `<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`);
    obj(n + 2, `<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpg.length} >>\nstream\n`, p.jpg, '\nendstream');
  });
  const start = len, n = at.length;
  put(`xref\n0 ${n}\n0000000000 65535 f \n${at.slice(1).map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size ${n} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`);
  return new Blob(parts, { type: 'application/pdf' });
}
async function toIco(item, fill) {
  const [w, h] = target(item), sizes = [16, 32, 48, 256], pics = [];
  for (const s of sizes) {
    const k = s / Math.max(w, h), a = Math.max(1, Math.round(w * k)), b = Math.max(1, Math.round(h * k));
    const c = document.createElement('canvas'); c.width = c.height = s;
    const x = c.getContext('2d');
    if (fill) { x.fillStyle = fill; x.fillRect(0, 0, s, s); }
    x.drawImage(await draw(item, a, b, fill), (s - a) / 2 | 0, (s - b) / 2 | 0);
    pics.push(await bytes(await blobOf(c, 'image/png')));
  }
  const head = new DataView(new ArrayBuffer(6 + 16 * sizes.length));
  head.setUint16(2, 1, true); head.setUint16(4, sizes.length, true);
  let at = head.byteLength;
  pics.forEach((p, i) => {
    const o = 6 + i * 16;
    head.setUint8(o, sizes[i] % 256); head.setUint8(o + 1, sizes[i] % 256); head.setUint16(o + 4, 1, true); head.setUint16(o + 6, 32, true);
    head.setUint32(o + 8, p.length, true); head.setUint32(o + 12, at, true); at += p.length;
  });
  return new Blob([head, ...pics], { type: 'image/x-icon' });
}
function toBmp(c) {
  const { width: w, height: h } = c, src = c.getContext('2d').getImageData(0, 0, w, h).data, row = w * 3 + 3 & ~3, size = 54 + row * h;
  const v = new DataView(new ArrayBuffer(size)), out = new Uint8Array(v.buffer);
  v.setUint16(0, 0x424d); v.setUint32(2, size, true); v.setUint32(10, 54, true); v.setUint32(14, 40, true); v.setInt32(18, w, true); v.setInt32(22, h, true);
  v.setUint16(26, 1, true); v.setUint16(28, 24, true); v.setUint32(34, row * h, true); v.setInt32(38, 3780, true); v.setInt32(42, 3780, true);
  for (let y = 0; y < h; y++) for (let x = 0, o = 54 + (h - 1 - y) * row, i = y * w * 4; x < w; x++, i += 4) { out[o++] = src[i + 2]; out[o++] = src[i + 1]; out[o++] = src[i]; }
  return new Blob([out], { type: 'image/bmp' });
}
async function convert(item) {
  const f = format(), type = FORMATS[f][1], fill = $('fill').checked || opaque(f) ? $('fill-colour').value : null, q = +$('quality').value / 100;
  const [w, h] = target(item);
  if (f === 'svg') return { ...await toSvg(item, w, h, fill), w, h };
  if (f === 'ico') return { blob: await toIco(item, fill), w: 256, h: 256 };
  const c = await draw(item, w, h, fill);
  if (f === 'bmp') return { blob: toBmp(c), w, h };
  if (f === 'pdf') {
    const jpg = await blobOf(c, 'image/jpeg', q), page = { w, h, jpg: await bytes(jpg) };
    return { blob: toPdf([page]), show: jpg, page, w, h };
  }
  return { blob: await blobOf(c, type, q), w, h };
}

/* ---------- Saving ---------- */
const size = n => n < 1000 ? n + ' bytes' : n < 1e6 ? (n / 1e3).toFixed(n < 1e4 ? 1 : 0) + ' KB' : (n / 1e6).toFixed(1) + ' MB';
const outName = (item, ext = format()) => (item.name.replace(/\.[^.]+$/, '') || 'picture') + '.' + ext;
function save(blob, name) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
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

/* ---------- Page ---------- */
const good = () => files.filter(f => !f.error);
const ready = item => item.result && item.version === version;
function show() {
  const list = $('files');
  list.textContent = '';
  for (const item of files) {
    const li = document.createElement('li'), row = document.createElement('button'), pic = document.createElement('img'), text = document.createElement('span'), name = document.createElement('span'), meta = document.createElement('span'), off = document.createElement('button');
    li.className = item === current ? 'on' : ''; row.type = off.type = 'button'; row.className = 'row'; row.setAttribute('aria-pressed', item === current);
    pic.alt = ''; if (!item.error) pic.src = item.url; else pic.style.visibility = 'hidden';
    text.style.minWidth = 0; name.className = 'name'; name.textContent = item.name; meta.className = 'meta';
    const problem = item.error || (item.version === version && item.fail);
    if (problem) { meta.classList.add('bad'); meta.textContent = problem; }
    else meta.textContent = ready(item) ? `${size(item.size)} to ${size(item.result.blob.size)}` : `${size(item.size)}, converting`;
    off.className = 'off'; off.textContent = 'Remove'; off.setAttribute('aria-label', 'Remove ' + item.name);
    row.onclick = () => { if (!item.error) { current = item; show(); preview(); pump(); } };
    off.onclick = () => { [item.url, item.beforeUrl, item.afterUrl].forEach(u => u && URL.revokeObjectURL(u)); files = files.filter(f => f !== item); if (current === item) current = good()[0] || files[0] || null; if (!files.length) return reset(); show(); preview(); };
    text.append(name, meta); row.append(pic, text); li.append(row, off); list.append(li);
  }
  const all = good(), done = all.length > 0 && all.every(ready), one = current && !current.error && ready(current), F = FORMATS[format()][0];
  $('save').disabled = !one; $('save').textContent = one ? `Download ${F} (${size(current.result.blob.size)})` : `Download ${F}`;
  $('save-all').hidden = all.length < 2; $('save-all').disabled = !done;
  $('save-pdf').hidden = all.length < 2 || format() !== 'pdf'; $('save-pdf').disabled = !done;
  const s = $('status');
  if (!current || current.error) s.textContent = 'Add a picture this browser can open.';
  else if (current.version === version && current.fail) s.textContent = current.fail;
  else if (!one) s.textContent = 'Converting…';
  else { const r = current.result; s.textContent = `${F}, ${r.w} × ${r.h} pixels, ${size(r.blob.size)}${r.note ? '. ' + r.note : ''}`; }
}
function preview() {
  const ok = current && ready(current);
  $('after').classList.toggle('busy', !ok);
  if (!current || current.error) { $('before').removeAttribute('src'); $('after').removeAttribute('src'); return; }
  if (ok) { $('before').src = current.beforeUrl; $('after').src = current.afterUrl; }
  else if ($('before').dataset.id !== String(current.id)) { $('before').src = $('after').src = current.url; }
  $('before').dataset.id = current.id;
}
// Converts one picture at a time, the visible one first. A changed option simply starts a newer version
async function pump() {
  if (working) return;
  working = true;
  for (;;) {
    const todo = good().filter(f => f.version !== version), item = todo.includes(current) ? current : todo[0];
    if (!item) break;
    const v = version;
    let result, fail, before;
    try {
      result = await convert(item);
      const [w, h] = target(item), k = Math.min(1, 1400 / Math.max(w, h));
      before = await blobOf(await draw(item, Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k)), null, false), 'image/png');
    } catch (e) { fail = e.message || 'Something went wrong with this picture.'; }
    if (!files.includes(item) || v !== version) continue;
    [item.beforeUrl, item.afterUrl].forEach(u => u && URL.revokeObjectURL(u));
    Object.assign(item, { version: v, result, fail, beforeUrl: before && URL.createObjectURL(before), afterUrl: result && URL.createObjectURL(result.show || result.blob) });
    show(); if (item === current) preview();
  }
  working = false;
}
let wait;
function refresh() {
  version++;
  const f = format(), style = $('style').value;
  document.querySelectorAll('[data-for]').forEach(e => e.hidden = !e.dataset.for.split(' ').includes(f));
  $('about').textContent = FORMATS[f][2];
  $('colour-row').hidden = style === 'mono' || style === 'embed'; $('detail-row').hidden = style === 'embed';
  $('style-note').textContent = { flat: 'Fewer colours give cleaner shapes.', photo: 'Turns a photo into flat areas of colour. The file can be large.', mono: 'Good for signatures, stamps and line art.', embed: 'Looks identical, but won’t get sharper when enlarged.' }[style];
  $('colours-out').textContent = $('colours').value; $('detail-out').textContent = ['', 'Lowest', 'Low', 'Medium', 'High', 'Highest'][$('detail').value]; $('quality-out').textContent = $('quality').value + '%';
  $('width-wrap').hidden = $('scale').value !== 'custom';
  $('fill').disabled = opaque(f);
  document.querySelector('[data-flip=x]').setAttribute('aria-pressed', flipX); document.querySelector('[data-flip=y]').setAttribute('aria-pressed', flipY);
  if (!files.length) return;
  show(); preview();
  clearTimeout(wait); wait = setTimeout(pump, 180);
}
function reset() { current = null; $('start').hidden = false; $('work').hidden = true; $('add').hidden = true; show(); }

$('formats').innerHTML = Object.entries(FORMATS).map(([k, v]) => `<label><input type="radio" name="format" value="${k}"${k === 'svg' ? ' checked' : ''}><span>${v[0]}</span></label>`).join('');
$('panel').addEventListener('submit', e => e.preventDefault());
$('panel').addEventListener('input', e => {
  if (e.target === $('style')) { $('colours').value = $('style').value === 'photo' ? 28 : 8; $('detail').value = $('style').value === 'photo' ? 2 : 3; }
  if (e.target === $('fill-colour') && !$('fill').disabled) $('fill').checked = true;
  refresh();
});
document.querySelectorAll('[data-turn]').forEach(b => b.onclick = () => { turn = (turn + +b.dataset.turn * (flipX !== flipY ? -1 : 1) + 360) % 360; refresh(); });
document.querySelectorAll('[data-flip]').forEach(b => b.onclick = () => { b.dataset.flip === 'x' ? flipX = !flipX : flipY = !flipY; refresh(); });
$('wipe').oninput = e => $('view').style.setProperty('--at', e.target.value + '%');
$('save').onclick = () => save(current.result.blob, outName(current));
$('save-all').onclick = async () => {
  const used = new Set();
  save(await zip(good().map(f => { let n = outName(f), i = 2; while (used.has(n.toLowerCase())) n = outName({ name: f.name.replace(/(\.[^.]+)?$/, ` ${i++}$1`) }); used.add(n.toLowerCase()); return { name: n, blob: f.result.blob }; })), 'pictures.zip');
};
$('save-pdf').onclick = () => save(toPdf(good().map(f => f.result.page)), 'pictures.pdf');
$('pick').onclick = $('add').onclick = () => $('input').click();
$('input').onchange = e => { const l = [...e.target.files]; e.target.value = ''; startWith(l); };
// SVGs start out converting to PNG, everything else to SVG
function startWith(list) {
  if (!list.length) return;
  if (!files.length) document.querySelector(`[name=format][value=${list.every(f => /svg/.test(f.type) || /\.svg$/i.test(f.name)) ? 'png' : 'svg'}]`).checked = true;
  return addFiles(list);
}
let depth = 0;
const hasFiles = e => e.dataTransfer && [...e.dataTransfer.types].includes('Files');
addEventListener('dragenter', e => { if (hasFiles(e)) { e.preventDefault(); depth++; $('drop').hidden = false; } });
addEventListener('dragover', e => { if (hasFiles(e)) e.preventDefault(); });
addEventListener('dragleave', e => { if (hasFiles(e) && --depth <= 0) { depth = 0; $('drop').hidden = true; } });
addEventListener('drop', e => { if (hasFiles(e)) { e.preventDefault(); depth = 0; $('drop').hidden = true; startWith([...e.dataTransfer.files]); } });
addEventListener('paste', e => { const l = [...(e.clipboardData?.files || [])]; if (l.length) startWith(l); });

/* ---------- The flower: pixels on one side, shapes on the other ---------- */
const petal = (r, bump, grow = 0) => t => r * (1 + bump * Math.cos(6 * t)) + grow;
const outer = petal(140, .24), inner = petal(74, .16), core = () => 34;
const smooth = r => 'M' + Array.from({ length: 180 }, (_, i) => { const t = i / 180 * Math.PI * 2; return `${(200 + r(t) * Math.cos(t)).toFixed(1)} ${(200 + r(t) * Math.sin(t)).toFixed(1)}`; }).join('L') + 'Z';
function blocks(cell) {
  let s = '';
  for (let y = 0; y < 400; y += cell) for (let x = 0; x < 400; x += cell) {
    const dx = x + cell / 2 - 200, dy = y + cell / 2 - 200, d = Math.hypot(dx, dy), t = Math.atan2(dy, dx);
    const c = d < core(t) ? '#ffd400' : d < inner(t) ? '#e2007a' : d < outer(t) ? '#00a0dc' : 0;
    if (c) s += `<rect x="${x}" y="${y}" width="${cell + .4}" height="${cell + .4}" fill="${c}"/>`;
  }
  return s;
}
const shapes = `<path fill="#00a0dc" d="${smooth(outer)}"/><path fill="#e2007a" d="${smooth(inner)}"/><path fill="#ffd400" d="${smooth(core)}"/>`;
const handles = Array.from({ length: 6 }, (_, i) => { const t = i * Math.PI / 3, r = outer(t), x = 200 + r * Math.cos(t), y = 200 + r * Math.sin(t), a = -Math.sin(t) * 34, b = Math.cos(t) * 34; return `<path stroke="currentColor" stroke-width="2" d="M${x - a} ${y - b}L${x + a} ${y + b}"/><circle cx="${x - a}" cy="${y - b}" r="4.5" fill="currentColor"/><circle cx="${x + a}" cy="${y + b}" r="4.5" fill="currentColor"/><rect x="${x - 6}" y="${y - 6}" width="12" height="12" fill="var(--page)" stroke="currentColor" stroke-width="2.5"/>`; }).join('');
$('flower').innerHTML = `<defs><clipPath id="cl"><rect id="lc" x="-20" y="-20" height="440"/></clipPath><clipPath id="cr"><rect id="rc" y="-20" width="460" height="440"/></clipPath></defs><g clip-path="url(#cl)" shape-rendering="crispEdges">${blocks(20)}</g><g clip-path="url(#cr)">${shapes}${handles}</g><path id="cut" stroke="currentColor" stroke-width="4" d="M0 0V400"/>`;
function cutAt(x) { $('lc').setAttribute('width', x + 20); $('rc').setAttribute('x', x); $('cut').setAttribute('transform', `translate(${x})`); }
let touched = false;
$('flower').addEventListener('pointermove', e => { touched = true; const r = $('flower').getBoundingClientRect(); cutAt(Math.max(0, Math.min(400, (e.clientX - r.left) / r.width * 400))); });
cutAt(200);
if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
  const t0 = performance.now();
  (function sweep(t) { const k = Math.min(1, (t - t0) / 2200); if (touched) return; cutAt(400 - 200 * (1 - (1 - Math.max(0, k)) ** 4)); if (k < 1) requestAnimationFrame(sweep); })(t0);
}
$('sample').onclick = async () => {
  const url = URL.createObjectURL(new Blob([`<svg xmlns="${NS}" width="480" height="480" viewBox="0 0 400 400">${shapes}</svg>`], { type: 'image/svg+xml' })), c = document.createElement('canvas');
  c.width = c.height = 480; c.getContext('2d').drawImage(await loadImage(url), 0, 0, 480, 480); URL.revokeObjectURL(url);
  startWith([new File([await blobOf(c, 'image/png')], 'sample flower.png', { type: 'image/png' })]);
};
// Safari can't write WebP
{ const c = document.createElement('canvas'); c.width = c.height = 1; if (!c.toDataURL('image/webp').startsWith('data:image/webp')) { const i = document.querySelector('[value=webp]'); i.disabled = true; i.parentNode.title = 'This browser can’t save WebP. Try Chrome or Firefox.'; } }
refresh();
