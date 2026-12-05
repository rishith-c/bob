// posecheck: how exactly does main/pose.js put the 3D twin's parts where the real ones are? Read-only benchmark,
// plain Node, no dependencies:
//   node tools/posecheck.js [--quick] [--trials N] [--ticks N] [--only sanity,bias,zero,still,low,4k,move,nudge]
//                           [--methods nearest,area,centred] [--pose path/to/another/pose.js]
// (--pose: try a changed pose.js against exactly the same frames.)
// It renders synthetic overhead frames with known poses: a matte grey mat under a lamp (brighter in the middle, 25%
// darker in the corners), a Raspberry Pi 4 (ports 3 mm past one end, as KNOWN_MM's 88 mm assumes), a PCA9685, an
// MG996R servo with its lead and an L298N, at real sizes in a 600 mm wide field of view, with 1-2 px of defocus and
// fresh Gaussian sensor noise every frame. Each frame is brought down to the tracking width (read from web/app.js)
// two ways: NEAREST, exactly as web/track-worker.js does today, and AREA (a box filter over each output pixel's
// source pixels); a third column, NEAREST centred, samples the source pixel under each output pixel's centre (the
// same loop with x + 0.5, y + 0.5) to tell the averaging apart from the sampling position. All track the very same
// frames with pose.refine from rough Claude-style hints, feeding `seen` back every tick as the app does; poses are
// compared with the truth in millimetres and degrees.
'use strict';
const fs = require('fs');
const path = require('path');

