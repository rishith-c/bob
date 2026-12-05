// Bob's demonstration hands: a skin-shaded pair of hands that shows HOW a build step is done on the twin bench.
// API: createHands(scene, { skin }) -> { ready, show, hide, update(dt) -> busy, dispose, play(action, opts) -> Promise }
//   action: 'place' | 'pick' | 'plug' | 'attach' | 'screw' | 'flip' | 'point'
//   opts:   { target: Vector3 (world m, where the fingertips act), from?: Vector3, object?: Object3D, side?: 'left'|'right', dur?: s }
//   With an object, the point between the fingertips is grasped at `from` (default: the object's box centre) and
//   carried to `target`: the object moves by (target - from) and ends at that place, re-parented where it started.
// Units: metres, Y up, mat at y = 0, the maker sits at +Z. Model: WebXR generic-hand (MIT, see assets/hands/LICENSE.md),
// 25 XR joints, all siblings under the armature, so this file does its own forward kinematics from joint-angle presets.
import * as THREE from '../vendor/three/three.module.js';
import { GLTFLoader } from '../vendor/three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from '../vendor/three/addons/utils/SkeletonUtils.js';

const here = (p) => new URL(p, import.meta.url).href;
const NAMES = ['wrist', 'thumb-metacarpal', 'thumb-phalanx-proximal', 'thumb-phalanx-distal', 'thumb-tip'];
for (const f of ['index', 'middle', 'ring', 'pinky']) for (const b of ['metacarpal', 'phalanx-proximal', 'phalanx-intermediate', 'phalanx-distal', 'tip']) NAMES.push(`${f}-finger-${b}`);
const PARENT = [-1, 0, 1, 2, 3, 0, 5, 6, 7, 8, 0, 10, 11, 12, 13, 0, 15, 16, 17, 18, 0, 20, 21, 22, 23];
const DISTAL = [3, 8, 13, 18, 23]; // thumb, index, middle, ring, pinky: the bone whose frame holds the pad and the nail
const NJ = 25, NP = 21, NF = 11; // joints, pose angles, contact features
// Pose angles (rad, + curls toward the palm): thumb [cmcFlex, cmcAbd, cmcRoll, mcp, ip], then per finger [mcp, spread, pip, dip].
const FB = (f) => 5 + 4 * f; // f: 0 index .. 3 pinky
// Contact features: 0-4 pads (thumb..pinky), 5-9 tip nubs, 10 palm. A grip point is a weighted sum of them.
const PAD = (i) => i, NUB = (i) => 5 + i, PALM = 10;
const LIMITS = [[-0.7, 1.0], [-0.7, 1.1], [-0.9, 0.9], [-0.3, 1.1], [-0.35, 1.4]];
for (let f = 0; f < 4; f++) LIMITS.push([-0.35, 1.65], [-0.4, 0.4], [-0.05, 1.95], [-0.05, 1.35]);
const FLOOR = 0, SKIN_CLEAR = 0.0006; // the mat top; fingertips never sink below it

const clamp01 = (x) => Math.min(1, Math.max(0, x));
const smooth = (t) => t * t * t * (t * (t * 6 - 15) + 10);
const inOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const easeIn = (t) => t * t * (2.2 * t - 1.2 * t * t); // leaves slowly, then commits
// Approach: a lightly under-damped spring (zero start velocity, ~3 % overshoot) pinned to land exactly at 1.
const springRaw = (t) => { const w = 9.5, z = 0.72, wd = w * Math.sqrt(1 - z * z); return 1 - Math.exp(-z * w * t) * (Math.cos(wd * t) + (z * w / wd) * Math.sin(wd * t)); };
const SPRING_END = springRaw(1);
const overshoot = (t) => springRaw(t) + (1 - SPRING_END) * smooth(t);

// ---------- poses ----------
function pose({ t = [0, 0, 0, 0, 0], f = [] } = {}) {
  const P = new Float32Array(NP); P.set(t, 0);
  for (let i = 0; i < 4; i++) { const v = f[i] || [0, 0, 0, 0]; P.set([v[0], v[1], v[2], v[3] ?? v[2] * 0.7], FB(i)); }
  return P;
}
const weights = (pairs) => { const W = new Float32Array(NF); for (const [i, w] of pairs) W[i] = w; return W; };
const BASE = {
  relaxed: pose({ t: [0.12, 0.28, 0.05, 0.18, 0.22], f: [[0.32, 0.06, 0.36], [0.38, 0, 0.42], [0.44, -0.06, 0.48], [0.52, -0.14, 0.52]] }),
  pinch: pose({ t: [0.35, 0.55, 0.3, 0.25, 0.25], f: [[0.62, 0.04, 0.55], [1.15, 0, 1.45], [1.3, -0.05, 1.55], [1.4, -0.12, 1.55]] }), // the other three tucked out of the way
  grip: pose({ t: [0.2, 0.65, 0.35, 0.15, 0.15], f: [[0.75, 0.05, 0.6], [0.75, 0, 0.62], [0.78, -0.06, 0.66], [0.82, -0.14, 0.7]] }),
  point: pose({ t: [0.55, 0.3, 0.45, 0.45, 0.4], f: [[0.04, 0.04, 0.06, 0.04], [1.25, 0, 1.6, 0.9], [1.3, -0.05, 1.62, 0.9], [1.35, -0.12, 1.55, 0.85]] }),
  flat: pose({ t: [-0.05, 0.42, 0.05, 0.05, 0.08], f: [[0.08, 0.07, 0.1], [0.08, 0, 0.1], [0.1, -0.06, 0.12], [0.12, -0.15, 0.12]] }),
};
const GRIPW = {
  relaxed: weights([[PAD(0), 0.5], [PAD(1), 0.5]]),
  pinch: weights([[PAD(0), 0.5], [PAD(1), 0.5]]),
  grip: weights([[PAD(0), 0.5], [PAD(2), 0.5]]),
  point: weights([[NUB(1), 1]]),
  flat: weights([[PALM, 1]]),
};

