// Wire physics for the twin: each wire is a short rope (position-based dynamics on a chain of points) that lies on
// the mat like a real Dupont jumper. Both ends are pinned to the back of their housings and leave them straight for
// the crimp length; the rest falls under gravity onto the mat, keeps a minimum bend radius (no kinks), goes around
// parts instead of through or over them, keeps off the other wires, and settles, then sleeps.
// No allocation per step; all lengths in metres.
import * as THREE from '../vendor/three/three.module.js';

const G = -9.8, SUB = 1 / 120, ITERS = 8;

// ---------- one rope ----------
export class Rope {
  // ends: [() => ({ p, d }), () => ({ p, d })]: where each end leaves its housing and the direction it leaves in.
  // hosts: the part each end sits on (it may lie on that part's board near the end; every other part is a wall).
  constructor({ n = 48, length = 0.2, radius = 0.00065, floorR = radius, lead = 0.006, minBend = 0.008, ends, hosts = [null, null], seed = 1 }) {
    Object.assign(this, { n, length, radius, floorR, lead, minBend, ends, hosts, seed });
    this.x = new Float32Array(n * 3); this.px = new Float32Array(n * 3); this.w = new Float32Array(n).fill(1);
    this.awake = true; this.win = 0; this.age = 0; this.endKey = new Float32Array(12); this.box = new THREE.Box3();
    this.setLength(length);
  }
  setLength(L) {
    this.length = L; this.seg = L / (this.n - 1);
    this.k = Math.max(1, Math.round(this.lead / this.seg)); // points held straight out of each housing
    const a = this.seg / this.minBend; this.chord = 2 * this.minBend * Math.sin(Math.min(a, 1.4)); // shortest allowed i..i+2
    this.exempt = Math.round(0.05 / this.seg); // within 50 mm of an end, its own board is a surface, not a wall
  }
  pins() { // write the held points from the ends; returns how far the ends moved since last time
    let moved = 0;
    for (let e = 0; e < 2; e++) {
      const { p, d } = this.ends[e]();
      for (let j = 0; j <= this.k; j++) {
        const i = e ? this.n - 1 - j : j, o = i * 3, s = j * this.seg;
        this.x[o] = this.px[o] = p.x + d.x * s; this.x[o + 1] = this.px[o + 1] = p.y + d.y * s; this.x[o + 2] = this.px[o + 2] = p.z + d.z * s;
        this.w[i] = 0;
      }
      const K = this.endKey, b = e * 6; moved = Math.max(moved, Math.abs(K[b] - p.x), Math.abs(K[b + 1] - p.y), Math.abs(K[b + 2] - p.z), Math.abs(K[b + 3] - d.x) * 0.01, Math.abs(K[b + 4] - d.y) * 0.01, Math.abs(K[b + 5] - d.z) * 0.01);
      K[b] = p.x; K[b + 1] = p.y; K[b + 2] = p.z; K[b + 3] = d.x; K[b + 4] = d.y; K[b + 5] = d.z;
    }
    return moved;
  }
  // Lay the rope along a polyline on the mat (from the end of one straight lead to the other) with its slack as one
  // gentle bow to one side (side: +1 left of the path, -1 right), sized so the laid length is the rope's own length:
  // nothing is compressed, so nothing buckles into waves. Then the solver lets it fall and settle.
  lay(path, side = this.seed % 3 === 0 ? -1 : 1) {
    const { n, k, x } = this;
    this.pins();
    const lens = []; let P = 0; for (let i = 1; i < path.length; i++) { lens.push(path[i].distanceTo(path[i - 1])); P += lens[i - 1]; }
    const free = n - 1 - 2 * k, F = free * this.seg;
    if (P > F * 0.97) { this.setLength(this.length * (P / (F * 0.97)) + 0.002); this.pins(); return this.lay(path, side); } // too short for a clean path: longer, never through
    const base = new Float32Array((free + 1) * 3), nor = new Float32Array((free + 1) * 3), at = new THREE.Vector3(), t = new THREE.Vector3();
    for (let j = 0; j <= free; j++) {
      let s = (j / free) * P, i = 0; while (i < lens.length - 1 && s > lens[i]) { s -= lens[i]; i++; }
      t.copy(path[i + 1]).sub(path[i]); at.copy(path[i]).addScaledVector(t, Math.min(1, s / Math.max(1e-6, lens[i]))); t.setY(0).normalize();
      base[j * 3] = at.x; base[j * 3 + 1] = at.y; base[j * 3 + 2] = at.z; nor[j * 3] = -t.z * side; nor[j * 3 + 2] = t.x * side;
    }
    const arc = (amp) => { let L = 0; for (let j = 1; j <= free; j++) { const s0 = amp * Math.sin(Math.PI * (j - 1) / free), s1 = amp * Math.sin(Math.PI * j / free), a = (j - 1) * 3, b = j * 3; L += Math.hypot(base[b] + nor[b] * s1 - base[a] - nor[a] * s0, base[b + 2] + nor[b + 2] * s1 - base[a + 2] - nor[a + 2] * s0); } return L; };
    if (arc(0.01) < arc(0)) for (let j = 0; j < nor.length; j++) nor[j] = -nor[j]; // a curved path: bow outward, where the slack makes it longer, never inward across it
    let lo = 0, hi = P; for (let it = 0; it < 32; it++) { const m = (lo + hi) / 2; if (arc(m) < F * 0.995) lo = m; else hi = m; }
    for (let j = 1; j < free; j++) {
      const off = lo * Math.sin(Math.PI * j / free), o = (k + j) * 3;
      x[o] = base[j * 3] + nor[j * 3] * off; x[o + 1] = Math.max(this.floorR, base[j * 3 + 1]); x[o + 2] = base[j * 3 + 2] + nor[j * 3 + 2] * off;
      this.px[o] = x[o]; this.px[o + 1] = x[o + 1]; this.px[o + 2] = x[o + 2]; this.w[k + j] = 1;
    }
    this.awake = true; this.win = 0; this.age = 0;
  }
  // One fixed substep: integrate, then satisfy length, bend, floor and obstacles.
  step(obstacles) {
    const { n, x, px, w, seg, chord } = this, damp = 0.9, g = G * SUB * SUB;
    let maxMove = 0;
    for (let i = 0; i < n; i++) {
      if (!w[i]) continue; const o = i * 3;
      const vx = (x[o] - px[o]) * damp, vy = (x[o + 1] - px[o + 1]) * damp, vz = (x[o + 2] - px[o + 2]) * damp;
      px[o] = x[o]; px[o + 1] = x[o + 1]; px[o + 2] = x[o + 2];
      x[o] += vx; x[o + 1] += vy + g; x[o + 2] += vz;
    }
    for (let it = 0; it < ITERS; it++) {
      for (let i = 0; i < n - 1; i++) this.dist(i, i + 1, seg, 1, 1);
      for (let i = 0; i < n - 2; i++) this.dist(i, i + 2, chord, 0.6, 0); // only pushes apart: a bend no tighter than minBend
      this.collide(obstacles);
    }
    for (let i = 0; i < n; i++) { if (!w[i]) continue; const o = i * 3, dx = x[o] - px[o], dy = x[o + 1] - px[o + 1], dz = x[o + 2] - px[o + 2]; maxMove = Math.max(maxMove, dx * dx + dy * dy + dz * dz); }
    return Math.sqrt(maxMove);
  }
  // Asleep once no point has crept more than 0.05 mm over the last 30 substeps (a quarter second). Judged over a window,
  // not per substep, because a hanging span always jitters a little inside one substep while going nowhere.
  rest() {
    const { x } = this, s = (this.snap ||= new Float32Array(x.length));
    if (++this.age > 360) { this.awake = false; return; } // 3 s with its ends still: asleep even if a taut span still hums
    if (++this.win < 30) return;
    this.win = 0; let m = 0;
    for (let i = 0; i < x.length; i += 3) { const dx = x[i] - s[i], dy = x[i + 1] - s[i + 1], dz = x[i + 2] - s[i + 2]; m = Math.max(m, dx * dx + dy * dy + dz * dz); }
    s.set(x); if (m < 2.5e-9) this.awake = false;
  }
  wake() { this.age = 0; if (!this.awake) { this.awake = true; this.win = 0; this.snap?.fill(1e9); } }
  dist(a, b, rest, k, pull) {
    const { x, w } = this, wa = w[a], wb = w[b], ws = wa + wb; if (!ws) return;
    const oa = a * 3, ob = b * 3, dx = x[ob] - x[oa], dy = x[ob + 1] - x[oa + 1], dz = x[ob + 2] - x[oa + 2], d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-9;
    if (!pull && d >= rest) return;
    const c = ((d - rest) / d / ws) * k;
    x[oa] += dx * c * wa; x[oa + 1] += dy * c * wa; x[oa + 2] += dz * c * wa;
    x[ob] -= dx * c * wb; x[ob + 1] -= dy * c * wb; x[ob + 2] -= dz * c * wb;
  }
  collide(obstacles) {
    const { n, x, px, w, floorR, radius, exempt } = this;
    for (let i = 0; i < n; i++) {
      if (!w[i]) continue; const o = i * 3;
      if (x[o + 1] < floorR) { // the mat: kinetic friction, and below a crawl it sticks (static friction), so a wire at rest stays put
          x[o + 1] = floorR; const sx = x[o] - px[o], sz = x[o + 2] - px[o + 2];
          if (sx * sx + sz * sz < 2.5e-9) { x[o] = px[o]; x[o + 2] = px[o + 2]; } else { px[o] += sx * 0.6; px[o + 2] += sz * 0.6; }
        }
      for (const ob of obstacles) {
        const near = (ob.host && ((ob.host === this.hosts[0] && i <= exempt) || (ob.host === this.hosts[1] && i >= n - 1 - exempt)));
        if (near && !ob.surface && Math.min(i, n - 1 - i) <= 2 * this.k + 2) continue; // just out of a part with no board (a servo case): leave it
        const box = near && ob.surface ? ob.surface : ob.body;
        const e = ob.inv.elements, X = x[o], Y = x[o + 1], Z = x[o + 2];
        const lx = e[0] * X + e[4] * Y + e[8] * Z + e[12], ly = e[1] * X + e[5] * Y + e[9] * Z + e[13], lz = e[2] * X + e[6] * Y + e[10] * Z + e[14];
        const r = radius + 0.001, x0 = box.min.x - r, x1 = box.max.x + r, z0 = box.min.z - r, z1 = box.max.z + r, y1 = box.max.y + radius;
        if (lx <= x0 || lx >= x1 || lz <= z0 || lz >= z1) continue;
        const wall = !near || !ob.surface; if (!wall && ly >= y1) continue; // a wall stands to the ceiling: a wire goes around it, never over
        // push out the shortest way: a side (walls and boards) or up onto a board
        let dx = 0, dy = 0, dz = 0, best = Infinity;
        const cand = [[x0 - lx, 0, 0], [x1 - lx, 0, 0], [0, 0, z0 - lz], [0, 0, z1 - lz]]; if (!wall) cand.push([0, y1 - ly, 0]);
        for (const c of cand) { const m = Math.abs(c[0]) + Math.abs(c[1]) + Math.abs(c[2]); if (m < best) { best = m; dx = c[0]; dy = c[1]; dz = c[2]; } }
        const m = ob.m.elements; // back to world (a rotation and a shift: no scale)
        x[o] += m[0] * dx + m[4] * dy + m[8] * dz; x[o + 1] += m[1] * dx + m[5] * dy + m[9] * dz; x[o + 2] += m[2] * dx + m[6] * dy + m[10] * dz;
      }
    }
  }
  bounds() { const b = this.box.makeEmpty(), v = new THREE.Vector3(); for (let i = 0; i < this.n; i++) b.expandByPoint(v.fromArray(this.x, i * 3)); return b.expandByScalar(this.radius * 2); }
}

