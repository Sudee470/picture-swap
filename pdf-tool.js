import * as pdfjs from './vendor/pdf.min.mjs';
pdfjs.GlobalWorkerOptions.workerSrc = new URL('vendor/pdf.worker.min.mjs', location.href).href;
const { PDFDocument, StandardFonts, degrees, rgb } = PDFLib;
const MAX_AREA = 40e6;
let pages = [], past = [], busy = false, nextId = 1; // A page: { id, src, index, rot }. rot is the extra turn the visitor added

/* ---------- Opening files ---------- */
const reader = data => pdfjs.getDocument({ data, isEvalSupported: false, cMapUrl: new URL('vendor/cmaps/', location.href).href, cMapPacked: true, standardFontDataUrl: new URL('vendor/standard_fonts/', location.href).href }).promise;
async function openPdf(file) {
  const data = await bytes(file);
  let lib;
  try { lib = await PDFDocument.load(data, { updateMetadata: false }); }
  catch (e) { throw new Error(/encrypt/i.test(e.message) ? 'is locked with a password' : 'couldn’t be read as a PDF'); }
  let view = data;
  try {
    const form = lib.getForm();
    // Page copies lose their form, so print the answers onto the page first
    if (form.getFields().length) { form.flatten(); view = await lib.save(); lib = await PDFDocument.load(view); }
  } catch (e) { lib = await PDFDocument.load(data); view = data; }
  const doc = await reader(view.slice());
  return { src: { name: file.name, lib, doc }, count: doc.numPages };
}
async function openPicture(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImage(url), k = Math.min(1, 5000 / Math.max(img.naturalWidth, img.naturalHeight)), c = document.createElement('canvas');
    c.width = Math.max(1, Math.round((img.naturalWidth || 800) * k)); c.height = Math.max(1, Math.round((img.naturalHeight || 600) * k));
    const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
    const jpg = await blobOf(c, 'image/jpeg', .92);
    return { src: { name: file.name, jpg: await bytes(jpg), pic: await createImageBitmap(jpg), w: c.width, h: c.height }, count: 1 };
  } catch (e) { throw new Error(/\.hei[cf]$/i.test(file.name) ? 'is a HEIC photo, which only Safari can open' : 'couldn’t be opened'); }
  finally { URL.revokeObjectURL(url); }
}
async function add(list) {
  if (!list.length || busy) return;
  const bad = [];
  await work(async () => {
    const fresh = [];
    for (const f of list) {
      if (/\.docx?$/i.test(f.name)) { bad.push(`${f.name} is a Word document. Open it on the Word page instead.`); continue; }
      say(`Opening ${f.name}`);
      try {
        const { src, count } = await (/\.pdf$/i.test(f.name) || f.type === 'application/pdf' ? openPdf : openPicture)(f);
        for (let i = 0; i < count; i++) fresh.push({ id: nextId++, src, index: i, rot: 0 });
      } catch (e) { bad.push(`${f.name} ${e.message}.`); }
    }
    if (fresh.length) change([...pages, ...fresh]);
    return bad.join(' ');
  });
}

