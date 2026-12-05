// Bench and kit for the digital twin. Metres, Y up, +Z toward the maker (bottom of the overhead frame).
// Every part is built in its MOUNTED orientation with its origin at its mount reference, left side.
// Right-side parts reuse the left builder inside a mirrored node.
// Library GLBs (library/parts/<id>.glb) replace these meshes when present (see twin-scene.js).
import * as THREE from '../vendor/three/three.module.js';
import { RoundedBoxGeometry } from '../vendor/three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from '../vendor/three/addons/utils/BufferGeometryUtils.js';

// Overhead frame footprint on the bench (the sample frame is 3:2; 1 px = 0.2174 mm, wheels measure 65 mm).
export const FRAME = { w: 0.334, h: 0.2227 };
// Chassis assembly frame: the plate centre, where the plate lies in the overhead frame.
export const ASM = new THREE.Vector3(-0.091, 0, 0);

const mm = (v) => v / 1000;

export function createMaterials(tex) {
  const phys = (o) => new THREE.MeshPhysicalMaterial(o);
  return {
    acrylic: phys({ color: 0xffffff, roughness: 0.04, transmission: 1, thickness: 0.003, ior: 1.49,
      attenuationColor: new THREE.Color(0xd6ece6), attenuationDistance: 0.06, specularIntensity: 1 }),
    alu: phys({ color: 0xe2e5e8, metalness: 1, roughness: 0.36, roughnessMap: tex.brushed, anisotropy: 0.6 }),
    yellow: phys({ color: 0xf2c01c, roughness: 0.48, roughnessMap: tex.grain, clearcoat: 0.08 }),
    yellowSeam: phys({ color: 0xb38a0e, roughness: 0.6 }),
    can: phys({ color: 0xe1e4e8, metalness: 1, roughness: 0.34, roughnessMap: tex.brushed }),
    endcap: phys({ color: 0x1d1e20, roughness: 0.55 }),
    capInk: phys({ color: 0x15171c, roughness: 0.5 }),
    capAlu: phys({ color: 0xa9adb2, metalness: 1, roughness: 0.42 }),
    brass: phys({ color: 0xd3b06a, metalness: 1, roughness: 0.28 }),
    tin: phys({ color: 0xd9dadc, metalness: 1, roughness: 0.25 }),
    whitePlastic: phys({ color: 0xf3f1ea, roughness: 0.5, sheen: 0.2 }),
    rubber: phys({ color: 0x161617, roughness: 0.88, roughnessMap: tex.grain }),
    black: phys({ color: 0x18191b, roughness: 0.5 }),
    hole: new THREE.MeshBasicMaterial({ color: 0x050505 }),
    heatsink: phys({ color: 0x1b1c1f, metalness: 0.7, roughness: 0.42 }),
    steel: phys({ color: 0xc6cacf, metalness: 1, roughness: 0.26 }),
    wireRed: phys({ color: 0xa8231c, roughness: 0.38, clearcoat: 0.3 }),
    wireBlack: phys({ color: 0x1a1a1c, roughness: 0.38, clearcoat: 0.3 }),
    pcbGreen: phys({ color: 0x0f4a2e, roughness: 0.38, clearcoat: 0.45, clearcoatRoughness: 0.3 }),
    pcbEdge: phys({ color: 0x0c3a24, roughness: 0.5 }),
    gold: phys({ color: 0xe2bd62, metalness: 1, roughness: 0.22 }),
    soc: phys({ color: 0xb9bcc0, metalness: 1, roughness: 0.32 }),
    cell: phys({ color: 0x2b2e33, metalness: 0.55, roughness: 0.35 }),
    jumper: [0x2f8f4e, 0x2b5fb8, 0x6c3fa6, 0xe9e7e1].map((c) => phys({ color: c, roughness: 0.42, clearcoat: 0.25 })),
    dupont: phys({ color: 0x121213, roughness: 0.5, roughnessMap: tex.grain, clearcoat: 0.4, clearcoatRoughness: 0.32 }), // moulded PA: a faint speckle in the sheen
    unoBoard: phys({ map: unoSilkTexture(), roughness: 0.4, clearcoat: 0.5, clearcoatRoughness: 0.25 }),
    header: phys({ color: 0x111112, roughness: 0.4, clearcoat: 0.35, clearcoatRoughness: 0.38 }),
    pvcRed: phys({ color: 0xb01e18, roughness: 0.34, clearcoat: 0.45, clearcoatRoughness: 0.3, sheen: 0.4, sheenColor: new THREE.Color(0xff9a8a), sheenRoughness: 0.4 }),
    contact: phys({ color: 0xd9b25a, metalness: 1, roughness: 0.18 }),
    photoBoard: Object.assign(phys({ color: 0xffffff, roughness: 0.42, clearcoat: 0.35, clearcoatRoughness: 0.35 }), { userData: { photoBoard: true } }),
  };
}

function mesh(geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z); m.rotation.set(rx, ry, rz);
  m.castShadow = m.receiveShadow = true;
  return m;
}
const rbox = (w, h, d, r) => new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2, h / 2, d / 2));
const cyl = (r, h, seg = 32, r2 = r) => new THREE.CylinderGeometry(r2, r, h, seg);

// Rounded polygon in shape space (x, -z) from world-style (x, z) corner points.
function roundedShape(pts, radii, target = new THREE.Shape()) {
  const n = pts.length, P = pts.map(([x, z]) => new THREE.Vector2(x, -z));
  for (let i = 0; i < n; i++) {
    const p = P[i], a = P[(i + n - 1) % n], b = P[(i + 1) % n], r = radii[i] ?? radii;
    const p1 = p.clone().add(a.clone().sub(p).setLength(r)), p2 = p.clone().add(b.clone().sub(p).setLength(r));
    if (i === 0) target.moveTo(p1.x, p1.y); else target.lineTo(p1.x, p1.y);
    target.quadraticCurveTo(p.x, p.y, p2.x, p2.y);
  }
  target.closePath();
  return target;
}
const circle = (x, z, r) => { const p = new THREE.Path(); p.absarc(x, -z, r, 0, Math.PI * 2, true); return p; };
function slot(x, z, len, w, alongZ) {
  const h = len / 2, r = w / 2, p = new THREE.Path();
  if (alongZ) { p.absarc(x, -(z - h), r, 0, Math.PI, false); p.absarc(x, -(z + h), r, Math.PI, Math.PI * 2, false); }
  else { p.absarc(x + h, -z, r, -Math.PI / 2, Math.PI / 2, false); p.absarc(x - h, -z, r, Math.PI / 2, Math.PI * 1.5, false); }
  p.closePath(); return p;
}
function cross(x, z, a, b) { // plus-shaped motor-tab hole
  return roundedShape([[x - b, z - a], [x + b, z - a], [x + b, z - b], [x + a, z - b], [x + a, z + b], [x + b, z + b], [x + b, z + a],
    [x - b, z + a], [x - b, z + b], [x - a, z + b], [x - a, z - b], [x - b, z - b]], 0.0006, new THREE.Path());
}
// Flat part from a shape lying in XZ: thickness t, bottom at y=0, bevelled edges.
function flat(shape, t, bevel = 0.0004) {
  const g = new THREE.ExtrudeGeometry(shape, { depth: t - 2 * bevel, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3, curveSegments: 24 });
  g.rotateX(-Math.PI / 2); g.translate(0, bevel, 0);
  return g;
}

