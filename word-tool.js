// Turns a Word document into pages, then hands them to the browser's own "Save as PDF" so text stays real text
const PAGE = '\uE0F1', PAGES = '\uE0F2', W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
let name = '', busy = false, media = [], pageWidth = 0;
const say = t => $('status').textContent = t;

/* ---------- Fonts ---------- */
// Common Word fonts that are missing here get a similar plain font, rather than the browser's Times
{
  const x = document.createElement('canvas').getContext('2d'), wide = f => { x.font = `40px ${f}`; return x.measureText('mmmiiillWW@').width; };
  const narrow = { Calibri: 91, 'Calibri Light': 91, Candara: 95, Corbel: 94 };
  const css = ['Calibri', 'Calibri Light', 'Aptos', 'Aptos Display', 'Segoe UI', 'Candara', 'Corbel', 'Tahoma', 'Century Gothic', 'Roboto', 'Open Sans', 'Lato', 'Montserrat', 'Poppins'].filter(f => wide(`"${f}", monospace`) === wide('monospace'))
    .map(f => [['normal', '', ''], ['bold', ' Bold', '-Bold']].map(([w, a, b]) => `@font-face{font-family:"${f}";font-weight:${w};size-adjust:${narrow[f] || 100}%;src:local("Arial${a}"),local("Helvetica Neue${a}"),local("Roboto${a}"),local("LiberationSans${b}")}`).join('')).join('');
  const s = document.createElement('style'); s.textContent = css; document.head.append(s);
}