/* ---------- Drawing pages ---------- */
async function draw(p, dpi, turn = p.rot) {
  const c = document.createElement('canvas'), x = c.getContext('2d', { alpha: false });
  let w, h, k;
  if (p.src.pic) {
    const side = turn % 180 !== 0; w = side ? p.src.h : p.src.w; h = side ? p.src.w : p.src.h;
    k = Math.min(1, dpi / 96);
  } else {
    p.view ||= await p.src.doc.getPage(p.index + 1);
    const v = p.view.getViewport({ scale: 1, rotation: (p.view.rotate + turn) % 360 }); w = v.width; h = v.height; k = dpi / 72;
  }
  k = Math.min(k, Math.sqrt(MAX_AREA / (w * h)), 12000 / Math.max(w, h));
  c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
  x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
  if (p.src.pic) { x.translate(c.width / 2, c.height / 2); x.rotate(turn * Math.PI / 180); x.scale(k, k); x.imageSmoothingQuality = 'high'; x.drawImage(p.src.pic, -p.src.w / 2, -p.src.h / 2); }
  else await p.view.render({ canvasContext: x, viewport: p.view.getViewport({ scale: k, rotation: (p.view.rotate + turn) % 360 }) }).promise;
  // The real resolution, so a page keeps its paper size when saved
  return { c, dpi: k * (p.src.pic ? 96 : 72) };
}
// Previews are drawn only when scrolled into view, one at a time
const queue = []; let drawing = false;
const seen = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { seen.unobserve(e.target); queue.push(e.target); previews(); } }), { rootMargin: '300px' });
async function previews() {
  if (drawing) return;
  drawing = true;
  while (queue.length) {
    const holder = queue.shift(), p = holder.page;
    if (!holder.isConnected) continue;
    try { p.thumb ||= (await draw(p, p.src.pic ? 96 * 380 / Math.max(p.src.w, p.src.h) : 38, 0)).c; holder.replaceChildren(p.thumb); tilt(p); } catch (e) { holder.textContent = 'No preview'; }
  }
  drawing = false;
}
function tilt(p) { if (p.thumb) { const side = p.rot % 180 !== 0; p.thumb.style.transform = `rotate(${p.rot}deg) scale(${side ? .72 : 1})`; } }

/* ---------- The page list ---------- */
function change(next, keepFocus) {
  past.push(pages.map(p => [p, p.rot])); if (past.length > 50) past.shift();
  pages = next; show(keepFocus);
}
function show(focus) {
  const list = $('pages'); list.textContent = '';
  pages.forEach((p, i) => {
    const li = document.createElement('li'), pic = document.createElement('div'), label = document.createElement('p'), tools = document.createElement('div'), no = document.createElement('b');
    li.className = 'sheet'; li.draggable = true; li.dataset.i = i; pic.className = 'pic'; pic.page = p;
    no.textContent = i + 1; label.append(no, ' ' + p.src.name); label.title = p.src.name;
    const button = (text, what, act, off) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = text; b.dataset.do = what; b.disabled = !!off; b.setAttribute('aria-label', `${text}, page ${i + 1}`); b.onclick = () => { if (!busy) act(); }; tools.append(b); };
    const shift = by => { const n = [...pages]; n.splice(i, 1); n.splice(i + by, 0, p); change(n, [i + by, by < 0 ? 'earlier' : 'later']); };
    button('Earlier', 'earlier', () => shift(-1), !i); button('Later', 'later', () => shift(1), i === pages.length - 1);
    button('Turn', 'turn', () => { change(pages); p.rot = (p.rot + 90) % 360; tilt(p); }); button('Remove', 'remove', () => change(pages.filter(q => q !== p), [Math.min(i, pages.length - 2), 'remove']));
    li.append(pic, label, tools); list.append(li);
    if (p.thumb) { pic.append(p.thumb); tilt(p); } else seen.observe(pic);
  });
  if (focus) { const li = list.children[focus[0]]; (li?.querySelector(`[data-do=${focus[1]}]:not(:disabled)`) || li?.querySelector('button:not(:disabled)') || $('more')).focus(); }
  $('empty').hidden = pages.length > 0; $('desk').hidden = !pages.length && !past.length;
  $('count').textContent = `${pages.length} page${pages.length === 1 ? '' : 's'}`;
  $('fit-row').hidden = !pages.some(p => p.src.pic);
  controls();
}
function controls() {
  document.querySelectorAll('[data-act]').forEach(b => b.disabled = busy || !pages.length);
  $('undo').disabled = busy || !past.length; $('more').disabled = $('clear').disabled = $('pick').disabled = busy;
}
const say = t => $('status').textContent = t;
async function work(job) {
  if (busy) return;
  busy = true; controls();
  try { say(await job() || ''); } catch (e) { console.error(e); say('Something went wrong. Try fewer pages or a lower quality.'); }
  busy = false; controls();
}