// ---------- parts (left side, mounted orientation, ASM-local) ----------
const PLATE = { hw: 0.0565, hl: 0.1065, notchX: 0.048, notchZ: [0.004, 0.061], t: 0.003 };
const WALL_X = 0.048, AXLE_Y = 0.0325, AXLE_Z = 0.0325;
export const MOUNT = {
  plate: [0, 0, 0],
  bracket: [-WALL_X, PLATE.t, AXLE_Z],
  motor: [-WALL_X + 0.002, AXLE_Y, AXLE_Z],
  wheel: [-WALL_X - 0.004 - 0.013, AXLE_Y, AXLE_Z],
  driver: [0, PLATE.t, 0.024],
  pi: [0, PLATE.t, -0.064],
};
export const PI_STANDOFF = 0.012, DRIVER_STANDOFF = 0.008;

function plate(M) {
  const { hw, hl, notchX, notchZ } = PLATE;
  const s = roundedShape([[-hw, -hl], [hw, -hl], [hw, notchZ[0]], [notchX, notchZ[0]], [notchX, notchZ[1]], [hw, notchZ[1]], [hw, hl], [-hw, hl],
    [-hw, notchZ[1]], [-notchX, notchZ[1]], [-notchX, notchZ[0]], [-hw, notchZ[0]]],
  [0.034, 0.034, 0.002, 0.0015, 0.0015, 0.002, 0.03, 0.03, 0.002, 0.0015, 0.0015, 0.002]);
  const H = s.holes;
  H.push(cross(-0.023, 0.014, 0.0075, 0.0025), cross(0.023, 0.014, 0.0075, 0.0025), circle(0, -0.08, 0.009));
  H.push(slot(0, 0.093, 0.05, 0.0042, false), slot(0, -0.096, 0.04, 0.0042, false));
  H.push(slot(-0.047, -0.041, 0.015, 0.0035, true), slot(0.047, -0.041, 0.015, 0.0035, true));
  for (const sx of [-1, 1]) {
    for (const z of [-0.07, -0.058, -0.02, 0.07, 0.081]) H.push(circle(sx * 0.038, z, 0.0016));
    H.push(circle(sx * (WALL_X - 0.016), AXLE_Z - 0.016, 0.0016), circle(sx * (WALL_X - 0.016), AXLE_Z + 0.004, 0.0016));
    for (const dz of [-0.018, 0.018]) H.push(circle(sx * 0.018, MOUNT.driver[2] + dz, 0.0014));
  }
  for (const [x, z] of piHoles()) H.push(circle(x, MOUNT.pi[2] + z, 0.0013));
  const g = new THREE.Group();
  g.add(mesh(flat(s, PLATE.t, 0.0005), M.acrylic));
  // brass standoffs for the Pi, pre-fitted to the plate
  for (const [x, z] of piHoles()) g.add(mesh(cyl(0.0028, PI_STANDOFF, 6), M.brass, x, PLATE.t + PI_STANDOFF / 2, MOUNT.pi[2] + z));
  return g;
}
function piHoles() { return [[-0.0245, -0.029], [0.0245, -0.029], [-0.0245, 0.029], [0.0245, 0.029]]; }

function bracket(M) {
  const g = new THREE.Group(), t = 0.002;
  const wall = roundedShape([[-0.026, 0], [0.012, 0], [0.012, 0.043], [-0.026, 0.043]], [0.0004, 0.0004, 0.004, 0.004]);
  wall.holes.push(circle(0, 0.0295, 0.0042), circle(-0.019, 0.023, 0.0017), circle(-0.019, 0.036, 0.0017));
  const wg = new THREE.ExtrudeGeometry(wall, { depth: t - 0.0005, bevelEnabled: true, bevelThickness: 0.00025, bevelSize: 0.00025, bevelSegments: 2, curveSegments: 20 });
  // shape space (z, -y): flip to (z, y), then turn the extrusion axis onto +x
  wg.rotateX(Math.PI); wg.rotateY(-Math.PI / 2); wg.translate(0.00025, 0, 0);
  g.add(mesh(wg, M.alu));
  const foot = roundedShape([[t, -0.026], [0.026, -0.026], [0.026, 0.012], [t, 0.012]], [0.0004, 0.003, 0.003, 0.0004]);
  foot.holes.push(circle(0.016, -0.016, 0.0017), circle(0.016, 0.004, 0.0017));
  g.add(mesh(flat(foot, t, 0.00025), M.alu));
  const fillet = mesh(cyl(0.0016, 0.038, 12), M.alu, t, t, -0.007, Math.PI / 2);
  g.add(fillet);
  return g;
}