/* ---------- Opening ---------- */
// The document lives in its own shadow tree, so its styles and this page's styles can't affect each other
const root = $('paper-view').attachShadow({ mode: 'open' });
const BASE = `:host{all:initial;display:block;color-scheme:light}.docx-wrapper{background:none!important;padding:0!important;align-items:flex-start!important}
.docx-wrapper>section.docx{margin:0 0 18px!important;box-shadow:0 1px 5px rgb(10 12 20/.35)!important;background:#fff;flex:none}
.docx img{max-width:100%}.cont{text-indent:0!important;margin-top:0!important;counter-set:none!important}.cont::before{content:none!important;counter-increment:none!important}
@media print{.docx-wrapper{zoom:1!important;display:block!important}.docx-wrapper>section.docx{margin:0!important;box-shadow:none!important;break-after:page;break-inside:avoid}.docx-wrapper>section.docx:last-child{break-after:auto}}`;
// Word stores the page number it last printed. Swap it for a mark, to fill in once the pages are known
function markFields(xml) {
  const put = (run, mark) => { const doc = run.ownerDocument, t = doc.createElementNS(W, 'w:t'); t.textContent = mark; [...run.childNodes].forEach(n => n.localName !== 'rPr' && n.remove()); run.append(t); };
  const markOf = code => /^\s*PAGE\b/i.test(code) ? PAGE : /^\s*(NUMPAGES|SECTIONPAGES)\b/i.test(code) ? PAGES : '';
  for (const f of [...xml.getElementsByTagNameNS(W, 'fldSimple')]) {
    const mark = markOf(f.getAttributeNS(W, 'instr') || ''), runs = [...f.getElementsByTagNameNS(W, 'r')];
    if (mark && runs.length) { put(runs[0], mark); runs.slice(1).forEach(r => r.remove()); }
  }
  // The library skips the text inside simple fields, so take it out of them
  [...xml.getElementsByTagNameNS(W, 'fldSimple')].forEach(f => f.replaceWith(...[...f.childNodes].filter(n => n.localName !== 'fldData')));
  const open = [];
  for (const r of [...xml.getElementsByTagNameNS(W, 'r')]) {
    const type = r.getElementsByTagNameNS(W, 'fldChar')[0]?.getAttributeNS(W, 'fldCharType'), top = open[open.length - 1];
    if (type === 'begin') open.push({ code: '', shown: [], half: false });
    else if (type === 'separate' && top) top.half = true;
    else if (type === 'end' && top) {
      open.pop(); const mark = markOf(top.code);
      if (mark) { let first = top.shown[0]; if (!first) { first = r.cloneNode(false); r.before(first); } put(first, mark); top.shown.slice(1).forEach(s => s.remove()); }
    } else if (top) { if (top.half) top.shown.push(r); else top.code += [...r.getElementsByTagNameNS(W, 'instrText')].map(i => i.textContent).join(''); }
  }
}
async function prepare(file) {
  const head = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  if (head[0] === 0xd0 && head[1] === 0xcf) throw new Error('is an old .doc file or is locked with a password. Save it as an unlocked .docx first.');
  let z;
  try { z = await JSZip.loadAsync(file); } catch (e) { throw new Error('couldn’t be read as a Word document.'); }
  const main = z.file('word/document.xml') || z.file(/^word\/document\d*\.xml$/)[0];
  if (!main) throw new Error('isn’t a Word document.');
  const read = async f => new DOMParser().parseFromString(await f.async('text'), 'application/xml');
  for (const f of z.file(/^word\/(header|footer)\d*\.xml$/)) {
    const xml = await read(f); if (xml.querySelector('parsererror')) continue;
    markFields(xml); z.file(f.name, new XMLSerializer().serializeToString(xml));
  }
  let text = await main.async('text');
  // Page breaks that Word only remembers from its last printing are worked out again here
  text = text.replace(/<w:lastRenderedPageBreak\s*\/>/g, '');
  const xml = new DOMParser().parseFromString(text, 'application/xml');
  if (!xml.querySelector('parsererror')) {
    markFields(xml);
    // A section starts on a new page unless it says it carries on
    const ends = [...xml.getElementsByTagNameNS(W, 'sectPr')].filter(s => !s.closest('sectPrChange'));
    ends.slice(0, -1).forEach((s, i) => {
      const p = s.parentNode?.parentNode, type = [...ends[i + 1].children].find(c => c.localName === 'type')?.getAttributeNS(W, 'val');
      if (p?.localName !== 'p' || type === 'continuous') return;
      const r = xml.createElementNS(W, 'w:r'), br = xml.createElementNS(W, 'w:br'); br.setAttributeNS(W, 'w:type', 'page'); r.append(br); p.append(r);
    });
    text = new XMLSerializer().serializeToString(xml);
  }
  z.file(main.name, text);
  const first = await z.generateAsync({ type: 'blob' });
  // A different first page has its own header, so the usual one is fetched by a second reading
  const usual = /<w:titlePg\b(?![^>]*w:val="(0|false)")/.test(text) ? await z.file(main.name, text.replace(/<w:titlePg\b[^>]*\/>/g, '')).generateAsync({ type: 'blob' }) : null;
  return { first, usual, media: z.file(/^word\/media\/.+\.(png|jpe?g|gif|bmp|webp|svg|tiff?|emf|wmf)$/i) };
}
const OPTIONS = { ignoreLastRenderedPageBreak: false, renderAltChunks: false, useBase64URL: true, experimental: true };
async function openWord(file) {
  const got = await prepare(file), body = document.createElement('div'), styles = document.createElement('div'), base = document.createElement('style');
  base.textContent = BASE; $('desk').hidden = false; root.replaceChildren(styles, base, body); body.style.visibility = 'hidden';
  await docx.renderAsync(got.first, body, styles, OPTIONS);
  // Some programs leave the paper size out
  const paper = /-(US|CA|MX|PH)\b/i.test(navigator.language) ? ['612pt', '792pt'] : ['595.3pt', '841.9pt'];
  body.querySelectorAll('section.docx').forEach(s => { if (!s.style.width) { s.style.width = paper[0]; s.style.minHeight = paper[1]; if (!s.style.paddingLeft) s.style.padding = '72pt'; } });
  // Fonts packed inside the document only load from the main page
  document.querySelectorAll('.doc-font').forEach(s => s.remove());
  for (const s of [...styles.children]) if (s.textContent.startsWith('@font-face')) { const c = s.cloneNode(true); c.className = 'doc-font'; document.head.append(c); }
  let usual = null;
  if (got.usual) { usual = document.createElement('div'); await docx.renderAsync(got.usual, usual, document.createElement('div'), OPTIONS); }
  body.querySelectorAll('a[href]').forEach(a => { if (/^(https?|mailto):/i.test(a.href) && a.getAttribute('href')[0] !== '#') { a.target = '_blank'; a.rel = 'noopener noreferrer'; } else a.removeAttribute('href'); });
  // List numbers take the font of the words beside them
  body.querySelectorAll('p[class*="docx-num"]').forEach(p => { const s = p.querySelector('span'); if (s) { const c = getComputedStyle(s); p.style.fontFamily = c.fontFamily; p.style.fontSize = c.fontSize; } });
  await Promise.all([...body.querySelectorAll('img')].map(i => i.decode().catch(() => {})));
  await document.fonts.ready;
  await new Promise(r => setTimeout(r, 650)); // The library places tab stops after half a second
  media = got.media;
  return { body, usual: usual && [...usual.querySelectorAll('section.docx')] };
}
async function openText(file) {
  const body = document.createElement('div'), wrap = document.createElement('div'), page = document.createElement('section'), art = document.createElement('article'), base = document.createElement('style');
  base.textContent = BASE + '.docx-wrapper{display:flex;flex-flow:column}section.docx{box-sizing:border-box;display:flex;flex-flow:column;width:595.3pt;min-height:841.9pt;padding:64pt;color:#000;font:11pt/1.45 Arial,Helvetica,sans-serif}article{margin-bottom:auto}p{margin:0;min-height:1.45em;white-space:pre-wrap;overflow-wrap:anywhere}';
  wrap.className = 'docx-wrapper'; page.className = 'docx';
  let text; const data = await bytes(file);
  try { text = new TextDecoder(data[0] === 0xff && data[1] === 0xfe ? 'utf-16le' : 'utf-8', { fatal: true }).decode(data); } catch (e) { text = new TextDecoder('windows-1252').decode(data); }
  text.replace(/\s+$/, '').split(/\r\n?|\n/).forEach(l => { const p = document.createElement('p'); p.textContent = l; art.append(p); });
  page.append(art); wrap.append(page); body.append(wrap); $('desk').hidden = false; root.replaceChildren(base, body); body.style.visibility = 'hidden'; media = [];
  return { body, usual: null };
}