const argv = process.argv.slice(2), opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const QUICK = argv.includes('--quick');
const TRIALS = +opt('--trials', QUICK ? 1 : 6), TICKS = +opt('--ticks', QUICK ? 12 : 30), FROM = 3;   // stats from tick 3 on
const ONLY = opt('--only', 'sanity,bias,zero,still,low,4k,move,nudge').split(',');
const PICK = opt('--methods', 'nearest,area,centred').split(',');
const POSE = path.resolve(opt('--pose', path.join(__dirname, '..', 'main', 'pose.js')));
const pose = require(POSE), { refine } = pose, measure = pose._internal.measure;
const FOV = 600;                                                  // mm across the frame
const TRACK_W = (() => {                                          // the width app.js hands the tracking worker
  try { const m = /grab\(\s*v\s*,\s*(\d+)/.exec(fs.readFileSync(path.join(__dirname, '..', 'web', 'app.js'), 'utf8')); if (m) return +m[1]; } catch { /* default */ }
  return 1280;
})();

// ---- randomness: seeded, so every run gives the same numbers
function mulberry(a) { return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const GAUSS = (() => { const r = mulberry(7), g = new Float32Array(1 << 16); for (let i = 0; i < g.length; i += 2) { const m = Math.sqrt(-2 * Math.log(Math.max(1e-12, r()))), v = 2 * Math.PI * r(); g[i] = m * Math.cos(v); g[i + 1] = m * Math.sin(v); } return g; })();
function phi(x) {                                                 // standard normal CDF (A&S 26.2.17, error < 1e-7)
  if (x < -6) return 0; if (x > 6) return 1;
  const t = 1 / (1 + 0.2316419 * Math.abs(x)), p = 0.3989422804 * Math.exp(-x * x / 2) * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return x > 0 ? 1 - p : p;
}

// ---- the parts, in their own frame: a (mm) along the long axis towards the front, b (mm) across. The truth is L x S,
// the body's outline from above, centred on (0, 0); a servo's lead is not body. Shapes paint in order; colour 'bg' is
// a hole showing the mat.
const COL = { pcb: [38, 112, 62], white: [236, 236, 230], silver: [196, 198, 204], lid: [168, 168, 172], black: [26, 26, 28], gold: [196, 164, 88],
  blue: [26, 62, 140], red: [178, 32, 36], term: [34, 96, 196], green: [40, 150, 70], dark: [60, 60, 64], brown: [100, 60, 40], wred: [180, 35, 30], orange: [220, 130, 40] };
const rect = (a, b, la, lb, col, r = 0) => ({ k: 'rect', a, b, la, lb, col, r });
const circ = (a, b, rad, col) => ({ k: 'circ', a, b, rad, col });
const hole = (a, b, ring, rad) => [circ(a, b, ring, COL.gold), circ(a, b, rad, 'bg')];
function specks(r, n, a0, a1, b0, b1, col = COL.white) {          // pads and silkscreen: little light squares
  const out = [];
  for (let i = 0; i < n; i++) out.push(rect(a0 + r() * (a1 - a0), b0 + r() * (b1 - b0), 0.5 + r(), 0.4 + 0.8 * r(), col));
  return out;
}
function PI4() {
  const r = mulberry(11);
  return { id: 'raspberry-pi-4', L: 88, S: 56, shapes: [
    rect(-1.5, 0, 85, 56, COL.pcb, 3),
    ...[[-40.5, 24.5], [-40.5, -24.5], [17.5, 24.5], [17.5, -24.5]].flatMap(([a, b]) => hole(a, b, 3, 1.35)),
    ...specks(r, 45, -42, 20, -26, 26), ...specks(r, 10, -42, 20, -26, 26, COL.gold),
    rect(-10.5, 24.5, 48, 5.08, COL.black), rect(-8, -2, 15, 15, COL.lid), rect(9, -6, 10, 14, COL.black),
    rect(33.5, 17.75, 21, 16, COL.silver), rect(35.25, -1, 17.5, 13.2, COL.silver), rect(35.25, -19, 17.5, 13.2, COL.silver),   // ethernet, 2 x USB
  ] };
}
function PCA() {
  const r = mulberry(12), pins = [];
  for (let i = 0; i < 16; i++) for (let j = 0; j < 3; j++) pins.push(circ(-19 + i * 2.54, 3.5 + j * 2.54, 0.45, COL.gold));
  return { id: 'pca9685', L: 62.5, S: 25.4, shapes: [
    rect(0, 0, 62.5, 25.4, COL.blue, 1.5),
    ...[[28.75, 10.2], [28.75, -10.2], [-28.75, 10.2], [-28.75, -10.2]].flatMap(([a, b]) => hole(a, b, 2.4, 1.25)),
    ...specks(r, 25, -26, 26, -11, 11), rect(0, 6, 41, 7.6, COL.black), ...pins,
    rect(-27.5, 0, 2.54, 15.2, COL.black), rect(27.5, 0, 2.54, 15.2, COL.black), rect(-8, -6, 8, 4.5, COL.black), rect(9, -8, 10, 8, COL.green),
  ] };
}
function SERVO() {
  const wire = [];                                                // the lead: a 3.7 mm flat cable curving away behind
  for (let i = 0; i <= 16; i++) { const t = i / 16, u = 1 - t; wire.push([u * u * -19 + 2 * u * t * -70 + t * t * -95, t * t * 40]); }
  const strip = (off, col) => ({ k: 'poly', w: 1.3, col, pts: wire.map(([a, b], i) => {
    const [pa, pb] = wire[Math.max(0, i - 1)], [qa, qb] = wire[Math.min(wire.length - 1, i + 1)], d = Math.hypot(qa - pa, qb - pb);
    return [a - off * (qb - pb) / d, b + off * (qa - pa) / d];
  }) });
  const r = mulberry(13);
  return { id: 'mg996r', L: 40.7, S: 19.7, shapes: [
    strip(-1.2, COL.brown), strip(0, COL.wred), strip(1.2, COL.orange),
    rect(0, 0, 40.7, 19.7, COL.black, 1), circ(10, 0, 3, COL.dark), ...specks(r, 10, -12, 4, -6, 6),
  ] };
}
function L298N() {
  const r = mulberry(14);
  return { id: 'l298n', L: 43, S: 43, shapes: [
    rect(0, 0, 43, 43, COL.red, 1), ...[[18.5, 18.5], [18.5, -18.5], [-18.5, 18.5], [-18.5, -18.5]].flatMap(([a, b]) => hole(a, b, 2.6, 1.5)),
    ...specks(r, 20, -19, 19, -19, 19), rect(11, 0, 16, 23, COL.black),
    rect(4, -16.5, 10, 8, COL.term), rect(4, 16.5, 10, 8, COL.term), rect(-16.5, 0, 8, 15, COL.term),
    circ(-5, -10, 4, [40, 40, 60]), circ(-5, -10, 2.8, COL.lid), circ(-5, 10, 4, [40, 40, 60]), circ(-5, 10, 2.8, COL.lid),
  ] };
}
const DEFS = [PI4(), PCA(), SERVO(), L298N()];
const PLAIN = { id: 'plain', L: 62.5, S: 25.4, shapes: [rect(0, 0, 62.5, 25.4, [40, 50, 140])] };

// ---- rendering: analytic edges blurred by a Gaussian of `blur` source pixels, lamp falloff, a fixed mat texture
function sd(s, a, b) {                                            // signed distance (mm) from (a, b) to shape s
  if (s.k === 'circ') return Math.hypot(a - s.a, b - s.b) - s.rad;
  if (s.k === 'rect') {
    const qa = Math.abs(a - s.a) - (s.la / 2 - s.r), qb = Math.abs(b - s.b) - (s.lb / 2 - s.r);
    return Math.hypot(Math.max(qa, 0), Math.max(qb, 0)) + Math.min(Math.max(qa, qb), 0) - s.r;
  }
  let d = Infinity;
  for (let i = 1; i < s.pts.length; i++) {
    const [pa, pb] = s.pts[i - 1], [qa, qb] = s.pts[i], ea = qa - pa, eb = qb - pb;
    const t = Math.max(0, Math.min(1, ((a - pa) * ea + (b - pb) * eb) / (ea * ea + eb * eb)));
    d = Math.min(d, Math.hypot(a - pa - t * ea, b - pb - t * eb));
  }
  return d - s.w / 2;
}
function box(s, m) {                                              // the shape's extent in the part frame, grown by m
  if (s.k === 'circ') return [s.a - s.rad - m, s.a + s.rad + m, s.b - s.rad - m, s.b + s.rad + m];
  if (s.k === 'rect') return [s.a - s.la / 2 - m, s.a + s.la / 2 + m, s.b - s.lb / 2 - m, s.b + s.lb / 2 + m];
  const as = s.pts.map((p) => p[0]), bs = s.pts.map((p) => p[1]);
  return [Math.min(...as) - s.w - m, Math.max(...as) + s.w + m, Math.min(...bs) - s.w - m, Math.max(...bs) + s.w + m];
}
const mats = new Map();
function mat(W, H, gain, falloff) {                               // the bare bench, float RGB
  const key = [W, H, gain, falloff].join();
  if (mats.has(key)) return mats.get(key);
  const r = mulberry(99), g = new Float32Array(W * H * 3), base = [118, 122, 126], rc2 = (W * W + H * H) / 4;
  const lit = (x, y) => gain * (1 - falloff * ((x + 0.5 - W / 2) ** 2 + (y + 0.5 - H / 2) ** 2) / rc2);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const l = lit(x, y), tex = 2 * GAUSS[(r() * 65536) | 0];
    for (let c = 0; c < 3; c++) g[(y * W + x) * 3 + c] = base[c] * l + tex;
  }
  mats.set(key, { g, lit });
  return mats.get(key);
}
function render(parts, { W, H, blur = 1.3, gain = 1, falloff = 0.25 }) {
  const m = mat(W, H, gain, falloff), img = m.g.slice(), mpp = FOV / W, grow = 6 * blur * mpp;
  for (const { def, cx, cy, angle } of parts) {
    const t = (angle * Math.PI) / 180, ux = Math.sin(t), uy = -Math.cos(t), vx = Math.cos(t), vy = Math.sin(t);
    const shapes = def.shapes.map((s) => ({ s, bb: box(s, grow) }));
    const R = Math.max(...shapes.map(({ bb }) => Math.max(...bb.map(Math.abs)))) * Math.SQRT2;
    for (let y = Math.max(0, Math.floor((cy - R) / mpp)); y < Math.min(H, Math.ceil((cy + R) / mpp)); y++)
      for (let x = Math.max(0, Math.floor((cx - R) / mpp)); x < Math.min(W, Math.ceil((cx + R) / mpp)); x++) {
        const dx = (x + 0.5) * mpp - cx, dy = (y + 0.5) * mpp - cy, a = dx * ux + dy * uy, b = dx * vx + dy * vy;
        const i = (y * W + x) * 3;
        let r0 = img[i], g0 = img[i + 1], b0 = img[i + 2], lit = 0;
        for (const { s, bb } of shapes) {
          if (a < bb[0] || a > bb[1] || b < bb[2] || b > bb[3]) continue;
          const k = phi(-sd(s, a, b) / mpp / blur);
          if (k < 1e-7) continue;
          lit ||= m.lit(x, y);
          const c = s.col === 'bg' ? [m.g[i], m.g[i + 1], m.g[i + 2]] : [s.col[0] * lit, s.col[1] * lit, s.col[2] * lit];
          r0 += k * (c[0] - r0); g0 += k * (c[1] - g0); b0 += k * (c[2] - b0);
        }
        img[i] = r0; img[i + 1] = g0; img[i + 2] = b0;
      }
  }
  return img;
}
// A camera frame: the clean picture plus fresh Gaussian noise, clipped and rounded to 8 bits, RGBA.
function expose(clean, W, H, sigma, seed) {
  const out = new Uint8ClampedArray(W * H * 4);
  let s = (seed * 2654435761) >>> 0 || 1;
  for (let p = 0, n = W * H; p < n; p++) {
    for (let c = 0; c < 3; c++) { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; out[p * 4 + c] = clean[p * 3 + c] + (sigma ? sigma * GAUSS[s & 65535] : 0); }
    out[p * 4 + 3] = 255;
  }
  return out;
}

// ---- the two ways down to the tracking width
function nearest(src, W, H, width) {                              // the loop in web/track-worker.js, verbatim
  const height = Math.round(width * H / W);
  const s = new Uint32Array(src.buffer, src.byteOffset, W * H), out = new Uint32Array(width * height);
  for (let y = 0; y < height; y++) {
    const row = Math.floor(y * H / height) * W;
    for (let x = 0; x < width; x++) out[y * width + x] = s[row + Math.floor(x * W / width)];
  }
  return { data: new Uint8ClampedArray(out.buffer), width, height };
}
function taps(n, m) {                                             // box filter: [source pixel, weight, ...] per output pixel
  const k = n / m, out = [];
  for (let i = 0; i < m; i++) {
    const a = i * k, b = (i + 1) * k, list = [];
    for (let j = Math.floor(a); j < Math.ceil(b); j++) { const w = Math.min(b, j + 1) - Math.max(a, j); if (w > 1e-9) list.push(j, w / k); }
    out.push(list);
  }
  return out;
}
function area(src, W, H, width) {
  const height = Math.round(width * H / W), tx = taps(W, width), ty = taps(H, height), tmp = new Float32Array(H * width * 3);
  for (let y = 0; y < H; y++) for (let x = 0; x < width; x++) {
    const t = tx[x], o = (y * width + x) * 3;
    for (let j = 0; j < t.length; j += 2) { const i = (y * W + t[j]) * 4, w = t[j + 1]; tmp[o] += w * src[i]; tmp[o + 1] += w * src[i + 1]; tmp[o + 2] += w * src[i + 2]; }
  }
  const out = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const t = ty[y], o = (y * width + x) * 4;
    let r = 0, g = 0, b = 0;
    for (let j = 0; j < t.length; j += 2) { const i = (t[j] * width + x) * 3, w = t[j + 1]; r += w * tmp[i]; g += w * tmp[i + 1]; b += w * tmp[i + 2]; }
    out[o] = r; out[o + 1] = g; out[o + 2] = b; out[o + 3] = 255;
  }
  return { data: out, width, height };
}
function centred(src, W, H, width) {                              // nearest, but the source pixel under the output pixel's centre
  const height = Math.round(width * H / W);
  const s = new Uint32Array(src.buffer, src.byteOffset, W * H), out = new Uint32Array(width * height);
  for (let y = 0; y < height; y++) {
    const row = Math.floor((y + 0.5) * H / height) * W;
    for (let x = 0; x < width; x++) out[y * width + x] = s[row + Math.floor((x + 0.5) * W / width)];
  }
  return { data: new Uint8ClampedArray(out.buffer), width, height };
}
const ALL = { nearest, area, centred }, LABEL = { nearest: 'NEAREST (today)', area: 'AREA average', centred: 'NEAREST centred' };
const METHODS = Object.fromEntries(PICK.filter((k) => ALL[k]).map((k) => [k, ALL[k]]));

