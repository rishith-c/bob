// Exact part pose from the camera pixels. Claude names each part and roughly where it is; this measures the real
// centre, long-axis angle and size of each part in the full-resolution frame, so the 3D twin sits exactly where the
// real part does. Pure JS on a raw bitmap (BGRA or RGBA, 4 bytes a pixel), so it runs the same on macOS and Windows.
//
// refine({ data, width, height }, seen) -> { seen, scale? }
//   seen[i] gains x, y (0..1 of the frame), angle (degrees clockwise from frame-up, towards the part's front end),
//   w, h (long and short side as a fraction of the frame WIDTH) and measured: true. A part it can't isolate keeps
//   its last pose, with measured: false and lost (ticks since it was last measured) if it had been measured before.
//   scale = { mmPerFrameWidth, from } when a part of known size is in view: real millimetres across the whole frame.

const GRID = 180;                 // cells along the longer side of a part's search window
const KNOWN_MM = {                // long side seen from above, connectors included
  'raspberry-pi-5': 88, 'raspberry-pi-4': 88, 'arduino-uno': 75, 'esp32-devkit': 52, 'l298n': 43, 'hc-sr04': 45, 'pca9685': 62.5, 'breadboard': 82.6,
};
const KNOWN_SHORT_MM = {          // short side seen from above: a measured outline must have this shape to set the scale
  'raspberry-pi-5': 56, 'raspberry-pi-4': 56, 'arduino-uno': 53.4, 'esp32-devkit': 28, 'l298n': 43, 'hc-sr04': 20, 'pca9685': 25.4, 'breadboard': 54.6,
};

function median(values) {
  const a = values.slice().sort((p, q) => p - q);
  return a[a.length >> 1];
}

