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
  'raspberry-pi-5': 88, 'raspberry-pi-4': 88, 'arduino-uno': 75, 'l298n': 43, 'hc-sr04': 45, 'pca9685': 62.5,
};

function median(values) {
  const a = values.slice().sort((p, q) => p - q);
  return a[a.length >> 1];
}

function measure(bmp, part) {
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

  // Largest connected blob.
  const label = new Int32Array(gw * gh), stack = new Int32Array(gw * gh);
  let bestN = 0, bestSize = 0;
  for (let s = 0, n = 0; s < mask.length; s++) {
    if (!mask[s] || label[s]) continue;
    n++;
    let top = 0, size = 0;
    stack[top++] = s; label[s] = n;
    while (top) {
      const c = stack[--top], cx = c % gw;
      size++;
      if (cx + 1 < gw && mask[c + 1] && !label[c + 1]) { label[c + 1] = n; stack[top++] = c + 1; }
      if (cx > 0 && mask[c - 1] && !label[c - 1]) { label[c - 1] = n; stack[top++] = c - 1; }
      if (c + gw < mask.length && mask[c + gw] && !label[c + gw]) { label[c + gw] = n; stack[top++] = c + gw; }
      if (c >= gw && mask[c - gw] && !label[c - gw]) { label[c - gw] = n; stack[top++] = c - gw; }
    }
    if (size > bestSize) { bestSize = size; bestN = n; }
  }
  if (bestSize < 40 || bestSize > 0.7 * gw * gh) return null;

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
  const cx = x0 + gcx * step, cy = y0 + gcy * step;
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

  return { x: cx / W, y: cy / H, angle: Math.round(angle * 10) / 10, w: long / W, h: short / W, measured: true };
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
      if (Math.max(m.w / p.w, p.w / m.w, m.h / p.h, p.h / m.h) > 1.3) return null;
      // A nearly square outline has a shaky angle: ease it, and ignore changes too small to be a real turn.
      if (m.h / m.w > 0.87 && Number.isFinite(p.angle)) {
        const d = ((m.angle - p.angle + 540) % 360) - 180;
        m.angle = Math.round((p.angle + (Math.abs(d) < 3 ? 0 : 0.3 * d)) * 10) / 10;
      }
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
    if (found[i]) { const { lost, ...rest } = p; return { ...rest, ...found[i] }; }
    // Not found this time: the pose is the last known one; lost counts the ticks since it was last measured.
    return p.measured === undefined ? p : { ...p, measured: false, lost: (p.lost || 0) + 1 };
  });
  const ref = out.find((p) => p.measured && KNOWN_MM[p.id]);
  return ref ? { seen: out, scale: { mmPerFrameWidth: Math.round(KNOWN_MM[ref.id] / ref.w), from: ref.id } } : { seen: out };
}