function motor(M) {
  const g = new THREE.Group();
  const body = mesh(rbox(0.0188, 0.0225, 0.0375, 0.0016), M.yellow, 0.0094, 0, -0.008); g.add(body);
  g.add(mesh(new THREE.BoxGeometry(0.0004, 0.0228, 0.0378), M.yellowSeam, 0.0094, 0, -0.008));
  for (const s of [-1, 1]) { // mounting ears top and bottom
    const ear = mesh(rbox(0.0035, 0.006, 0.008, 0.0012), M.yellow, 0.0094, s * 0.0135, -0.023); g.add(ear);
    g.add(mesh(cyl(0.0012, 0.004, 12), M.hole, 0.0094, s * 0.0142, -0.023, 0, 0, Math.PI / 2));
  }
  for (const y of [0.0065, -0.0065]) for (const x of [-0.0001, 0.0189]) g.add(mesh(cyl(0.0016, 0.0004, 16), M.hole, x, y, -0.019, 0, 0, Math.PI / 2));
  const can = mesh(cyl(0.0102, 0.026, 40), M.can, 0.0094, 0, -0.0395, Math.PI / 2); can.scale.x = 0.86; g.add(can);
  g.add(mesh(cyl(0.0088, 0.002, 40), M.endcap, 0.0094, 0, -0.0532, Math.PI / 2));
  for (const y of [0.0055, -0.0055]) g.add(mesh(new THREE.BoxGeometry(0.0008, 0.0026, 0.004), M.brass, 0.0094, y, -0.0555));
  // double-D shaft through the gearbox
  const d = new THREE.Shape(); const r = 0.00275, f = 0.0019, a = Math.acos(f / r);
  d.absarc(0, 0, r, a, Math.PI - a, false); d.absarc(0, 0, r, Math.PI + a, 2 * Math.PI - a, false); d.closePath();
  const sg = new THREE.ExtrudeGeometry(d, { depth: 0.036, bevelEnabled: false, curveSegments: 24 });
  sg.rotateY(Math.PI / 2); sg.translate(-0.0086, 0, 0);
  g.add(mesh(sg, M.whitePlastic));
  g.add(mesh(cyl(0.0052, 0.0015, 32), M.yellow, -0.0007, 0, 0, 0, 0, Math.PI / 2));
  g.userData.terminals = [new THREE.Vector3(0.0094, 0.0055, -0.0575), new THREE.Vector3(0.0094, -0.0055, -0.0575)];
  return g;
}

function wheel(M) {
  const g = new THREE.Group();
  const ri = 0.0252, ro = 0.0313, hw = 0.013, rc = 0.0042;
  // sanitise: lathe wants a clean outline from inner-left around to inner-right
  const outline = [new THREE.Vector2(ri, -hw + 0.001), new THREE.Vector2(ro - rc, -hw)];
  for (let i = 1; i <= 8; i++) { const t = -Math.PI / 2 + (i / 8) * (Math.PI / 2); outline.push(new THREE.Vector2(ro - rc + rc * Math.cos(t), -hw + rc + rc * Math.sin(t))); }
  for (let i = 1; i <= 8; i++) { const t = (i / 8) * (Math.PI / 2); outline.push(new THREE.Vector2(ro - rc + rc * Math.cos(t), hw - rc + rc * Math.sin(t))); }
  outline.push(new THREE.Vector2(ri, hw - 0.001));
  const parts = [new THREE.LatheGeometry(outline, 96)];
  // tread: two staggered rows of blocks, merged into the tyre (no instancing, path-tracer friendly)
  const lug = rbox(0.0105, 0.0016, 0.0048, 0.0006);
  for (let i = 0; i < 34; i++) for (const row of [-1, 1]) {
    const ang = (i + (row > 0 ? 0.5 : 0)) / 34 * Math.PI * 2, m = new THREE.Matrix4();
    m.makeRotationY(ang).multiply(new THREE.Matrix4().makeTranslation(ro + 0.0004, row * 0.0058, 0))
      .multiply(new THREE.Matrix4().makeRotationZ(Math.PI / 2)).multiply(new THREE.Matrix4().makeRotationX(row * 0.35));
    const lg = lug.clone().applyMatrix4(m); parts.push(lg);
  }
  const tyre = mergeGeometries(parts.map((p) => { const q = p.index ? p.toNonIndexed() : p; for (const k of Object.keys(q.attributes)) if (!['position', 'normal', 'uv'].includes(k)) q.deleteAttribute(k); return q; }));
  tyre.rotateZ(Math.PI / 2);
  g.add(mesh(tyre, M.rubber));
  // rim: outer barrel, five-spoke web, hub
  const barrel = new THREE.LatheGeometry([new THREE.Vector2(0.0236, -0.0115), new THREE.Vector2(0.0256, -0.0118), new THREE.Vector2(0.0256, 0.0118), new THREE.Vector2(0.0236, 0.0115), new THREE.Vector2(0.0236, -0.0115)], 96);
  barrel.rotateZ(Math.PI / 2); g.add(mesh(barrel, M.yellow));
  const web = new THREE.Shape(); web.absarc(0, 0, 0.0238, 0, Math.PI * 2, false);
  for (let i = 0; i < 5; i++) {
    const a0 = i / 5 * Math.PI * 2 + 0.33, a1 = a0 + Math.PI * 2 / 5 - 0.66, p = new THREE.Path();
    p.absarc(0, 0, 0.0205, a0, a1, false); p.absarc(0, 0, 0.0095, a1 - 0.12, a0 + 0.12, true); p.closePath(); web.holes.push(p);
  }
  web.holes.push((() => { const p = new THREE.Path(); p.absarc(0, 0, 0.0029, 0, Math.PI * 2, true); return p; })());
  const wg = new THREE.ExtrudeGeometry(web, { depth: 0.0016, bevelEnabled: true, bevelThickness: 0.0004, bevelSize: 0.0004, bevelSegments: 2, curveSegments: 48 });
  wg.rotateY(Math.PI / 2); wg.translate(-0.0075, 0, 0); g.add(mesh(wg, M.yellow));
  const hub = new THREE.LatheGeometry([new THREE.Vector2(0.0029, -0.011), new THREE.Vector2(0.0068, -0.011), new THREE.Vector2(0.0068, 0.009), new THREE.Vector2(0.0029, 0.009)], 48);
  hub.rotateZ(Math.PI / 2); g.add(mesh(hub, M.yellow));
  g.add(mesh(cyl(0.0024, 0.0012, 24), M.steel, -0.0097, 0, 0, 0, 0, Math.PI / 2));
  return g;
}