function measure(bmp, part, { alone = false } = {}) {
  const { data, width: W, height: H } = bmp;
  // Search window: the part's rough box grown 1.8x, at least 12% of the frame width, square in pixels.
  const half = Math.max(0.06, 0.9 * Math.max(part.w || 0, part.h || 0, 0.1)) * W;
  const x0 = Math.max(0, Math.round(part.x * W - half)), x1 = Math.min(W, Math.round(part.x * W + half));
  const y0 = Math.max(0, Math.round(part.y * H - half)), y1 = Math.min(H, Math.round(part.y * H + half));
  const step = Math.max(1, Math.ceil(Math.max(x1 - x0, y1 - y0) / GRID));
  const gw = Math.floor((x1 - x0) / step), gh = Math.floor((y1 - y0) / step);
  if (gw < 16 || gh < 16) return null;
  const px = (gx, gy) => ((y0 + gy * step) * W + x0 + gx * step) * 4;

  // Background = the median colour of the window's border.
  const b0 = [], b1 = [], b2 = [];
  for (let gx = 0; gx < gw; gx++) for (const gy of [0, gh - 1]) { const i = px(gx, gy); b0.push(data[i]); b1.push(data[i + 1]); b2.push(data[i + 2]); }
  for (let gy = 0; gy < gh; gy++) for (const gx of [0, gw - 1]) { const i = px(gx, gy); b0.push(data[i]); b1.push(data[i + 1]); b2.push(data[i + 2]); }
  const bg = [median(b0), median(b1), median(b2)];

  let mask = new Uint8Array(gw * gh);
  for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) {
    const i = px(gx, gy);
    const d = Math.abs(data[i] - bg[0]) + Math.abs(data[i + 1] - bg[1]) + Math.abs(data[i + 2] - bg[2]);
    mask[gy * gw + gx] = d > 90 ? 1 : 0;
  }

  // Fill pinholes first: a board printed with white pads or carrying shiny pins is full of bench-coloured specks,
  // and the erosion below would eat that whole end of it. A cell joins when most of its neighbours are set, so a
  // wire (two neighbours) never grows.
  for (let pass = 0; pass < 2; pass++) {
    const src = mask; mask = src.slice();
    for (let gy = 1; gy < gh - 1; gy++) for (let gx = 1; gx < gw - 1; gx++) {
      const k = gy * gw + gx;
      if (src[k]) continue;
      const nb = src[k - gw - 1] + src[k - gw] + src[k - gw + 1] + src[k - 1] + src[k + 1] + src[k + gw - 1] + src[k + gw] + src[k + gw + 1];
      if (nb >= 5) mask[k] = 1;
    }
  }
  // Erode so thin things (wires, the soft edge of a shadow) drop out and only the body is left. Holes inside the body
  // (shiny ports, heat sinks) don't matter: the fit below uses the blob's outline. A square erosion is done as a row
  // pass then a column pass (same result, a fifth of the work); cells within r of the window edge always drop.
  const r = 2;
  const rows = new Uint8Array(gw * gh);
  for (let gy = 0; gy < gh; gy++) for (let gx = r, run = 0; gx < gw - r; gx++) {
    const k = gy * gw + gx;
    if (gx === r) { run = 0; for (let d = -r; d <= r; d++) run += mask[k + d]; } else run += mask[k + r] - mask[k - r - 1];
    rows[k] = run === 2 * r + 1 ? 1 : 0;
  }
  mask = new Uint8Array(gw * gh);
  for (let gx = r; gx < gw - r; gx++) for (let gy = r, run = 0; gy < gh - r; gy++) {
    const k = gy * gw + gx;
    if (gy === r) { run = 0; for (let d = -r; d <= r; d++) run += rows[k + d * gw]; } else run += rows[k + r * gw] - rows[k - (r + 1) * gw];
    mask[k] = run === 2 * r + 1 ? 1 : 0;
  }

  // The blob under the hint (the one with the most cells near the window's centre), else the largest one.
  const label = new Int32Array(gw * gh), stack = new Int32Array(gw * gh);
  const midX = (part.x * W - x0) / step, midY = (part.y * H - y0) / step, near = Math.max(4, 0.08 * Math.max(gw, gh));
  let bestN = 0, bestSize = 0, bestNear = 0;
  for (let s = 0, n = 0; s < mask.length; s++) {
    if (!mask[s] || label[s]) continue;
    n++;
    let top = 0, size = 0, close = 0;
    stack[top++] = s; label[s] = n;
    while (top) {
      const c = stack[--top], cx = c % gw;
      size++;
      if (Math.abs(cx - midX) <= near && Math.abs((c - cx) / gw - midY) <= near) close++;
      if (cx + 1 < gw && mask[c + 1] && !label[c + 1]) { label[c + 1] = n; stack[top++] = c + 1; }
      if (cx > 0 && mask[c - 1] && !label[c - 1]) { label[c - 1] = n; stack[top++] = c - 1; }
      if (c + gw < mask.length && mask[c + gw] && !label[c + gw]) { label[c + gw] = n; stack[top++] = c + gw; }
      if (c >= gw && mask[c - gw] && !label[c - gw]) { label[c - gw] = n; stack[top++] = c - gw; }
    }
    if (size >= 40 && (close > bestNear || (close === bestNear && size > bestSize))) { bestSize = size; bestN = n; bestNear = close; }
  }
  if (bestSize < 40 || bestSize > 0.7 * gw * gh) return null;
  // alone: the blob must stand clear of the window's edge (a part with an arm on it runs off the window).
  let edge = false;   // the blob runs off the window: it was cut off (a big part), or something joined it
  for (let gx = r; gx < gw - r && !edge; gx++) edge = label[r * gw + gx] === bestN || label[(gh - 1 - r) * gw + gx] === bestN;
  for (let gy = r; gy < gh - r && !edge; gy++) edge = label[gy * gw + r] === bestN || label[gy * gw + gw - 1 - r] === bestN;
  if (alone && edge) return null;

  // The tightest rectangle around the blob's convex hull: exact for boards and cases, whatever is printed on them.
  // The hull only needs the first and last cell of the blob in each row.
  const pts = [];
  for (let gy = 0; gy < gh; gy++) {
    let lo = -1, hi = -1;
    for (let gx = 0; gx < gw; gx++) if (label[gy * gw + gx] === bestN) { if (lo < 0) lo = gx; hi = gx; }
    if (lo >= 0) { pts.push([lo, gy]); if (hi !== lo) pts.push([hi, gy]); }
  }
  pts.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  const cross = (o, p, q) => (p[0] - o[0]) * (q[1] - o[1]) - (p[1] - o[1]) * (q[0] - o[0]);
  const chain = (list) => {
    const h = [];
    for (const p of list) { while (h.length >= 2 && cross(h[h.length - 2], h[h.length - 1], p) <= 0) h.pop(); h.push(p); }
    h.pop();
    return h;
  };
  const hull = [...chain(pts), ...chain(pts.slice().reverse())];
  let rect = null;
  for (let k = 0; k < 360; k++) {                               // 0 to 90 degrees in quarter-degree steps
    const t = (k * Math.PI) / 720, c = Math.cos(t), sn = Math.sin(t);
    let lo = Infinity, hi = -Infinity, slo = Infinity, shi = -Infinity;
    for (const [hx, hy] of hull) {
      const u = hx * c + hy * sn, v = -hx * sn + hy * c;
      if (u < lo) lo = u; if (u > hi) hi = u; if (v < slo) slo = v; if (v > shi) shi = v;
    }
    const area = (hi - lo) * (shi - slo);
    if (!rect || area < rect.area) rect = { area, t, lo, hi, slo, shi };
  }
  let theta = rect.t, ca = (rect.lo + rect.hi) / 2, cb = (rect.slo + rect.shi) / 2;
  let longCells = rect.hi - rect.lo, shortCells = rect.shi - rect.slo;
  // Centre in grid cells, then make "long" the u axis.
  const gcx = ca * Math.cos(theta) - cb * Math.sin(theta), gcy = ca * Math.sin(theta) + cb * Math.cos(theta);
  if (shortCells > longCells) { theta += Math.PI / 2; [longCells, shortCells] = [shortCells, longCells]; }
  const ux = Math.cos(theta), uy = Math.sin(theta);
  const cx = x0 + gcx * step + 0.5, cy = y0 + gcy * step + 0.5;   // the pixel's centre, not its corner
  const long = (longCells + 2 * r + 1) * step, short = (shortCells + 2 * r + 1) * step;
  const squarish = short / long > 0.87;

  // Clockwise from frame-up. The long axis has two ends; take the one nearer the rough heading (Claude's, or the
  // last measured one while tracking).
  // (A nearly square part has four candidate directions.)
  let angle = (Math.atan2(ux, -uy) * 180) / Math.PI;
  const hint = Number.isFinite(part.angle) ? part.angle : 0;
  const off = (a) => Math.abs((((a - hint) % 360) + 540) % 360 - 180);
  angle = (squarish ? [0, 90, 180, 270] : [0, 180]).map((turn) => angle + turn).sort((p, q) => off(p) - off(q))[0];
  angle = ((angle % 360) + 360) % 360;
  if (angle > 180) angle -= 360;

  return { x: cx / W, y: cy / H, angle: Math.round(angle * 10) / 10, w: long / W, h: short / W, measured: true, ...(edge && { clipped: true }) };
}