// ---- the bench
const BENCH = [   // centre (mm from the frame's top-left), heading (deg clockwise from up), and how far off Claude's hint is
  { def: DEFS[0], cx: 180, cy: 145, angle: 25, hint: { dx: 0.025, dy: -0.03, da: 10, k: 1.1 } },
  { def: DEFS[1], cx: 410, cy: 95, angle: 84, hint: { dx: -0.02, dy: 0.03, da: -10, k: 0.9 } },
  { def: DEFS[2], cx: 430, cy: 245, angle: -35, hint: { dx: 0.02, dy: 0.025, da: 12, k: 1.15 } },
  { def: DEFS[3], cx: 200, cy: 270, angle: 8, hint: { dx: -0.025, dy: -0.02, da: -9, k: 0.9 } },
];
function benchFor(trial) {                                        // trial 0 as listed; later ones move each part up to 5 mm, turn it up to 20 deg
  const r = mulberry(1000 + trial);
  return BENCH.map((p) => (trial ? { ...p, cx: p.cx + 10 * (r() - 0.5), cy: p.cy + 10 * (r() - 0.5), angle: p.angle + 40 * (r() - 0.5) } : { ...p }));
}
const FH = (W, H) => FOV * H / W;                                 // mm down the frame
const hintsFor = (parts, W, H) => parts.map(({ def, cx, cy, angle, hint: h }) => ({ id: def.id, x: cx / FOV + h.dx, y: cy / FH(W, H) + h.dy, angle: angle + h.da, w: (h.k * def.L) / FOV, h: (h.k * def.S) / FOV }));
const mm = (p, W, H) => ({ x: p.x * FOV, y: p.y * FH(W, H), angle: p.angle, L: p.w * FOV, S: p.h * FOV });
const wrap = (d) => ((((d + 180) % 360) + 360) % 360) - 180;
const err = (p, t) => p && { dx: p.x - t.cx, dy: p.y - t.cy, c: Math.hypot(p.x - t.cx, p.y - t.cy), a: wrap(p.angle - t.angle), l: p.L - t.def.L, s: p.S - t.def.S };