function screw(M) { // M3 x 22 pan head; origin under the head, shank along local -y
  const prof = [new THREE.Vector2(0, 0.0021), new THREE.Vector2(0.0018, 0.0019), new THREE.Vector2(0.0027, 0.0008), new THREE.Vector2(0.0028, 0), new THREE.Vector2(0.0014, 0)];
  for (let i = 0; i < 40; i++) { const y = -i * 0.00055; prof.push(new THREE.Vector2(i % 2 ? 0.00122 : 0.0015, y)); }
  prof.push(new THREE.Vector2(0.0011, -0.0222), new THREE.Vector2(0, -0.0222));
  const g = new THREE.Group();
  g.add(mesh(new THREE.LatheGeometry(prof, 28), M.steel));
  for (const r of [0, Math.PI / 2]) g.add(mesh(new THREE.BoxGeometry(0.0028, 0.0012, 0.0006), M.hole, 0, 0.0018, 0, 0, r, 0));
  return g;
}

// L298N: geometry for the tall components, with the board photo projected from above onto every top face.
const BOARD = 0.043, CROP = { x0: 640, y0: 640, w: 345, h: 335, W: 1536, H: 1024 };
function projectBoardUV(geo, m) {
  geo.applyMatrix4(m);
  const p = geo.attributes.position, uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const u = (p.getX(i) / BOARD + 0.5), v = (p.getZ(i) / BOARD + 0.5);
    uv[2 * i] = (CROP.x0 + u * CROP.w) / CROP.W; uv[2 * i + 1] = 1 - (CROP.y0 + v * CROP.h) / CROP.H;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geo;
}
function driver(M) { // board-local: photo orientation (logic header at +z); mounted with yaw PI
  const g = new THREE.Group(), top = DRIVER_STANDOFF + 0.0016, at = (x, y, z) => new THREE.Matrix4().makeTranslation(x, y, z);
  const parts = [];
  const add = (geo, x, y, z) => parts.push(projectBoardUV(geo, at(x, y, z)));
  add(rbox(BOARD, 0.0016, BOARD, 0.0015), 0, DRIVER_STANDOFF + 0.0008, 0);
  add(rbox(0.0198, 0.004, 0.0075, 0.0004), 0.0001, top + 0.002, mm(-17.6));
  for (let i = 0; i < 7; i++) add(new THREE.BoxGeometry(0.0011, 0.019, 0.0078), mm(-9 + i * 3), top + 0.0095, mm(-17.6));
  add(rbox(0.0135, 0.0042, 0.008, 0.0005), 0, top + 0.0021, mm(-6.8));
  for (const x of [-9.7, 8.4]) { const c = cyl(0.0042, 0.0085, 32); add(c, mm(x), top + 0.00425, mm(6.7)); }
  add(rbox(0.0052, 0.0098, 0.0098, 0.0005), mm(-16.8), top + 0.0049, 0);
  add(rbox(0.0052, 0.0098, 0.0098, 0.0005), mm(17.8), top + 0.0049, 0);
  add(rbox(0.0145, 0.0098, 0.0068, 0.0005), mm(-8.4), top + 0.0049, mm(14.6));
  add(new THREE.BoxGeometry(0.0152, 0.0025, 0.0026), mm(9), top + 0.00125, mm(16.4));
  const merged = mergeGeometries(parts.map((p) => { const q = p.index ? p.toNonIndexed() : p; for (const k of Object.keys(q.attributes)) if (!['position', 'normal', 'uv'].includes(k)) q.deleteAttribute(k); return q; }));
  g.add(mesh(merged, M.photoBoard));
  for (let i = 0; i < 6; i++) g.add(mesh(new THREE.BoxGeometry(0.00064, 0.0062, 0.00064), M.gold, mm(9 - 6.35 + i * 2.54), top + 0.0031 + 0.0012, mm(16.4)));
  for (const [x, z] of [[-18, -18], [18, -18], [-18, 18], [18, 18]]) g.add(mesh(cyl(0.0025, DRIVER_STANDOFF, 6), M.brass, mm(x), DRIVER_STANDOFF / 2, mm(z)));
  for (const x of [-16.8, 17.8]) for (const z of [-2.5, 2.5]) g.add(mesh(cyl(0.0012, 0.0006, 16), M.steel, mm(x), top + 0.0099, mm(z)));
  g.userData.top = top;
  return g;
}

function raspberryPi(M) { // fallback Pi 5: 85 x 56 board, long side along z, GPIO along +x edge
  const g = new THREE.Group(), y0 = PI_STANDOFF, top = y0 + 0.0016;
  g.add(mesh(rbox(0.056, 0.0016, 0.085, 0.003), M.pcbGreen, 0, y0 + 0.0008, 0));
  g.add(mesh(rbox(0.016, 0.0024, 0.016, 0.0006), M.soc, -0.004, top + 0.0012, 0.004));
  g.add(mesh(rbox(0.012, 0.0012, 0.014, 0.0004), M.black, -0.004, top + 0.0006, 0.024));
  for (const [x, w] of [[-0.018, 0.016], [0.004, 0.014], [0.019, 0.014]]) g.add(mesh(rbox(w, 0.0155, 0.021, 0.0007), M.steel, x, top + 0.0078, -0.0335));
  g.add(mesh(rbox(0.016, 0.0135, 0.021, 0.0007), M.steel, -0.019, top + 0.0068, -0.0335));
  g.add(mesh(rbox(0.0052, 0.0085, 0.051, 0.0004), M.black, 0.0245, top + 0.0025 - 0.0017, -0.0045));
  const pins = [];
  for (let i = 0; i < 20; i++) for (const x of [0.02323, 0.02577]) { const b = new THREE.BoxGeometry(0.00064, 0.0085, 0.00064); b.translate(x, top + 0.0043, -0.0045 - 0.02413 + i * 0.00254); pins.push(b); }
  g.add(mesh(mergeGeometries(pins), M.gold));
  g.add(mesh(rbox(0.009, 0.0032, 0.0075, 0.0005), M.steel, -0.0235, top + 0.0016, 0.028));
  g.userData.gpio = (row, i) => new THREE.Vector3(row ? 0.02577 : 0.02323, top + 0.0085, -0.0045 - 0.02413 + i * 0.00254);
  return g;
}