function refine(bmp, seen = []) {
  if (!bmp || !bmp.data || !bmp.width || !bmp.height || !Array.isArray(seen)) return { seen };
  const aspect = bmp.height / bmp.width;
  const gap = (a, b) => Math.hypot(a.x - b.x, (a.y - b.y) * aspect);       // in frame widths
  const found = seen.map((p) => {
    let m = null;
    try { m = measure(bmp, p); } catch { /* keep the last pose */ }
    // Trust the measurement only when it stayed near where the part was (or where Claude pointed).
    if (!m || gap(m, p) >= 0.12) return null;
    if (p.measured !== undefined && p.w && p.h) {
      // Tracking: a rigid part keeps its outline. A blob that grew or shrank is a hand over it, or the part's
      // outline merged with an arm; keep the last pose until it is alone again.
      // Except a part whose last box was cut off by its window: the next, wider window sees more of it, so it grows.
      const grew = p.clipped && m.w >= p.w && m.h >= p.h && (m.w > 1.02 * p.w || m.h > 1.02 * p.h);
      if (!grew && Math.max(m.w / p.w, p.w / m.w, m.h / p.h, p.h / m.h) > 1.3) return null;
      // A nearly square outline has a shaky angle: ease it, and ignore changes too small to be a real turn.
      if (m.h / m.w > 0.87 && Number.isFinite(p.angle)) {
        const d = ((m.angle - p.angle + 540) % 360) - 180;
        m.angle = Math.round((p.angle + (Math.abs(d) < 3 ? 0 : 0.3 * d)) * 10) / 10;
      }
      // Hold still: pixel noise on a part nobody is touching must not make the twin shiver.
      const turn = Number.isFinite(p.angle) ? Math.abs(((m.angle - p.angle + 540) % 360) - 180) : 99;
      if (!grew && p.measured && gap(m, p) < 0.0016 && turn < 1.5) { m.x = p.x; m.y = p.y; m.angle = p.angle; m.w = p.w; m.h = p.h; }
    }
    return m;
  });
  // Two parts can't be in the same place: when two measurements land on one blob, the part that jumped there loses.
  for (let i = 0; i < found.length; i++) for (let j = i + 1; j < found.length; j++) {
    const a = found[i], b = found[j];
    if (!a || !b || gap(a, b) > 0.5 * Math.min(a.h, b.h)) continue;
    found[gap(a, seen[i]) > gap(b, seen[j]) ? i : j] = null;
  }
  const out = seen.map((p, i) => {
    if (found[i]) { const { lost, clipped, ...rest } = p; return { ...rest, ...found[i] }; }
    // Not found this time: the pose is the last known one; lost counts the ticks since it was last measured.
    return p.measured === undefined ? p : { ...p, measured: false, lost: (p.lost || 0) + 1 };
  });
  // A part that has been lost for half a second was probably picked up and put down somewhere else: look for it.
  if (out.some((p) => p.measured === false && p.lost >= 8 && p.lost % 8 === 0)) {
    try { recover(bmp, out); } catch { /* keep the last poses */ }
  }
  // The scale comes only from parts whose measured outline has their real shape (within 25%): a hint that landed on
  // a chip, a terminal block or a window-sized patch would otherwise size the whole twin 3-4x wrong, and the app keeps
  // the first scale for the session. With several good parts, the median of what each implies.
  const shaped = (p) => p.w > 0 && p.h > 0 && Math.abs((p.h / p.w) / (KNOWN_SHORT_MM[p.id] / KNOWN_MM[p.id]) - 1) < 0.25;
  const refs = out.filter((p) => p.measured && KNOWN_MM[p.id] && shaped(p))
    .map((p) => ({ id: p.id, mm: KNOWN_MM[p.id] / p.w })).sort((a, b) => a.mm - b.mm);
  if (!refs.length) return { seen: out };
  const ref = refs[(refs.length - 1) >> 1];
  return { seen: out, scale: { mmPerFrameWidth: Math.round(ref.mm), from: ref.id } };
}