// One scenario: trials x ticks, every method tracking the very same noisy source frames side by side.
function run({ src = [1920, 1080], sigma = 6, gain = 1, falloff = 0.25, blur = 1.3, ticks = TICKS, trials = TRIALS, move = null }) {
  const [W, H] = src, names = Object.keys(METHODS), recs = Object.fromEntries(names.map((k) => [k, []]));
  recs.ms = Object.fromEntries(names.map((k) => [k, 0]));
  for (let trial = 0; trial < trials; trial++) {
    const base = benchFor(trial), hints = hintsFor(base, W, H), seen = Object.fromEntries(names.map((k) => [k, hints]));
    let key = '', clean = null;
    for (let tick = 1; tick <= ticks; tick++) {
      const parts = move ? move(base, tick) : base, k = JSON.stringify(parts.map((p) => [p.cx, p.cy, p.angle]));
      if (k !== key) { clean = render(parts, { W, H, blur, gain, falloff }); key = k; }
      const frame = expose(clean, W, H, sigma, trial * 1000 + tick + 1);
      for (const name of names) {
        const bmp = METHODS[name](frame, W, H, TRACK_W), prev = seen[name];
        const raw = prev.map((p) => { try { return measure(bmp, p); } catch { return null; } });   // refine's own measurement, before the hold
        const t = process.hrtime.bigint(), r = refine(bmp, prev);
        recs.ms[name] += Number(process.hrtime.bigint() - t) / 1e6 / (trials * ticks);
        seen[name] = r.seen;
        r.seen.forEach((p, i) => recs[name].push({ trial, tick, i, truth: parts[i], out: mm(p, W, H), raw: raw[i] && mm(raw[i], W, H), measured: p.measured === true, scale: r.scale?.mmPerFrameWidth }));
      }
    }
  }
  return recs;
}