function battery(M) { // 4xAA holder with its lead and red JST plug lying on the mat
  const g = new THREE.Group();
  g.add(mesh(rbox(0.062, 0.003, 0.058, 0.0012), M.black, 0, 0.0015, 0));
  for (const s of [-1, 1]) { g.add(mesh(rbox(0.062, 0.016, 0.002, 0.0008), M.black, 0, 0.008, s * 0.028)); g.add(mesh(rbox(0.002, 0.016, 0.058, 0.0008), M.black, s * 0.030, 0.008, 0)); }
  for (let i = 0; i < 4; i++) {
    const x = -0.0225 + i * 0.015;
    g.add(mesh(cyl(0.0072, 0.0505, 40), M.cell, x, 0.0105, 0, Math.PI / 2));
    g.add(mesh(cyl(0.0026, 0.0012, 24), M.steel, x, 0.0105, (i % 2 ? 1 : -1) * 0.0258, Math.PI / 2));
  }
  const path = (dx) => new THREE.CatmullRomCurve3([[0.031, 0.006, 0.02], [0.045, 0.002, 0.024], [0.07, 0.0008, 0.03], [0.1, 0.0008, 0.05], [0.125, 0.0008, 0.055]].map(([x, y, z]) => new THREE.Vector3(x, y, z + dx)));
  g.add(mesh(new THREE.TubeGeometry(path(0.0011), 64, 0.0007, 8), M.wireRed), mesh(new THREE.TubeGeometry(path(-0.0011), 64, 0.0007, 8), M.wireBlack));
  g.add(mesh(rbox(0.009, 0.0045, 0.0062, 0.0006), new THREE.MeshPhysicalMaterial({ color: 0xb3241d, roughness: 0.45 }), 0.13, 0.00225, 0.055));
  return g;
}

function dupont(M) { // female housing, opening at origin, body up +y
  const g = new THREE.Group();
  g.add(mesh(rbox(0.00254, 0.014, 0.00254, 0.0003), M.dupont, 0, 0.007, 0));
  g.add(mesh(new THREE.BoxGeometry(0.0011, 0.0002, 0.0011), M.hole, 0, 0.00005, 0));
  return g;
}