// Coarse picture of the bench shared by recover() and watcher(): one sample per cell, COARSE cells across.
const COARSE = 160;
function coarse({ data, width: W, height: H }) {
  const gw = COARSE, gh = Math.max(8, Math.round(COARSE * H / W)), g = new Uint8Array(gw * gh * 3);
  for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) {
    const i = (Math.min(H - 1, Math.floor((gy + 0.5) * H / gh)) * W + Math.min(W - 1, Math.floor((gx + 0.5) * W / gw))) * 4;
    const k = (gy * gw + gx) * 3;
    g[k] = data[i]; g[k + 1] = data[i + 1]; g[k + 2] = data[i + 2];
  }
  return { g, gw, gh };
}
const far = (g, k, c) => Math.abs(g[k] - c[0]) + Math.abs(g[k + 1] - c[1]) + Math.abs(g[k + 2] - c[2]) > 75;
// Cells covered by the parts being tracked right now (each part's own rectangle, a little grown).
function covered(seen, gw, gh) {
  const known = new Uint8Array(gw * gh);
  for (const p of Array.isArray(seen) ? seen : []) {
    if (p.measured === false || !Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
    const long = Math.max(0.03, p.w || 0.06) * gw, short = Math.max(0.03, p.h || p.w || 0.06) * gw;
    const t = ((Number.isFinite(p.angle) ? p.angle : 0) * Math.PI) / 180, ux = Math.sin(t), uy = -Math.cos(t);
    const cx = p.x * gw, cy = p.y * gh, rad = Math.ceil(0.75 * Math.hypot(long, short));
    for (let gy = Math.max(0, Math.floor(cy - rad)); gy <= Math.min(gh - 1, Math.ceil(cy + rad)); gy++)
      for (let gx = Math.max(0, Math.floor(cx - rad)); gx <= Math.min(gw - 1, Math.ceil(cx + rad)); gx++) {
        const dx = gx + 0.5 - cx, dy = gy + 0.5 - cy;
        if (Math.abs(dx * ux + dy * uy) <= 0.62 * long + 1 && Math.abs(-dx * uy + dy * ux) <= 0.62 * short + 1) known[gy * gw + gx] = 1;
      }
  }
  return known;
}
// Connected patches of set cells: [{ size, free (cells not in `known`), x0, x1, y0, y1, edge, id }], labels in `label`.
function patches(mask, known, gw, gh, label) {
  const n = gw * gh, stack = new Int32Array(n), out = [];
  for (let s = 0, id = 0; s < n; s++) {
    if (!mask[s] || label[s]) continue;
    id++;
    const b = { id, size: 0, free: 0, x0: gw, x1: -1, y0: gh, y1: -1, edge: false };
    let top = 0;
    stack[top++] = s; label[s] = id;
    while (top) {
      const c = stack[--top], cx = c % gw, cy = (c - cx) / gw;
      b.size++; if (!known[c]) b.free++;
      if (cx < b.x0) b.x0 = cx; if (cx > b.x1) b.x1 = cx; if (cy < b.y0) b.y0 = cy; if (cy > b.y1) b.y1 = cy;
      if (cx === 0 || cy === 0 || cx === gw - 1 || cy === gh - 1) b.edge = true;
      if (cx + 1 < gw && mask[c + 1] && !label[c + 1]) { label[c + 1] = id; stack[top++] = c + 1; }
      if (cx > 0 && mask[c - 1] && !label[c - 1]) { label[c - 1] = id; stack[top++] = c - 1; }
      if (cy + 1 < gh && mask[c + gw] && !label[c + gw]) { label[c + gw] = id; stack[top++] = c + gw; }
      if (cy > 0 && mask[c - gw] && !label[c - gw]) { label[c - gw] = id; stack[top++] = c - gw; }
    }
    out.push(b);
  }
  return out;
}

// recover(bmp, seen): finds lost parts again anywhere on the bench, by outline. Everything that stands out from
// the bench around it, is not a tracked part and does not reach the frame edge is a candidate; a lost part takes the candidate whose
// measured long and short side match its own. Changes `seen` in place.
function recover(bmp, seen) {
  const { g, gw, gh } = coarse(bmp), n = gw * gh;
  // A cell is "something" when it differs from the bench around it (the median colour of a wide neighbourhood,
  // worked out on every fourth cell), so an unevenly lit bench or a desk of any colour still works.
  const L = 4, lw = Math.ceil(gw / L) + 1, lh = Math.ceil(gh / L) + 1, local = new Uint8Array(lw * lh * 3);
  for (let ly = 0; ly < lh; ly++) for (let lx = 0; lx < lw; lx++) {
    const ch = [[], [], []];
    for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
      const x = (lx + dx) * L, y = (ly + dy) * L;
      if (x < 0 || y < 0 || x >= gw || y >= gh) continue;
      const k = (y * gw + x) * 3;
      ch[0].push(g[k]); ch[1].push(g[k + 1]); ch[2].push(g[k + 2]);
    }
    for (let k = 0; k < 3; k++) local[(ly * lw + lx) * 3 + k] = median(ch[k]);
  }
  const mask = new Uint8Array(n);
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
    const k = (Math.round(y / L) * lw + Math.round(x / L)) * 3;
    if (far(g, (y * gw + x) * 3, [local[k], local[k + 1], local[k + 2]])) mask[y * gw + x] = 1;
  }
  const known = covered(seen, gw, gh);
  const spots = patches(mask, known, gw, gh, new Int32Array(n))
    .filter((b) => !b.edge && b.size >= 6 && b.free >= 0.5 * b.size && b.x1 - b.x0 < 0.3 * gw && b.y1 - b.y0 < 0.3 * gw);
  const pairs = [];
  for (const b of spots.slice(0, 24)) {
    const box = { x: (b.x0 + b.x1 + 1) / 2 / gw, y: (b.y0 + b.y1 + 1) / 2 / gh, w: (b.x1 - b.x0 + 1) / gw, h: (b.y1 - b.y0 + 1) / gw };
    seen.forEach((p, i) => {
      if (p.measured !== false || !p.w || !p.h) return;
      const m = measure(bmp, { x: box.x, y: box.y, w: p.w, h: p.h, angle: p.angle }, { alone: true });
      if (!m) return;
      const fit = Math.max(m.w / p.w, p.w / m.w, m.h / p.h, p.h / m.h);
      if (fit <= 1.25) pairs.push({ fit, i, m, b });
    });
  }
  pairs.sort((p, q) => p.fit - q.fit);
  const usedPart = new Set(), usedSpot = new Set();
  for (const { i, m, b } of pairs) {
    if (usedPart.has(i) || usedSpot.has(b.id)) continue;
    usedPart.add(i); usedSpot.add(b.id);
    const { lost, ...rest } = seen[i];
    seen[i] = { ...rest, ...m };
  }
}

