// Sizes in millimetres. head is the allowed range from chin to top of head. Keep the links: they are where each rule was checked
const DOCS = [
  { name: 'Canada visa or study permit', w: 35, h: 45, head: [31, 36], url: 'https://www.canada.ca/content/dam/ircc/migration/ircc/english/pdf/photospecs-e.pdf' },
  { name: 'Canada PR card', w: 50, h: 70, head: [31, 36], url: 'https://www.canada.ca/en/immigration-refugees-citizenship/services/permanent-residents/card/photos.html' },
  { name: 'Canada passport', w: 50, h: 70, head: [31, 36], url: 'https://www.canada.ca/en/immigration-refugees-citizenship/services/canadian-passports/photos.html', caution: 'Canada only accepts passport photos taken in person by a commercial photographer, and not ones made with photo software. Use this to check sizing, not to apply.' },
  { name: 'US passport or visa', w: 50.8, h: 50.8, label: '2 × 2 inches', head: [25, 35], top: .22, url: 'https://travel.state.gov/en/passports/apply/help/photos.html' },
  { name: 'US Diversity Visa entry', w: 50.8, h: 50.8, label: '600 × 600 pixels', head: [25.4, 35], top: .22, px: 600, max: 240000, url: 'https://travel.state.gov/content/travel/en/us-visas/visa-information-resources/photos/frequently-asked-questions.html' },
  { name: 'UK passport', w: 35, h: 45, head: [29, 34], url: 'https://www.gov.uk/photos-for-passports/photo-requirements', caution: 'The UK says a printed photo must not be cut down from a larger picture. For an online application, follow the digital photo rules instead.' },
  { name: 'Schengen visa', w: 35, h: 45, head: [32, 36], url: 'https://mzv.gov.cz/jnp/en/information_for_aliens/supporting_documents_overview/photo.html', caution: 'The head size is the commonly used one. Check with the embassy you are applying to.' },
  { name: 'Nepal passport', w: 35, h: 45, head: [30, 33], about: 'About 70% of the photo', url: 'https://au.nepalembassy.gov.np/pages/required-documents-10/', caution: 'Use a white background. Photos with a tika on the forehead are not accepted.' },
  { name: 'Australia passport', w: 35, h: 45, head: [32, 36], url: 'https://www.passports.gov.au/passport-photos', caution: 'Australia’s passport office advises against online photo services because of identity fraud. This page never uploads your photo, but check their advice first.' },
  { name: 'Other: 35 × 45 mm', w: 35, h: 45 }, { name: 'Other: 2 × 2 inches', w: 50.8, h: 50.8, label: '2 × 2 inches' }, { name: 'Other: my own size', own: true }
];
const DPI = 600, SHEET_DPI = 300;
let img = null, photoName = 'photo', cx = 0, cy = 0, scale = 1, least = 1, quarter = 0; // scale: photo pixels per mm of the frame, cx and cy: offset of the picture centre in mm

const mm = n => +n.toFixed(1) + '';
function doc() {
  const d = DOCS[$('doc').value];
  if (!d.own) return d;
  const side = i => Math.max(10, Math.min(150, +$(i).value || 35));
  return { ...d, w: side('ow'), h: side('oh') };
}
// Where the chin line and the top-of-head band sit, in mm from the top
function lines(d) {
  const [a, b] = d.head || [d.h * .65, d.h * .78], mid = (a + b) / 2, crown = (d.h - mid) * (d.top || .36);
  return { chin: crown + mid, high: crown + mid - b, low: crown + mid - a };
}
const pixels = d => d.px ? [d.px, d.px] : [Math.round(d.w / 25.4 * DPI), Math.round(d.h / 25.4 * DPI)];
const turned = () => quarter % 180 ? [img.naturalHeight, img.naturalWidth] : [img.naturalWidth, img.naturalHeight];

