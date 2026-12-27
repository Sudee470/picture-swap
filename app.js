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
function sizedSvg(text, w, h, crop, fit) {
  const root = new DOMParser().parseFromString(text, 'image/svg+xml').documentElement;
  if (root.localName !== 'svg') throw new Error('unreadable');
  const num = v => /^\s*[\d.]+(px)?\s*$/.test(v || '') ? parseFloat(v) : 0;
  const box = (root.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number);
  let ow = num(root.getAttribute('width')), oh = num(root.getAttribute('height'));
  if (box.length === 4 && box[2] > 0 && box[3] > 0) {
    if (ow && !oh) oh = ow * box[3] / box[2]; else if (oh && !ow) ow = oh * box[2] / box[3];
    else if (!ow) { ow = box[2]; oh = box[3]; }
  } else { ow = ow || 300; oh = oh || 150; root.setAttribute('viewBox', `0 0 ${ow} ${oh}`); }
  if (crop) {
    // Cropping an SVG just moves its window, so the shapes stay untouched
    const [x, y, bw, bh] = root.getAttribute('viewBox').trim().split(/[\s,]+/).map(Number);
    root.setAttribute('viewBox', [x + bw * crop.x, y + bh * crop.y, bw * crop.w, bh * crop.h].join(' '));
  }
  if (fit) root.setAttribute('preserveAspectRatio', { cover: 'xMidYMid slice', contain: 'xMidYMid meet', stretch: 'none' }[fit]);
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
      item.error = /\.hei[cf]$/i.test(item.name) ? 'This browser can’t open HEIC photos. Try Safari.' : /\.pdf$/i.test(item.name) ? 'This is a PDF. Open it on the PDF page instead.' : /\.docx?$/i.test(item.name) ? 'This is a Word document. Open it on the Word page instead.' : 'This file couldn’t be read as a picture.';
    }
  }
  if (!added.length) return;
  closeCrop();
  current = added.find(f => !f.error) || current || added[0];
  $('start').hidden = true; $('work').hidden = false; $('add').hidden = false;
  refresh();
}