// The work surface (a mat, a sheet of paper, a table top): the big plain area the parts lie on, as a rectangle in
// the frame { x0, y0, x1, y1 } (fractions of the width and of the height), or null when no plain area fills at least
// an eighth of the frame. Its colour is the usual colour in the middle of the frame; the surface is the largest
// joined-up patch of that colour, cut to the columns and rows it mostly fills (a hand or a cable does not move an edge).
function surface(bmp) {
  const { g, gw, gh } = coarse(bmp), n = gw * gh, ch = [[], [], []];
  for (let gy = gh >> 2; gy < gh - (gh >> 2); gy += 2) for (let gx = gw >> 2; gx < gw - (gw >> 2); gx += 2)
    for (let c = 0; c < 3; c++) ch[c].push(g[(gy * gw + gx) * 3 + c]);
  const col = ch.map(median), label = new Int32Array(n), stack = [];
  let best = 0, bestSize = 0;
  for (let s = 0, id = 0; s < n; s++) {
    if (label[s] || far(g, s * 3, col)) continue;
    let size = 0; label[s] = ++id; stack.push(s);
    while (stack.length) {
      const k = stack.pop(), x = k % gw; size++;
      for (const j of [x > 0 ? k - 1 : -1, x < gw - 1 ? k + 1 : -1, k - gw, k + gw])
        if (j >= 0 && j < n && !label[j] && !far(g, j * 3, col)) { label[j] = id; stack.push(j); }
    }
    if (size > bestSize) { bestSize = size; best = id; }
  }
  if (bestSize < n / 8) return null;
  const cols = new Uint16Array(gw), rows = new Uint16Array(gh);
  for (let k = 0; k < n; k++) if (label[k] === best) { cols[k % gw]++; rows[(k / gw) | 0]++; }
  const span = (a) => { const m = Math.max(...a) / 2; let lo = 0, hi = a.length - 1; while (a[lo] < m) lo++; while (a[hi] < m) hi--; return [lo, hi + 1]; };
  const [x0, x1] = span(cols), [y0, y1] = span(rows);
  return { x0: x0 / gw, y0: y0 / gh, x1: x1 / gw, y1: y1 / gh, c: col.map(Math.round) };   // c: the table's own colour, in the bitmap's channel order
}