/* ---------- Saving ---------- */
const base = () => { const names = new Set(pages.map(p => p.src.name)); return names.size === 1 ? [...names][0].replace(/\.[^.]+$/, '') : 'pages'; };
const pad = i => String(i + 1).padStart(String(pages.length).length, '0');
/* Page numbers and stamps. Positions are worked out as the reader sees the page, then mapped onto the page's own turned axes */
const marked = () => $('num').checked || !!$('stamp').value.trim();
// Drawn as a picture so that any script or alphabet works
let stampPic = null;
async function stampOf(text, big) {
  if (stampPic?.key === text + big) return stampPic;
  const c = document.createElement('canvas'), x = c.getContext('2d'), font = '800 200px "Red Hat Display", system-ui, sans-serif';
  await document.fonts.load(font, text).catch(() => {});
  x.font = font; const m = x.measureText(text), k = Math.min(1, 3000 / m.width);
  c.width = Math.ceil((m.width + 40) * k); c.height = Math.ceil(280 * k);
  x.scale(k, k); x.font = font; x.textBaseline = 'middle'; x.fillStyle = big ? '#c4231c' : '#565d70'; x.fillText(text, 20, 146);
  return stampPic = { key: text + big, w: c.width, h: c.height, png: await bytes(await blobOf(c, 'image/png')) };
}
async function mark(out, page, i) {
  const b = page.getCropBox(), r = ((page.getRotation().angle % 360) + 360) % 360, side = r % 180 !== 0, W = side ? b.height : b.width, H = side ? b.width : b.height;
  const put = (vx, vy) => { const [x, y] = r === 90 ? [b.width - vy, vx] : r === 180 ? [b.width - vx, b.height - vy] : r === 270 ? [vy, b.height - vx] : [vx, vy]; return { x: x + b.x, y: y + b.y }; };
  const unit = Math.min(W, H) / 595, text = $('stamp').value.trim();
  if (text) {
    const big = $('stamp-look').value === 'big', s = await stampOf(text, big), img = out.stamp ||= await out.embedPng(s.png);
    if (big) {
      const a = Math.atan2(H, W), room = Math.hypot(W, H) * .72, k = Math.min(room / s.w, Math.min(W, H) * .24 / s.h), w = s.w * k, h = s.h * k;
      page.drawImage(img, { ...put(W / 2 - (w * Math.cos(a) - h * Math.sin(a)) / 2, H / 2 - (w * Math.sin(a) + h * Math.cos(a)) / 2), width: w, height: h, rotate: degrees(r + a * 180 / Math.PI), opacity: .22 });
    } else { const k = Math.min(20 * unit / s.h, (W - 160 * unit) / s.w); page.drawImage(img, { ...put(28 * unit, H - 22 * unit - s.h * k), width: s.w * k, height: s.h * k, rotate: degrees(r) }); }
  }
  if ($('num').checked) {
    const font = out.digits ||= await out.embedFont(StandardFonts.Helvetica), n = i + 1, size = 11 * unit, t = { n: `${n}`, of: `${n} of ${pages.length}`, page: `Page ${n} of ${pages.length}` }[$('num-look').value], w = font.widthOfTextAtSize(t, size), place = $('num-place').value;
    page.drawText(t, { ...put(place === 'b' ? (W - w) / 2 : W - w - 34 * unit, place === 'tr' ? H - 32 * unit : 22 * unit), size, font, color: rgb(.1, .1, .14), rotate: degrees(r) });
  }
}
// The pages as they will be saved, for making pictures
async function finished(job) {
  if (!marked()) return job(pages);
  say('Adding your page numbers and stamp');
  const doc = await reader(await bytes(await build(pages)));
  try { return await job(pages.map((p, index) => ({ src: { doc }, index, rot: 0 }))); } finally { doc.destroy(); }
}
async function build(list) {
  const out = await PDFDocument.create(), copied = new Map();
  // Copying a file's pages together lets them share fonts and pictures, which keeps the result small
  for (const src of new Set(list.map(p => p.src))) if (src.lib) {
    const mine = list.filter(p => p.src === src), got = await out.copyPages(src.lib, mine.map(p => p.index));
    mine.forEach((p, i) => copied.set(p, got[i]));
  }
  for (const p of list) {
    let page = copied.get(p);
    if (page) out.addPage(page);
    else {
      const img = await out.embedJpg(p.src.jpg), side = p.rot % 180 !== 0, paper = $('paper').value;
      let w = p.src.w * .75, h = p.src.h * .75;
      if (paper) {
        const [a, b] = paper.split('x').map(Number), wide = (p.src.w > p.src.h);
        [w, h] = wide ? [b, a] : [a, b];
        const k = Math.min((w - 48) / p.src.w, (h - 48) / p.src.h), iw = p.src.w * k, ih = p.src.h * k;
        page = out.addPage([w, h]); page.drawImage(img, { x: (w - iw) / 2, y: (h - ih) / 2, width: iw, height: ih });
      } else { const k = Math.min(1, 14400 / Math.max(w, h)); page = out.addPage([w * k, h * k]); page.drawImage(img, { x: 0, y: 0, width: w * k, height: h * k }); }
    }
    if (p.rot) page.setRotation(degrees((page.getRotation().angle + p.rot) % 360));
    if (marked()) await mark(out, page, Math.max(0, pages.indexOf(p)));
  }
  return new Blob([await out.save()], { type: 'application/pdf' });
}
const total = n => `${n} page${n === 1 ? '' : 's'}`;
$('join').onclick = () => work(async () => { say('Putting the pages together'); const b = await build(pages); save(b, base() + (/pages$/.test(base()) ? '' : ' edited') + '.pdf'); return `Saved ${total(pages.length)}, ${size(b.size)}.`; });
$('apart').onclick = () => work(async () => {
  const files = [];
  for (let i = 0; i < pages.length; i++) { say(`Page ${i + 1} of ${pages.length}`); files.push({ name: `${base()} ${pad(i)}.pdf`, blob: await build([pages[i]]) }); }
  if (files.length === 1) save(files[0].blob, files[0].name); else save(await zip(files), base() + ' split.zip');
  return `Saved ${files.length} PDF${files.length === 1 ? '' : 's'}.`;
});
$('shoot').onclick = () => work(() => finished(async pages => {
  const files = [], kind = $('kind').value, dpi = +$('dpi').value;
  for (let i = 0; i < pages.length; i++) {
    say(`Page ${i + 1} of ${pages.length}`);
    const d = await draw(pages[i], dpi);
    let b = await blobOf(d.c, kind === 'jpg' ? 'image/jpeg' : 'image/png', .9);
    if (kind === 'jpg') b = await withDpi(b, Math.round(d.dpi));
    files.push({ name: `${base()} ${pad(i)}.${kind}`, blob: b }); d.c.width = d.c.height = 0;
  }
  if (files.length === 1) save(files[0].blob, files[0].name); else save(await zip(files), base() + ' pictures.zip');
  return `Saved ${files.length} picture${files.length === 1 ? '' : 's'}, ${size(files.reduce((n, f) => n + f.blob.size, 0))}.`;
}));
$('shrink').onclick = () => work(() => finished(async shown => {
  const [dpi, q] = $('level').value.split(',').map(Number), out = [];
  for (let i = 0; i < pages.length; i++) {
    say(`Page ${i + 1} of ${pages.length}`);
    const d = await draw(shown[i], dpi); out.push({ w: d.c.width, h: d.c.height, dpi: d.dpi, jpg: await bytes(await blobOf(d.c, 'image/jpeg', q)) }); d.c.width = d.c.height = 0;
  }
  const b = toPdf(out), plain = await build(pages);
  if (b.size >= plain.size) return `These pages are already small (${size(plain.size)}). This would make them bigger, so nothing was saved.`;
  save(b, base() + ' small.pdf');
  return `Saved ${total(pages.length)}, ${size(plain.size)} down to ${size(b.size)}.`;
}));