// ---- statistics
const mean = (a) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : NaN);
const max = (a) => (a.length ? Math.max(...a) : NaN);
const sdev = (a) => { const m = mean(a); return Math.sqrt(mean(a.map((v) => (v - m) ** 2))); };
function groups(recs) { const g = new Map(); for (const r of recs) { const k = r.trial + ':' + r.i; if (!g.has(k)) g.set(k, []); g.get(k).push(r); } return [...g.values()]; }
function stats(recs, { from = FROM, only = null, to = Infinity } = {}) {
  const all = recs.filter((r) => only === null || r.i === only), st = all.filter((r) => r.tick >= from && r.tick <= to);
  const e = st.map((r) => err(r.out, r.truth)), ok = e.filter((v) => Math.abs(v.a) < 45);
  const jit = (pick) => { const c = [], a = []; for (const g of groups(st)) { const v = g.map(pick).filter(Boolean); if (v.length < 3) continue; c.push(Math.hypot(sdev(v.map((p) => p.x)), sdev(v.map((p) => p.y)))); a.push(sdev(v.map((p) => p.angle))); } return { c: mean(c), a: mean(a) }; };
  const avg = groups(st).map((g) => g.filter((r) => r.raw)).filter((v) => v.length).map((v) =>   // averaging the raw measurements over the ticks
    err({ x: mean(v.map((r) => r.raw.x)), y: mean(v.map((r) => r.raw.y)), angle: v[0].truth.angle + mean(v.map((r) => wrap(r.raw.angle - r.truth.angle))), L: mean(v.map((r) => r.raw.L)), S: mean(v.map((r) => r.raw.S)) }, v[0].truth));
  const rawE = st.filter((r) => r.raw).map((r) => err(r.raw, r.truth)), sc = st.map((r) => r.scale).filter(Boolean);
  return {
    c: mean(e.map((v) => v.c)), cMax: max(e.map((v) => v.c)), bx: mean(e.map((v) => v.dx)), by: mean(e.map((v) => v.dy)),
    a: mean(ok.map((v) => Math.abs(v.a))), aMax: max(ok.map((v) => Math.abs(v.a))), flips: e.length - ok.length,
    l: mean(e.map((v) => v.l)), lAbs: mean(e.map((v) => Math.abs(v.l))), lMax: max(e.map((v) => Math.abs(v.l))),
    s: mean(e.map((v) => v.s)), sAbs: mean(e.map((v) => Math.abs(v.s))), sMax: max(e.map((v) => Math.abs(v.s))),
    jit: jit((r) => r.out), rawJit: jit((r) => r.raw), rawC: mean(rawE.map((v) => v.c)), rawA: mean(rawE.filter((v) => Math.abs(v.a) < 45).map((v) => Math.abs(v.a))),
    avgC: mean(avg.map((v) => v.c)), avgA: mean(avg.map((v) => Math.abs(v.a))),
    lost: (100 * all.filter((r) => !r.measured).length) / all.length,
    scale: sc.length ? { m: mean(sc), lo: Math.min(...sc), hi: Math.max(...sc) } : null,
  };
}
// Is AREA really better or worse than another method, or is the difference within what moving a part a pixel does?
function paired(recs, name, pick) {
  const n = groups(recs[name].filter((r) => r.tick >= FROM)), a = groups(recs.area.filter((r) => r.tick >= FROM));
  const d = n.map((g, k) => mean(g.map(pick)) - mean(a[k].map(pick)));
  return { m: mean(d), se: sdev(d) / Math.sqrt(Math.max(1, d.length - 1)) };
}