// watcher(): spots a new thing put on the bench after the inventory, with no AI. It keeps a coarse picture of the
// bench; each tick it looks for a patch that changed, is not one of the known parts, is not a hand (it does not reach the
// frame edge) and is a real object rather than the bare spot a part was moved away from.
//   step(bmp, seen) -> null, or { x, y, w, h } once that patch has sat still for `still` ticks (x, y centre as 0..1
//   of the frame; w, h as fractions of the frame WIDTH). Each new thing is reported once.
function watcher({ still = 12 } = {}) {
  let ref = null, gw = 0, gh = 0, pending = null, flood = 0;
  const sample = (bmp) => coarse(bmp).g;
  function step(bmp, seen = []) {
    if (!bmp || !bmp.data || !bmp.width || !bmp.height) return null;
    const w = COARSE, h = Math.max(8, Math.round(COARSE * bmp.height / bmp.width));
    if (!ref || w !== gw || h !== gh) { gw = w; gh = h; ref = sample(bmp); pending = null; return null; }
    const now = sample(bmp), n = gw * gh;
    // Cells that changed since the reference picture.
    const changed = new Uint8Array(n);
    let count = 0;
    for (let c = 0; c < n; c++) if (far(now, c * 3, [ref[c * 3], ref[c * 3 + 1], ref[c * 3 + 2]])) { changed[c] = 1; count++; }
    // The light changed or the camera moved: after a while, take a new reference picture.
    if (count > 0.3 * n) { if (++flood > 3 * still) { ref = now; flood = 0; } pending = null; return null; }
    flood = 0;
    // Tracked parts are the tracker's business, not news.
    const known = covered(seen, gw, gh), label = new Int32Array(n);
    let best = null;
    for (const b of patches(changed, known, gw, gh, label)) {
      if (b.size < 6 || b.edge) continue;                        // an arm reaching in (or the maker at the edge)
      if (b.free < 6 || b.free < 0.5 * b.size) continue;         // a tracked part that moved a little
      if (!best || b.free > best.free) best = b;
    }
    if (!best) { pending = null; return null; }
    // Is something really there, or is this the bare bench where a part used to be? Compare the patch with the
    // bench just around it.
    const ring = [[], [], []];
    const bx0 = Math.max(0, best.x0 - 2), bx1 = Math.min(gw - 1, best.x1 + 2), by0 = Math.max(0, best.y0 - 2), by1 = Math.min(gh - 1, best.y1 + 2);
    for (let gy = by0; gy <= by1; gy++) for (let gx = bx0; gx <= bx1; gx++) {
      const c = gy * gw + gx;
      if (label[c] === best.id || changed[c]) continue;
      ring[0].push(now[c * 3]); ring[1].push(now[c * 3 + 1]); ring[2].push(now[c * 3 + 2]);
    }
    const absorb = () => { for (let c = 0; c < n; c++) if (label[c] === best.id) { ref[c * 3] = now[c * 3]; ref[c * 3 + 1] = now[c * 3 + 1]; ref[c * 3 + 2] = now[c * 3 + 2]; } };
    if (ring[0].length >= 4) {
      const bg = ring.map(median);
      let solid = 0, total = 0;
      for (let c = 0; c < n; c++) if (label[c] === best.id) { total++; if (far(now, c * 3, bg)) solid++; }
      if (solid < 0.3 * total) { absorb(); pending = null; return null; }     // bare bench: just remember it
    }
    // Wait until it has stopped moving.
    const box = { x: (best.x0 + best.x1 + 1) / 2, y: (best.y0 + best.y1 + 1) / 2, w: best.x1 - best.x0 + 1, h: best.y1 - best.y0 + 1 };
    const same = pending && Math.abs(pending.x - box.x) <= 1.5 && Math.abs(pending.y - box.y) <= 1.5 && Math.abs(pending.w - box.w) <= 3 && Math.abs(pending.h - box.h) <= 3;
    pending = { ...box, ticks: same ? pending.ticks + 1 : 1 };
    if (pending.ticks < still) return null;
    absorb(); pending = null;
    return { x: box.x / gw, y: box.y / gh, w: box.w / gw, h: box.h / gw };
  }
  return { step, reset() { ref = null; pending = null; flood = 0; } };
}