/* ---------- Breaking into pages ---------- */
const bottom = e => e.getBoundingClientRect().bottom, tall = e => e.getBoundingClientRect().height;
const filled = e => !!e.textContent.trim() || !!e.querySelector('img, svg, canvas, math');
// Splits a paragraph at the last line that fits. Returns the part above the split
function sliceText(p, limit) {
  const walk = document.createTreeWalker(p, NodeFilter.SHOW_TEXT), r = document.createRange(), over = () => { const b = r.getBoundingClientRect(); return b.height > 0 && b.bottom > limit; };
  let t;
  while (t = walk.nextNode()) {
    r.selectNodeContents(t); if (!over()) continue;
    let lo = 0, hi = t.length;
    while (lo < hi) { const m = lo + hi >> 1; r.setStart(t, 0); r.setEnd(t, m + 1); if (over()) hi = m; else lo = m + 1; }
    if (lo < t.length && /[\udc00-\udfff]/.test(t.data[lo])) lo--;
    r.setStart(t, lo); r.setEnd(t, Math.min(t.length, lo + 1));
    const b = r.getBoundingClientRect(); if (b.top - p.getBoundingClientRect().top < b.height * 1.6) return null; // Never leave a single line behind
    r.setStart(p, 0); r.setEnd(t, lo);
    const front = p.cloneNode(false), just = getComputedStyle(p).textAlign === 'justify'; front.append(r.extractContents());
    front.style.marginBottom = 0; if (just) front.style.textAlignLast = 'justify'; p.classList.add('cont');
    return front;
  }
  return null;
}
function sliceRows(table, limit) {
  const rows = [...table.rows]; let n = rows.findIndex(r => bottom(r) > limit + .5);
  if (n < 0) return null;
  const front = table.cloneNode(false), cols = table.querySelector(':scope > colgroup');
  let part = null;
  // A very tall row, common in CV layouts, is divided cell by cell
  if (tall(rows[n]) > 260) {
    const row = rows[n]; part = row.cloneNode(false); part.style.height = '';
    const pairs = [...row.cells].map(c => { const f = c.cloneNode(false); part.append(f); return [c, f]; });
    pairs.forEach(([c, f]) => { if (c.style.display !== 'none') take(c, f, limit - parseFloat(getComputedStyle(c).paddingBottom)); });
    if (!filled(part)) { pairs.forEach(([c, f]) => c.prepend(...f.childNodes)); part = null; } else row.style.height = '';
  }
  // Don't cut through cells that span several rows
  if (!part) for (let again = true; again && n > 0;) { again = false; for (let i = 0; i < n; i++) if ([...rows[i].cells].some(c => c.style.display !== 'none' && i + c.rowSpan > n)) { n = i; again = true; break; } }
  if (!n && !part) return null;
  if (cols) front.append(cols.cloneNode(true));
  front.append(...rows.slice(0, n)); if (part) front.append(part);
  return front;
}
function sliceList(list, limit) {
  const front = list.cloneNode(false), had = list.children.length; take(list, front, limit);
  if (!front.children.length) return null;
  list.start = (list.start || 1) + had - list.children.length; return front;
}
const slice = (k, limit) => k.localName === 'p' ? sliceText(k, limit) : k.localName === 'table' ? sliceRows(k, limit) : k.localName === 'ol' ? sliceList(k, limit) : null;
// Moves whatever fits above the limit from the start of one element to another
function take(from, to, limit) {
  const kids = [...from.children]; let i = kids.findIndex(k => bottom(k) > limit + .5), part = null;
  if (i < 0) i = kids.length; else part = slice(kids[i], limit);
  if (!part && i > 1 && i < kids.length && /heading|title/i.test(kids[i - 1].className)) i--; // Keep a heading with what follows it
  to.append(...kids.slice(0, i)); if (part) to.append(part);
  if (i < kids.length && to.lastElementChild) to.lastElementChild.style.marginBottom = 0; // Space after the last line belongs to nobody
  return i > 0 || !!part;
}
function nextPage(s, H, usual) {
  const arts = [...s.querySelectorAll(':scope > article')], limit = bottom(arts[arts.length - 1]) - (tall(s) - H), front = s.cloneNode(false);
  let at = arts.findIndex(a => bottom(a) > limit + .5); if (at < 0) at = arts.length - 1;
  const art = arts[at], piece = art.cloneNode(false), columns = +getComputedStyle(art).columnCount > 1;
  let moved = false;
  if (columns) {
    // Columns rebalance as text leaves, so lift blocks off the end until the page fits
    const rest = [];
    while (art.children.length > 1 && bottom(art) > limit) { rest.unshift(art.lastElementChild); art.lastElementChild.remove(); }
    if (rest.length) { piece.append(...art.childNodes); art.append(...rest); moved = true; }
  } else moved = take(art, piece, limit);
  if (!moved && !at) {
    // One thing taller than a page, such as a big picture: make it fit
    const k = art.firstElementChild; if (!k) return null;
    const room = Math.max(40, limit - k.getBoundingClientRect().top); k.style.zoom = Math.max(.1, room / tall(k) * .985); piece.append(k);
  }
  const head = s.querySelector(':scope > header'), foot = s.querySelector(':scope > footer');
  if (head) front.append(head.cloneNode(true));
  front.append(...arts.slice(0, at), piece); if (foot) front.append(foot.cloneNode(true));
  if (usual) for (const [old, tag] of [[head, 'header'], [foot, 'footer']]) {
    const fresh = usual.querySelector(`:scope > ${tag}`)?.cloneNode(true); old?.remove(); if (fresh) tag === 'header' ? s.prepend(fresh) : s.append(fresh);
  }
  return front;
}
async function paginate(body, usual) {
  const sections = [...body.querySelectorAll('section.docx')]; let count = 0;
  for (const [i, s] of sections.entries()) {
    const H = parseFloat(getComputedStyle(s).minHeight) || 1056, arts = s.querySelectorAll(':scope > article');
    s.querySelectorAll(':scope > ol').forEach(o => arts[arts.length - 1]?.append(o));
    let swap = usual?.[i];
    while (arts.length && tall(s) > H + 1 && count < 3000) {
      const front = nextPage(s, H, swap); if (!front) break;
      swap = null; s.before(front);
      if (++count % 8 === 0) { say(`Laying out page ${count}`); await new Promise(r => setTimeout(r)); }
      if (![...arts].some(filled)) { s.remove(); break; }
    }
    if (s.isConnected) count++;
  }
  const all = [...body.querySelectorAll('section.docx')], sizes = new Map(); let rules = '';
  all.forEach((s, i) => {
    const r = s.getBoundingClientRect(), H = parseFloat(getComputedStyle(s).minHeight), key = `${(r.width / 96).toFixed(3)}in ${(H / 96).toFixed(3)}in`;
    if (!sizes.has(key)) { const id = 'p' + sizes.size; sizes.set(key, id); rules += `@page${sizes.size > 1 ? ' ' + id : ''}{size:${key};margin:0}`; }
    if (sizes.get(key) !== 'p0') s.style.page = sizes.get(key);
    // A hair under the sheet, so rounding never pushes out a blank page
    s.style.minHeight = 0; s.style.height = H - 1 + 'px';
    const w = document.createTreeWalker(s, NodeFilter.SHOW_TEXT); let t;
    while (t = w.nextNode()) if (/[\uE0F1\uE0F2]/.test(t.data)) t.data = t.data.replaceAll(PAGE, i + 1).replaceAll(PAGES, all.length);
  });
  let sheet = $('page-size'); if (!sheet) { sheet = document.createElement('style'); sheet.id = 'page-size'; document.head.append(sheet); }
  sheet.textContent = rules; pageWidth = Math.max(...all.map(s => s.offsetWidth));
  return all.length;
}
function fit() { const w = root.querySelector('.docx-wrapper'); if (w && pageWidth) w.style.zoom = Math.min(1, $('paper-view').clientWidth / pageWidth); }
new ResizeObserver(fit).observe($('paper-view'));