// Wires keep apart where they meet (about 1.4 mm centre to centre, a touch uneven so they never read as a ribbon).
export function separate(ropes) {
  const bs = ropes.map((r) => r.bounds());
  for (let a = 0; a < ropes.length; a++) for (let b = a + 1; b < ropes.length; b++) {
    const A = ropes[a], B = ropes[b]; if (!A.awake && !B.awake) continue; if (!bs[a].intersectsBox(bs[b])) continue;
    const min = A.radius + B.radius + 0.00012 + 0.00025 * (((A.seed * 7 + B.seed * 13) % 5) / 4), m2 = min * min;
    for (let i = 0; i < A.n; i++) {
      const wa = A.w[i]; const oa = i * 3;
      for (let j = 0; j < B.n; j++) {
        const wb = B.w[j]; if (!wa && !wb) continue; const ob = j * 3;
        const dx = B.x[ob] - A.x[oa], dy = B.x[ob + 1] - A.x[oa + 1], dz = B.x[ob + 2] - A.x[oa + 2], d2 = dx * dx + dy * dy + dz * dz;
        if (d2 >= m2 || d2 < 1e-14) continue;
        const d = Math.sqrt(d2), ka = B.awake ? wa : wa * 2, kb = A.awake ? wb : wb * 2, s = (min - d) / d / Math.max(1e-6, ka + kb) * 0.5;
        // apart sideways, and the one above lifts a little: wires cross over each other, never through
        const up = dy > 0 ? 1 : -1, sy = Math.abs(dy) < min * 0.5 ? 0.3 * up : 0;
        if (A.awake) { A.x[oa] -= dx * s * ka; A.x[oa + 1] -= (dy + sy * d) * s * ka; A.x[oa + 2] -= dz * s * ka; }
        if (B.awake) { B.x[ob] += dx * s * kb; B.x[ob + 1] += (dy + sy * d) * s * kb; B.x[ob + 2] += dz * s * kb; }
      }
    }
  }
}

