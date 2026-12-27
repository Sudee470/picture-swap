// Turns pixels into SVG shapes. Runs in a worker, or on the page when workers are unavailable.
function traceImage({ width: w, height: h, data }, { colors = 8, detail = 1, mono = false }) {
  const N = w * h, NONE = 255;
  const label = new Uint8Array(N);

  // 1. Pick a palette: group similar colours, then refine with k-means
  let palette;
  if (mono) {
    const hist = new Float64Array(256), lum = new Uint8Array(N);
    let n = 0, sum = 0;
    for (let i = 0; i < N; i++) {
      const o = i * 4;
      lum[i] = data[o] * .299 + data[o + 1] * .587 + data[o + 2] * .114;
      if (data[o + 3] >= 128) { hist[lum[i]]++; n++; sum += lum[i]; }
    }
    // Otsu: the threshold that best separates dark from light
    let nb = 0, sb = 0, best = -1, first = 127, last = 127;
    for (let t = 0; t < 255; t++) {
      nb += hist[t]; sb += t * hist[t];
      if (!nb || nb === n) continue;
      const d = sb / nb - (sum - sb) / (n - nb), v = nb * (n - nb) * d * d;
      if (v > best * 1.000001) { best = v; first = last = t; } else if (v >= best * .999999) last = t;
    }
    const cut = (first + last) / 2;
    palette = [[0, 0, 0], [255, 255, 255]];
    for (let i = 0; i < N; i++) label[i] = data[i * 4 + 3] < 128 ? NONE : lum[i] <= cut ? 0 : 1;
  } else {
    const bins = new Map();
    for (let i = 0; i < N; i++) {
      const o = i * 4;
      if (data[o + 3] < 128) continue;
      const k = (data[o] >> 3) << 10 | (data[o + 1] >> 3) << 5 | data[o + 2] >> 3;
      let b = bins.get(k);
      if (!b) bins.set(k, b = [0, 0, 0, 0, 0]);
      b[0] += data[o]; b[1] += data[o + 1]; b[2] += data[o + 2]; b[3]++;
    }
    const pts = [...bins.values()].map(b => [b[0] / b[3], b[1] / b[3], b[2] / b[3], b[3], 0]);
    const dist = (a, b) => (a[0] - b[0]) ** 2 * .9 + (a[1] - b[1]) ** 2 * 1.4 + (a[2] - b[2]) ** 2 * .7;
    palette = [];
    if (pts.length) {
      palette.push(pts.reduce((a, b) => b[3] > a[3] ? b : a).slice(0, 3));
      const far = pts.map(p => dist(p, palette[0]));
      while (palette.length < Math.min(colors, pts.length)) {
        let bi = 0, bv = -1;
        for (let i = 0; i < pts.length; i++) { const v = far[i] * Math.sqrt(pts[i][3]); if (v > bv) { bv = v; bi = i; } }
        if (bv <= 0) break;
        palette.push(pts[bi].slice(0, 3));
        for (let i = 0; i < pts.length; i++) far[i] = Math.min(far[i], dist(pts[i], palette[palette.length - 1]));
      }
      for (let round = 0; round < 10; round++) {
        const sums = palette.map(() => [0, 0, 0, 0]);
        for (const p of pts) {
          let b = 0, bd = Infinity;
          for (let c = 0; c < palette.length; c++) { const d = dist(p, palette[c]); if (d < bd) { bd = d; b = c; } }
          p[4] = b; const s = sums[b];
          s[0] += p[0] * p[3]; s[1] += p[1] * p[3]; s[2] += p[2] * p[3]; s[3] += p[3];
        }
        palette = palette.map((c, i) => sums[i][3] ? [sums[i][0] / sums[i][3], sums[i][1] / sums[i][3], sums[i][2] / sums[i][3]] : c);
      }
    }
    const cache = new Map();
    for (let i = 0; i < N; i++) {
      const o = i * 4;
      if (data[o + 3] < 128) { label[i] = NONE; continue; }
      const k = (data[o] >> 3) << 10 | (data[o + 1] >> 3) << 5 | data[o + 2] >> 3;
      let b = cache.get(k);
      if (b === undefined) {
        let bd = Infinity;
        for (let c = 0; c < palette.length; c++) { const d = dist(data.subarray(o, o + 3), palette[c]); if (d < bd) { bd = d; b = c; } }
        cache.set(k, b);
      }
      label[i] = b;
    }
  }

  // 2. Clean up: thin blends along edges, then specks, join whichever neighbour surrounds them most
  const count = new Uint16Array(256);
  for (let pass = 0; pass < 2; pass++) {
    const src = label.slice();
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const i = y * w + x, own = src[i];
      let best = own, seen = 0;
      const near = [];
      for (let dy = -1; dy < 2; dy++) for (let dx = -1; dx < 2; dx++) {
        const l = src[i + dy * w + dx];
        if (l === own) seen++;
        if (!count[l]++) near.push(l);
      }
      if (seen < 4) for (const l of near) if (count[l] > count[best]) best = l;
      for (const l of near) count[l] = 0;
      label[i] = best;
    }
  }
  const minArea = Math.max(2, Math.round(N / 60000 * 3 / detail));
  const done = new Uint8Array(N), stack = new Int32Array(N);
  for (let s = 0; s < N; s++) {
    if (done[s]) continue;
    const l = label[s], cells = [];
    let top = 0, size = 0;
    const around = new Map();
    stack[top++] = s; done[s] = 1;
    while (top) {
      const i = stack[--top], x = i % w;
      if (size++ < minArea) cells.push(i);
      for (const j of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) {
        if (j < 0 || j >= N) continue;
        if (label[j] === l) { if (!done[j]) { done[j] = 1; stack[top++] = j; } }
        else around.set(label[j], (around.get(label[j]) || 0) + 1);
      }
    }
    if (size < minArea && around.size) {
      const to = [...around].reduce((a, b) => b[1] > a[1] ? b : a)[0];
      for (const i of cells) label[i] = to;
    }
  }

  // 3. Follow the outline of every colour along pixel edges.
  // Points where three colours meet stay fixed, so neighbouring shapes simplify their shared edge the same way and never gap.
  const W = w + 1, V = W * (h + 1), step = [1, W, -1, -W];
  const at = (x, y) => x < 0 || y < 0 || x >= w || y >= h ? 256 : label[y * w + x];
  const fixed = new Uint8Array(V), out = Array.from(palette, () => null);
  for (let y = 0; y <= h; y++) for (let x = 0; x <= w; x++) {
    const a = at(x - 1, y - 1), b = at(x, y - 1), c = at(x - 1, y), d = at(x, y);
    if (a === b && c === d && a === c) continue;
    const kinds = new Set([a, b, c, d]).size;
    if (kinds > 2 || (a === d && b === c) || ((x === 0 || x === w) && (y === 0 || y === h))) fixed[y * W + x] = 1;
  }
  const eps = .85 / detail;
  function simplify(p) {
    if (p.length < 3) return p;
    const keep = new Uint8Array(p.length), todo = [[0, p.length - 1]];
    keep[0] = keep[p.length - 1] = 1;
    while (todo.length) {
      const [a, b] = todo.pop(), [ax, ay] = p[a], dx = p[b][0] - ax, dy = p[b][1] - ay, len = Math.hypot(dx, dy);
      let far = 0, k = 0;
      for (let i = a + 1; i < b; i++) {
        const d = len ? Math.abs((p[i][0] - ax) * dy - (p[i][1] - ay) * dx) / len : Math.hypot(p[i][0] - ax, p[i][1] - ay);
        if (d > far) { far = d; k = i; }
      }
      if (far > eps) { keep[k] = 1; todo.push([a, k], [k, b]); }
    }
    return p.filter((_, i) => keep[i]);
  }
  const xy = v => [v % W, v / W | 0];
  const mids = (vs, closed) => {
    const m = [];
    for (let i = 0; i < vs.length - (closed ? 0 : 1); i++) { const a = xy(vs[i]), b = xy(vs[(i + 1) % vs.length]); m.push([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]); }
    return m;
  };
  const f = n => String(Math.round(n * 10) / 10), P = p => f(p[0]) + ' ' + f(p[1]);
  const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  function sharp(a, b, c) {
    const x1 = b[0] - a[0], y1 = b[1] - a[1], x2 = c[0] - b[0], y2 = c[1] - b[1], l1 = Math.hypot(x1, y1), l2 = Math.hypot(x2, y2);
    return l1 > 3 && l2 > 3 && (x1 * x2 + y1 * y2) / (l1 * l2) < .55;
  }
  const bend = (a, b, c) => sharp(a, b, c) ? `L${P(b)}L${P(mid(b, c))}` : `Q${P(b)} ${P(mid(b, c))}`;
  function loopPath(vs) {
    const first = vs.findIndex(v => fixed[v]);
    if (first < 0) {
      // A closed outline shared by exactly two colours: start and direction must not depend on which side we are on
      let s = 0;
      for (let i = 1; i < vs.length; i++) if (vs[i] < vs[s]) s = i;
      let r = [...vs.slice(s), ...vs.slice(0, s)];
      if (r[1] > r[r.length - 1]) r = [r[0], ...r.slice(1).reverse()];
      const m = mids(r, true);
      let k = 0, fd = 0;
      m.forEach((p, i) => { const d = Math.hypot(p[0] - m[0][0], p[1] - m[0][1]); if (d > fd) { fd = d; k = i; } });
      const p = [...simplify(m.slice(0, k + 1)), ...simplify([...m.slice(k), m[0]]).slice(1, -1)];
      if (p.length < 3) return '';
      let d = 'M' + P(mid(p[p.length - 1], p[0]));
      for (let i = 0; i < p.length; i++) d += bend(p[(i || p.length) - 1], p[i], p[(i + 1) % p.length]);
      return d + 'Z';
    }
    const r = [...vs.slice(first), ...vs.slice(0, first), vs[first]];
    let d = 'M' + P(xy(r[0])), a = 0;
    for (let i = 1; i < r.length; i++) {
      if (!fixed[r[i]]) continue;
      let seg = r.slice(a, i + 1), flip = seg[0] > seg[seg.length - 1] || (seg[0] === seg[seg.length - 1] && seg[1] > seg[seg.length - 2]);
      if (flip) seg.reverse();
      let p = simplify([xy(seg[0]), ...mids(seg), xy(seg[seg.length - 1])]);
      if (flip) p = p.reverse();
      for (let j = 1; j < p.length - 1; j++) d += bend(j === 1 ? p[0] : mid(p[j - 1], p[j]), p[j], j === p.length - 2 ? p[j + 1] : p[j + 1]);
      d += 'L' + P(p[p.length - 1]);
      a = i;
    }
    return d + 'Z';
  }
  const edges = new Uint8Array(V);
  let shapes = 0;
  for (let c = 0; c < palette.length; c++) {
    edges.fill(0);
    let any = false;
    for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
      if (label[i] !== c) continue;
      any = true;
      const v = y * W + x;
      if (at(x, y - 1) !== c) edges[v] |= 1;
      if (at(x + 1, y) !== c) edges[v + 1] |= 2;
      if (at(x, y + 1) !== c) edges[v + W + 1] |= 4;
      if (at(x - 1, y) !== c) edges[v + W] |= 8;
    }
    if (!any) continue;
    let d = '';
    for (let s = 0; s < V; s++) while (edges[s]) {
      const vs = [];
      let v = s, dir = 31 - Math.clz32(edges[s] & -edges[s]);
      do {
        vs.push(v); edges[v] &= ~(1 << dir); v += step[dir];
        for (const t of [1, 0, 3]) if (edges[v] & 1 << (dir + t & 3)) { dir = dir + t & 3; break; }
      } while (v !== s || (edges[s] && vs.length < 3));
      const path = loopPath(vs);
      if (path) { d += path; shapes++; }
    }
    out[c] = d;
  }
  const hex = c => '#' + c.map(v => Math.round(v).toString(16).padStart(2, '0')).join('');
  const body = out.map((d, i) => d ? `<path fill="${hex(palette[i])}" stroke="${hex(palette[i])}" d="${d}"/>` : '').join('\n');
  return { body: `<g fill-rule="evenodd" stroke-width=".5" stroke-linejoin="round">\n${body}\n</g>`, shapes, colors: out.filter(Boolean).length };
}
if (typeof window === 'undefined') onmessage = e => {
  try { postMessage({ ok: traceImage(e.data.image, e.data.options) }); } catch (err) { postMessage({ error: String(err) }); }
};