/* ---------- Drawing with the chosen options ---------- */
const format = () => document.querySelector('[name=format]:checked').value;
const full = { x: 0, y: 0, w: 1, h: 1 };
const cropped = item => { const c = item.crop || full; return [Math.max(1, Math.round(item.w * c.w)), Math.max(1, Math.round(item.h * c.h))]; };
const opaque = f => ['jpg', 'pdf', 'bmp'].includes(f);
const INCH = { mm: 25.4, cm: 2.54, in: 1 };
// A set width and height, or null when the picture simply scales
function fixedSize() {
  const v = $('scale').value;
  if (v === 'exact') {
    const unit = $('unit').value, dpi = +$('dpi').value, px = n => Math.max(1, Math.round(unit === 'px' ? n : n / INCH[unit] * dpi));
    return { w: px(+$('ew').value || 1), h: px(+$('eh').value || 1), dpi: unit === 'px' ? 0 : dpi };
  }
  if (!v.includes('x')) return null;
  const [w, h, dpi = 0] = v.split('x').map(Number);
  return { w, h, dpi };
}
function target(item) {
  const side = turn % 180 !== 0, [cw, ch] = cropped(item), w = side ? ch : cw, h = side ? cw : ch, set = fixedSize();
  if (set) return set.dpi && $('scale').value !== 'exact' && w > h ? [set.h, set.w] : [set.w, set.h]; // Paper turns to suit wide pictures
  const k = $('scale').value === 'custom' ? Math.max(1, Math.min(MAX_SIDE, +$('width').value || w)) / w : +$('scale').value;
  return [Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))];
}
// Order matters: crop and turn, cut out the background, adjust colours, fill behind, then stamp the watermark on top
async function draw(item, w, h, fill, plain = false) {
  if (w > MAX_SIDE || h > MAX_SIDE || w * h > MAX_AREA) throw new Error('That size is too big for a browser. Choose a smaller one.');
  const side = turn % 180 !== 0, crop = item.crop || full, fit = $('fit').value;
  let dw = side ? h : w, dh = side ? w : h;
  if (fixedSize() && fit !== 'stretch') {
    const [cw, ch] = cropped(item), k = Math[fit === 'cover' ? 'max' : 'min'](dw / cw, dh / ch);
    dw = Math.max(1, Math.round(cw * k)); dh = Math.max(1, Math.round(ch * k));
  }
  let img = item.img, url;
  // SVGs are redrawn at the final size, so they stay sharp when enlarged
  if (item.svg) { url = URL.createObjectURL(new Blob([sizedSvg(item.svg, dw, dh, item.crop).text], { type: 'image/svg+xml' })); img = await loadImage(url); }
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d', { willReadFrequently: true });
  if (!x) throw new Error('This browser ran out of memory. Try a smaller size.');
  x.imageSmoothingQuality = 'high';
  x.translate(w / 2, h / 2); x.scale(flipX ? -1 : 1, flipY ? -1 : 1); x.rotate(turn * Math.PI / 180);
  if (item.svg) x.drawImage(img, -dw / 2, -dh / 2, dw, dh);
  else x.drawImage(img, crop.x * item.w, crop.y * item.h, crop.w * item.w, crop.h * item.h, -dw / 2, -dh / 2, dw, dh);
  if (url) URL.revokeObjectURL(url);
  x.setTransform(1, 0, 0, 1, 0, 0);
  if (!plain) {
    const light = +$('light').value, contrast = +$('contrast').value, vivid = $('grey').checked ? -100 : +$('vivid').value;
    if ($('cut').checked || light || contrast || vivid) {
      const d = x.getImageData(0, 0, w, h);
      if ($('cut').checked) cutOut(d, +$('cut-amount').value);
      if (light || contrast || vivid) adjust(d.data, light, contrast, vivid);
      x.putImageData(d, 0, 0);
    }
    if ($('mark').value.trim()) stamp(x, w, h, $('mark').value.trim());
  }
  if (fill) { x.globalCompositeOperation = 'destination-over'; x.fillStyle = fill; x.fillRect(0, 0, w, h); }
  return c;
}
function adjust(p, light, contrast, vivid) {
  const k = contrast < 0 ? 1 + contrast / 100 * .8 : 1 + contrast / 100 * 1.5, s = vivid < 0 ? 1 + vivid / 100 : 1 + vivid / 100 * 1.5, add = light * 1.1;
  for (let i = 0; i < p.length; i += 4) {
    const g = p[i] * .2126 + p[i + 1] * .7152 + p[i + 2] * .0722;
    for (let c = 0; c < 3; c++) p[i + c] = (g + (p[i + c] - g) * s - 128) * k + 128 + add;
  }
}
// Finds the main colour around the edge, then clears everything like it that connects to the edge
function cutOut({ data: p, width: w, height: h }, amount) {
  const edge = [], bins = new Map();
  for (let x = 0; x < w; x++) edge.push(x, (h - 1) * w + x);
  for (let y = 1; y < h - 1; y++) edge.push(y * w, y * w + w - 1);
  for (const i of edge) {
    const o = i * 4; if (p[o + 3] < 128) continue;
    const key = p[o] >> 4 << 8 | p[o + 1] >> 4 << 4 | p[o + 2] >> 4, b = bins.get(key) || [0, 0, 0, 0];
    b[0] += p[o]; b[1] += p[o + 1]; b[2] += p[o + 2]; b[3]++; bins.set(key, b);
  }
  if (!bins.size) return;
  const m = [...bins.values()].reduce((a, b) => b[3] > a[3] ? b : a), [r, g, b] = [m[0] / m[3], m[1] / m[3], m[2] / m[3]];
  const tol = 6 + amount * 1.3, far = i => { const o = i * 4; return Math.hypot(p[o] - r, p[o + 1] - g, p[o + 2] - b); };
  const gone = new Uint8Array(w * h), stack = new Int32Array(w * h);
  let top = 0;
  const visit = i => {
    if (gone[i]) return;
    const o = i * 4, d = p[o + 3] < 128 ? 0 : far(i);
    if (d <= tol) { gone[i] = 1; stack[top++] = i; }
    else if (d < tol * 2.5) gone[i] = 2; // A blend between background and subject
  };
  edge.forEach(visit);
  while (top) {
    const i = stack[--top], x = i % w;
    if (x) visit(i - 1); if (x < w - 1) visit(i + 1); if (i >= w) visit(i - w); if (i < w * (h - 1)) visit(i + w);
  }
  for (let i = 0; i < gone.length; i++) {
    const o = i * 4;
    if (gone[i] === 1) p[o + 3] = 0;
    else if (gone[i] === 2) {
      // Take the background colour back out of the blend, so no pale outline is left behind
      const a = Math.max(.05, (far(i) - tol) / (tol * 1.5));
      p[o] = (p[o] - r * (1 - a)) / a; p[o + 1] = (p[o + 1] - g * (1 - a)) / a; p[o + 2] = (p[o + 2] - b * (1 - a)) / a; p[o + 3] *= a;
    }
  }
}
function stamp(x, w, h, text) {
  const place = $('mark-place').value, fit = place === 'mid' ? .7 : place === 'tile' ? .3 : .45;
  const font = s => `800 ${s}px "Red Hat Display", system-ui, sans-serif`;
  x.save(); x.font = font(100);
  const size = Math.max(6, Math.min(Math.min(w, h) * (place === 'mid' ? .16 : .06), 100 * w * fit / x.measureText(text).width));
  x.font = font(size); x.globalAlpha = $('mark-strength').value / 100; x.lineJoin = 'round'; x.lineWidth = size * .14; x.strokeStyle = 'rgba(0,0,0,.55)'; x.fillStyle = '#fff';
  const put = (px, py, align) => { x.textAlign = align; x.textBaseline = 'middle'; x.strokeText(text, px, py); x.fillText(text, px, py); };
  if (place === 'mid') put(w / 2, h / 2, 'center');
  else if (place === 'tile') {
    const sx = x.measureText(text).width + size * 2.5, sy = size * 4, far = Math.hypot(w, h) / 2;
    x.translate(w / 2, h / 2); x.rotate(-Math.PI / 7);
    for (let r = 0, y = -far; y <= far; y += sy, r++) for (let q = -far - (r % 2) * sx / 2; q <= far + sx; q += sx) put(q, y, 'center');
  } else put(place === 'br' ? w - size * .8 : size * .8, h - size, place === 'br' ? 'right' : 'left');
  x.restore();
}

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
  const style = $('style').value, plain = !turn && !flipX && !flipY && !fill && !$('cut').checked && !$('mark').value.trim() && !$('grey').checked && !+$('light').value && !+$('contrast').value && !+$('vivid').value;
  if (item.svg && plain) return { blob: new Blob([sizedSvg(item.svg, w, h, item.crop, fixedSize() && $('fit').value).text], { type: 'image/svg+xml' }), note: 'Already an SVG, so its shapes were kept' };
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
// Finds the best quality that fits, and only makes the picture smaller when quality alone is not enough
async function underLimit(item, c, type, w, h, fill) {
  const max = Math.max(5, +$('limit-kb').value || 200) * 1000, top = +$('quality').value / 100;
  const W = w;
  for (let round = 0; round < 14; round++) {
    let best = await blobOf(c, type, top), q = top;
    if (best.size > max) {
      best = null;
      for (let lo = .3, hi = top, i = 0; i < 6; i++) {
        const mid = i ? (lo + hi) / 2 : Math.min(lo, top), b = await blobOf(c, type, mid);
        if (b.size <= max) { best = b; q = mid; lo = mid; } else { if (!i) break; hi = mid; }
      }
    }
    if (best) return { blob: best, w, h, note: `Quality ${Math.round(q * 100)}%${w < W ? ', made smaller to fit' : ''}` };
    if (Math.max(w, h) < 24) break;
    w = Math.max(1, Math.round(w * .75)); h = Math.max(1, Math.round(h * .75)); c = await draw(item, w, h, fill);
  }
  throw new Error('That limit is too small for this picture.');
}
async function convert(item) {
  const r = await make(item), dpi = fixedSize()?.dpi;
  if (dpi && format() === 'jpg') r.blob = await withDpi(r.blob, dpi);
  return r;
}
async function make(item) {
  const f = format(), type = FORMATS[f][1], fill = $('fill').checked || opaque(f) ? $('fill-colour').value : null, q = +$('quality').value / 100;
  const [w, h] = target(item);
  if (f === 'svg') return { ...await toSvg(item, w, h, fill), w, h };
  if (f === 'ico') return { blob: await toIco(item, fill), w: 256, h: 256 };
  const c = await draw(item, w, h, fill);
  if (f === 'bmp') return { blob: toBmp(c), w, h };
  if (f === 'pdf') {
    const jpg = await blobOf(c, 'image/jpeg', q), page = { w, h, dpi: fixedSize()?.dpi, jpg: await bytes(jpg) };
    return { blob: toPdf([page]), show: jpg, page, w, h };
  }
  if (f !== 'png' && $('limit').checked) return underLimit(item, c, type, w, h, fill);
  return { blob: await blobOf(c, type, q), w, h };
}