// The way round a part: a straight run on the mat that would cross a wall goes past its corners on the shorter side.
export function route(a, b, walls, margin = 0.006) {
  let path = [a.clone().setY(0), b.clone().setY(0)];
  for (const wl of walls) {
    for (let i = 0; i < path.length - 1; i++) {
      const p = path[i], q = path[i + 1];
      const lp = p.clone().applyMatrix4(wl.inv), lq = q.clone().applyMatrix4(wl.inv);
      const x0 = wl.body.min.x - margin, x1 = wl.body.max.x + margin, z0 = wl.body.min.z - margin, z1 = wl.body.max.z + margin;
      if (!segHitsRect(lp, lq, x0, x1, z0, z1)) continue;
      const corners = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]].map(([x, z]) => new THREE.Vector3(x, 0, z));
      const dir = lq.clone().sub(lp), side = (c) => dir.x * (c.z - lp.z) - dir.z * (c.x - lp.x);
      const along = (c) => c.clone().sub(lp).dot(dir);
      const left = corners.filter((c) => side(c) > 0).sort((u, v) => along(u) - along(v)), right = corners.filter((c) => side(c) <= 0).sort((u, v) => along(u) - along(v));
      const len = (pts) => { let s = 0, prev = lp; for (const c of pts) { s += c.distanceTo(prev); prev = c; } return s + prev.distanceTo(lq); };
      const via = (len(left) <= len(right) ? left : right).map((c) => c.applyMatrix4(wl.m).setY(0));
      path.splice(i + 1, 0, ...via); i += via.length;
    }
  }
  return path;
}
function segHitsRect(p, q, x0, x1, z0, z1) { // Liang-Barsky in the part's own plane
  let t0 = 0, t1 = 1; const dx = q.x - p.x, dz = q.z - p.z;
  for (const [pp, qq] of [[-dx, p.x - x0], [dx, x1 - p.x], [-dz, p.z - z0], [dz, z1 - p.z]]) {
    if (pp === 0) { if (qq < 0) return false; continue; }
    const r = qq / pp; if (pp < 0) { if (r > t1) return false; if (r > t0) t0 = r; } else { if (r < t0) return false; if (r < t1) t1 = r; }
  }
  return t1 > t0;
}