// ---- report
const f = (v, d = 2) => (Number.isFinite(v) ? v.toFixed(d) : '-');
const names = () => Object.keys(METHODS);
const row = (label, ...cols) => console.log('  ' + label.padEnd(47) + cols.map((c) => String(c).padEnd(25)).join('').trimEnd());
const edge = (s) => (s ? `${f(s.m, 1)} [${s.lo}..${s.hi}] ${f((Math.abs(s.m - FOV) / FOV) * 300, 1)}mm` : '-');
function table(title, recs, { perPart = false } = {}) {
  const S = Object.fromEntries(names().map((k) => [k, stats(recs[k])])), each = (fn) => names().map((k) => fn(S[k], k));
  console.log(`\n${title}`);
  row('', ...names().map((k) => LABEL[k]));
  row('centre error mm: mean / max', ...each((s) => `${f(s.c)} / ${f(s.cMax)}`));
  row('  bias x / y mm (signed mean)', ...each((s) => `${f(s.bx)} / ${f(s.by)}`));
  row('angle error deg: mean / max', ...each((s) => `${f(s.a)} / ${f(s.aMax)}`));
  row('long side err mm: signed mean / mean|e| / max', ...each((s) => `${f(s.l)} / ${f(s.lAbs)} / ${f(s.lMax)}`));
  row('short side err mm: signed mean / mean|e| / max', ...each((s) => `${f(s.s)} / ${f(s.sAbs)} / ${f(s.sMax)}`));
  row('jitter as returned: centre mm / angle deg', ...each((s) => `${f(s.jit.c, 3)} / ${f(s.jit.a, 3)}`));
  row('jitter raw, before the hold: centre / angle', ...each((s) => `${f(s.rawJit.c, 3)} / ${f(s.rawJit.a, 3)}`));
  row('raw one-frame error: centre mm / angle deg', ...each((s) => `${f(s.rawC)} / ${f(s.rawA)}`));
  row('raw averaged over the ticks: centre / angle', ...each((s) => `${f(s.avgC)} / ${f(s.avgA)}`));
  row('ticks not measured % / angle flips', ...each((s) => `${f(s.lost, 1)} / ${s.flips}`));
  row(`scale mm/frame (true ${FOV}) [range], edge err`, ...each((s) => edge(s.scale)));
  row('refine ms per tick (4 parts)', ...each((s, k) => f(recs.ms[k], 1)));
  const pc = {};
  if (S.area) {
    for (const k of names()) pc[k] = paired(recs, k, (r) => err(r.out, r.truth).c);
    row('centre err minus AREA\'s mm (+-1 s.e.)', ...each((s, k) => (k === 'area' ? '0' : `${f(pc[k].m)} +- ${f(pc[k].se)}`)));
  }
  if (perPart) DEFS.forEach((d, i) => row(`  ${d.id}: centre/angle/long/short err`, ...names().map((k) => { const p = stats(recs[k], { only: i }); return `${f(p.c)} ${f(p.a)} ${f(p.l)} ${f(p.s)}`; })));
  return { S, pc };
}