/* ---------- Saving ---------- */
const outName = (item, ext = format()) => (item.name.replace(/\.[^.]+$/, '') || 'picture') + '.' + ext;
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
    row.onclick = () => { if (!item.error) { closeCrop(); current = item; show(); preview(); pump(); } };
    off.onclick = () => { [item.url, item.beforeUrl, item.afterUrl].forEach(u => u && URL.revokeObjectURL(u)); files = files.filter(f => f !== item); if (current === item) current = good()[0] || files[0] || null; if (!files.length) return reset(); show(); preview(); };
    text.append(name, meta); row.append(pic, text); li.append(row, off); list.append(li);
  }
  const all = good(), done = all.length > 0 && all.every(ready), one = current && !current.error && ready(current), F = FORMATS[format()][0];
  $('save').disabled = !one; $('save').textContent = one ? `Download ${F} (${size(current.result.blob.size)})` : `Download ${F}`;
  $('copy').hidden = !['png', 'svg'].includes(format()) || !navigator.clipboard; $('copy').disabled = !one; $('copy').textContent = format() === 'svg' ? 'Copy SVG code' : 'Copy picture';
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
      before = await blobOf(await draw(item, Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k)), null, true), 'image/png');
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
  $('width-wrap').hidden = $('scale').value !== 'custom'; $('exact-wrap').hidden = $('scale').value !== 'exact'; $('fit-wrap').hidden = !fixedSize(); $('dpi-wrap').hidden = $('unit').value === 'px';
  $('fill').disabled = opaque(f); $('cut-row').hidden = !$('cut').checked; $('limit-kb').disabled = !$('limit').checked; $('vivid').disabled = $('grey').checked;
  $('cut-out').textContent = $('cut-amount').value; $('mark-out').textContent = $('mark-strength').value + '%';
  for (const k of ['light', 'contrast', 'vivid']) $(k + '-out').textContent = (+$(k).value > 0 ? '+' : '') + $(k).value;
  document.querySelector('[data-flip=x]').setAttribute('aria-pressed', flipX); document.querySelector('[data-flip=y]').setAttribute('aria-pressed', flipY);
  if (!files.length) return;
  show(); preview();
  clearTimeout(wait); wait = setTimeout(pump, 180);
}
function reset() { closeCrop(); current = null; $('start').hidden = false; $('work').hidden = true; $('add').hidden = true; show(); }