// ---------- drawing: a smooth round tube through the points, rewritten in place ----------
export class Tube {
  constructor(material, radius, n, { per = 6, radial = 12 } = {}) {
    this.radius = radius; this.n = n; this.per = per; this.radial = radial; this.M = (n - 1) * per + 1;
    const V = this.M * (radial + 1), g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(V * 3), 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(V * 3), 3).setUsage(THREE.DynamicDrawUsage));
    const idx = []; for (let i = 0; i < this.M - 1; i++) for (let j = 0; j < radial; j++) { const a = i * (radial + 1) + j, b = a + radial + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
    g.setIndex(idx); this.mesh = new THREE.Mesh(g, material); this.mesh.castShadow = this.mesh.receiveShadow = true; this.mesh.frustumCulled = false;
    this.c = new Float32Array(this.M * 3); this.t = new Float32Array(this.M * 3);
  }
  // centreline through rope points (Catmull-Rom); an optional per-sample offset (for a ribbon's outer conductors)
  static centre(x, n, per, out) {
    let k = 0;
    for (let i = 0; i < n - 1; i++) {
      const i0 = Math.max(0, i - 1) * 3, i1 = i * 3, i2 = (i + 1) * 3, i3 = Math.min(n - 1, i + 2) * 3;
      for (let s = 0; s < per; s++) {
        const t = s / per, t2 = t * t, t3 = t2 * t;
        for (let a = 0; a < 3; a++) { const p0 = x[i0 + a], p1 = x[i1 + a], p2 = x[i2 + a], p3 = x[i3 + a]; out[k + a] = 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3); }
        k += 3;
      }
    }
    out[k] = x[(n - 1) * 3]; out[k + 1] = x[(n - 1) * 3 + 1]; out[k + 2] = x[(n - 1) * 3 + 2];
  }
  write(c) { // c: centreline samples (M x 3); rings by parallel transport (the last ring's normal, made square to the new
    // tangent), so the tube never twists or pinches. Plain numbers, a cos/sin table: about a tenth of a millisecond.
    const { M, radial, radius } = this, P = this.mesh.geometry.attributes.position.array, N = this.mesh.geometry.attributes.normal.array;
    const cs = (this.cs ||= Float32Array.from({ length: radial + 1 }, (_, j) => Math.cos((j / radial) * Math.PI * 2)));
    const sn = (this.sn ||= Float32Array.from({ length: radial + 1 }, (_, j) => Math.sin((j / radial) * Math.PI * 2)));
    let nx = 0, ny = 1, nz = 0;
    for (let i = 0; i < M; i++) {
      const a = Math.max(0, i - 1) * 3, z = Math.min(M - 1, i + 1) * 3;
      let tx = c[z] - c[a], ty = c[z + 1] - c[a + 1], tz = c[z + 2] - c[a + 2]; const tl = Math.hypot(tx, ty, tz) || 1; tx /= tl; ty /= tl; tz /= tl;
      if (i === 0) { nx = 0; ny = 1; nz = 0; if (Math.abs(ty) > 0.9) { nx = 1; ny = 0; } }
      let d = nx * tx + ny * ty + nz * tz; nx -= tx * d; ny -= ty * d; nz -= tz * d; d = Math.hypot(nx, ny, nz) || 1; nx /= d; ny /= d; nz /= d;
      const bx = ty * nz - tz * ny, by = tz * nx - tx * nz, bz = tx * ny - ty * nx, cx = c[i * 3], cy = c[i * 3 + 1], cz = c[i * 3 + 2];
      for (let j = 0, o = i * (radial + 1) * 3; j <= radial; j++, o += 3) {
        const ux = nx * cs[j] + bx * sn[j], uy = ny * cs[j] + by * sn[j], uz = nz * cs[j] + bz * sn[j];
        N[o] = ux; N[o + 1] = uy; N[o + 2] = uz; P[o] = cx + ux * radius; P[o + 1] = cy + uy * radius; P[o + 2] = cz + uz * radius;
      }
    }
    this.mesh.geometry.attributes.position.needsUpdate = true; this.mesh.geometry.attributes.normal.needsUpdate = true;
  }
}
export const ROPE_SUB = SUB;