// ---- sanity: does the renderer put the truth where it says, and what does pose.js do with a perfect rectangle?
function sanity() {
  const W = 1920, H = 1080, mpp = FOV / W, m = mat(W, H, 1, 0);
  console.log('\nSANITY 1 (the benchmark itself): a plain 62.5 x 25.4 mm rectangle, no noise, no falloff. Coverage-weighted');
  for (const angle of [0, 30]) {
    const img = render([{ def: PLAIN, cx: 301.3, cy: 168.2, angle }], { W, H, falloff: 0 });
    let sw = 0, sx = 0, sy = 0;
    for (let p = 0; p < W * H; p++) { const k = (m.g[p * 3 + 2] - img[p * 3 + 2]) / (m.g[p * 3 + 2] - 140); if (Math.abs(k) < 1e-4) continue; sw += k; sx += k * ((p % W) + 0.5); sy += k * (Math.floor(p / W) + 0.5); }
    console.log(`  centroid and area in the 1920 px frame at ${angle} deg: off ${f(sx / sw * mpp - 301.3, 3)}, ${f(sy / sw * mpp - 168.2, 3)} mm; area ${f(sw * mpp * mpp, 1)} vs ${f(62.5 * 25.4, 1)} mm2`);
  }
}
// Bias sweep: the plain rectangle at many random places and angles, no noise, exact hint. What is left is pose.js
// (and the downsampling): signed errors, by angle.
function bias(n = QUICK ? 16 : 90) {
  const W = 1920, H = 1080, r = mulberry(4242), bins = [[0, 7.5], [7.5, 22.5], [22.5, 37.5], [37.5, 52.5], [52.5, 67.5], [67.5, 82.5], [82.5, 90]];
  const res = Object.fromEntries(names().map((k) => [k, []]));
  for (let k = 0; k < n; k++) {
    const angle = (k / n) * 90 + r() * (90 / n), part = { def: PLAIN, cx: 200 + 200 * r(), cy: 110 + 110 * r(), angle };
    const frame = expose(render([part], { W, H, falloff: 0 }), W, H, 0, 1);
    for (const name of names()) {
      const p = refine(METHODS[name](frame, W, H, TRACK_W), [{ id: 'plain', x: part.cx / FOV, y: part.cy / FH(W, H), angle, w: PLAIN.L / FOV, h: PLAIN.S / FOV }]).seen[0];
      res[name].push({ angle, e: p.measured ? err(mm(p, W, H), part) : null });
    }
  }
  console.log(`\nBIAS SWEEP: the plain ${PLAIN.L} x ${PLAIN.S} mm rectangle at ${n} random places and angles, no noise, exact hint`);
  const line = (list) => { const e = list.map((v) => v.e).filter(Boolean); return `${f(mean(e.map((v) => v.dx)))} / ${f(mean(e.map((v) => v.dy)))} / ${f(mean(e.map((v) => v.c)))}`; };
  row('', ...names().map((k) => LABEL[k]));
  row('centre bias x / y, mean |err| mm', ...names().map((k) => line(res[k])));
  for (const [lo, hi] of bins) {
    const pick = (list) => { const e = list.filter((v) => v.angle >= lo && v.angle < hi && v.e).map((v) => v.e); return `${f(mean(e.map((v) => v.l)))} / ${f(mean(e.map((v) => v.s)))} / ${f(mean(e.map((v) => Math.abs(v.a))), 2)}`; };
    row(`  ${lo}-${hi} deg: long / short / |angle| err`, ...names().map((k) => pick(res[k])));
  }
}