export function createHands(scene, { skin = 0xc68a6c } = {}) {
  // ---------- rig data shared by both hands (filled from the model on load) ----------
  const restP = [], restQ = [], relP = [], relQ = [], featJ = new Int8Array(NF), featOff = [];
  for (let j = 0; j < NJ; j++) { restP.push(new THREE.Vector3()); restQ.push(new THREE.Quaternion()); relP.push(new THREE.Vector3()); relQ.push(new THREE.Quaternion()); }
  for (let i = 0; i < NF; i++) featOff.push(new THREE.Vector3());
  const armToRest = new THREE.Matrix4(); // armature space -> wrist frame (-Z toward the fingers, +Y back of the hand)
  let template = null, geo = null, forearmGeo = null;
  const hands = { right: null, left: null };
  const textures = [], materials = [];
  let enabled = true, disposed = false, queue = Promise.resolve();

  // scratch (no allocation per frame)
  const _r = new THREE.Quaternion(), _a = new THREE.Quaternion(), _b = new THREE.Quaternion(), _v = new THREE.Vector3(), _w = new THREE.Vector3(), _q = new THREE.Quaternion();
  const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
  const qAxis = (q, axis, a) => q.setFromAxisAngle(axis, a);
  function jointRot(j, P, q) {
    if (j === 1) return qAxis(q, Y, P[1]).multiply(qAxis(_a, X, -P[0])).multiply(qAxis(_b, Z, P[2]));
    if (j === 2) return qAxis(q, X, -P[3]);
    if (j === 3) return qAxis(q, X, -P[4]);
    if (j < 5) return q.identity();
    const f = Math.floor((j - 5) / 5), k = (j - 5) % 5, b = FB(f);
    if (k === 0) return f >= 2 ? qAxis(q, X, -(f === 2 ? 0.07 : 0.15) * Math.max(0, P[b])) : q.identity(); // ring and pinky cup the palm
    if (k === 1) return qAxis(q, Y, P[b + 1]).multiply(qAxis(_a, X, -P[b]));
    if (k === 2) return qAxis(q, X, -P[b + 2]);
    if (k === 3) return qAxis(q, X, -P[b + 3]);
    return q.identity();
  }
  function fk(P, oP, oQ) { // armature space
    oP[0].copy(restP[0]); oQ[0].copy(restQ[0]);
    for (let j = 1; j < NJ; j++) {
      const p = PARENT[j];
      oQ[j].copy(oQ[p]).multiply(relQ[j]).multiply(jointRot(j, P, _r));
      oP[j].copy(relP[j]).applyQuaternion(oQ[p]).add(oP[p]);
    }
  }
  const feature = (i, oP, oQ, out) => out.copy(featOff[i]).applyQuaternion(oQ[featJ[i]]).add(oP[featJ[i]]);
  const padNormal = (i, oQ, out) => out.set(0, -1, 0).applyQuaternion(oQ[featJ[i]]);

  // ---------- skin ----------
  function poreTexture() { // fine tileable height noise -> normal map
    const N = 256, h = new Float32Array(N * N);
    const rnd = (() => { let s = 7; return () => ((s = (s * 16807) % 2147483647) / 2147483647); })();
    for (let o = 0; o < 3; o++) { // three octaves of value noise, wrapped
      const g = 8 << (o * 1.5 | 0), G = new Float32Array(g * g).map(() => rnd());
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        const fx = (x / N) * g, fy = (y / N) * g, x0 = fx | 0, y0 = fy | 0, tx = smooth(fx - x0), ty = smooth(fy - y0);
        const at = (i, k) => G[((k % g) * g) + (i % g)];
        h[y * N + x] += (at(x0, y0) * (1 - tx) * (1 - ty) + at(x0 + 1, y0) * tx * (1 - ty) + at(x0, y0 + 1) * (1 - tx) * ty + at(x0 + 1, y0 + 1) * tx * ty) / (1 + o);
      }
    }
    for (let i = 0; i < 1400; i++) { const x = rnd() * N | 0, y = rnd() * N | 0; h[y * N + x] -= 0.9; } // pores
    const c = document.createElement('canvas'); c.width = c.height = N; const ctx = c.getContext('2d'), img = ctx.createImageData(N, N);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const H = (i, k) => h[((k + N) % N) * N + ((i + N) % N)];
      const dx = (H(x + 1, y) - H(x - 1, y)) * 1.6, dy = (H(x, y + 1) - H(x, y - 1)) * 1.6, l = Math.hypot(dx, dy, 1), o = (y * N + x) * 4;
      img.data[o] = (-dx / l * 0.5 + 0.5) * 255; img.data[o + 1] = (-dy / l * 0.5 + 0.5) * 255; img.data[o + 2] = (1 / l * 0.5 + 0.5) * 255; img.data[o + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(9, 9); t.colorSpace = THREE.NoColorSpace; t.anisotropy = 4; textures.push(t);
    return t;
  }
  function skinMaterial(normalMap) {
    const m = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(skin), roughness: 0.52, ior: 1.4, specularIntensity: 0.6, sheen: 0.35, sheenRoughness: 0.55,
      sheenColor: new THREE.Color(0xffc9b0), clearcoat: 1, clearcoatRoughness: 0.42, normalMap, normalScale: new THREE.Vector2(0.06, 0.06),
      vertexColors: true, transparent: true, opacity: 1,
    });
    m.userData.fade = { value: 1 };
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uFade = m.userData.fade;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 handInfo;\nvarying vec4 vHandInfo;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvHandInfo = handInfo;');
      // Skin: per-channel wrap lighting (red scatters furthest under the surface), a soft terminator instead of plastic.
      const lights = THREE.ShaderChunk.lights_physical_pars_fragment.replace('reflectedLight.directDiffuse += irradiance * diffuseBRDF * ( 1.0 - F );',
        'vec3 wrapW = vec3( 0.5, 0.22, 0.14 ); vec3 skinNL = clamp( ( vec3( dot( geometryNormal, directLight.direction ) ) + wrapW ) / ( 1.0 + wrapW ), 0.0, 1.0 );\n\treflectedLight.directDiffuse += skinNL * directLight.color * diffuseBRDF * ( 1.0 - F );');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec4 vHandInfo;\nuniform float uFade;\nfloat nailMask() {\n  if ( vHandInfo.y < -0.5 ) return 0.0;\n  float across = smoothstep( 0.6, 0.48, abs( vHandInfo.x ) - 0.25 * smoothstep( 0.6, 0.42, vHandInfo.y ) );\n  float along = smoothstep( 0.4, 0.5, vHandInfo.y ) * smoothstep( 1.12, 1.03, vHandInfo.y );\n  return across * along * smoothstep( 0.35, 0.6, vHandInfo.z );\n}')
        .replace('#include <lights_physical_pars_fragment>', lights)
        .replace('#include <color_fragment>', '#include <color_fragment>\nfloat nail = nailMask();\nfloat freeEdge = smoothstep( 0.95, 1.03, vHandInfo.y );\nvec3 nailCol = diffuseColor.rgb * mix( vec3( 1.08, 0.9, 0.9 ), vec3( 1.22, 1.12, 1.08 ), freeEdge );\nnailCol = mix( nailCol, diffuseColor.rgb * vec3( 1.15, 1.05, 1.02 ), smoothstep( 0.56, 0.46, vHandInfo.y ) * 0.5 );\ndiffuseColor.rgb = mix( diffuseColor.rgb, nailCol, nail * 0.85 );\ndiffuseColor.a *= vHandInfo.w;\n// fading in or out: dithered, so the hand never turns into an x-ray of its own fingers\nif ( uFade < 0.999 && uFade <= fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) ) ) discard;')
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix( roughnessFactor, 0.2, nail );')
        .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.clearcoat *= mix( 0.07, 0.9, nail );');
    };
    m.customProgramCacheKey = () => 'bob-hand-skin';
    materials.push(m);
    return m;
  }

  // ---------- load + calibrate from the mesh ----------
  const ready = new GLTFLoader().loadAsync(here('./assets/hands/right.glb')).then((gltf) => {
    if (disposed) return false;
    template = gltf.scene; template.updateMatrixWorld(true);
    let mesh = null; template.traverse((o) => { if (o.isSkinnedMesh) mesh = o; });
    const bones = NAMES.map((n) => template.getObjectByName(n));
    if (!mesh || bones.some((b) => !b)) throw new Error('hands: model is missing joints');
    for (let j = 0; j < NJ; j++) { restP[j].copy(bones[j].position); restQ[j].copy(bones[j].quaternion); }
    for (let j = 1; j < NJ; j++) { const p = PARENT[j], inv = restQ[p].clone().invert(); relP[j].copy(restP[j]).sub(restP[p]).applyQuaternion(inv); relQ[j].copy(inv).multiply(restQ[j]); }
    const armature = bones[0].parent; // bones are siblings: their parent is the armature
    armToRest.copy(bones[0].matrixWorld).invert().multiply(armature.matrixWorld);
    geo = mesh.geometry; calibrate(mesh, bones);
    const pores = poreTexture();
    mesh.material = skinMaterial(pores);
    hands.right = makeHand(template, +1);
    hands.left = makeHand(cloneSkinned(template), -1);
    hands.left.mesh.material = hands.left.forearm.material = skinMaterial(pores); // its own fade
    return true;
  });

  function calibrate(mesh, bones) {
    const pos = geo.attributes.position, si = geo.attributes.skinIndex, sw = geo.attributes.skinWeight, n = pos.count;
    const boneToJ = mesh.skeleton.bones.map((b) => bones.indexOf(b));
    const meshToArm = new THREE.Matrix4().copy(bones[0].parent.matrixWorld).invert().multiply(mesh.matrixWorld);
    const info = new Float32Array(n * 4), col = new Float32Array(n * 3), v = new THREE.Vector3(), L = new THREE.Vector3();
    const inv = restQ.map((q) => q.clone().invert());
    const dom = new Int8Array(n);
    const fingerOf = (j) => (j >= 1 && j <= 4 ? 0 : j >= 5 ? 1 + Math.floor((j - 5) / 5) : -1);
    const segOf = (j) => (j >= 1 && j <= 4 ? j - 1 : j >= 5 ? (j - 5) % 5 : -1); // thumb: 0 meta,1 prox,2 distal,3 tip
    const samples = [[], [], [], [], []], palm = [];
    for (let i = 0; i < n; i++) {
      let best = 0, bw = -1; for (let c = 0; c < 4; c++) { const w = sw.getComponent(i, c); if (w > bw) { bw = w; best = si.getComponent(i, c); } }
      const J = boneToJ[best]; dom[i] = J;
      v.fromBufferAttribute(pos, i).applyMatrix4(meshToArm);
      const fi = fingerOf(J), sg = segOf(J), isThumb = fi === 0;
      info[i * 4] = 0; info[i * 4 + 1] = -1; info[i * 4 + 2] = -1;
      if (fi >= 0 && (isThumb ? sg >= 1 : sg >= 2)) { // distal frame of this finger: s 0 at the last knuckle, 1 at the tip joint
        const D = DISTAL[fi], len = relP[D + 1].length();
        L.copy(v).sub(restP[D]).applyQuaternion(inv[D]);
        const s = -L.z / len; samples[fi].push([L.x, L.y, L.z, s]);
        info[i * 4] = L.x; info[i * 4 + 1] = s; info[i * 4 + 2] = L.y; // normalised below
      }
      if (J === 10 || J === 5 || J === 15) { L.copy(v).sub(restP[10]).applyQuaternion(inv[10]); palm.push([L.x, L.y, L.z, -L.z / relP[11].length()]); }
      info[i * 4 + 3] = 1; // the wrist stub is sleeved by the forearm
      // tone: palms paler and warmer, knuckles and fingertips flushed
      L.copy(v).sub(restP[J]).applyQuaternion(inv[J]);
      const palmar = clamp01(-L.y / 0.008), knuckle = (fi > 0 && sg >= 1 && sg <= 2) ? clamp01(L.y / 0.008) * clamp01(1 - Math.abs(L.z) / 0.012) : 0;
      col[i * 3] = 1 + 0.05 * palmar; col[i * 3 + 1] = 1 + 0.02 * palmar - 0.1 * knuckle; col[i * 3 + 2] = 1 - 0.03 * palmar - 0.1 * knuckle;
    }
    // per finger: nail frame half-width/height, pad (most palmar point mid-pulp), tip nub (most distal point)
    for (let fi = 0; fi < 5; fi++) {
      const S = samples[fi], mid = S.filter((p) => p[3] > 0.25 && p[3] < 0.85);
      const halfW = Math.max(...mid.map((p) => Math.abs(p[0]))), height = Math.max(...mid.map((p) => p[1]));
      const pulp = S.filter((p) => p[3] > 0.3 && p[3] < 0.8).sort((a, b) => a[1] - b[1]).slice(0, 3);
      const pad = pulp.reduce((a, p) => [a[0] + p[0] / pulp.length, a[1] + p[1] / pulp.length, a[2] + p[2] / pulp.length], [0, 0, 0]);
      const nub = S.reduce((a, p) => (p[3] > a[3] ? p : a), S[0]);
      featJ[PAD(fi)] = DISTAL[fi]; featOff[PAD(fi)].set(0, pad[1], pad[2]);
      featJ[NUB(fi)] = DISTAL[fi]; featOff[NUB(fi)].set(0, nub[1] * 0.5, nub[2]);
      for (let i = 0; i < n; i++) {
        const J = dom[i], f2 = fingerOf(J), sg = segOf(J);
        if (f2 === fi && (fi === 0 ? sg >= 1 : sg >= 2)) { info[i * 4] /= halfW; info[i * 4 + 2] /= height; }
      }
    }
    const palmPts = palm.filter((p) => p[3] > 0.35 && p[3] < 0.8).sort((a, b) => a[1] - b[1]).slice(0, 4);
    featJ[PALM] = 10; featOff[PALM].set(0, palmPts.reduce((a, p) => a + p[1], 0) / palmPts.length, palmPts.reduce((a, p) => a + p[2], 0) / palmPts.length);
    geo.setAttribute('handInfo', new THREE.BufferAttribute(info, 4));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    forearmGeo = buildForearm(meshToArm);
  }

  // A forearm, so the hand never ends in a cut: an elliptical sleeve of skin that starts inside the wrist, takes the
  // wrist's own cross-section where it leaves the hand, widens to a forearm and dissolves ~25 cm back (wrist frame, +Z).
  function buildForearm(meshToArm) {
    const pos = geo.attributes.position, idx = geo.index, toW = new THREE.Matrix4().multiplyMatrices(armToRest, meshToArm);
    const W = []; for (let i = 0; i < pos.count; i++) W.push(new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(toW));
    const N = 40, TAU = Math.PI * 2, e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
    const capTri = new Uint8Array(idx.count / 3);
    for (let t = 0; t < idx.count; t += 3) { const a = W[idx.getX(t)]; e1.subVectors(W[idx.getX(t + 1)], a); e2.subVectors(W[idx.getX(t + 2)], a); const n = e1.cross(e2).normalize(); capTri[t / 3] = Math.abs(n.z) > 0.6 && a.z > 0.008 ? 1 : 0; }
    function section(z0, at = null) { // the hand's cross-section at z0: centre, radius per angle bin, bins hit
      const pts = [];
      for (let t = 0; t < idx.count; t += 3) {
        const tri = [W[idx.getX(t)], W[idx.getX(t + 1)], W[idx.getX(t + 2)]];
        if (capTri[t / 3]) continue; // only the skin wall, never the flat cap over the cut
        for (let e = 0; e < 3; e++) {
          const a = tri[e], b = tri[(e + 1) % 3]; if ((a.z - z0) * (b.z - z0) > 0 || a.z === b.z) continue;
          const k = (z0 - a.z) / (b.z - a.z); pts.push([a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k]);
        }
      }
      if (!pts.length) return { cx: 0, cy: 0, r: new Float32Array(N), gap: TAU, hit: 0 };
      const cx = at ? at.cx : pts.reduce((s, p) => s + p[0], 0) / pts.length, cy = at ? at.cy : pts.reduce((s, p) => s + p[1], 0) / pts.length;
      const r = new Float32Array(N);
      for (const [x, y] of pts) { const bin = Math.round(((Math.atan2(y - cy, x - cx) + TAU) % TAU) / TAU * N) % N; r[bin] = Math.max(r[bin], Math.hypot(x - cx, y - cy)); }
      const ang = pts.map(([x, y]) => (Math.atan2(y - cy, x - cx) + TAU) % TAU).sort((p, q) => p - q);
      let gap = TAU - ang[ang.length - 1] + ang[0]; for (let i = 1; i < ang.length; i++) gap = Math.max(gap, ang[i] - ang[i - 1]); // widest angle with no surface
      for (let pass = 0; pass < N; pass++) for (let i = 0; i < N; i++) if (!r[i]) r[i] = Math.max(r[(i + N - 1) % N], r[(i + 1) % N]) * 0.999;
      return { cx, cy, r: r.map((_, i) => (r[(i + N - 1) % N] + 2 * r[i] + r[(i + 1) % N]) / 4), gap, hit: pts.length };
    }
    // The model's wrist is cut on a slant: find the last whole cross-section, then wrap everything beyond it.
    const maxZ = Math.max(...W.map((p) => p.z));
    let zc = 0.004; for (let z = 0.004; z < maxZ; z += 0.0005) { if (section(z).gap < 0.9) zc = z; else break; }
    const S0 = section(0.004), C = section(zc), env = C.r.slice();
    for (let z = zc; z <= maxZ; z += 0.001) { const S = section(z, C); if (S.hit) for (let i = 0; i < N; i++) if (S.r[i] > 0) env[i] = Math.max(env[i], S.r[i]); }
    for (let i = 0; i < N; i++) env[i] *= 1.04;
    const S1 = { cx: C.cx, cy: C.cy, r: env }, z1 = maxZ + 0.002;
    const half = (S) => { let ax = 0, ay = 0; for (let i = 0; i < N; i++) { const a = i / N * TAU; ax = Math.max(ax, Math.abs(Math.cos(a) * S.r[i])); ay = Math.max(ay, Math.abs(Math.sin(a) * S.r[i])); } return [ax, ay]; };
    const [wa, wb] = half(S1);
    const ZS = [0.004, (0.004 + zc) / 2, zc, (zc + z1) / 2, z1, z1 + 0.006, z1 + 0.016, z1 + 0.035, z1 + 0.06, z1 + 0.1, z1 + 0.15, z1 + 0.2, z1 + 0.24];
    const ring = (z, i) => { // position on ring at z, angle bin i
      const a = i / N * TAU, c = Math.cos(a), sn = Math.sin(a);
      if (z <= zc) { const k = (z - 0.004) / Math.max(1e-4, zc - 0.004), rr = (S0.r[i] * (1 - k) + C.r[i] * k) * (0.93 + 0.07 * k); // inside the hand
        return [S0.cx + (C.cx - S0.cx) * k + c * rr, S0.cy + (C.cy - S0.cy) * k + sn * rr]; }
      if (z <= z1) { const k = (z - zc) / (z1 - zc), rr = C.r[i] * (1 - k) + env[i] * k; return [C.cx + c * rr, C.cy + sn * rr]; } // over the slanted cut
      const m = smooth(clamp01((z - z1) / 0.09)), g = 1 + 0.12 * smooth(clamp01((z - z1) / 0.16)); // wrist -> forearm
      const rr = env[i] * (1 - m) + m * (wa * wb) / Math.hypot(wb * c, wa * sn) * g;
      return [S1.cx + c * rr, S1.cy + sn * rr - 0.003 * m];
    };
    const nR = ZS.length, V = new Float32Array(nR * (N + 1) * 3), UV = new Float32Array(nR * (N + 1) * 2), INF = new Float32Array(nR * (N + 1) * 4), COL = new Float32Array(nR * (N + 1) * 3).fill(1);
    for (let j = 0; j < nR; j++) for (let i = 0; i <= N; i++) {
      const o = j * (N + 1) + i, [x, y] = ring(ZS[j], i % N);
      V.set([x, y, ZS[j]], o * 3); UV.set([i / N * 2, ZS[j] * 12], o * 2);
      INF.set([0, -1, -1, 1 - smooth(clamp01((ZS[j] - z1 - 0.17) / 0.07))], o * 4);
    }
    const I = []; for (let j = 0; j < nR - 1; j++) for (let i = 0; i < N; i++) { const a = j * (N + 1) + i, b = a + N + 1; I.push(a, a + 1, b, a + 1, b + 1, b); }
    const g = new THREE.BufferGeometry(); g.setIndex(I);
    g.setAttribute('position', new THREE.BufferAttribute(V, 3)); g.setAttribute('uv', new THREE.BufferAttribute(UV, 2));
    g.setAttribute('handInfo', new THREE.BufferAttribute(INF, 4)); g.setAttribute('color', new THREE.BufferAttribute(COL, 3));
    g.computeVertexNormals();
    const nrm = g.attributes.normal; // weld the seam's normals
    for (let j = 0; j < nR; j++) { const a = j * (N + 1), b = a + N; const x = (nrm.getX(a) + nrm.getX(b)) / 2, y = (nrm.getY(a) + nrm.getY(b)) / 2, z = (nrm.getZ(a) + nrm.getZ(b)) / 2; nrm.setXYZ(a, x, y, z); nrm.setXYZ(b, x, y, z); }
    // winding: (a, a+1, b) with angle rising and z rising faces outward
    // wrist bend: each vertex turns about the wrist's X axis by bend * weight, the weight rising over the first 4 cm
    const wt = new Float32Array(V.length / 3); for (let k = 0; k < wt.length; k++) wt[k] = smooth(clamp01((V[k * 3 + 2] - z1) / 0.05)); // rigid over the stub, so it is never uncovered
    g.userData = { rest: V.slice(), restN: g.attributes.normal.array.slice(), wt, pivot: [S1.cy, z1] };
    return g;
  }

  // ---------- one hand ----------
  function makeHand(model, side) {
    const root = new THREE.Group(); root.name = side > 0 ? 'bob-hand-right' : 'bob-hand-left'; root.visible = false;
    const mirror = new THREE.Group(); mirror.scale.set(side, 1, 1); root.add(mirror);
    const rig = new THREE.Group(); armToRest.decompose(rig.position, rig.quaternion, rig.scale); mirror.add(rig); rig.add(model);
    const anchor = new THREE.Object3D(); anchor.name = 'grip'; root.add(anchor); // the grip point; carried parts hang here
    let mesh = null; model.traverse((o) => { if (o.isSkinnedMesh) mesh = o; });
    mesh.castShadow = true; mesh.receiveShadow = true; mesh.frustumCulled = false;
    // the shadow fades with the hand: a dithered depth material whose opacity follows the skin's
    mesh.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, alphaHash: true }); materials.push(mesh.customDepthMaterial);
    const fg = side > 0 ? forearmGeo : forearmGeo.clone(); fg.userData = forearmGeo.userData; // own vertices: each wrist bends on its own
    const forearm = new THREE.Mesh(fg, mesh.material); forearm.frustumCulled = false; forearm.castShadow = forearm.receiveShadow = true; forearm.customDepthMaterial = mesh.customDepthMaterial;
    mirror.add(forearm); // in the wrist frame, which is the mirror group's own frame
    const bones = NAMES.map((nm) => model.getObjectByName(nm));
    const armToRoot = new THREE.Matrix4().makeScale(side, 1, 1).multiply(armToRest);
    const rootToArm = armToRoot.clone().invert();
    scene.add(root);
    const h = {
      side, root, anchor, mesh, forearm, bones, armToRoot, rootToArm,
      oP: restP.map(() => new THREE.Vector3()), oQ: restQ.map(() => new THREE.Quaternion()),
      P: new Float32Array(NP), PN: new Float32Array(NP), PA: new Float32Array(NP), PB: new Float32Array(NP), pt: 0,
      W: new Float32Array(NF), WA: new Float32Array(NF), WB: new Float32Array(NF),
      grip: new THREE.Vector3(), q: new THREE.Quaternion(), opacity: 0, life: 1, seg: null, held: null, heldParent: null,
      gripLocal: new THREE.Vector3(), lift: 0, bend: NaN,
    };
    return h;
  }

  // Pose the skeleton and place the hand so its grip point sits at h.grip with orientation h.q.
  function apply(h, now) {
    const { P, PA, PB, W, WA, WB } = h, k = h.pt;
    for (let i = 0; i < NP; i++) P[i] = PA[i] + (PB[i] - PA[i]) * k;
    for (let i = 0; i < NF; i++) W[i] = WA[i] + (WB[i] - WA[i]) * k;
    const t = now / 1000, life = h.life; // a living hand is never perfectly still
    const N = h.PN; N.set(P); // noise goes on a copy, so snapshots never bake it in
    for (let f = 0; f < 4; f++) { const b = FB(f), n = 0.018 * life * Math.sin(t * (1.3 + 0.37 * f) + f * 1.7); N[b] += n; N[b + 2] += n * 0.8; }
    N[3] += 0.015 * life * Math.sin(t * 1.1 + 0.4);
    fk(N, h.oP, h.oQ);
    for (let j = 0; j < NJ; j++) { h.bones[j].position.copy(h.oP[j]); h.bones[j].quaternion.copy(h.oQ[j]); }
    const g = h.gripLocal.set(0, 0, 0);
    for (let i = 0; i < NF; i++) if (W[i] > 1e-4) g.addScaledVector(feature(i, h.oP, h.oQ, _v), W[i]);
    g.applyMatrix4(h.armToRoot);
    h.root.quaternion.copy(h.q);
    if (life > 0) h.root.quaternion.multiply(_q.setFromAxisAngle(_w.set(Math.sin(t * 0.7), Math.cos(t * 0.9), Math.sin(t * 1.3 + 1)).normalize(), 0.006 * life * Math.sin(t * 1.7)));
    h.root.position.copy(g).applyQuaternion(h.root.quaternion).negate().add(h.grip);
    h.root.position.y += 0.0007 * life * Math.sin(t * 1.9 + 0.3);
    // never through the mat: lift the whole hand if any pad, tip or the palm would dip below it
    let low = Infinity;
    for (let i = 0; i < NF; i++) { feature(i, h.oP, h.oQ, _v).applyMatrix4(h.armToRoot).applyQuaternion(h.root.quaternion); if (_v.y < low) low = _v.y; }
    const under = FLOOR + SKIN_CLEAR - (h.root.position.y + low);
    if (under > 0) h.root.position.y += under;
    h.anchor.position.copy(g);
    // the wrist extends as the hand pitches down, so the forearm comes in lower than the hand points
    const pitch = Math.asin(Math.max(-1, Math.min(1, -_v.set(0, 0, -1).applyQuaternion(h.q).y)));
    const bend = 0.55 * Math.max(0, pitch); if (!(Math.abs(bend - h.bend) < 0.002)) { bendForearm(h.forearm.geometry, bend); h.bend = bend; }
    h.mesh.material.userData.fade.value = h.opacity; h.mesh.customDepthMaterial.opacity = h.opacity;
    h.root.updateMatrixWorld(true);
  }

  function bendForearm(g, bend) {
    const { rest, restN, wt, pivot } = g.userData, P = g.attributes.position.array, Nn = g.attributes.normal.array, [py, pz] = pivot;
    for (let k = 0, o = 0; k < wt.length; k++, o += 3) {
      const a = bend * wt[k], c = Math.cos(a), sn = Math.sin(a), y = rest[o + 1] - py, z = rest[o + 2] - pz; // Rx(a): y' = c y - s z, z' = s y + c z
      P[o] = rest[o]; P[o + 1] = py + c * y - sn * z; P[o + 2] = pz + sn * y + c * z;
      Nn[o] = restN[o]; Nn[o + 1] = c * restN[o + 1] - sn * restN[o + 2]; Nn[o + 2] = sn * restN[o + 1] + c * restN[o + 2];
    }
    g.attributes.position.needsUpdate = true; g.attributes.normal.needsUpdate = true;
  }

  // ---------- timeline: segments advance in update(), and a timer lands each one if frames stop ----------
  function seg(h, dur, fn) {
    return new Promise((res) => {
      if (disposed) { res(); return; }
      const s = { t0: performance.now(), d: Math.max(1, dur * 1000), fn, res, done: false };
      const finish = () => { if (s.done) return; s.done = true; clearTimeout(s.guard); try { fn(1); apply(h, performance.now()); } catch (e) { console.warn('hands:', e); } if (h.seg === s) h.seg = null; res(); };
      s.finish = finish; s.guard = setTimeout(finish, s.d + 400); h.seg = s;
      fn(0); apply(h, s.t0);
    });
  }
  function update() {
    if (!template) return false;
    const now = performance.now(); let busy = false;
    for (const h of [hands.right, hands.left]) {
      if (h.seg) { const s = h.seg, u = clamp01((now - s.t0) / s.d); if (u >= 1) s.finish(); else { s.fn(u); } }
      if (h.root.visible) { apply(h, now); busy = true; }
    }
    return busy;
  }

  // ---------- IK (runs once per play, never per frame) ----------
  const ikP = restP.map(() => new THREE.Vector3()), ikQ = restQ.map(() => new THREE.Quaternion());
  const ta = new THREE.Vector3(), tb = new THREE.Vector3(), na = new THREE.Vector3(), nb = new THREE.Vector3(), dArm = new THREE.Vector3();
  function solve(P, params, energy, follow) {
    const base = P.slice(); let e = (follow(P), fk(P, ikP, ikQ), energy(base)), step = 0.12;
    for (let it = 0; it < 160 && step > 0.002; it++) {
      let improved = false;
      for (const i of params) for (const sgn of [1, -1]) {
        const old = P[i], nv = Math.min(LIMITS[i][1], Math.max(LIMITS[i][0], old + sgn * step)); if (nv === old) continue;
        P[i] = nv; follow(P); fk(P, ikP, ikQ); const e2 = energy(base);
        if (e2 < e) { e = e2; improved = true; } else { P[i] = old; follow(P); }
      }
      if (!improved) step *= 0.5;
    }
    fk(P, ikP, ikQ); return P;
  }
  const couple = (P, f) => { P[FB(f) + 3] = 0.72 * P[FB(f) + 2]; };
  function pinchPose(gap) { // thumb pulp meets index pulp, `gap` metres apart, facing each other
    const P = BASE.pinch.slice();
    return solve(P, [0, 1, 2, 3, 4, FB(0), FB(0) + 2], (base) => {
      const d = feature(PAD(0), ikP, ikQ, ta).distanceTo(feature(PAD(1), ikP, ikQ, tb)) - gap;
      const face = 1 + padNormal(PAD(0), ikQ, na).dot(padNormal(PAD(1), ikQ, nb));
      let reg = 0; for (let i = 0; i < 5; i++) reg += (P[i] - base[i]) ** 2;
      return (d * 1000) ** 2 + 6 * face + 1.5 * reg;
    }, (Q) => couple(Q, 0));
  }
  // End grip: thumb pulp on the near end face, index/middle/ring pulps on the far one, `gap` metres apart along dirRoot
  // (world-horizontal, in the hand's frame); the pinky tucks up out of the way.
  const uArm = new THREE.Vector3(), t0 = new THREE.Vector3(), m0 = new THREE.Vector3();
  function spanPose(h, gap, dirRoot, upRoot) {
    const P = BASE.grip.slice(); dArm.copy(dirRoot).transformDirection(h.rootToArm); uArm.copy(upRoot).transformDirection(h.rootToArm);
    const reg = (base, idx) => { let r = 0; for (const i of idx) r += (P[i] - base[i]) ** 2; return r; };
    solve(P, [0, 1, 2, 3, 4, FB(1), FB(1) + 2], (base) => {
      feature(PAD(2), ikP, ikQ, ta).sub(feature(PAD(0), ikP, ikQ, tb)).addScaledVector(dArm, -gap);
      const face = (1 - padNormal(PAD(0), ikQ, na).dot(dArm)) + (1 + padNormal(PAD(2), ikQ, nb).dot(dArm));
      return ta.lengthSq() * 1e6 + 8 * face + 1.5 * reg(base, [0, 1, 2, 3, 4]);
    }, (Q) => couple(Q, 1));
    feature(PAD(0), ikP, ikQ, t0); feature(PAD(2), ikP, ikQ, m0);
    for (const f of [0, 2]) { // index and ring meet the same end face, level with the middle finger
      solve(P, [FB(f), FB(f) + 2], (base) => {
        feature(PAD(f + 1), ikP, ikQ, ta);
        const along = tb.copy(ta).sub(t0).dot(dArm) - gap, height = tb.copy(ta).sub(m0).dot(uArm);
        return (along * along + 0.5 * height * height) * 1e6 + 4 * (1 + padNormal(PAD(f + 1), ikQ, na).dot(dArm)) + reg(base, [FB(f), FB(f) + 2]);
      }, (Q) => couple(Q, f));
    }
    P[FB(3)] = 1.15; P[FB(3) + 2] = 1.45; couple(P, 3);
    fk(P, ikP, ikQ); return P;
  }

  // ---------- motion primitives ----------
  const orient = (q, yaw, pitch, roll) => q.setFromAxisAngle(Y, yaw).multiply(_a.setFromAxisAngle(X, -pitch)).multiply(_b.setFromAxisAngle(Z, roll));
  function snapshot(h) { h.PA.set(h.P); h.WA.set(h.W); h.pt = 0; }
  // Move the grip point to `to` with orientation `q`, blending into pose/weights; `lift` arcs it upward on the way.
  function move(h, dur, { to = null, q = null, P = null, W = null, lift = 0, e = inOut, poseE = smooth, opacity = null, life = null } = {}) {
    const p0 = h.grip.clone(), q0 = h.q.clone(), o0 = h.opacity, l0 = h.life;
    snapshot(h); h.PB.set(P || h.P); h.WB.set(W || h.W);
    return seg(h, dur, (u) => {
      const k = e(u);
      if (to) { h.grip.lerpVectors(p0, to, k); h.grip.y += lift * Math.sin(Math.PI * clamp01(u)); }
      if (q) h.q.slerpQuaternions(q0, q, inOut(u));
      h.pt = poseE(u);
      if (opacity !== null) h.opacity = o0 + (opacity - o0) * clamp01(u * 1.6);
      if (life !== null) h.life = l0 + (life - l0) * u;
    });
  }
  const hold = (h, dur) => seg(h, dur, () => {});
  function grab(h, object) {
    if (!object) return;
    h.root.updateMatrixWorld(true); h.held = object; h.heldParent = object.parent || scene;
    h.anchor.attach(object);
  }
  function release(h) {
    const o = h.held; if (!o) return;
    h.root.updateMatrixWorld(true); h.heldParent.attach(o); o.updateMatrixWorld(true); h.held = null;
  }
  function localBox(o) { // the object's extents in its own frame, and its world box centre
    o.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(o.matrixWorld).invert(), box = new THREE.Box3(), b = new THREE.Box3(), m = new THREE.Matrix4();
    o.traverse((c) => { if (c.isMesh && c.geometry) { if (!c.geometry.boundingBox) c.geometry.computeBoundingBox(); b.copy(c.geometry.boundingBox).applyMatrix4(m.multiplyMatrices(inv, c.matrixWorld)); box.union(b); } });
    const size = box.getSize(new THREE.Vector3()).multiply(new THREE.Vector3().setFromMatrixScale(o.matrixWorld));
    const centre = box.getCenter(new THREE.Vector3()).applyMatrix4(o.matrixWorld);
    return { size, centre };
  }
  function partAt(o, p) { // world box of the smallest mesh of `o` under the fingertips at p (a jumper's housing, not its wire)
    let best = null, vol = Infinity; const b = new THREE.Box3(), s = new THREE.Vector3();
    o.traverse((c) => { if (!c.isMesh) return; b.setFromObject(c); if (!b.clone().expandByScalar(0.001).containsPoint(p)) return; b.getSize(s); const v = s.x * s.y * s.z; if (v < vol) { vol = v; best = b.clone(); } });
    return best;
  }

  // ---------- actions ----------
  async function perform(action, o) {
    const h = o.side === 'left' ? hands.left : hands.right, s = h.side;
    const target = o.target.clone(), obj = o.object || null;
    const T = (x) => x * (o.dur ? o.dur / 4.6 : 1);
    const info = obj ? localBox(obj) : null;
    const from = o.from ? o.from.clone() : info ? info.centre.clone() : null;
    const carry = !!(obj && from);
    const big = info && Math.max(info.size.x, info.size.z) > 0.03;
    // grip choice
    let kind = { place: big || !obj ? 'span' : 'pinch', pick: big ? 'span' : 'pinch', plug: 'pinch', attach: big ? 'span' : 'pinch', screw: 'pinch', flip: 'span', point: 'point' }[action];
    if (action === 'place' && !obj) kind = 'flat';
    let yaw = 0.24 * s, pitch = 0.62, roll = -0.3 * s, gap = 0.003, axisW = null;
    if (kind === 'span') {
      // grip across the shorter horizontal side (place/pick/attach) or end to end along the long axis (flip)
      const ax = new THREE.Vector3(1, 0, 0).applyQuaternion(obj ? obj.getWorldQuaternion(new THREE.Quaternion()) : _q.identity()).setY(0).normalize();
      const az = new THREE.Vector3(-ax.z, 0, ax.x);
      const sx = info ? info.size.x : 0.06, sz = info ? info.size.z : 0.06;
      const useX = action === 'flip' || Math.max(sx, sz) <= 0.095 ? sx >= sz : sx < sz; // end to end (boards carry parts along their long edges); across if too long to span
      axisW = useX ? ax : az; gap = (useX ? sx : sz) + 0.001;
      if (axisW.z > 0.2 || (Math.abs(axisW.z) <= 0.2 && axisW.x * s > 0)) axisW.negate(); // fingers point away from the maker, a right hand points left
      yaw = Math.atan2(-axisW.x, -axisW.z); pitch = 0.32; roll = 0;
    } else if (kind === 'pinch') {
      const part = carry ? partAt(obj, from) : null, ps = part ? part.getSize(new THREE.Vector3()) : null;
      gap = ps ? Math.min(0.02, Math.max(0.002, Math.min(ps.x, ps.z))) : action === 'screw' ? 0.0045 : 0.003;
      if (part) { // pinch a tall part near its top, so the fingertips clear whatever it is going onto
        const dy = Math.max(0, part.max.y - Math.min(0.004, ps.y * 0.35) - from.y); from.y += dy; target.y += dy;
      }
      if (action === 'screw') { pitch = 1.05; roll = -0.15 * s; }
    } else if (kind === 'point') { pitch = 0.42; roll = -0.12 * s; yaw = 0.2 * s; }
    else if (kind === 'flat') { pitch = 0.06; roll = 0; yaw = 0.12 * s; }
    const qAct = orient(new THREE.Quaternion(), yaw, pitch, roll);
    const dirRoot = new THREE.Vector3(0, Math.sin(pitch), -Math.cos(pitch)); // world-horizontal forward, seen from the hand
    const upRoot = new THREE.Vector3(0, Math.cos(pitch), Math.sin(pitch)); // world up, seen from the hand
    const gripP = kind === 'pinch' ? pinchPose(gap) : kind === 'span' ? spanPose(h, gap, dirRoot, upRoot) : BASE[kind].slice();
    const gripW = GRIPW[kind === 'span' ? 'grip' : kind];
    const open = gripP.slice(); // pre-shape: the same grip, opened a little
    for (let i = 0; i < NP; i++) open[i] = gripP[i] * 0.55 + BASE.relaxed[i] * 0.45;
    if (kind === 'point' || kind === 'flat') open.set(gripP);
    if (kind === 'span') { open[0] -= 0.15; open[1] += 0.1; for (let f = 0; f < 4; f++) { open[FB(f)] -= 0.18; open[FB(f) + 2] -= 0.25; open[FB(f) + 3] -= 0.15; } }

    // pads must sit at least a finger's half-thickness above the mat, or the fingertips would sink into it
    const minGripY = kind === 'span' ? 0.005 : kind === 'pinch' ? 0.0045 : 0;
    const grasp = (carry ? from : target).clone(); grasp.y = Math.max(grasp.y, minGripY);
    const fwd = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
    const entry = grasp.clone().addScaledVector(fwd, -0.3); entry.y += 0.14; entry.z += 0.08;
    const above = (p, dy) => p.clone().setY(p.y + dy);

    // enter: from the maker's edge, relaxed, fading in, arcing to just above the first contact
    h.root.visible = enabled; h.held = null;
    h.grip.copy(entry); orient(h.q, yaw * 0.6, 0.15, roll * 0.5); h.P.set(BASE.relaxed); h.W.set(GRIPW.relaxed); h.opacity = 0; h.life = 1; snapshot(h); h.PB.set(BASE.relaxed); h.WB.set(GRIPW.relaxed);
    const approachH = kind === 'point' ? 0.03 : kind === 'flat' ? 0.03 : 0.035;
    await move(h, T(1.25), { to: above(grasp, approachH), q: qAct, P: open, W: gripW, lift: 0.03, e: overshoot, opacity: 1 });

    if (action === 'point') {
      await move(h, T(0.35), { to: above(target, 0.012), life: 0.35 });
      await move(h, T(0.18), { to: above(target, 0.006), e: inOut }); // a small tap
      await move(h, T(0.22), { to: above(target, 0.012) });
      await hold(h, T(0.7));
    } else if (kind === 'flat') {
      const top = above(target, 0.002);
      await move(h, T(0.45), { to: top, life: 0.3 });
      await move(h, T(0.25), { to: above(target, 0.0005) });
      await move(h, T(0.25), { to: top });
    } else {
      // reach in and close the grip
      await move(h, T(0.42), { to: grasp, life: 0.25 });
      await move(h, T(0.22), { P: gripP, life: 0.15 });
      if (carry) grab(h, obj);
      if (action === 'screw') {
        for (let turn = 0; turn < 3; turn++) {
          const q0 = h.q.clone(), q1 = new THREE.Quaternion().setFromAxisAngle(Y, -Math.PI / 2).multiply(q0), down = h.grip.clone(); down.y -= 0.000125;
          await move(h, T(0.42), { q: q1, to: down, e: inOut }); // clockwise from above: a quarter turn, the screw sinks a quarter pitch
          if (turn === 2) break;
          release(h); await move(h, T(0.12), { P: open });
          await move(h, T(0.3), { q: q0, to: above(h.grip, 0.0015) }); // turn the wrist back
          await move(h, T(0.12), { to: above(h.grip, -0.0015), P: gripP });
          if (carry) grab(h, obj);
        }
      } else if (action === 'flip') {
        const lift = above(h.grip, Math.max(0.035, gap * 0.5 + 0.012));
        await move(h, T(0.45), { to: lift, life: 0.2 });
        if (obj) { // roll the part 180 degrees between thumb and fingertips, end over end about the grip line
          const axis = dirRoot.clone(), p0 = obj.position.clone(), q0 = obj.quaternion.clone(), qa = new THREE.Quaternion();
          await seg(h, T(0.8), (u) => { qa.setFromAxisAngle(axis, Math.PI * inOut(u)); obj.position.copy(p0).applyQuaternion(qa); obj.quaternion.copy(qa).multiply(q0); });
        }
        await move(h, T(0.5), { to: above(target, Math.max(0, minGripY - target.y)) });
      } else if (action === 'pick') {
        const up = above(h.grip, 0.045);
        await move(h, T(0.45), { to: up, q: orient(new THREE.Quaternion(), yaw, pitch * 0.7, roll - 0.25 * s), life: 0.3 });
        await hold(h, T(0.45));
        await move(h, T(0.45), { to: grasp, q: qAct, life: 0.15 });
      } else { // place, plug, attach: carry to just above the target, then down onto it
        const dest = target.clone(); dest.y = Math.max(dest.y, minGripY);
        const preH = action === 'plug' ? 0.008 : 0.012;
        if (carry) await move(h, T(0.5), { to: above(h.grip, 0.03), life: 0.3 });
        await move(h, T(carry ? 0.9 : 0.4), { to: above(dest, preH + (carry ? 0.012 : 0)), lift: carry ? 0.015 : 0, e: overshoot });
        if (carry) await move(h, T(0.35), { to: above(dest, preH), life: 0.15 });
        if (action === 'plug') { // lower 8 mm onto the pin with a tiny side-to-side worry, then it seats
          const g0 = h.grip.clone();
          await seg(h, T(0.6), (u) => { h.grip.copy(g0); h.grip.y -= preH * inOut(u); h.grip.x += 0.0004 * Math.sin(u * Math.PI * 4) * (1 - u); });
        } else {
          await move(h, T(0.4), { to: dest });
          if (action === 'attach') { await move(h, T(0.18), { to: above(dest, -0.0012) }); await move(h, T(0.15), { to: dest }); }
        }
      }
      // let go
      release(h);
      await move(h, T(0.24), { P: open, to: above(h.grip, 0.006) }); // open while lifting clear, so no fingertip drops onto its neighbours
      if (action === 'place' && obj) { // flatten the hand and press the part down once
        const pat = target.clone().setY(target.y + info.size.y * 0.5 + 0.004); // target is the part's box centre
        await move(h, T(0.3), { to: above(pat, 0.02) });
        await move(h, T(0.35), { to: pat, q: orient(new THREE.Quaternion(), yaw * 0.5, 0.06, 0), P: BASE.flat, W: GRIPW.flat });
        await move(h, T(0.2), { to: above(pat, -0.002) });
      }
    }
    // withdraw toward the maker and fade
    const exit = h.grip.clone().addScaledVector(fwd, -0.26); exit.y += 0.12; exit.z += 0.06;
    await move(h, T(0.9), { to: exit, q: orient(new THREE.Quaternion(), yaw * 0.6, 0.12, roll * 0.5), P: BASE.relaxed, W: GRIPW.relaxed, e: easeIn, opacity: 0, life: 1 });
    h.root.visible = false;
  }

  function play(action, opts = {}) {
    if (!['place', 'pick', 'plug', 'attach', 'screw', 'flip', 'point'].includes(action)) return Promise.reject(new Error(`hands: unknown action ${action}`));
    if (!opts.target) return Promise.reject(new Error('hands: play needs opts.target'));
    const run = queue.then(() => ready).then((ok) => (ok && !disposed ? perform(action, opts) : null));
    queue = run.catch((e) => console.warn('hands:', e));
    return run;
  }
  function setEnabled(on) { enabled = on; for (const h of [hands.right, hands.left]) if (h && !on) h.root.visible = false; else if (h && on && h.seg) h.root.visible = true; }
  function dispose() {
    disposed = true;
    for (const h of [hands.right, hands.left]) { if (!h) continue; if (h.seg) h.seg.finish(); release(h); scene.remove(h.root); }
    geo?.dispose(); forearmGeo?.dispose(); materials.forEach((m) => m.dispose()); textures.forEach((t) => t.dispose());
  }
  // dev only: world positions of the contact features (pads, tip nubs, palm) of the visible hand
  function _features() {
    const h = [hands.right, hands.left].find((x) => x && x.root.visible); if (!h) return [];
    return Array.from({ length: NF }, (_, i) => feature(i, h.oP, h.oQ, new THREE.Vector3()).applyMatrix4(h.armToRoot).applyMatrix4(h.root.matrixWorld));
  }
  return { ready, show: () => setEnabled(true), hide: () => setEnabled(false), update, dispose, play, _features, _dbg: { pinchPose, spanPose, ikP, ikQ, feature, padNormal, hands } };
}
