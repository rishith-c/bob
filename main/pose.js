// Exact part pose from the camera pixels. Claude names each part and roughly where it is; this measures the real
// centre, long-axis angle and size of each part in the full-resolution frame, so the 3D twin sits exactly where the
// real part does. Pure JS on a raw bitmap (BGRA or RGBA, 4 bytes a pixel), so it runs the same on macOS and Windows.
//
// refine({ data, width, height }, seen) -> { seen, scale? }
//   seen[i] gains x, y (0..1 of the frame), angle (degrees clockwise from frame-up, towards the part's front end),
//   w, h (long and short side as a fraction of the frame WIDTH) and measured: true. Parts it can't isolate are
//   returned unchanged.
//   scale = { mmPerFrameWidth, from } when a part of known size is in view: real millimetres across the whole frame.

const GRID = 180;                 // cells along the longer side of a part's search window
const KNOWN_MM = {                // long side seen from above, connectors included
  'raspberry-pi-5': 88, 'raspberry-pi-4': 88, 'arduino-uno': 75, 'l298n': 43, 'hc-sr04': 45,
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
  // (shiny ports, heat sinks) don't matter: the fit below uses the blob's outline.
  const r = 2;
  const morph = (src, rad, want) => {          // want 1 = erode (all set), 0 = dilate (any set)
    const dst = new Uint8Array(gw * gh);
    for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) {
      let v = want;
      for (let dy = -rad; dy <= rad && v === want; dy++) for (let dx = -rad; dx <= rad; dx++) {
        const nx = gx + dx, ny = gy + dy;
        const m = nx < 0 || ny < 0 || nx >= gw || ny >= gh ? 0 : src[ny * gw + nx];
        if (m !== want) { v = 1 - want; break; }
      }
      dst[gy * gw + gx] = v;
    }
    return dst;
  };
  mask = morph(mask, r, 1);

  // Largest connected blob.
  const label = new Int32Array(gw * gh);
  let best = null;
  const stack = [];
  for (let s = 0, n = 0; s < mask.length; s++) {
    if (!mask[s] || label[s]) continue;
    n++;
    const cells = [];
    stack.push(s); label[s] = n;
    while (stack.length) {
      const c = stack.pop();
      cells.push(c);
      const cx = c % gw, cy = (c - cx) / gw;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = cx + dx, ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= gw || ny >= gh) continue;
        const k = ny * gw + nx;
        if (mask[k] && !label[k]) { label[k] = n; stack.push(k); }
      }
    }
    if (!best || cells.length > best.length) best = cells;
  }
  if (!best || best.length < 40 || best.length > 0.7 * gw * gh) return null;

  // The tightest rectangle around the blob's convex hull: exact for boards and cases, whatever is printed on them.
  const pts = best.map((c) => [c % gw, Math.floor(c / gw)]).sort((p, q) => p[0] - q[0] || p[1] - q[1]);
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
  const out = seen.map((p) => {
    try {
      const m = measure(bmp, p);
      // Trust the measurement only when it stayed near where Claude pointed.
      if (m && Math.hypot(m.x - p.x, (m.y - p.y) * bmp.height / bmp.width) < 0.12) return { ...p, ...m };
    } catch { /* keep Claude's rough pose */ }
    return p;
  });
  const ref = out.find((p) => p.measured && KNOWN_MM[p.id]);
  return ref ? { seen: out, scale: { mmPerFrameWidth: Math.round(KNOWN_MM[ref.id] / ref.w), from: ref.id } } : { seen: out };
}

// Node (main process, tests) and a web worker (web/track-worker.js loads this file with importScripts) both use it.
if (typeof module !== 'undefined' && module.exports) module.exports = { refine, _internal: { measure } };
else if (typeof self !== 'undefined') self.bobPose = { refine };