// watcher(): spots a new thing put on the bench after the inventory, with no AI. It keeps a coarse picture of the
// bench; each tick it looks for a patch that changed, is not one of the known parts, is not a hand (it does not reach the
// frame edge) and is a real object rather than the bare spot a part was moved away from.
//   step(bmp, seen) -> null, or { x, y, w, h } once that patch has sat still for `still` ticks (x, y centre as 0..1
//   of the frame; w, h as fractions of the frame WIDTH). Each new thing is reported once.
const WATCH_W = 160;
function watcher({ still = 12 } = {}) {
  let ref = null, gw = 0, gh = 0, pending = null, flood = 0;
  const sample = ({ data, width: W, height: H }) => {
    const g = new Uint8Array(gw * gh * 3);
    for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) {
      const i = (Math.min(H - 1, Math.floor((gy + 0.5) * H / gh)) * W + Math.min(W - 1, Math.floor((gx + 0.5) * W / gw))) * 4;
      const k = (gy * gw + gx) * 3;
      g[k] = data[i]; g[k + 1] = data[i + 1]; g[k + 2] = data[i + 2];
    }
    return g;
  };
  const far = (g, k, c) => Math.abs(g[k] - c[0]) + Math.abs(g[k + 1] - c[1]) + Math.abs(g[k + 2] - c[2]) > 75;
  function step(bmp, seen = []) {
    if (!bmp || !bmp.data || !bmp.width || !bmp.height) return null;
    const w = WATCH_W, h = Math.max(8, Math.round(WATCH_W * bmp.height / bmp.width));
    if (!ref || w !== gw || h !== gh) { gw = w; gh = h; ref = sample(bmp); pending = null; return null; }
    const now = sample(bmp), n = gw * gh;
    // Cells that changed since the reference picture.
    const changed = new Uint8Array(n);
    let count = 0;
    for (let c = 0; c < n; c++) if (far(now, c * 3, [ref[c * 3], ref[c * 3 + 1], ref[c * 3 + 2]])) { changed[c] = 1; count++; }
    // The light changed or the camera moved: after a while, take a new reference picture.
    if (count > 0.3 * n) { if (++flood > 3 * still) { ref = now; flood = 0; } pending = null; return null; }
    flood = 0;
    // Known parts (and their leads) are the tracker's business, not news.
    const known = new Uint8Array(n);
    for (const p of Array.isArray(seen) ? seen : []) {
      if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
      const rad = Math.max(0.04, 0.8 * Math.max(p.w || 0, p.h || 0)) * gw, cx = p.x * gw, cy = p.y * gh;
      for (let gy = Math.max(0, Math.floor(cy - rad)); gy <= Math.min(gh - 1, Math.ceil(cy + rad)); gy++)
        for (let gx = Math.max(0, Math.floor(cx - rad)); gx <= Math.min(gw - 1, Math.ceil(cx + rad)); gx++)
          if (Math.hypot(gx + 0.5 - cx, gy + 0.5 - cy) <= rad) known[gy * gw + gx] = 1;
    }
    // Connected patches of change.
    const label = new Int32Array(n), stack = new Int32Array(n);
    let best = null;
    for (let s = 0, id = 0; s < n; s++) {
      if (!changed[s] || label[s]) continue;
      id++;
      let top = 0, size = 0, fresh = 0, x0 = gw, x1 = -1, y0 = gh, y1 = -1, edge = false;
      stack[top++] = s; label[s] = id;
      while (top) {
        const c = stack[--top], cx = c % gw, cy = (c - cx) / gw;
        size++; if (!known[c]) fresh++;
        if (cx < x0) x0 = cx; if (cx > x1) x1 = cx; if (cy < y0) y0 = cy; if (cy > y1) y1 = cy;
        if (cx === 0 || cy === 0 || cx === gw - 1 || cy === gh - 1) edge = true;
        if (cx + 1 < gw && changed[c + 1] && !label[c + 1]) { label[c + 1] = id; stack[top++] = c + 1; }
        if (cx > 0 && changed[c - 1] && !label[c - 1]) { label[c - 1] = id; stack[top++] = c - 1; }
        if (cy + 1 < gh && changed[c + gw] && !label[c + gw]) { label[c + gw] = id; stack[top++] = c + gw; }
        if (cy > 0 && changed[c - gw] && !label[c - gw]) { label[c - gw] = id; stack[top++] = c - gw; }
      }
      if (size < 6) continue;
      if (edge) continue;                                        // an arm reaching in (or the maker at the edge)
      if (fresh < 6 || fresh < 0.5 * size) continue;             // a known part that moved a little
      if (!best || fresh > best.fresh) best = { id, fresh, x0, x1, y0, y1 };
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

// Node (main process, tests) and a web worker (web/track-worker.js loads this file with importScripts) both use it.
if (typeof module !== 'undefined' && module.exports) module.exports = { refine, watcher, _internal: { measure } };
else if (typeof self !== 'undefined') self.bobPose = { refine, watcher };