/* ---------- Words ---------- */
// PDFs only store where each piece of text sits, so lines and paragraphs are worked out from the gaps
async function wordsOf(p) {
  if (!p.src.doc) return [];
  p.view ||= await p.src.doc.getPage(p.index + 1);
  const v = p.view.getViewport({ scale: 1 }), { items } = await p.view.getTextContent(), lines = [], bold = {}; let cur = null;
  await p.view.getOperatorList().catch(() => {}); // Makes the font names available
  for (const it of items) {
    if (!it.str?.trim()) continue;
    const m = pdfjs.Util.transform(v.transform, it.transform), x = m[4], y = m[5], s = Math.hypot(m[2], m[3]) || it.height || 10, rtl = it.dir === 'rtl';
    if (!(it.fontName in bold)) { let n = ''; try { n = p.view.commonObjs.get(it.fontName).name || ''; } catch (e) {} bold[it.fontName] = /bold|black|heavy/i.test(n); }
    const same = cur && Math.abs(y - cur.y) < Math.max(s, cur.s) * .5 && (rtl || x > cur.r - Math.max(s, cur.s));
    if (same) {
      const gap = rtl ? cur.x - (x + it.width) : x - cur.r;
      cur.t += (gap > 1.8 * cur.s ? '\t' : gap > .12 * cur.s && !/\s$/.test(cur.t) && !/^\s/.test(it.str) ? ' ' : '') + it.str;
      cur.r = Math.max(cur.r, x + it.width); cur.x = Math.min(cur.x, x); if (s > cur.s) cur.s = s;
    } else lines.push(cur = { t: it.str, x, y, r: x + it.width, s, rtl, heavy: 0 });
    if (bold[it.fontName]) cur.heavy += it.str.length;
  }
  const out = []; let last = null;
  for (const l of lines) {
    l.b = l.heavy > l.t.length * .6; l.t = l.t.trim();
    const right = last && Math.max(...lines.filter(o => Math.abs(o.x - last.x) < 30).map(o => o.r)), gap = last && l.y - last.y;
    // A line carries on the paragraph above when it looks the same, sits close below, and the line above was full
    const joins = last && !l.t.includes('\t') && !last.t.includes('\t') && Math.abs(l.s - last.s) < .6 && l.b === last.b && gap > 0 && gap < l.s * 1.75 && (l.rtl || last.r - last.x > (right - last.x) * .8) && !/^([•●▪◦‣·*–-]|\(?\w{1,3}[.)])\s/.test(l.t);
    if (joins) { const to = out[out.length - 1]; to.t += (/[-\u00ad]$/.test(to.t) ? '' : ' ') + l.t; } else out.push({ t: l.t, s: l.s, b: l.b, rtl: l.rtl, far: !!last && (gap > l.s * 2 || gap < 0) });
    last = l;
  }
  return out.map(o => ({ ...o, t: o.t.replace(/\u00ad/g, '') }));
}
async function allWords() {
  const got = [];
  for (let i = 0; i < pages.length; i++) { say(`Reading page ${i + 1} of ${pages.length}`); got.push(await wordsOf(pages[i])); }
  return got;
}
const NONE = 'There are no words to save. These pages are scans or pictures.';
const blank = got => { const n = got.filter(g => !g.length).length; return n ? ` ${total(n)} had no words.` : ''; };
$('to-text').onclick = () => work(async () => {
  const got = await allWords(); if (!got.some(g => g.length)) return NONE;
  save(new Blob([got.map(g => g.map(l => (l.far ? '\r\n' : '') + l.t).join('\r\n')).join('\r\n\r\n') + '\r\n'], { type: 'text/plain' }), base() + '.txt');
  return `Saved the words from ${total(got.length)}.${blank(got)}`;
});
$('to-word').onclick = () => work(async () => {
  const got = await allWords(); if (!got.some(g => g.length)) return NONE;
  const safe = t => t.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g, '').replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const count = {}; got.flat().forEach(l => { const s = Math.round(l.s); count[s] = (count[s] || 0) + l.t.length; });
  const usual = +Object.entries(count).sort((a, b) => b[1] - a[1])[0][0];
  const para = (l, first) => { const big = l.s > usual * 1.15 && l.t.length < 160, s = Math.round(Math.min(72, Math.max(6, l.s)) * 2);
    return `<w:p><w:pPr>${big ? `<w:pStyle w:val="Heading${l.s > usual * 1.6 ? 1 : 2}"/>` : ''}${first ? '<w:pageBreakBefore/>' : ''}${l.rtl ? '<w:bidi/>' : ''}${l.far && !first ? '<w:spacing w:before="200"/>' : ''}</w:pPr>${l.t.split('\t').map((t, i) => `<w:r><w:rPr>${l.b ? '<w:b/>' : ''}<w:sz w:val="${s}"/><w:szCs w:val="${s}"/>${l.rtl ? '<w:rtl/>' : ''}</w:rPr>${i ? '<w:tab/>' : ''}<w:t xml:space="preserve">${safe(t)}</w:t></w:r>`).join('')}</w:p>`; };
  let body = '', started = false;
  got.forEach(g => { g.forEach((l, i) => { body += para(l, !i && started); }); if (g.length) started = true; });
  const lead = pages.find((p, i) => got[i].length), v = lead.view.getViewport({ scale: 1, rotation: (lead.view.rotate + lead.rot) % 360 }), tw = n => Math.round(Math.min(1584, Math.max(144, n)) * 20);
  const ns = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"', xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n', rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', pack = 'http://schemas.openxmlformats.org/package/2006', kind = 'application/vnd.openxmlformats-officedocument.wordprocessingml';
  const heading = n => `<w:style w:type="paragraph" w:styleId="Heading${n}"><w:name w:val="heading ${n}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="80"/><w:outlineLvl w:val="${n - 1}"/></w:pPr></w:style>`;
  const files = {
    '[Content_Types].xml': `<Types xmlns="${pack}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="${kind}.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="${kind}.styles+xml"/></Types>`,
    '_rels/.rels': `<Relationships xmlns="${pack}/relationships"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="word/document.xml"/></Relationships>`,
    'word/_rels/document.xml.rels': `<Relationships xmlns="${pack}/relationships"><Relationship Id="rId1" Type="${rel}/styles" Target="styles.xml"/></Relationships>`,
    'word/styles.xml': `<w:styles ${ns}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Arial"/><w:sz w:val="22"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="80"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>${heading(1)}${heading(2)}</w:styles>`,
    'word/document.xml': `<w:document ${ns}><w:body>${body}<w:sectPr><w:pgSz w:w="${tw(v.width)}" w:h="${tw(v.height)}"/><w:pgMar w:top="1080" w:right="1080" w:bottom="1080" w:left="1080" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>`
  };
  const z = await zip(Object.entries(files).map(([name, t]) => ({ name, blob: new Blob([xml + t]) })));
  save(new Blob([z], { type: kind + '.document' }), base() + '.docx');
  return `Saved the words from ${total(got.length)}.${blank(got)}`;
});