function paint(canvas, W, H, d) {
  canvas.width = W; canvas.height = H;
  const x = canvas.getContext('2d'), k = W / d.w;
  x.fillStyle = '#fff'; x.fillRect(0, 0, W, H); x.imageSmoothingQuality = 'high';
  x.translate(W / 2 + cx * k, H / 2 + cy * k); x.rotate((+$('tilt').value + quarter) * Math.PI / 180); x.scale(k / scale, k / scale);
  x.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
  return canvas;
}
// Keeps the photo covering the whole frame, whatever the tilt
function settle() {
  const d = doc(), t = Math.abs(+$('tilt').value) * Math.PI / 180, [iw, ih] = turned(), c = Math.cos(t), s = Math.sin(t);
  const needW = d.w * c + d.h * s, needH = d.w * s + d.h * c;
  least = Math.min(iw / needW, ih / needH);
  // Changing the size keeps whatever is in the middle of the frame in the middle
  const old = scale;
  scale = least / (1 + 4 * ($('zoom').value / 100) ** 1.6); cx *= old / scale; cy *= old / scale;
  const a = +$('tilt').value * Math.PI / 180, rx = Math.max(0, (iw / scale - needW) / 2), ry = Math.max(0, (ih / scale - needH) / 2);
  let u = cx * Math.cos(a) + cy * Math.sin(a), v = -cx * Math.sin(a) + cy * Math.cos(a);
  u = Math.max(-rx, Math.min(rx, u)); v = Math.max(-ry, Math.min(ry, v));
  cx = u * Math.cos(a) - v * Math.sin(a); cy = u * Math.sin(a) + v * Math.cos(a);
}
let later;
function refresh() {
  const d = doc(), l = lines(d);
  $('own').hidden = !d.own;
  $('facts').textContent = `${d.label || `${mm(d.w)} × ${mm(d.h)} mm`}. ` + (d.head ? `${d.about || `Head ${mm(d.head[0])} to ${mm(d.head[1])} mm`} from chin to top.` : 'Head guides are a general suggestion.');
  $('caution').hidden = !d.caution; $('caution').textContent = d.caution || '';
  $('tilt-out').textContent = $('tilt').value + '°';
  $('print-group').hidden = !!d.px;
  if (!img) return;
  settle();
  const H = 520, W = Math.round(H * d.w / d.h), k = Math.min(1, 620 / W);
  paint($('photo'), Math.round(W * k) * 2, Math.round(H * k) * 2, d);
  $('photo').style.width = Math.round(W * k) + 'px';
  const wide = (l.chin - (l.high + l.low) / 2) * .37, mid = (l.high + l.low) / 2;
  $('guide-lines').setAttribute('viewBox', `0 0 ${d.w} ${d.h}`);
  $('guide-lines').innerHTML = `<rect y="${l.high}" width="${d.w}" height="${l.low - l.high}" fill="#e2007a" opacity=".32"/><path d="M0 ${l.chin}H${d.w}" stroke="#fff" stroke-width=".7"/><path d="M0 ${l.chin}H${d.w}" stroke="#e2007a" stroke-width=".45"/><ellipse cx="${d.w / 2}" cy="${(l.chin + mid) / 2}" rx="${wide}" ry="${(l.chin - mid) / 2}" fill="none" stroke="#fff" stroke-width=".55"/><ellipse cx="${d.w / 2}" cy="${(l.chin + mid) / 2}" rx="${wide}" ry="${(l.chin - mid) / 2}" fill="none" stroke="#14161f" stroke-width=".25" stroke-dasharray="1 1"/><path d="M${d.w / 2} 0V${d.h}" stroke="#fff" stroke-width=".2" opacity=".8"/>`;
  const [pw, ph] = pixels(d), sharp = scale * 25.4;
  $('one-note').textContent = `JPG, ${pw} × ${ph} pixels${d.max ? `, under ${d.max / 1000} KB` : `, prints at ${mm(d.w)} × ${mm(d.h)} mm`}`;
  $('low').hidden = sharp >= 280;
  $('low').textContent = 'This part of the photo is small and may look blurry in print. Use a larger photo, or stand closer to the camera.';
  clearTimeout(later); later = setTimeout(() => { if (img && !doc().px) sheet($('sheet'), 100); }, 120);
}
// Fits as many photos as possible, turning the paper when that helps
function layout(d) {
  const [a, b] = $('paper').value.split('x').map(Number), gap = 3, edge = 4;
  const fit = (W, H) => ({ W, H, nx: Math.max(0, Math.floor((W - edge * 2 + gap) / (d.w + gap))), ny: Math.max(0, Math.floor((H - edge * 2 + gap) / (d.h + gap))), gap });
  const p = fit(a, b), q = fit(b, a);
  return q.nx * q.ny > p.nx * p.ny ? q : p;
}
function sheet(canvas, dpi) {
  const d = doc(), g = layout(d), px = v => Math.round(v / 25.4 * dpi), n = g.nx * g.ny;
  canvas.width = px(g.W); canvas.height = px(g.H);
  const x = canvas.getContext('2d'), w = px(d.w), h = px(d.h);
  x.fillStyle = '#fff'; x.fillRect(0, 0, canvas.width, canvas.height);
  $('sheet').hidden = !n; $('sheet-jpg').disabled = $('sheet-pdf').disabled = !n;
  $('sheet-note').textContent = n ? `${n} photo${n > 1 ? 's' : ''} with cutting marks. Print at 100% or “actual size”.` : 'This photo is too big for that paper.';
  if (!n) return;
  const one = paint(document.createElement('canvas'), w, h, d), left = (g.W - g.nx * d.w - (g.nx - 1) * g.gap) / 2, top = (g.H - g.ny * d.h - (g.ny - 1) * g.gap) / 2, t = Math.max(1, px(.15)), long = px(1.2);
  x.fillStyle = '#666';
  for (let i = 0; i < g.nx; i++) for (let j = 0; j < g.ny; j++) {
    const X = px(left + i * (d.w + g.gap)), Y = px(top + j * (d.h + g.gap));
    x.drawImage(one, X, Y);
    // Marks sit outside the corners, so none are left on the cut photo
    for (const u of [X - t, X + w]) for (const v of [Y - long, Y + h]) x.fillRect(u, v, t, long);
    for (const v of [Y - t, Y + h]) for (const u of [X - long, X + w]) x.fillRect(u, v, long, t);
  }
}
const fileName = extra => `${photoName} ${DOCS[$('doc').value].name.replace(/^Other: /, '').replace(/ × /g, 'x').toLowerCase()}${extra}`;
async function onePhoto() {
  const d = doc(), [w, h] = pixels(d), c = paint(document.createElement('canvas'), w, h, d);
  for (let q = .95; q > .3; q -= .05) { const b = await blobOf(c, 'image/jpeg', q); if (!d.max || b.size <= d.max) return withDpi(b, d.px ? 300 : DPI); }
  throw new Error('too big');
}
async function sheetJpg() { const c = document.createElement('canvas'); sheet(c, SHEET_DPI); return { w: c.width, h: c.height, dpi: SHEET_DPI, blob: await withDpi(await blobOf(c, 'image/jpeg', .95), SHEET_DPI) }; }

