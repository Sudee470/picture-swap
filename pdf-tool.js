import * as pdfjs from './vendor/pdf.min.mjs';
pdfjs.GlobalWorkerOptions.workerSrc = new URL('vendor/pdf.worker.min.mjs', location.href).href;
const { PDFDocument, degrees } = PDFLib;
const MAX_AREA = 40e6;
let pages = [], past = [], busy = false, nextId = 1; // A page: { id, src, index, rot }. rot is the extra turn the visitor added

/* ---------- Opening files ---------- */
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
  const doc = await pdfjs.getDocument({ data: view.slice(), isEvalSupported: false, cMapUrl: new URL('vendor/cmaps/', location.href).href, cMapPacked: true, standardFontDataUrl: new URL('vendor/standard_fonts/', location.href).href }).promise;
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
$('shoot').onclick = () => work(async () => {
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
});
$('shrink').onclick = () => work(async () => {
  const [dpi, q] = $('level').value.split(',').map(Number), out = [];
  for (let i = 0; i < pages.length; i++) {
    say(`Page ${i + 1} of ${pages.length}`);
    const d = await draw(pages[i], dpi); out.push({ w: d.c.width, h: d.c.height, dpi: d.dpi, jpg: await bytes(await blobOf(d.c, 'image/jpeg', q)) }); d.c.width = d.c.height = 0;
  }
  const b = toPdf(out), plain = await build(pages);
  if (b.size >= plain.size) return `These pages are already small (${size(plain.size)}). This would make them bigger, so nothing was saved.`;
  save(b, base() + ' small.pdf');
  return `Saved ${total(pages.length)}, ${size(plain.size)} down to ${size(b.size)}.`;
});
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