/* ---------- Arriving from the tool list ---------- */
const JOBS = {
  jpg: ['PDF to JPG', 'Choose a PDF, then press “Download pictures”. You get one picture for each page.', 'g-pics', 'shoot'],
  word: ['PDF to Word', 'Choose a PDF, then press “Download Word file”. You get the words, ready to edit.', 'g-text', 'to-word'],
  text: ['PDF to text', 'Choose a PDF, then press “Download plain text”.', 'g-text', 'to-text'],
  pictures: ['Pictures to PDF', 'Choose your pictures, put them in order, then press “Download one PDF”.', 'g-save', 'join'],
  'join-pdfs': ['Join PDFs', 'Choose your PDFs, put the pages in order, then press “Download one PDF”.', 'g-save', 'join'],
  split: ['Split a PDF', 'Choose a PDF. Keep only the pages you want, or press “One PDF for each page”.', 'g-save', 'apart'],
  organise: ['Reorder and remove pages', 'Choose a PDF, then move, turn or remove its pages.', 'g-save', 'join'],
  'shrink-pdf': ['Shrink a PDF', 'Choose a PDF, pick a quality, then press “Download smaller PDF”.', 'g-small', 'shrink'],
  numbers: ['Add page numbers', 'Choose a PDF, pick where the numbers go, then press “Download one PDF”.', 'g-marks', 'join'],
  'stamp-pdf': ['Stamp a PDF', 'Choose a PDF, type your stamp, then press “Download one PDF”.', 'g-marks', 'join']
};
const plainTitle = document.title, plainHead = $('job-title').textContent, plainLead = $('job-lead').textContent;
function arrive() {
  // The job comes from the address, or from the page itself, which then has its own heading
  const named = JOBS[location.hash.slice(1)], [head, lead] = named || [], [, , group, button] = named || JOBS[document.body.dataset.job] || [], side = document.querySelector('.side');
  $('job-title').textContent = head || plainHead; $('job-lead').textContent = lead || plainLead; document.title = head ? head + ' | Convert My Picture' : plainTitle;
  for (const id of [group, ...['g-keep', 'g-save', 'g-pics', 'g-text', 'g-marks', 'g-small'].sort((a, b) => group === 'g-marks' ? (b === 'g-save') - (a === 'g-save') : 0).filter(g => g !== group)]) if (id) side.append($(id));
  document.querySelectorAll('.side .btn').forEach(b => b.classList.toggle('main', b.id === (button || 'join')));
  if (location.hash === '#numbers') $('num').checked = true;
  $('num-row').hidden = !$('num').checked;
}
$('num').onchange = () => { $('num-row').hidden = !$('num').checked; };
addEventListener('hashchange', arrive); arrive();
$('keep-form').onsubmit = e => {
  e.preventDefault(); if (busy) return;
  const want = [], text = $('keep').value.replace(/\s*[-–—]\s*/g, '-').trim();
  for (const part of text.split(/[\s,]+/).filter(Boolean)) {
    const m = part.match(/^(\d+)(?:-(\d+))?$/), a = m && +m[1], b = m && +(m[2] || m[1]);
    if (!m || a < 1 || b < a || b > pages.length) { say(`Type page numbers from 1 to ${pages.length}, like 1-3, 5.`); $('keep').focus(); return; }
    for (let i = a; i <= b; i++) want.push(i - 1);
  }
  if (!want.length) { say('Type the pages to keep, like 1-3, 5.'); $('keep').focus(); return; }
  const set = new Set(want); change(pages.filter((_, i) => set.has(i))); $('keep').value = ''; say(`Kept ${total(pages.length)}.`);
};
$('undo').onclick = () => { const was = past.pop(); if (!was) return; pages = was.map(([p, rot]) => { p.rot = rot; return p; }); show(); say('Undone.'); $(past.length ? 'undo' : pages.length ? 'more' : 'pick').focus(); };
$('clear').onclick = () => { pages = []; past = []; show(); say(''); $('pick').focus(); };
$('pick').onclick = $('more').onclick = () => $('input').click();
$('input').onchange = e => { const l = [...e.target.files]; e.target.value = ''; add(l); };