async function usePhoto(file) {
  if (!file) return;
  const url = URL.createObjectURL(file);
  try { img = await loadImage(url); if (!img.naturalWidth) throw 0; }
  catch (e) { URL.revokeObjectURL(url); $('low').hidden = false; $('low').textContent = /\.hei[cf]$/i.test(file.name) ? 'This browser can’t open HEIC photos. Try Safari.' : 'This file couldn’t be read as a photo.'; return; }
  photoName = file.name.replace(/\.[^.]+$/, '') || 'photo';
  cx = cy = quarter = 0; $('zoom').value = 0; $('tilt').value = 0;
  $('empty').hidden = true; $('frame').hidden = false;
  for (const i of ['zoom', 'tilt', 'quarter', 'again', 'one']) $(i).disabled = false;
  refresh();
}
$('doc').innerHTML = DOCS.map((d, i) => `<option value="${i}">${d.name}</option>`).join('');
$('table').innerHTML = DOCS.filter(d => d.url).map(d => `<tr><td>${d.name}</td><td>${d.label || `${d.w} × ${d.h} mm`}</td><td>${d.about || (d.px ? '50 to 69% of the photo' : `${d.head[0]} to ${d.head[1]} mm`)}</td><td><a href="${d.url}" target="_blank" rel="noopener">Official page<span class="sr"> for ${d.name}</span></a></td></tr>`).join('');
for (const i of ['doc', 'ow', 'oh', 'zoom', 'tilt', 'paper']) $(i).addEventListener('input', refresh);
$('quarter').onclick = () => { quarter = (quarter + 90) % 360; cx = cy = 0; refresh(); };
$('pick').onclick = $('again').onclick = () => $('input').click();
$('input').onchange = e => { usePhoto(e.target.files[0]); e.target.value = ''; };
$('one').onclick = async () => save(await onePhoto(), fileName('.jpg'));
$('sheet-jpg').onclick = async () => save((await sheetJpg()).blob, fileName(' sheet.jpg'));
$('sheet-pdf').onclick = async () => { const s = await sheetJpg(); save(toPdf([{ ...s, jpg: await bytes(s.blob) }]), fileName(' sheet.pdf')); };