const t0 = Date.now();
console.log(`posecheck: ${path.relative(process.cwd(), POSE)} against synthetic frames with known poses. ${FOV} mm field of view,`);
console.log(`tracking width ${TRACK_W} px (${f(FOV / TRACK_W, 3)} mm a pixel), ${TRIALS} bench layouts x ${TICKS} ticks, stats from tick ${FROM}.`);
const out = {};
if (ONLY.includes('sanity')) sanity();
if (ONLY.includes('bias')) bias();
if (ONLY.includes('zero')) table('ZERO NOISE: full bench, 1920x1080 source, lamp falloff, 1.3 px defocus, sigma 0', run({ sigma: 0, ticks: 5 }));
if (ONLY.includes('still')) out.still = table('STILL: 1920x1080 source, sensor noise sigma 6 of 255', run({ sigma: 6 }), { perPart: true });
if (ONLY.includes('low')) table('LOW LIGHT: 1920x1080, gain up: 80% brightness, sigma 12', run({ sigma: 12, gain: 0.8, trials: Math.ceil(TRIALS / 2) }));
if (ONLY.includes('4k')) table('4K SOURCE: 3840x2160 (the app asks for ideal 3840x2160), sigma 8, same 0.4 mm defocus (2.6 px)', run({ src: [3840, 2160], sigma: 8, blur: 2.6, trials: Math.min(TRIALS, 2) }));
// Moving: the servo slides 10 mm a tick for 12 ticks (150 mm/s at 15 Hz), then rests.
if (ONLY.includes('move')) {
  const STOP = 14, ticks = STOP + 10;
  const recs = run({ sigma: 6, ticks, trials: 1, move: (base, tick) => base.map((p, i) => (i === 2 && tick > 2 ? { ...p, cx: p.cx - 10 * Math.min(tick - 2, STOP - 2) } : p)) });
  console.log('\nMOVING: the MG996R slides 10 mm per tick for 12 ticks, then rests (sigma 6). Servo centre error, mm:');
  for (const name of names()) {
    const s = recs[name].filter((r) => r.i === 2), c = (r) => err(r.out, r.truth).c;
    const during = s.filter((r) => r.tick > 2 && r.tick <= STOP), after = s.filter((r) => r.tick > STOP + 2);
    console.log(`  ${LABEL[name].padEnd(16)} moving: mean ${f(mean(during.map(c)))} max ${f(max(during.map(c)))}, not measured ${during.filter((r) => !r.measured).length}/${during.length}; ` +
      `resting after: ${f(mean(after.map(c)))} mm, ${f(mean(after.map((r) => Math.abs(err(r.out, r.truth).a))))} deg. Per tick: ${s.map((r) => f(c(r), 1)).join(' ')}`);
  }
}
// Nudged: after 10 still ticks the Pi is bumped 0.6 mm and turned 1.0 degree (a knock of the bench), then left alone.
if (ONLY.includes('nudge')) {
  const recs = run({ sigma: 6, ticks: Math.max(TICKS, 20), move: (base, tick) => base.map((p, i) => (i === 0 && tick > 10 ? { ...p, cx: p.cx + 0.6, angle: p.angle + 1.0 } : p)) });
  console.log('\nNUDGED: after tick 10 the Pi moves 0.6 mm and turns 1.0 deg, then rests (sigma 6). Pi error before (ticks 4-10) -> after (14 on):');
  for (const name of names()) {
    const b = stats(recs[name], { from: 4, to: 10, only: 0 }), a = stats(recs[name], { from: 14, only: 0 });
    console.log(`  ${LABEL[name].padEnd(16)} returned ${f(b.c)} mm ${f(b.a)} deg -> ${f(a.c)} mm ${f(a.a)} deg;  raw (pre-hold) ${f(b.rawC)} mm ${f(b.rawA)} deg -> ${f(a.rawC)} mm ${f(a.rawA)} deg`);
  }
}
if (out.still && out.still.S.area && out.still.S.nearest) {
  const { S, pc } = out.still, sig = (k) => (Math.abs(pc[k].m) > 2 * pc[k].se ? 'significant' : 'NOT significant');
  console.log(`\nVERDICT (STILL): mean centre error AREA ${f(S.area.c)} mm vs NEAREST ${f(S.nearest.c)} mm (NEAREST minus AREA ${f(pc.nearest.m)} +- ${f(pc.nearest.se)} mm, ${sig('nearest')})` +
    (S.centred ? `; NEAREST centred ${f(S.centred.c)} mm (minus AREA ${f(pc.centred.m)} +- ${f(pc.centred.se)} mm, ${sig('centred')}).` : '.'));
  console.log(`  Noise: raw jitter AREA ${f(S.area.rawJit.c, 3)} vs NEAREST ${f(S.nearest.rawJit.c, 3)} mm; the hold hides it either way (returned ${f(S.area.jit.c, 3)} / ${f(S.nearest.jit.c, 3)} mm).`);
  console.log(`  Bias: AREA ${f(S.area.bx)} / ${f(S.area.by)} mm, NEAREST ${f(S.nearest.bx)} / ${f(S.nearest.by)} mm (x / y). Compare the bias rows before crediting either method.`);
}
console.log(`Done in ${((Date.now() - t0) / 1000).toFixed(1)} s.`);