// motion(): tells when the maker's hands have left the bench. step(bmp) -> true once, when the picture has been
// still for `calm` ticks after at least `busy` ticks of movement; otherwise false.
function motion({ calm = 18, busy = 3 } = {}) {
  let last = null, moving = 0, quiet = 0;
  return {
    step(bmp) {
      if (!bmp || !bmp.data || !bmp.width || !bmp.height) return false;
      const { g } = coarse(bmp), n = g.length / 3;
      let changed = 0;
      if (last && last.length === g.length) for (let c = 0; c < n; c++) if (far(g, c * 3, [last[c * 3], last[c * 3 + 1], last[c * 3 + 2]])) changed++;
      last = g;
      if (changed > 0.003 * n) { moving++; quiet = 0; return false; }
      if (moving >= busy && ++quiet >= calm) { moving = 0; quiet = 0; return true; }
      if (moving < busy && ++quiet >= calm) moving = 0;            // a flicker, not a hand
      return false;
    },
    reset() { last = null; moving = 0; quiet = 0; },
  };
}

// Node (main process, tests) and a web worker (web/track-worker.js loads this file with importScripts) both use it.
if (typeof module !== 'undefined' && module.exports) module.exports = { refine, watcher, motion, surface, _internal: { measure, recover } };
else if (typeof self !== 'undefined') self.bobPose = { refine, watcher, motion, surface };