// Arduino Uno R3: 68.58 x 53.34 mm, USB at -x, power header along the +z edge (toward the maker).
export const UNO = { w: 0.06858, d: 0.05334, t: 0.0016, standoff: 0.0035, header: 0.0085 };
const UNO_POWER = ['NC', 'IOREF', 'RESET', '3.3V', '5V', 'GND', 'GND', 'VIN'];
export function unoHole(name) { // board-local hole top centre
  const top = UNO.standoff + UNO.t + UNO.header, toX = (x) => mm(x) - UNO.w / 2, toZ = (y) => UNO.d / 2 - mm(y);
  let i = UNO_POWER.indexOf(name.toUpperCase());
  if (name.toUpperCase() === 'GND') i = 5;
  if (i >= 0) return new THREE.Vector3(toX(27.94 + i * 2.54), top, toZ(2.54));
  const a = /^A(\d)$/i.exec(name); if (a) return new THREE.Vector3(toX(50.8 + (+a[1]) * 2.54), top, toZ(2.54));
  const d = /^D?(\d+)$/i.exec(name); if (d) { const n = +d[1]; const x = n < 8 ? 62.23 - n * 2.54 : 40.386 - (n - 8) * 2.54; return new THREE.Vector3(toX(x), top, toZ(50.8)); }
  return new THREE.Vector3(toX(38.1), top, toZ(2.54));
}
export function unoSilkTexture() {
  const W = 4096, H = Math.round(W * UNO.d / UNO.w), c = document.createElement('canvas'); c.width = W; c.height = H; // 4K: silkscreen crisp at macro range
  const x = c.getContext('2d'), s = W / 68.58, X = (v) => v * s, Y = (v) => H - v * s;
  x.fillStyle = '#0b7486'; x.fillRect(0, 0, W, H);
  // copper under the mask: 0.25 mm traces routed vertical-diagonal-vertical from every header pin toward the chip, with vias
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const route = (x0, y0, x1, y1, w = 0.25) => {
    const dy = Math.sign(y1 - y0) || 1, dx = x1 - x0, k = Math.min(Math.abs(dx), Math.abs(y1 - y0) * 0.8), ya = y0 + dy * (Math.abs(y1 - y0) - k) * (0.25 + 0.5 * rnd());
    x.beginPath(); x.moveTo(X(x0), Y(y0)); x.lineTo(X(x0), Y(ya)); x.lineTo(X(x0 + Math.sign(dx) * k), Y(ya + dy * k)); x.lineTo(X(x1), Y(ya + dy * k)); x.lineTo(X(x1), Y(y1));
    x.lineWidth = w * s; x.stroke();
  };
  const via = (vx, vy) => { x.fillStyle = 'rgba(40,170,186,.55)'; x.beginPath(); x.arc(X(vx), Y(vy), 0.42 * s, 0, 7); x.fill(); x.fillStyle = '#062f37'; x.beginPath(); x.arc(X(vx), Y(vy), 0.18 * s, 0, 7); x.fill(); };
  x.strokeStyle = 'rgba(30,150,168,.42)'; x.lineCap = 'round'; x.lineJoin = 'round';
  for (let i = 1; i < 8; i++) { const px = 27.94 + i * 2.54; route(px, 3.6, 34 + i * 1.6, 16.5 + rnd() * 2, i === 4 || i >= 5 ? 0.5 : 0.25); }
  for (let i = 0; i < 6; i++) route(50.8 + i * 2.54, 3.6, 40 + i * 1.27, 16.6);
  for (let n = 0; n < 14; n++) { const px = n < 8 ? 62.23 - n * 2.54 : 40.386 - (n - 8) * 2.54; route(px, 49.6, 31 + n * 2.0, 24.4); }
  for (let i = 0; i < 40; i++) { const vx = 8 + rnd() * 56, vy = 6 + rnd() * 40; if (vx > 28 && vx < 64 && vy > 15 && vy < 26) continue; via(vx, vy); if (rnd() < 0.6) { x.strokeStyle = 'rgba(30,150,168,.5)'; route(vx, vy, vx + (rnd() - 0.5) * 14, vy + (rnd() - 0.5) * 12); } }
  x.fillStyle = '#f1f3f2'; x.textAlign = 'center'; x.textBaseline = 'middle';
  const label = (t, px, py, size, rot = 0, weight = 600) => { x.save(); x.translate(X(px), Y(py)); x.rotate(rot); x.font = `${weight} ${size * s}px Helvetica, Arial, sans-serif`; x.fillText(t, 0, 0); x.restore(); };
  UNO_POWER.forEach((t, i) => label(t, 27.94 + i * 2.54, 8.2, 1.25, -Math.PI / 2));
  label('POWER', 34.3, 12.6, 1.5); label('ANALOG IN', 57.2, 12.6, 1.5);
  ['A0', 'A1', 'A2', 'A3', 'A4', 'A5'].forEach((t, i) => label(t, 50.8 + i * 2.54, 7.6, 1.2, -Math.PI / 2));
  for (let n = 0; n < 14; n++) { const px = n < 8 ? 62.23 - n * 2.54 : 40.386 - (n - 8) * 2.54; label(n < 2 ? ['RX0', 'TX1'][n] + '' : (([3, 5, 6, 9, 10, 11].includes(n) ? '~' : '') + n), px, 46.2, 1.15, -Math.PI / 2); }
  label('DIGITAL (PWM~)', 46, 41.6, 1.5); label('UNO', 48, 27, 6.2, 0, 700); label('ARDUINO', 26, 21, 2.2, 0, 700);
  x.strokeStyle = '#f1f3f2'; x.lineWidth = 0.18 * s; x.strokeRect(X(26.2), Y(4.3), X(20.9), X(3.5)); x.strokeRect(X(49.1), Y(4.3), X(15.6), X(3.5));
  x.fillStyle = '#c9b062'; for (const [hx, hy] of [[14, 2.5], [15.3, 50.8], [66.1, 7.6], [66.1, 35.5]]) { x.beginPath(); x.arc(X(hx), Y(hy), X(1.9), 0, 7); x.fill(); x.fillStyle = '#0a0a0a'; x.beginPath(); x.arc(X(hx), Y(hy), X(1.6), 0, 7); x.fill(); x.fillStyle = '#c9b062'; }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 16; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; return t;
}
function femaleHeader(M, n, g, cx, cz, top) { // row along x, pitch 2.54, holes on top with a gold contact inside
  const w = n * 0.00254;
  g.add(mesh(rbox(w, UNO.header, 0.00254, 0.00025), M.header, cx, top - UNO.header / 2, cz));
  for (let i = 0; i < n; i++) {
    const x = cx - w / 2 + 0.00127 + i * 0.00254;
    g.add(mesh(new THREE.BoxGeometry(0.0011, 0.00012, 0.0011), M.hole, x, top + 0.00001, cz));
    g.add(mesh(new THREE.BoxGeometry(0.00045, 0.0001, 0.0009), M.contact, x + 0.0002, top - 0.0004, cz));
  }
}
function arduino(M) {
  const g = new THREE.Group(), y0 = UNO.standoff, top = y0 + UNO.t, X = (v) => mm(v) - UNO.w / 2, Z = (v) => UNO.d / 2 - mm(v);
  const outline = roundedShape([[-UNO.w / 2, -UNO.d / 2], [UNO.w / 2 - 0.0025, -UNO.d / 2], [UNO.w / 2, -UNO.d / 2 + 0.0025], [UNO.w / 2, UNO.d / 2], [-UNO.w / 2, UNO.d / 2]], 0.0006);
  const bg = flat(outline, UNO.t, 0.0002); bg.translate(0, y0, 0);
  const uv = bg.attributes.uv, pos = bg.attributes.position; for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / UNO.w + 0.5, 0.5 - pos.getZ(i) / UNO.d);
  g.add(mesh(bg, M.unoBoard));
  for (const [hx, hy] of [[14, 2.5], [15.3, 50.8], [66.1, 7.6], [66.1, 35.5]]) g.add(mesh(cyl(0.0017, y0, 16), M.black, X(hx), y0 / 2, Z(hy)));
  femaleHeader(M, 8, g, X(27.94 + 3.5 * 2.54), Z(2.54), top + UNO.header);
  femaleHeader(M, 6, g, X(50.8 + 2.5 * 2.54), Z(2.54), top + UNO.header);
  femaleHeader(M, 10, g, X(40.386 - 4.5 * 2.54 + 0.0), Z(50.8), top + UNO.header);
  femaleHeader(M, 8, g, X(62.23 - 3.5 * 2.54), Z(50.8), top + UNO.header);
  g.add(mesh(rbox(0.0162, 0.0108, 0.012, 0.0004), M.steel, X(1.9), top + 0.0054, Z(38.1)));
  g.add(mesh(rbox(0.0137, 0.011, 0.009, 0.0008), M.black, X(1.0), top + 0.0055, Z(7.6)));
  g.add(mesh(rbox(0.0355, 0.0035, 0.0075, 0.0004), M.black, X(46), top + 0.00175, Z(20.5)));
  g.add(mesh(rbox(0.0365, 0.0012, 0.0095, 0.0003), M.header, X(46), top + 0.0006, Z(20.5)));
  for (let i = 0; i < 14; i++) for (const s of [-1, 1]) g.add(mesh(new THREE.BoxGeometry(0.0006, 0.0028, 0.0004), M.tin, X(46 - 16.5 + i * 2.54), top + 0.0012, Z(20.5) + s * 0.0039));
  g.add(mesh(rbox(0.0112, 0.0042, 0.0045, 0.0015), M.steel, X(27), top + 0.0021, Z(26)));
  g.add(mesh(rbox(0.006, 0.0035, 0.006, 0.0006), M.steel, X(64.5), top + 0.0017, Z(50.5)));
  g.add(mesh(cyl(0.0013, 0.0012, 20), M.black, X(64.5), top + 0.004, Z(50.5)));
  // the two 47 uF SMD electrolytics: aluminium can on a black seat, dark polarity band and a scored vent cross on top
  const can = new THREE.LatheGeometry([[0, 0], [0.00315, 0], [0.00315, 0.0052], [0.00298, 0.0054], [0.00305, 0.0058], [0.00305, 0.0066], [0.0029, 0.0069], [0, 0.0069]].map(([a, b]) => new THREE.Vector2(a, b)), 48);
  const band = new THREE.CircleGeometry(0.00288, 32, Math.PI * 0.62, Math.PI * 0.76).rotateX(-Math.PI / 2);
  for (const [cx, cy] of [[18.6, 9.6], [25.4, 9.6]]) {
    const c = new THREE.Group(); c.position.set(X(cx), top, Z(cy));
    c.add(mesh(rbox(0.0066, 0.0011, 0.0066, 0.0004), M.black, 0, 0.00055, 0));
    c.add(mesh(can, M.capAlu, 0, 0.0009, 0));
    c.add(mesh(band, M.capInk, 0, 0.0078 + 0.00002, 0));
    for (const r of [0, Math.PI / 2]) c.add(mesh(new THREE.BoxGeometry(0.0034, 0.00004, 0.00016), M.capInk, 0, 0.0078 + 0.00003, 0, 0, r));
    g.add(c);
  }
  g.add(mesh(rbox(0.007, 0.0012, 0.007, 0.0003), M.black, X(13), top + 0.0006, Z(31)));
  return g;
}
function maleJumper(M) { // male Dupont end: housing above origin, tin pin below (origin = housing bottom face)
  const g = new THREE.Group(), H = 0.014, A = 0.00254, f = A / 2;
  const recess = new THREE.MeshStandardMaterial({ color: 0x050505, roughness: 0.9 }), tongue = new THREE.MeshStandardMaterial({ color: 0x55575a, metalness: 1, roughness: 0.55 });
  g.add(mesh(rbox(A, H, A, 0.00028), M.dupont, 0, H / 2, 0));
  // the tinned square pin, its locating shoulder showing in the mouth of the housing, and a chamfered tip
  g.add(mesh(new THREE.BoxGeometry(0.00064, 0.0062, 0.00064).translate(0, -0.0031, 0), M.tin));
  g.add(mesh(cyl(0.00034, 0.0007, 4, 0.00012).rotateY(Math.PI / 4).translate(0, -0.00655, 0), M.tin));
  g.add(mesh(new THREE.BoxGeometry(0.0016, 0.00008, 0.0016), recess, 0, -0.00002, 0));
  g.add(mesh(new THREE.BoxGeometry(0.00105, 0.0005, 0.00105), M.tin, 0, -0.00022, 0));
  // latch window on both faces: the terminal's stamped tongue catches light inside a dark slot
  for (const sz of [-1, 1]) {
    g.add(mesh(new THREE.BoxGeometry(0.00118, 0.0021, 0.00004), recess, 0, 0.0036, sz * (f + 0.00001)));
    g.add(mesh(new THREE.BoxGeometry(0.00062, 0.0013, 0.00005), tongue, 0, 0.0034, sz * (f + 0.00002)));
    g.add(mesh(new THREE.BoxGeometry(0.0007, 0.00016, 0.00006), recess, 0, 0.0042, sz * (f + 0.00003)));
  }
  // the wire entry on top: dark mouth, the crimp wings around the red insulation
  g.add(mesh(new THREE.BoxGeometry(0.0019, 0.00006, 0.0019), recess, 0, H + 0.00001, 0));
  g.add(mesh(cyl(0.00092, 0.0007, 16), M.tin, 0, H - 0.0001, 0));
  return g;
}