// Drag with one finger or the mouse, pinch with two
const held = new Map(), frame = $('frame');
const perMm = () => $('photo').getBoundingClientRect().width / doc().w;
frame.addEventListener('pointerdown', e => { frame.setPointerCapture(e.pointerId); held.set(e.pointerId, [e.clientX, e.clientY]); });
frame.addEventListener('pointermove', e => {
  const was = held.get(e.pointerId); if (!was) return;
  const other = [...held].find(([id]) => id !== e.pointerId)?.[1], now = [e.clientX, e.clientY];
  cx += (now[0] - was[0]) / perMm() / held.size; cy += (now[1] - was[1]) / perMm() / held.size;
  if (other) grow((Math.hypot(now[0] - other[0], now[1] - other[1]) - Math.hypot(was[0] - other[0], was[1] - other[1])) / 5);
  held.set(e.pointerId, now); refresh();
});
for (const t of ['pointerup', 'pointercancel']) frame.addEventListener(t, e => held.delete(e.pointerId));
const grow = by => { $('zoom').value = +$('zoom').value + by; };
frame.addEventListener('wheel', e => { e.preventDefault(); grow(e.deltaY < 0 ? 2 : -2); refresh(); }, { passive: false });
frame.addEventListener('keydown', e => {
  const m = { ArrowLeft: [-.5, 0], ArrowRight: [.5, 0], ArrowUp: [0, -.5], ArrowDown: [0, .5] }[e.key];
  if (m) { cx += m[0]; cy += m[1]; } else if (e.key === '+' || e.key === '=') grow(2); else if (e.key === '-') grow(-2); else return;
  e.preventDefault(); refresh();
});
let depth = 0;
const hasFiles = e => e.dataTransfer && [...e.dataTransfer.types].includes('Files');
addEventListener('dragenter', e => { if (hasFiles(e)) { e.preventDefault(); depth++; $('drop').hidden = false; } });
addEventListener('dragover', e => { if (hasFiles(e)) e.preventDefault(); });
addEventListener('dragleave', e => { if (hasFiles(e) && --depth <= 0) { depth = 0; $('drop').hidden = true; } });
addEventListener('drop', e => { if (hasFiles(e)) { e.preventDefault(); depth = 0; $('drop').hidden = true; usePhoto(e.dataTransfer.files[0]); } });
addEventListener('paste', e => { const f = e.clipboardData?.files[0]; if (f) usePhoto(f); });
refresh();