/* ---------- Dragging ---------- */
let held = null;
$('pages').addEventListener('dragstart', e => { const li = e.target.closest?.('.sheet'); if (!li || busy) return e.preventDefault(); held = +li.dataset.i; li.classList.add('held'); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', ''); });
$('pages').addEventListener('dragover', e => { if (held === null) return; e.preventDefault(); const li = e.target.closest('.sheet'); document.querySelectorAll('.over').forEach(o => o !== li && o.classList.remove('over')); li?.classList.add('over'); });
$('pages').addEventListener('drop', e => { const li = e.target.closest('.sheet'); if (held === null) return; e.preventDefault(); const to = li ? +li.dataset.i : held; if (to !== held) { const n = [...pages], [p] = n.splice(held, 1); n.splice(to, 0, p); change(n); } held = null; });
$('pages').addEventListener('dragend', () => { held = null; document.querySelectorAll('.held, .over').forEach(o => o.classList.remove('held', 'over')); });
let depth = 0;
const hasFiles = e => held === null && e.dataTransfer && [...e.dataTransfer.types].includes('Files');
addEventListener('dragenter', e => { if (hasFiles(e)) { e.preventDefault(); depth++; $('drop').hidden = false; } });
addEventListener('dragover', e => { if (hasFiles(e)) e.preventDefault(); });
addEventListener('dragleave', e => { if (hasFiles(e) && --depth <= 0) { depth = 0; $('drop').hidden = true; } });
addEventListener('drop', e => { if (hasFiles(e)) { e.preventDefault(); depth = 0; $('drop').hidden = true; add([...e.dataTransfer.files]); } });
addEventListener('paste', e => { const l = [...(e.clipboardData?.files || [])]; if (l.length) add(l); });
show();