/* ---------- Buttons ---------- */
function controls() {
  const ready = !busy && !!root.querySelector('section.docx');
  document.querySelectorAll('[data-act]').forEach(b => b.disabled = !ready); $('media').disabled = !ready || !media.length;
  $('pick').disabled = $('more').disabled = busy; $('empty').hidden = busy || ready; $('desk').hidden = !ready && !busy;
}
async function open(list) {
  if (busy || !list.length) return;
  const file = list.find(f => /\.(docx|docm|dotx|txt)$/i.test(f.name)) || list[0];
  busy = true; pageWidth = 0; root.replaceChildren(); $('count').textContent = ''; controls(); say(`Opening ${file.name}`);
  try {
    if (/\.pdf$/i.test(file.name)) throw new Error('is a PDF. Open it on the PDF page instead.');
    const { body, usual } = await (/\.txt$/i.test(file.name) ? openText : openWord)(file), n = await paginate(body, usual);
    body.style.visibility = ''; name = file.name.replace(/\.[^.]+$/, ''); fit();
    $('count').textContent = `${n} page${n === 1 ? '' : 's'}`; say(list.length > 1 ? `Opened ${file.name}. One document opens at a time.` : `Opened ${file.name}.`);
  } catch (e) {
    root.replaceChildren(); media = []; if (!/^(is|isn’t|couldn’t) /.test(e.message)) console.error(e);
    say(`${file.name} ${/^(is|isn’t|couldn’t) /.test(e.message) ? e.message : 'couldn’t be opened.'}`);
  }
  busy = false; controls();
}
// The browser suggests the page title as the PDF's file name
const title = document.title;
addEventListener('beforeprint', () => { if (name && !$('desk').hidden) { document.title = name; document.body.classList.add('printing'); } });
addEventListener('afterprint', () => { document.title = title; document.body.classList.remove('printing'); });
$('print').onclick = () => print();
$('words').onclick = () => {
  const out = [], line = e => e.textContent.replace(/\u00a0/g, ' ').trimEnd();
  const walk = e => { for (const k of e.children) {
    if (k.localName === 'table') for (const r of k.rows) out.push([...r.cells].filter(c => c.style.display !== 'none').map(c => line(c).trim()).join('\t'));
    else if (k.localName === 'p') { if (k.classList.contains('cont') && out.length) out[out.length - 1] += k.textContent; else out.push(line(k)); } else walk(k);
  } };
  root.querySelectorAll('section.docx > article').forEach(walk);
  if (!out.join('').trim()) return say('This document has no text to save.');
  save(new Blob([out.join('\r\n') + '\r\n'], { type: 'text/plain' }), name + '.txt'); say('Saved the text.');
};
$('media').onclick = async () => {
  const files = await Promise.all(media.map(async f => ({ name: f.name.split('/').pop(), blob: await f.async('blob') })));
  if (files.length === 1) save(files[0].blob, `${name} ${files[0].name}`); else save(await zip(files), name + ' pictures.zip');
  say(`Saved ${files.length} picture${files.length === 1 ? '' : 's'}.`);
};
$('pick').onclick = $('more').onclick = () => $('input').click();
$('input').onchange = e => { const l = [...e.target.files]; e.target.value = ''; open(l); };
let depth = 0;
const hasFiles = e => e.dataTransfer && [...e.dataTransfer.types].includes('Files');
addEventListener('dragenter', e => { if (hasFiles(e)) { e.preventDefault(); depth++; $('drop').hidden = false; } });
addEventListener('dragover', e => { if (hasFiles(e)) e.preventDefault(); });
addEventListener('dragleave', e => { if (hasFiles(e) && --depth <= 0) { depth = 0; $('drop').hidden = true; } });
addEventListener('drop', e => { if (hasFiles(e)) { e.preventDefault(); depth = 0; $('drop').hidden = true; open([...e.dataTransfer.files]); } });
controls();