$('formats').innerHTML = Object.entries(FORMATS).map(([k, v]) => `<label><input type="radio" name="format" value="${k}"${k === 'svg' ? ' checked' : ''}><span>${v[0]}</span></label>`).join('');
$('panel').addEventListener('submit', e => e.preventDefault());
$('panel').addEventListener('input', e => {
  if (e.target === $('style')) { $('colours').value = $('style').value === 'photo' ? 28 : 8; $('detail').value = $('style').value === 'photo' ? 2 : 3; }
  if (e.target === $('fill-colour') && !$('fill').disabled) $('fill').checked = true;
  refresh();
});
document.querySelectorAll('[data-turn]').forEach(b => b.onclick = () => { turn = (turn + +b.dataset.turn * (flipX !== flipY ? -1 : 1) + 360) % 360; refresh(); });
document.querySelectorAll('[data-flip]').forEach(b => b.onclick = () => { b.dataset.flip === 'x' ? flipX = !flipX : flipY = !flipY; refresh(); });
/* ---------- Cropping ---------- */
let box = null;
const shape = () => { const r = +$('ratio').value; return r ? r * current.h / current.w : 0; }; // The chosen shape, in fractions of the picture
function placeBox() {
  const i = $('crop-img'), s = $('crop-box').style;
  s.left = i.offsetLeft + box.x * i.offsetWidth + 'px'; s.top = i.offsetTop + box.y * i.offsetHeight + 'px'; s.width = box.w * i.offsetWidth + 'px'; s.height = box.h * i.offsetHeight + 'px';
}
const centred = (k) => { const w = Math.min(1, k), h = Math.min(1, 1 / k); return { x: (1 - w) / 2, y: (1 - h) / 2, w, h }; };
function closeCrop() { if (!box) return; box = null; $('cropper').hidden = $('crop-bar').hidden = true; $('view').classList.remove('cropping'); $('crop').disabled = false; }
function resize(corner, px, py) {
  const least = .03, k = shape(), left = corner.includes('w'), up = corner.includes('n');
  const ax = left ? box.x + box.w : box.x, ay = up ? box.y + box.h : box.y, roomX = left ? ax : 1 - ax, roomY = up ? ay : 1 - ay;
  let w = Math.max(least, Math.min(roomX, left ? ax - px : px - ax)), h = Math.max(least, Math.min(roomY, up ? ay - py : py - ay));
  if (k) { w = Math.min(Math.max(w, h * k), roomX, roomY * k); h = w / k; }
  box = { x: left ? ax - w : ax, y: up ? ay - h : ay, w, h }; placeBox();
}
function move(x, y) { box.x = Math.max(0, Math.min(1 - box.w, x)); box.y = Math.max(0, Math.min(1 - box.h, y)); placeBox(); }
$('crop').onclick = async () => {
  if (!current || current.error) return;
  box = { ...(current.crop || { x: .1, y: .1, w: .8, h: .8 }) }; $('ratio').value = '0';
  $('view').classList.add('cropping'); $('cropper').hidden = $('crop-bar').hidden = false; $('crop').disabled = true;
  $('crop-all').hidden = good().length < 2;
  $('crop-img').src = current.url; await $('crop-img').decode().catch(() => {});
  if (box) { placeBox(); $('crop-box').focus({ preventScroll: true }); $('view').scrollIntoView({ block: 'nearest' }); }
};
$('ratio').onchange = () => { if (shape()) box = centred(shape()); placeBox(); };
$('crop-box').addEventListener('pointerdown', e => {
  e.preventDefault(); $('crop-box').setPointerCapture(e.pointerId); $('crop-box').focus({ preventScroll: true });
  const corner = e.target.dataset.c, r = $('crop-img').getBoundingClientRect(), at = v => [(v.clientX - r.left) / r.width, (v.clientY - r.top) / r.height], [sx, sy] = at(e), from = { ...box };
  const drag = v => { if (!box) return; const [px, py] = at(v); corner ? resize(corner, px, py) : move(from.x + px - sx, from.y + py - sy); };
  const end = () => { $('crop-box').removeEventListener('pointermove', drag); };
  $('crop-box').addEventListener('pointermove', drag); $('crop-box').addEventListener('pointerup', end, { once: true }); $('crop-box').addEventListener('pointercancel', end, { once: true });
});
$('crop-box').addEventListener('keydown', e => {
  const d = { ArrowLeft: [-.02, 0], ArrowRight: [.02, 0], ArrowUp: [0, -.02], ArrowDown: [0, .02] }[e.key];
  if (e.key === 'Escape') { closeCrop(); $('crop').focus(); } else if (e.key === 'Enter') $('crop-ok').click();
  if (!d) return;
  e.preventDefault();
  if (e.shiftKey) { const k = shape(), g = d[0] + d[1]; resize('se', box.x + box.w + (k ? g : d[0]), box.y + box.h + (k ? g / k : d[1])); } else move(box.x + d[0], box.y + d[1]);
});
const useCrop = (item, c) => { item.crop = c.w > .999 && c.h > .999 ? null : c; };
$('crop-ok').onclick = () => { useCrop(current, { ...box }); closeCrop(); refresh(); };
$('crop-none').onclick = () => { current.crop = null; closeCrop(); refresh(); };
$('crop-cancel').onclick = closeCrop;
$('crop-all').onclick = () => {
  const r = box.w * current.w / (box.h * current.h);
  good().forEach(f => useCrop(f, f === current ? { ...box } : centred(r * f.h / f.w)));
  closeCrop(); refresh();
};
addEventListener('resize', () => box && placeBox());