// ---------- mat and bench ----------
// a cutting mat wmm x hmm: centimetre grid, printed scale, angle guide. With rgb (the real table's colour, 0-255
// sRGB) the base is that colour and the print is a faint tone-on-tone, about 7% off the base.
export function matTexture(wmm = 460, hmm = 320, rgb = null) {
  const W = 2048, H = Math.round(2048 * hmm / wmm), c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d'), pxmm = W / wmm;
  const light = rgb && 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2] > 128;
  const tone = rgb && `rgb(${rgb.map((v) => Math.round(light ? v * 0.93 : Math.min(255, v * 1.07 + 4))).join()})`;
  const ink = (a, plain) => (rgb ? tone : plain); // print colour: tone-on-tone with rgb, today's inks without
  x.fillStyle = rgb ? `rgb(${rgb.join()})` : '#4d5154'; x.fillRect(0, 0, W, H);
  const img = x.getImageData(0, 0, W, H), d = img.data, nz = rgb ? 4 : 7;
  for (let i = 0; i < d.length; i += 4) { const n = (Math.random() - 0.5) * nz; d[i] += n; d[i + 1] += n; d[i + 2] += n; }
  x.putImageData(img, 0, 0);
  for (let mmx = 0; mmx <= wmm; mmx += 10) { x.fillStyle = mmx % 50 ? ink(0, 'rgba(150,154,156,.30)') : ink(0, 'rgba(176,179,181,.48)'); x.fillRect(Math.round(mmx * pxmm), 0, mmx % 50 ? 1.2 : 2, H); }
  for (let mmy = 0; mmy <= hmm; mmy += 10) { x.fillStyle = mmy % 50 ? ink(0, 'rgba(150,154,156,.30)') : ink(0, 'rgba(176,179,181,.48)'); x.fillRect(0, Math.round(mmy * pxmm), W, mmy % 50 ? 1.2 : 2); }
  if (!rgb) {
    x.fillStyle = 'rgba(30,32,34,.35)';
    for (let mmx = 5; mmx < wmm; mmx += 10) x.fillRect(Math.round(mmx * pxmm), 0, 0.8, H);
    for (let mmy = 5; mmy < hmm; mmy += 10) x.fillRect(0, Math.round(mmy * pxmm), W, 0.8);
  }
  // printed scale: centimetre numbers along the top and left edges, and a 30/45/60 degree guide fan in a corner
  x.fillStyle = ink(0, 'rgba(196,199,200,.62)'); x.font = `500 ${Math.max(3.2 * pxmm, 11)}px Helvetica, Arial, sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle';
  for (let cm = 1; cm < wmm / 10; cm++) x.fillText(String(cm), cm * 10 * pxmm, 4.5 * pxmm);
  x.textAlign = 'left'; for (let cm = 1; cm < hmm / 10; cm++) x.fillText(String(cm), 2 * pxmm, cm * 10 * pxmm);
  x.strokeStyle = ink(0, 'rgba(190,194,196,.42)'); x.lineWidth = 1.4; x.setLineDash([5 * pxmm, 3 * pxmm]);
  const ox = 30 * pxmm, oy = H - 25 * pxmm;
  for (const a of [30, 45, 60]) { const r = a === 45 ? 170 : 120, ar = (a * Math.PI) / 180; x.beginPath(); x.moveTo(ox, oy); x.lineTo(ox + Math.cos(ar) * r * pxmm, oy - Math.sin(ar) * r * pxmm); x.stroke();
    x.save(); x.setLineDash([]); x.fillText(`${a}°`, ox + Math.cos(ar) * (r + 6) * pxmm, oy - Math.sin(ar) * (r + 6) * pxmm); x.restore(); }
  x.setLineDash([]);
  x.globalAlpha = rgb ? 0.03 : 0.07; x.strokeStyle = '#000';
  for (let i = 0; i < 260; i++) { x.lineWidth = Math.random() * 1.4 + 0.3; x.beginPath(); const sx = Math.random() * W, sy = Math.random() * H, a = Math.random() * 6.28, l = 20 + Math.random() * 140; x.moveTo(sx, sy); x.lineTo(sx + Math.cos(a) * l, sy + Math.sin(a) * l); x.stroke(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}
export function matWearTexture() { // roughness: 0.9 at the edges, polished to ~0.7 where hands and parts slide in the middle
  const c = document.createElement('canvas'); c.width = 512; c.height = 356; const x = c.getContext('2d');
  x.fillStyle = 'rgb(230,230,230)'; x.fillRect(0, 0, 512, 356);
  const g = x.createRadialGradient(256, 190, 20, 256, 190, 240); g.addColorStop(0, 'rgb(178,178,178)'); g.addColorStop(1, 'rgba(230,230,230,0)'); x.fillStyle = g; x.fillRect(0, 0, 512, 356);
  const img = x.getImageData(0, 0, 512, 356), d = img.data; for (let i = 0; i < d.length; i += 4) { const n = (Math.random() - 0.5) * 14; d[i] += n; d[i + 1] += n; d[i + 2] += n; } x.putImageData(img, 0, 0);
  return new THREE.CanvasTexture(c);
}
export function noiseTexture(size = 256, streak = false) {
  const c = document.createElement('canvas'); c.width = c.height = size; const x = c.getContext('2d'), img = x.createImageData(size, size);
  const row = Array.from({ length: size }, () => Math.random());
  for (let i = 0; i < size * size; i++) {
    const v = streak ? 150 + 60 * row[i % size] + (Math.random() - 0.5) * 30 : 170 + (Math.random() - 0.5) * 60;
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v; img.data[i * 4 + 3] = 255;
  }
  x.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(streak ? 1 : 4, streak ? 6 : 4);
  return t;
}

// ---------- kit ----------
// Default kit poses = where each part lies in the sample overhead frame (pixel centre, rotation, resting flip).
const px = (x, y) => [(x / 1536 - 0.5) * FRAME.w, (y / 1024 - 0.5) * FRAME.h];
export const PARTS = [
  { key: 'plate', id: 'chassis-plate', build: plate, kit: { at: px(350, 510), yaw: Math.PI } },
  { key: 'motor:left', id: 'tt-motor', build: motor, kit: { at: px(810, 125), rz: -Math.PI / 2, yaw: -Math.PI / 2 } },
  { key: 'motor:right', id: 'tt-motor', build: motor, kit: { at: px(810, 315), rz: -Math.PI / 2, yaw: -Math.PI / 2 } },
  { key: 'bracket:left', id: 'motor-bracket', build: bracket, kit: { at: px(745, 520), yaw: -Math.PI / 2 } },
  { key: 'bracket:right', id: 'motor-bracket', build: bracket, kit: { at: px(945, 520), yaw: -Math.PI / 2 } },
  { key: 'wheel:left', id: 'wheel-65mm', build: wheel, kit: { at: px(1295, 175), rz: -Math.PI / 2 } },
  { key: 'wheel:right', id: 'wheel-65mm', build: wheel, kit: { at: px(1295, 510), rz: -Math.PI / 2 } },
  { key: 'driver', id: 'l298n', build: driver, kit: { at: px(812, 808), yaw: 0 }, mountYaw: Math.PI },
  { key: 'pi', id: 'raspberry-pi-5', build: raspberryPi, kit: { at: [-0.205, -0.02], yaw: 0.12 } },
  { key: 'battery', id: 'battery-pack', build: battery, kit: { at: [0.215, -0.07], yaw: 0.05 }, mount: { at: [0.205, -0.135], yaw: -0.25 } },
  ...[0, 1, 2, 3].map((i) => ({ key: `screw:${i < 2 ? 'left' : 'right'}:${i % 2}`, id: 'm3-screw', build: screw, kit: { at: px(1110 + i * 46, 845), rz: Math.PI / 2, yaw: -Math.PI / 2 + 0.3 } })),
  ...[0, 1, 2, 3].map((i) => ({ key: `jumper:${i}`, id: 'jumper', build: dupont, kit: { at: [-0.19 + i * 0.006, 0.075], rz: Math.PI / 2, yaw: 0.2 } })),
  { key: 'arduino', id: 'arduino-uno', build: arduino, kit: { at: [0.178, 0.118], yaw: 0 } },
  { key: 'redjumper', id: 'jumper-mm', build: maleJumper, kit: { at: [0.128, 0.168], rz: Math.PI / 2, yaw: 0.35 } },
];

export function buildPart(def, M) {
  const side = def.key.includes(':right') ? 'right' : def.key.includes(':left') ? 'left' : null;
  const outer = new THREE.Group(), inner = def.build(M);
  if (side === 'right' && !def.key.startsWith('screw')) inner.scale.x = -1;
  outer.add(inner); outer.name = def.key;
  outer.userData = { def, side, inner, ...inner.userData };
  return outer;
}

// Mount pose in WORLD space for a part key.
export function mountPose(key, extra = {}) {
  const side = key.includes(':right') ? 1 : -1, q = new THREE.Quaternion(), p = new THREE.Vector3();
  const [kind] = key.split(':');
  if (kind === 'plate') p.fromArray(MOUNT.plate);
  else if (['bracket', 'motor', 'wheel'].includes(kind)) { p.fromArray(MOUNT[kind]); if (side > 0) p.x = -p.x; }
  else if (kind === 'driver') { p.fromArray(MOUNT.driver); q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI); }
  else if (kind === 'pi') p.fromArray(MOUNT.pi);
  else if (kind === 'screw') { // head against the inner face of the motor, shank pointing outward
    const i = +key.split(':')[2]; const sx = side;
    p.set(sx * (WALL_X - 0.002 - 0.0188), AXLE_Y + (i ? -0.0065 : 0.0065), AXLE_Z - 0.019);
    q.setFromEuler(new THREE.Euler(0, 0, sx < 0 ? -Math.PI / 2 : Math.PI / 2));
  }
  p.add(ASM);
  return { p, q };
}
export { PLATE, WALL_X, AXLE_Y, AXLE_Z, BOARD };