$('copy').onclick = async () => {
  try {
    if (format() === 'svg') await navigator.clipboard.writeText(await current.result.blob.text());
    else await navigator.clipboard.write([new ClipboardItem({ 'image/png': current.result.blob })]);
    $('copy').textContent = 'Copied';
  } catch (e) { $('copy').textContent = 'Your browser blocked copying'; }
};
$('defaults').onclick = () => {
  const f = format(); closeCrop(); $('panel').reset(); document.querySelector(`[name=format][value=${f}]`).checked = true;
  turn = 0; flipX = flipY = false; files.forEach(i => i.crop = null); refresh();
};
$('wipe').oninput = e => $('view').style.setProperty('--at', e.target.value + '%');
$('save').onclick = () => save(current.result.blob, outName(current));
$('save-all').onclick = async () => {
  const used = new Set();
  save(await zip(good().map(f => { let n = outName(f), i = 2; while (used.has(n.toLowerCase())) n = outName({ name: f.name.replace(/(\.[^.]+)?$/, ` ${i++}$1`) }); used.add(n.toLowerCase()); return { name: n, blob: f.result.blob }; })), 'pictures.zip');
};
$('save-pdf').onclick = () => save(toPdf(good().map(f => f.result.page)), 'pictures.pdf');
$('pick').onclick = $('add').onclick = () => $('input').click();
/* ---------- The list of jobs ---------- */
// A job picks the format and opens the right control. It waits here until there is a picture to work on
let job = null;
const pickFormat = f => { document.querySelector(`[name=format][value=${f}]`).checked = true; };
function doJob() {
  if (!job || !good().length) return;
  const { to, tool } = job; job = null; closeCrop();
  // Editing jobs keep the picture's own format where it can be saved
  const own = (current.name.match(/\.(\w+)$/)?.[1] || '').toLowerCase().replace('jpeg', 'jpg');
  pickFormat(to || (['png', 'jpg', 'webp', 'svg', 'bmp'].includes(own) && (own !== 'svg' || tool === 'crop' || tool === 'scale') ? own : 'png'));
  if (tool === 'limit' || tool === 'cut') $(tool).checked = true;
  const fold = tool && $(tool).closest('details'); if (fold) fold.open = true;
  refresh();
  if (tool === 'crop') $('crop').click();
  else if (tool) { const row = $(tool === 'limit' ? 'limit-kb' : tool); row.focus({ preventScroll: true }); row.scrollIntoView({ block: 'center' }); }
}
document.querySelectorAll('#jobs [data-to], #jobs [data-tool]').forEach(a => a.onclick = e => {
  if (e.metaKey || e.ctrlKey || e.shiftKey) return;
  e.preventDefault(); job = { ...a.dataset };
  if (good().length) { $('work').scrollIntoView(); doJob(); } else $('input').click();
});
$('input').addEventListener('cancel', () => { job = null; });
{ const a = location.hash.length > 1 && [...document.querySelectorAll('#jobs [data-to], #jobs [data-tool]')].find(a => a.dataset.job === location.hash.slice(1)); if (a) { job = { ...a.dataset }; document.querySelector('.intro h1').textContent = a.querySelector('strong').textContent; } }
$('input').onchange = e => { const l = [...e.target.files]; e.target.value = ''; startWith(l); };
// SVGs start out converting to PNG, everything else to SVG
function startWith(list) {
  if (!list.length) return;
  // A page made for one job, such as png-to-jpg.html, starts with that job
  if (!files.length && !job && document.body.dataset.job) job = { ...document.querySelector(`#jobs [data-job="${document.body.dataset.job}"]`)?.dataset };
  if (!files.length) document.querySelector(`[name=format][value=${list.every(f => /svg/.test(f.type) || /\.svg$/i.test(f.name)) ? 'png' : 'svg'}]`).checked = true;
  return addFiles(list).then(doJob);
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
$('flower').innerHTML = `<defs><clipPath id="cl"><rect id="lc" x="-20" y="-20" height="440"/></clipPath><clipPath id="cr"><rect id="rc" y="-20" width="460" height="440"/></clipPath></defs><g clip-path="url(#cl)" shape-rendering="crispEdges">${blocks(20)}</g><g clip-path="url(#cr)">${shapes}${handles}</g><path id="slice" stroke="currentColor" stroke-width="4" d="M0 0V400"/>`;
function cutAt(x) { $('lc').setAttribute('width', x + 20); $('rc').setAttribute('x', x); $('slice').setAttribute('transform', `translate(${x})`); }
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
