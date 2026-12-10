// Bob's digital twin: an always-on, photoreal workbench behind the app.
// API: createTwinScene(container, { theme }) -> { ready, setPhase, showCapture, flyIn, placeParts, loadModel, playStep,
//      focus, tour, setTheme, resize, dispose, available, phase, debug }. Events on container: 'twin:seat', 'twin:pending',
//      'twin:library'. Parts are only the HD models in library/manifest.json, placed at the camera's measured poses in
//      real millimetres; placeParts(seen, { live: true }) springs them to new poses as the maker moves them.
// Look: one warm lamp at dusk, ACES on a half-float MSAA target, mild vignette, one PCF shadow redrawn only when a part
// moves, tight contact shadows. Frames are drawn only while something moves (pixel ratio 1.5, 60 fps target).
import * as THREE from '../vendor/three/three.module.js';
import { HDRLoader } from '../vendor/three/addons/loaders/HDRLoader.js';
import { GLTFLoader } from '../vendor/three/addons/loaders/GLTFLoader.js';
import { RoundedBoxGeometry } from '../vendor/three/addons/geometries/RoundedBoxGeometry.js';
import { Rope, Tube, route, separate as separateRopes, ROPE_SUB } from './ropes.js';
import { createFinish } from './finish.js';
import { createMaterials, buildPart, mountPose, PARTS, FRAME, ASM, matTexture, matWearTexture, noiseTexture, PLATE, BOARD, DRIVER_STANDOFF, unoHole } from './parts.js';

const here = (p) => new URL(p, import.meta.url).href;
const BG = { light: 0xf6f6f5, dark: 0x1b1b1b };
const ease = {
  inOut: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  out: (t) => 1 - Math.pow(1 - t, 3),
  smooth: (t) => t * t * t * (t * (t * 6 - 15) + 10),
};
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const Y_AXIS = new THREE.Vector3(0, 1, 0);
const UP = new THREE.Vector3(0, 1, 0);

// Linear clear colour whose ACES-filmic output equals the sRGB target (neutral greys only).
function acesInverseGrey(srgbHex, exposure) {
  const s = new THREE.Color(srgbHex); const y = s.r; // already linear in three's colour management
  const rrt = (v) => (v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.432951) + 0.238081);
  let lo = 0, hi = 60; for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; if (rrt(m) < y) lo = m; else hi = m; }
  return new THREE.Color().setScalar(lo * 0.6 / exposure);
}

export function createTwinScene(container, { theme = 'light' } = {}) {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const params = new URLSearchParams(location.search);
  const EXPOSURE = 1.0;
  let pt = null, ptOn = false, ptMod = null, ptFailed = params.get('pt') !== '1' || reduced, settleToken = 0, ptHidden = [];
  let shadowDirty = true, wiresDirty = true, raf = 0, disposed = false, lastShadowTick = 0, benchScan = null;
  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  // Soft shadows without dither: r187 PCF rotates 5 taps by per-pixel noise, which reads as a dotted pattern up close.
  // Swap it for 16 fixed Vogel taps (each a hardware 2x2 compare), smooth at any distance.
  THREE.ShaderChunk.shadowmap_pars_fragment = THREE.ShaderChunk.shadowmap_pars_fragment.replace(/float phi = interleavedGradientNoise\( gl_FragCoord\.xy \) \* PI2;\s*shadow = \([\s\S]*?\) \* 0\.2;/,
    'shadow = 0.0; for ( int i = 0; i < 16; i ++ ) shadow += texture( shadowMap, vec3( shadowCoord.xy + vogelDiskSample( i, 16, 0.0 ) * radius, shadowCoord.z ) ); shadow *= 0.0625;');
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.shadowMap.autoUpdate = false;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = EXPOSURE;
  Object.assign(renderer.domElement.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', display: 'block' });
  renderer.domElement.setAttribute('aria-hidden', 'true');
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(28, 1, 0.01, 12);
  const fog = new THREE.Fog(0xffffff, 0.85, 1.9); // the room beyond the lamp dissolves into the background scene.fog = fog;

  // ---------- light: dusk. One warm desk lamp pools on the mat; the window behind is fading blue ----------
  scene.environmentIntensity = 0.16;
  const lamp = new THREE.SpotLight(0xffe2c6, 2.2, 1.8, 0.4, 0.8, 2); // a warm lamp as a camera white-balanced for it sees it: warm, but a green mask stays green; a pool about 45 cm across, soft edge
  lamp.position.set(-0.082, 0.544, -0.127); lamp.target.position.set(0, 0, 0); lamp.intensity = 1.81; // over the middle of the 46 cm mat, pool to its edges (see lampOver)
  lamp.castShadow = true; lamp.shadow.mapSize.set(2048, 2048); lamp.shadow.radius = 4; lamp.shadow.bias = -0.0001; lamp.shadow.normalBias = 0.0008;
  Object.assign(lamp.shadow.camera, { near: 0.2, far: 1.6 });
  scene.add(lamp, lamp.target);
  const key = new THREE.DirectionalLight(0x8ea7cf, 0.3); // window, last of the daylight: cool, faint, no shadow
  key.position.set(-0.9, 0.5, -0.74); scene.add(key, key.target);
  const fill = new THREE.DirectionalLight(0xffb27a, 0.06); fill.position.set(0.6, 0.3, 0.9); scene.add(fill); // warm bounce off the wall
  // macro light: a small soft spot that rakes across a header so the contact reads, faded in for close-ups
  const macro = new THREE.SpotLight(0xfff6ea, 0, 0.4, 0.5, 1, 2); macro.castShadow = false; // one shadow-casting light (the lamp): the macro light only lifts the close-up
  scene.add(macro, macro.target); let macroTarget = 0;

  // ---------- bench: oak top + cutting mat ----------
  const texLoader = new THREE.TextureLoader();
  const loadTex = (u, srgb, rep = 1) => new Promise((res) => texLoader.load(u, (t) => { t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rep, rep); t.anisotropy = 8; res(t); }, undefined, () => res(null)));
  const tex = { grain: noiseTexture(256), brushed: noiseTexture(256, true), board: null };
  const boardTex = new THREE.Texture(); tex.board = boardTex;
  const M = createMaterials(tex);
  const bench = new THREE.Group(); scene.add(bench);
  const deskMat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.7 });
  const desk = new THREE.Mesh(new RoundedBoxGeometry(2.4, 0.038, 1.2, 4, 0.003), deskMat); // a real bench top, 38 mm thick; its edges fall away into the dusk
  desk.position.set(0.02, -0.0021 - 0.019, 0.12); desk.receiveShadow = true; bench.add(desk);
  const oak = { map: null, roughnessMap: null, normalMap: null }; let tableRgb = null;
  const matMat = new THREE.MeshPhysicalMaterial({ map: matTexture(), roughness: 1, roughnessMap: matWearTexture(), sheen: 0.15, sheenRoughness: 0.8 });
  const mat = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.002, 0.32), matMat);
  mat.position.y = -0.001; mat.receiveShadow = true; bench.add(mat);

  const ready = Promise.all([
    new HDRLoader().loadAsync(here('./assets/studio_small_09_1k.hdr')).then((hdr) => {
      // equirect straight in: three prefilters it for raster, and the path tracer samples it directly
      hdr.mapping = THREE.EquirectangularReflectionMapping; scene.environment = hdr; envHDR = hdr;
    }).catch(() => {}),
    Promise.all([loadTex(here('./assets/oak_veneer_01_diffuse_2k.jpg'), true), loadTex(here('./assets/oak_veneer_01_rough_2k.jpg'), false), loadTex(here('./assets/oak_veneer_01_nor_gl_2k.jpg'), false)])
      .then(([d, r, n]) => { for (const t of [d, r, n]) t?.repeat.set(7.5, 3.75); /* ~0.32 m of grain per tile */ Object.assign(oak, { map: d, roughnessMap: r, normalMap: n }); deskMat.normalScale.set(0.6, 0.6); tableLook(tableRgb); }),
    loadTex(here('../../demo/assets/overhead-sample.jpg'), true).then((t) => { if (!t) return; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; scene.traverse((m) => { if (m.isMesh && m.material.userData?.photoBoard) { m.material.map = t; m.material.needsUpdate = true; } }); }),
  ]).then(() => loadLibrary()).then(() => warmUp()).then(() => { markShadows(); pollLibrary(); return true; });
  // Compile every program and upload every texture now (opaque and fading variants), so the first pop-in and the
  // first build frame never stall on a shader compile or a 4K texture upload.
  async function warmUp() {
    const hidden = []; scene.traverse((o) => { if (!o.visible) { hidden.push(o); o.visible = true; } });
    const mats = new Set(); scene.traverse((o) => { if (o.isMesh) [].concat(o.material).forEach((m) => mats.add(m)); });
    mats.forEach((m) => { for (const v of Object.values(m)) if (v?.isTexture) renderer.initTexture(v); });
    // fading variants: transparent clones on twin meshes; the clones are kept, so their programs stay cached
    const ghosts = new THREE.Group(), clones = new Map();
    scene.traverse((o) => { if (o.isMesh && !o.material.transparent && !Array.isArray(o.material)) {
      let c = clones.get(o.material); if (!c) { c = o.material.clone(); c.transparent = true; clones.set(o.material, c); }
      const g = new THREE.Mesh(o.geometry, c); g.matrixAutoUpdate = false; g.matrix.copy(o.matrixWorld); g.receiveShadow = o.receiveShadow; g.frustumCulled = false; ghosts.add(g); } });
    { // footprint outline and label programs, so a part with no model never compiles mid-move
      const t = new THREE.CanvasTexture(document.createElement('canvas')); t.colorSpace = THREE.SRGBColorSpace;
      for (const m of [new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, toneMapped: false }), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -3 })]) ghosts.add(new THREE.Mesh(new THREE.PlaneGeometry(0.001, 0.001), m));
    }
    scene.add(ghosts);
    const all = compileFor(scene);
    scene.remove(ghosts); hidden.forEach((o) => (o.visible = false));
    await all.catch(() => {}); warmClones = clones; // held, never rendered
  }
  let envRT = null, envHDR = null, warmClones = null;

  // ---------- parts ----------
  const parts = new Map(); // key -> Object3D
  for (const def of PARTS) {
    const o = buildPart(def, M);
    o.traverse((m) => { if (m.isMesh) m.material = Array.isArray(m.material) ? m.material : m.material.clone(); });
    // The built geometry is only a layout reference (size, mounts, pin positions) and is never drawn:
    // a part shows only once its HD model from library/manifest.json is fitted in (userData.hd).
    o.userData.inner.visible = false; o.userData.hd = false;
    o.visible = false; o.userData.state = 'hidden'; o.userData.kitPose = kitPose(o, def.kit);
    o.userData.mountPose = def.mount ? restPose(o, def.mount) : mountPose(def.key);
    applyPose(o, o.userData.kitPose); scene.add(o); parts.set(def.key, o);
  }
  const redB = (() => { const r = parts.get('redjumper'), o = new THREE.Group(); o.add(r.userData.inner.clone(true)); o.visible = false; scene.add(o);
    o.userData.kitPose = kitPose(o, { at: [0.226, 0.212], rz: -Math.PI / 2, yaw: 2.3 }); applyPose(o, o.userData.kitPose); return o; })(); // the free end lies on the desk behind the Uno: one strand leaves the header, away from the lens
  // Second end of each jumper (the driver end), and the motor wire tips.
  const jumperA = [0, 1, 2, 3].map((i) => { const j = parts.get(`jumper:${i}`); const a = j.userData.inner.clone(true); const o = new THREE.Group(); o.add(a); o.visible = false; scene.add(o); o.userData.kitPose = kitPose(o, { at: [j.userData.kitPose.p.x + 0.07, j.userData.kitPose.p.z + 0.012], rz: Math.PI / 2, yaw: 0.25 }); applyPose(o, o.userData.kitPose); return o; });

  function quatFrom(k) {
    const q = new THREE.Quaternion().setFromAxisAngle(UP, k.yaw || 0);
    if (k.rx) q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), k.rx));
    if (k.rz) q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), k.rz));
    return q;
  }
  function restPose(o, k) { // resting on the mat at k.at, oriented per k
    const q = quatFrom(k), save = { p: o.position.clone(), q: o.quaternion.clone() };
    o.position.set(0, 0, 0); o.quaternion.copy(q); o.updateMatrixWorld(true);
    const b = o.userData.hd ? bodyBox(o) : new THREE.Box3().setFromObject(o);
    o.position.copy(save.p); o.quaternion.copy(save.q); o.updateMatrixWorld(true);
    return { p: new THREE.Vector3(k.at[0], Number.isFinite(b.min.y) ? -b.min.y + 0.00005 : 0, k.at[1]), q };
  }
  function kitPose(o, k) { return restPose(o, k); }
  function applyPose(o, pose) { o.position.copy(pose.p); o.quaternion.copy(pose.q); o.updateMatrixWorld(true); }

  // ---------- measured poses: the camera's numbers, in real millimetres ----------
  // The body is what rests on the mat: every mesh but trailing leads (a servo's coiled lead must not hold it up).
  const isLead = (m) => /wire|cable|lead|plug|connector|contact/i.test(m.name + ' ' + (m.material?.name || ''));
  function bodyBox(o) { // world box of the body, from the vertices (exact under any rotation)
    o.updateMatrixWorld(true); const b = new THREE.Box3(), all = new THREE.Box3();
    o.traverse((m) => { if (!m.isMesh || !m.geometry) return; const mb = new THREE.Box3().setFromObject(m, true); all.union(mb); if (!isLead(m)) b.union(mb); });
    return b.isEmpty() ? all : b;
  }
  // A lead is drawn only where the model lays it on the mat: face up, and only if its loops rest at the body's floor.
  // Turned on a side we can't know where the real lead lies, so the twin shows the body alone (nothing in the mat).
  function fitLeads(o, face) {
    const L = o.userData.leads ||= (() => { const out = []; o.traverse((m) => { if (m.isMesh && isLead(m)) out.push({ m, parent: m.parent }); }); return out; })();
    if (!L.length) return;
    for (const { m, parent } of L) if (!m.parent) parent.add(m);
    let show = face === 'top' && o.userData.def?.id !== 'sg90'; // the SG90's lead is laid as a real wire (ensureServoLeads), whichever way it lies
    if (show) { const sv = { p: o.position.clone(), q: o.quaternion.clone() }; o.position.set(0, 0, 0); o.quaternion.identity(); const b = bodyBox(o), l = new THREE.Box3(); for (const { m } of L) l.union(new THREE.Box3().setFromObject(m, true)); show = l.min.y >= b.min.y - 0.001; o.position.copy(sv.p); o.quaternion.copy(sv.q); o.updateMatrixWorld(true); }
    if (!show) for (const { m } of L) m.parent?.remove(m);
  }
  let frameM = null, captureAspect = 0; // the real frame in metres once the camera is calibrated (inventory.scale)
  const frameSize = () => frameM || FRAME;
  function setScale(scale) {
    const mm = scale?.mmPerFrameWidth; if (!(mm > 0)) return;
    const a = scale.aspect || (scale.frameW && scale.frameH ? scale.frameW / scale.frameH : captureAspect || 16 / 9);
    frameM = { w: mm / 1000, h: mm / 1000 / a };
    photo.scale.set(frameM.w / FRAME.w, 1, frameM.h / FRAME.h);
    fitMat(scale.surface);
  }
  // The twin's mat takes the size and place of the real one (scale.surface: its outline in the camera frame), so a
  // part near the real mat's edge sits near the twin's edge too.
  let matKey = '';
  // The mat is the measured table rectangle grown to hold every part on the bench with 3 cm of table beyond it, so a
  // part placed overhanging the real board never floats in the dark. Called again (at most once a second) as parts move.
  let matSurf = null;
  function fitMat(s = matSurf) {
    if (!s || !frameM || !(s.x1 > s.x0) || !(s.y1 > s.y0)) return;
    matSurf = s;
    const rgb = Array.isArray(s.rgb) && s.rgb.length === 3 ? s.rgb.map((v) => Math.max(0, Math.min(255, Math.round(v)))) : null;
    const r = new THREE.Box2(new THREE.Vector2((s.x0 - 0.5) * frameM.w, (s.y0 - 0.5) * frameM.h), new THREE.Vector2((s.x1 - 0.5) * frameM.w, (s.y1 - 0.5) * frameM.h));
    for (const o of onBench()) { const b = new THREE.Box3().setFromObject(o); if (!b.isEmpty()) r.union(new THREE.Box2(new THREE.Vector2(b.min.x - 0.03, b.min.z - 0.03), new THREE.Vector2(b.max.x + 0.03, b.max.z + 0.03))); }
    const q = (v) => Math.round(v / 0.005) * 0.005; r.min.set(q(r.min.x), q(r.min.y)); r.max.set(q(r.max.x), q(r.max.y));
    const w = r.max.x - r.min.x, h = r.max.y - r.min.y, key = [r.min.x, r.min.y, r.max.x, r.max.y].map((v) => v.toFixed(3)).join() + (rgb ? `|${rgb}` : '');
    if (key === matKey || w < 0.1 || h < 0.1) return;
    matKey = key;
    mat.geometry.dispose(); mat.geometry = new THREE.BoxGeometry(w, 0.002, h);
    matMat.map?.dispose(); matMat.map = matTexture(Math.round(w * 1000), Math.round(h * 1000), rgb); matMat.needsUpdate = true;
    tableLook(rgb);
    mat.position.set((r.min.x + r.max.x) / 2, -0.001, (r.min.y + r.max.y) / 2);
    lampOver(mat.position.x, mat.position.z, w, h); markShadows();
  }
  // The real table under the mat: its colour, matte, and the desk round it a darker neutral so the table edge reads.
  // A light table is held down in albedo so the lamp pool stays under ~235. No rgb: the cutting mat on oak.
  function tableLook(rgb) {
    tableRgb = rgb;
    if (rgb) {
      const lum = (0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]) / 255;
      matMat.color.setScalar(lum > 0.6 ? 0.6 / lum + 0.4 * (1 - 0.6 / lum) : 1); matMat.roughness = 0.9; matMat.sheen = 0;
      const g = Math.round(Math.max(18, Math.min(60, lum * 255 * 0.3)));
      deskMat.color.setRGB(g / 255, g / 255, g / 255, THREE.SRGBColorSpace); deskMat.map = null; deskMat.roughnessMap = null; deskMat.normalMap = null; deskMat.roughness = 0.85;
    } else {
      matMat.color.setScalar(1); matMat.roughness = 1; matMat.sheen = 0.15;
      deskMat.color.setHex(0xffffff); Object.assign(deskMat, oak); deskMat.roughness = 0.7;
    }
    matMat.needsUpdate = deskMat.needsUpdate = true;
  }
  // The lamp hangs over the middle of the mat and its pool reaches the mat's edges: about 80% of the mat is lit, the
  // rim falls away. Higher for a wider mat, brighter by the square so the mat reads the same.
  function lampOver(cx, cz, w, d = w) {
    if (tableRgb) { // a real table under room light: even edge to edge. High overhead, no distance falloff, the whole
      // table inside the cone's full-strength core: the corners get cos(incidence) of the centre, about 0.9.
      const half = 0.5 * Math.hypot(w, d), h = Math.max(1.0, 2.2 * half);
      lamp.angle = Math.atan(half / h) * 1.25; lamp.penumbra = 0.2; lamp.decay = 0; lamp.distance = 0;
      lamp.position.set(cx, h, cz); lamp.target.position.set(cx, 0, cz); lamp.intensity = 6.1; lamp.color.set(0xfff6ec); // room light: a white table stays white
      lamp.shadow.camera.far = h * 1.6; lamp.shadow.camera.updateProjectionMatrix(); invalidate(); return;
    }
    lamp.angle = 0.4; lamp.penumbra = 0.8; lamp.decay = 2; lamp.color.set(0xffe2c6);
    const h = (0.5 * w) / Math.tan(lamp.angle), k = h / 0.6;
    lamp.position.set(cx - 0.09 * k, h, cz - 0.14 * k); lamp.target.position.set(cx, 0, cz); lamp.intensity = 2.2 * k * k; lamp.distance = Math.max(1.8, h * 3);
    lamp.shadow.camera.far = Math.max(1.6, h * 2.2); lamp.shadow.camera.updateProjectionMatrix(); invalidate();
  }
  function faceQuat(front, face) { // turn the part so the named face is up; "side" rolls it about its long axis
    const q = new THREE.Quaternion();
    if (face === 'side') q.setFromAxisAngle(front, -Math.PI / 2);
    else if (face === 'bottom') q.setFromAxisAngle(front, Math.PI);
    else if (face === 'end') q.setFromUnitVectors(front, Y_AXIS);
    return q;
  }
  // angle: degrees clockwise from frame-up that the long axis points towards the part's front end (USB end, output shaft).
  function measuredPose(o, s) {
    const F = frameSize(), front = (o.userData.front || new THREE.Vector3(1, 0, 0)).clone().normalize();
    const face = s.face || 'top', key = face + (o.userData.hd ? ':hd' : '');
    let g = o.userData.ground; // per face: the body's centre offset and height at yaw 0 (yaw never changes either)
    if (!g || g.key !== key) {
      const qface = faceQuat(front, face), sv = { p: o.position.clone(), q: o.quaternion.clone() };
      if (o.userData.hd) fitLeads(o, face);
      o.position.set(0, 0, 0); o.quaternion.copy(qface); const b = o.userData.hd ? bodyBox(o) : new THREE.Box3().setFromObject(o);
      o.position.copy(sv.p); o.quaternion.copy(sv.q); o.updateMatrixWorld(true);
      const f2 = front.clone().applyQuaternion(qface), c = b.isEmpty() ? new THREE.Vector3() : b.getCenter(new THREE.Vector3()), sz = b.isEmpty() ? new THREE.Vector3(0.04, 0.02, 0.03) : b.getSize(new THREE.Vector3());
      g = o.userData.ground = { key, qface, c, y: b.isEmpty() ? 0 : -b.min.y + 0.00005, foot: [sz.x, sz.z], yaw0: Math.abs(f2.y) > 0.9 ? 0 : Math.atan2(-f2.z, f2.x) };
    }
    const th = (s.angle || 0) * deg, yaw = Math.atan2(Math.cos(th), Math.sin(th)) - g.yaw0;
    const c = g.c.clone().setY(0).applyAxisAngle(Y_AXIS, yaw);
    const p = new THREE.Vector3((clamp01(s.x) - 0.5) * F.w - c.x, g.y, (clamp01(s.y) - 0.5) * F.h - c.z);
    return { p, q: new THREE.Quaternion().setFromAxisAngle(Y_AXIS, yaw).multiply(g.qface), yaw, qface: g.qface };
  }
  const isMeasured = (s) => !!s && (s.measured || s.face || frameM);
  function poseFromSeen(o, s) {
    if (isMeasured(s)) { const m = measuredPose(o, s); o.userData.live = { tp: m.p.clone(), v: new THREE.Vector3(), yaw: m.yaw, tyaw: m.yaw, vyaw: 0, qface: m.qface.clone(), tq: m.qface.clone(), rest: true }; return { p: m.p, q: m.q }; }
    const base = o.userData.def.kit, F = frameSize();
    return kitPose(o, { ...base, at: [(clamp01(s.x) - 0.5) * F.w, (clamp01(s.y) - 0.5) * F.h], yaw: (base.yaw || 0) - (s.angle || 0) * deg });
  }

  // A tight contact shadow under each drawn body: where it touches the mat, the darkest dark.
  const contactTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
    x.filter = 'blur(4px)'; x.fillStyle = '#fff'; x.fillRect(8, 8, 112, 112); const t = new THREE.CanvasTexture(c); return t; })();
  function syncContact(o) {
    if (o) { if (o.userData.contact) o.userData.contact.visible = false; return; } // off: the dark plate under each part read as a box, not a shadow (the lamp's own shadow stays)
    const g = o.userData.ground; let m = o.userData.contact;
    if (!g || !o.userData.hd || !o.visible) { if (m) m.visible = false; return; }
    if (!m) { m = o.userData.contact = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x000000, alphaMap: contactTex, transparent: true, depthWrite: false, opacity: 0.6, polygonOffset: true, polygonOffsetFactor: -2 })); m.renderOrder = 1; scene.add(m); }
    const wp = o.parent === scene ? o.position : o.getWorldPosition(new THREE.Vector3()), held = o.parent !== scene;
    const lift = Math.max(0, wp.y - g.y), L = o.userData.live, yaw = L && !held ? L.yaw : new THREE.Euler().setFromQuaternion(o.getWorldQuaternion(new THREE.Quaternion()), 'YXZ').y;
    const c = g.c.clone().setY(0).applyAxisAngle(Y_AXIS, yaw);
    m.visible = true; m.position.set(wp.x + c.x, 0.0003, wp.z + c.z); m.rotation.y = yaw;
    m.scale.set(g.foot[0] / 0.875, 1, g.foot[1] / 0.875); m.material.opacity = 0.5 * (o.userData.appear ?? 1) * Math.max(0, 1 - lift / 0.006); m.scale.multiplyScalar(0.7 + 0.3 * (o.userData.appear ?? 1));
  }

  // ---------- wires: motor leads and Dupont jumpers, rebuilt only while something moves ----------
  const wireMeshes = [];
  function wireMesh(mat) { const m = new THREE.Mesh(new THREE.BufferGeometry(), mat); m.castShadow = m.receiveShadow = true; m.frustumCulled = false; scene.add(m); wireMeshes.push(m); return m; }
  const leads = { left: [wireMesh(M.wireRed), wireMesh(M.wireBlack)], right: [wireMesh(M.wireRed), wireMesh(M.wireBlack)] };
  const leadTip = { left: { state: 'loose', p: new THREE.Vector3(), d: new THREE.Vector3(), anim: null }, right: { state: 'loose', p: new THREE.Vector3(), d: new THREE.Vector3(), anim: null } };
  const jumpers = [0, 1, 2, 3].map((i) => wireMesh(M.jumper[i]));
  const redWire = wireMesh(M.pvcRed);
  const surface = (x, z) => (Math.abs(x - ASM.x) < PLATE.hw && Math.abs(z - ASM.z) < PLATE.hl && parts.get('plate').visible ? PLATE.t : 0);
  function terminalHole(side, k) { // driver screw-terminal entry, world
    const drv = parts.get('driver'), sx = side === 'left' ? 1 : -1; // board-local +x faces world -x when mounted
    return drv.localToWorld(new THREE.Vector3(sx * 0.0205, DRIVER_STANDOFF + 0.0016 + 0.0035, (k ? -1 : 1) * 0.0025 * sx));
  }
  function looseTip(side, out) {
    const mo = parts.get(`motor:${side}`), back = new THREE.Vector3(0, 0, -1).applyQuaternion(mo.quaternion); back.y = 0;
    if (back.lengthSq() < 1e-6) back.set(1, 0, 0); back.normalize();
    const t = mo.localToWorld(mo.userData.terminals[0].clone());
    out.p.copy(t).addScaledVector(back, 0.055).add(new THREE.Vector3(-back.z, 0, back.x).multiplyScalar(0.012));
    out.p.y = surface(out.p.x, out.p.z) + 0.0007; out.d.copy(back);
  }
  function curve(pts) { return new THREE.CatmullRomCurve3(pts, false, 'centripetal'); }
  function setTube(m, c, r) { m.geometry.dispose(); m.geometry = new THREE.TubeGeometry(c, 56, r, 7, false); }
  function updateWires() {
    for (const side of ['left', 'right']) {
      const mo = parts.get(`motor:${side}`), tip = leadTip[side];
      leads[side].forEach((m) => (m.visible = mo.visible && mo.userData.hd));
      if (!mo.visible || !mo.userData.hd) continue;
      if (tip.state === 'loose' && !tip.anim) looseTip(side, tip);
      const back = new THREE.Vector3(0, 0, -1).applyQuaternion(mo.quaternion);
      for (let k = 0; k < 2; k++) {
        const s = mo.localToWorld(mo.userData.terminals[k].clone()), s1 = s.clone().addScaledVector(back, 0.008);
        const side2 = new THREE.Vector3(-tip.d.z, 0, tip.d.x).multiplyScalar(k ? -0.0011 : 0.0011);
        const e = tip.p.clone().add(tip.state === 'seated' ? new THREE.Vector3(0, 0, 0) : side2);
        if (tip.state === 'seated' || tip.anim) e.copy(tip.anim ? tip.p.clone().add(side2) : terminalHole(side, k));
        const e1 = e.clone().addScaledVector(tip.d, -0.012);
        const mid = s1.clone().lerp(e1, 0.5); mid.y = Math.max(surface(mid.x, mid.z) + 0.0008, Math.min(s1.y, e1.y) - 0.012);
        setTube(leads[side][k], curve([s, s1, mid, e1, e]), 0.00068);
      }
    }
    jumpers.forEach((m, i) => {
      const b = parts.get(`jumper:${i}`), a = jumperA[i]; m.visible = b.visible && b.userData.hd;
      if (!m.visible) return;
      const top = (o) => o.localToWorld(new THREE.Vector3(0, 0.014, 0)), dir = (o) => new THREE.Vector3(0, 1, 0).transformDirection(o.matrixWorld);
      const p0 = top(a), p3 = top(b), d0 = dir(a), d3 = dir(b);
      const p1 = p0.clone().addScaledVector(d0, 0.012), p2 = p3.clone().addScaledVector(d3, 0.012), mid = p1.clone().lerp(p2, 0.5);
      if (d0.y > 0.5 || d3.y > 0.5) mid.y = Math.max(p1.y, p2.y) + 0.018 + i * 0.002; else mid.y = surface(mid.x, mid.z) + 0.0008;
      setTube(m, curve([p0, p1, mid, p2, p3]), 0.00062);
    });
    { // red male-male jumper: stiff for 2 cm out of each housing, then a soft sag onto the bench
      const a = parts.get('redjumper'), b = redB; redWire.visible = a.visible && a.userData.hd;
      if (redWire.visible) {
        const w = jumperEnds(a).wire, top = (o) => o.localToWorld(w.clone()), dir = (o) => new THREE.Vector3(0, 1, 0).transformDirection(o.matrixWorld);
        const p0 = top(a), d0 = dir(a), p5 = top(b), d5 = dir(b);
        const h = p5.clone().sub(p0).setY(0).normalize(); // the wire leans over toward the other end once it leaves the stiff crimp
        const p1 = p0.clone().addScaledVector(d0, 0.006), p2 = p0.clone().addScaledVector(d0, 0.017).addScaledVector(h, 0.011);
        const p4 = p5.clone().addScaledVector(d5, 0.005), p3 = p5.clone().addScaledVector(d5, 0.012).addScaledVector(h, -0.007);
        const span = p2.distanceTo(p3), m1 = p2.clone().lerp(p3, 0.38), m2 = p2.clone().lerp(p3, 0.72);
        m1.y = Math.max(surface(m1.x, m1.z) + 0.00085, m1.y - span * 0.22); m2.y = Math.max(surface(m2.x, m2.z) + 0.00085, m2.y - span * 0.4); // stiff near the crimp, sagging toward the free end
        const lay = curve([p0, p1, p2, m1, m2, p3, p4, p5]).getSpacedPoints(64).map((p) => { p.y = Math.max(p.y, surface(p.x, p.z) + 0.0008); return p; }); // the spline undershoots after the drop: lie on the mat, never in it
        setTube(redWire, curve(lay), 0.00078);
      }
    }
  }

  // ---------- overhead photo: drawn with inverse-ACES so it shows exactly as captured, then "develops" away ----------
  const inMat = new THREE.Matrix3().set(0.59719, 0.35458, 0.04823, 0.076, 0.90834, 0.01566, 0.0284, 0.13383, 0.83777).invert();
  const outMat = new THREE.Matrix3().set(1.60475, -0.53108, -0.07367, -0.10208, 1.10813, -0.00605, -0.00327, -0.07276, 1.07602).invert();
  const photoMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, fog: false,
    uniforms: { map: { value: null }, uReveal: { value: 0 }, uOpacity: { value: 0 }, uHole: { value: Array.from({ length: 12 }, () => new THREE.Vector4(-9, -9, 0, 0)) }, uHoleA: { value: new Array(12).fill(0) }, uFocus: { value: new THREE.Vector3(0.5, 0.5, 0.2) }, uFocusA: { value: 0 }, inMatInv: { value: inMat }, outMatInv: { value: outMat }, uExp: { value: 0.6 / EXPOSURE } },
    vertexShader: 'varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `uniform sampler2D map;uniform float uReveal,uOpacity,uExp,uFocusA;uniform vec4 uHole[12];uniform float uHoleA[12];uniform vec3 uFocus;uniform mat3 inMatInv,outMatInv;varying vec2 vUv;
      float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
      float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+1.),f.x),f.y);}
      vec3 rrtInv(vec3 y){y=clamp(y,0.,1.012);vec3 a=1.-0.983729*y,b=0.0245786-0.432951*y,c=-(0.000090537+0.238081*y);return(-b+sqrt(max(b*b-4.*a*c,0.)))/(2.*a);}
      void main(){vec4 t=texture2D(map,vUv);vec3 lin=t.rgb;vec3 c=inMatInv*rrtInv(outMatInv*lin)*uExp;
        float m=.62*length((vUv-.5)*vec2(1.5,1.))+.38*(.6*n(vUv*7.)+.4*n(vUv*23.));
        float T=uReveal*1.4-.2;float a=smoothstep(T,T+.15,m);
        vec2 e=min(vUv,1.-vUv);a*=smoothstep(0.,.012,min(e.x,e.y*1.5));
        float g=n(vUv*31.);
        for(int i=0;i<12;i++){vec2 d=abs(vUv-uHole[i].xy)-uHole[i].zw;a*=1.-uHoleA[i]*(1.-smoothstep(-.004,.014+.02*g,max(d.x*1.5,d.y)));}
        float f=length((vUv-uFocus.xy)*vec2(1.5,1.));c*=mix(1.,.4+.6*(1.-smoothstep(uFocus.z,uFocus.z*1.9,f)),uFocusA);
        gl_FragColor=vec4(c,a*uOpacity);}`,
  });
  const photo = new THREE.Mesh(new THREE.PlaneGeometry(FRAME.w, FRAME.h).rotateX(-Math.PI / 2), photoMat);
  photo.position.y = 0.0002; photo.renderOrder = 2; photo.visible = false; scene.add(photo);
  // Until every detected part has its HD twin, the capture stays on the mat as the stand-in (a real photo, never a
  // procedural model). A twin that lands opens a soft hole where it lies in the photo and stands up in it.
  let seenNow = [];
  // Only a part whose model is on its way holds the photo. A part the library has no model for is drawn as its
  // outline and name (ghosts, below) and never keeps the old photo on the mat: the photo is one moment, the bench moves.
  let libIds = null;
  const photoHeld = () => photo.visible && seenNow.some((o) => !o.userData.hd && (!libIds || libIds.has(o.userData.def.id)));
  function updateHoles() {
    const U = photoMat.uniforms; let i = 0;
    for (const o of seenNow) {
      if (!o.userData.hd || i >= 12) continue;
      const s = o.userData.seen, sz = new THREE.Box3().setFromObject(o.userData.inner).getSize(new THREE.Vector3()), r = Math.max(sz.x, sz.z) / 2 + 0.006;
      U.uHole.value[i].set(clamp01(s.x), 1 - clamp01(s.y), r / (FRAME.w * photo.scale.x), r / (FRAME.h * photo.scale.z));
      const k = i++; if (U.uHoleA.value[k] < 1) tween(1.4, (u) => (U.uHoleA.value[k] = Math.max(U.uHoleA.value[k], ease.inOut(u))));
    }
    for (; i < 12; i++) { U.uHole.value[i].set(-9, -9, 0, 0); U.uHoleA.value[i] = 0; }
  }
  function photoFocus(s, a = 1) { // dim the photo around the part this step is about
    const U = photoMat.uniforms, a0 = U.uFocusA.value;
    if (s) U.uFocus.value.set(clamp01(s.x), 1 - clamp01(s.y), 0.09);
    return tween(1.2, (u) => (U.uFocusA.value = a0 + (a - a0) * ease.inOut(u)));
  }
  function photoShot(s) { // nearly straight down onto the photo, close enough to read the part, a breath of tilt
    if (!s) { const t = topShot(); return { ...t, polar: 7 * deg, drift: 0.5, orbit: { rate: 0.008, max: 3 * deg, t0: now() } }; }
    const aim = new THREE.Vector3((clamp01(s.x) - 0.5) * FRAME.w * photo.scale.x, 0, (clamp01(s.y) - 0.5) * FRAME.h * photo.scale.z);
    return { aim, r: 0.075 / Math.tan(14 * deg), polar: 9 * deg, az: 0, fov: 28, drift: 0.4, orbit: { rate: 0.008, max: 3 * deg, t0: now() } };
  }

  // ---------- camera director: eased moves between spherical shots, breathing, pointer parallax ----------
  const W = { aim: new THREE.Vector3(), r: 0, polar: 0, az: 0, fov: 28 };
  const shotNow = { aim: new THREE.Vector3(-0.02, 0.01, 0.0), r: 0.78, polar: 0.98, az: 0.0, fov: 26, drift: 1 };
  let move = null, drift = 1, driftTarget = 1, orbit = null;
  const pointer = new THREE.Vector2(), parallax = new THREE.Vector2();
  const onPointer = (e) => pointer.set((e.clientX / innerWidth - 0.5) * 2, (e.clientY / innerHeight - 0.5) * 2);
  addEventListener('pointermove', onPointer);
  // The maker can take the camera at any time: drag orbits, wheel zooms (soft inertia, limits); the next shot eases back.
  const user = { az: 0, polar: 0, zoom: 0, vaz: 0, vpol: 0, vzoom: 0, back: null };
  // Where the maker sits around the mat, as the edge of the camera picture they sit at: 0 bottom (the default), 90 left,
  // 180 top, 270 right. Every shot is taken from their side: its azimuth turns by this much. Kept for the session.
  const viewer = { az: 0, target: 0, t: 0 };
  function setViewer(deg) { const d = ((Math.round(Number(deg) / 90) * 90) % 360 + 360) % 360; if (!Number.isFinite(d)) return false; viewer.target = -d * Math.PI / 180; return d; }
  const el = renderer.domElement; el.style.touchAction = 'none'; el.style.cursor = 'grab';
  let drag = null;
  // ---------- CAD camera: the maker can drive the view like a CAD viewer at any time ----------
  // Wheel or pinch zooms toward the point under the cursor (from the whole mat down to one header pin), drag orbits
  // about the point under the cursor, right-drag or two-finger drag pans, double-click a part to frame it, double-click
  // empty mat or Escape to give the camera back to the step. Once touched, the step shots stop steering until the next
  // step (playStep) or resetView(). The view eases toward where the hands put it (inertia, never a jump).
  const cad = { on: false, pos: new THREE.Vector3(), tgt: new THREE.Vector3(), goalPos: new THREE.Vector3(), goalTgt: new THREE.Vector3(), tau: 0.09, vyaw: 0, vpitch: 0, pivot: new THREE.Vector3(), t: 0 };
  const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _q = new THREE.Quaternion(), _ndc = new THREE.Vector2();
  function cadTake() { // the maker takes the camera, from exactly where it is
    if (cad.on) return; cad.on = true; move = null; user.back = null; user.az = user.polar = user.zoom = user.vaz = user.vpol = user.vzoom = 0;
    camera.getWorldDirection(_v1); cad.pos.copy(camera.position); cad.tgt.copy(camera.position).addScaledVector(_v1, camera.position.distanceTo(W.aim));
    cad.goalPos.copy(cad.pos); cad.goalTgt.copy(cad.tgt); cad.tau = 0.09; stopPT(); hideLabel();
  }
  function cadGive(dur = 1.6) { // back to the step's shot, eased from where the maker left it
    if (!cad.on) return; cad.on = false; cad.vyaw = cad.vpitch = 0;
    const off = cad.pos.clone().sub(cad.tgt), r = off.length();
    Object.assign(W, { aim: cad.tgt.clone(), r, polar: Math.acos(THREE.MathUtils.clamp(off.y / r, -1, 1)), az: Math.atan2(off.x, off.z) - viewer.az });
    camera.near = 0.01; camera.updateProjectionMatrix();
    if (baseShot && dur != null) shoot(baseShot, dur);
  }
  function hitAt(cx, cy) { // the point under the cursor: a part, else the mat plane
    const r = el.getBoundingClientRect(); _ndc.set(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1); ray.setFromCamera(_ndc, camera);
    const roots = [...parts.values()].filter((o) => o.visible), hit = ray.intersectObjects(roots, true)[0];
    if (hit) { let o = hit.object; while (o.parent && !roots.includes(o)) o = o.parent; return { p: hit.point.clone(), part: o }; }
    const t = -ray.ray.origin.y / ray.ray.direction.y; return { p: t > 0 && t < 20 ? ray.ray.at(t, new THREE.Vector3()) : cad.goalTgt.clone(), part: null };
  }
  function cadOrbit(dyaw, dpitch) { // about the pivot: the camera and what it looks at turn together; never under the mat
    const P = cad.pivot, off = _v1.copy(cad.goalPos).sub(P), toT = _v2.copy(cad.goalTgt).sub(P);
    _q.setFromAxisAngle(UP, dyaw); off.applyQuaternion(_q); toT.applyQuaternion(_q);
    const fwd = cad.goalTgt.clone().sub(cad.goalPos).applyQuaternion(_q), right = new THREE.Vector3().crossVectors(fwd, UP).normalize();
    const elev = Math.asin(THREE.MathUtils.clamp(-fwd.clone().normalize().y, -1, 1)); // how steeply it looks down
    dpitch = THREE.MathUtils.clamp(dpitch, 4 * deg - elev, 88 * deg - elev); // between a low raking view and straight down
    _q.setFromAxisAngle(right, -dpitch); off.applyQuaternion(_q); toT.applyQuaternion(_q);
    const np = P.clone().add(off); if (np.y < 0.004) return;
    cad.goalPos.copy(np); cad.goalTgt.copy(P).add(toT);
  }
  function cadZoom(k, at) { // k < 1 closer: toward the point under the cursor, from a pin's breadth to the whole mat
    const d = cad.goalPos.distanceTo(at), nd = THREE.MathUtils.clamp(d * k, 0.018, 2.4); k = nd / Math.max(1e-6, d);
    cad.goalPos.sub(at).multiplyScalar(k).add(at); cad.goalTgt.sub(at).multiplyScalar(k).add(at); cad.tau = 0.09;
    if (cad.goalPos.y < 0.004) cad.goalPos.y = 0.004;
  }
  function cadPan(dx, dy) { // the point under the cursor stays under it
    const d = cad.goalPos.distanceTo(cad.pivot), h = 2 * d * Math.tan((camera.fov * deg) / 2) / el.clientHeight;
    camera.updateMatrixWorld(); const right = _v1.setFromMatrixColumn(camera.matrixWorld, 0), up = _v2.setFromMatrixColumn(camera.matrixWorld, 1);
    const m = right.multiplyScalar(-dx * h).addScaledVector(up, dy * h); cad.goalPos.add(m); cad.goalTgt.add(m); cad.tau = 0.06;
  }
  function cadFrame(o) { // fly to a part and frame it, from the side the camera is on
    const b = bodyBox(o), c = b.getCenter(new THREE.Vector3()), span = Math.max(0.02, b.getSize(new THREE.Vector3()).length());
    const dir = cad.goalPos.clone().sub(cad.goalTgt).normalize(); if (dir.y < 0.35) { dir.y = 0.6; dir.normalize(); }
    const d = (span * 0.62) / Math.tan((camera.fov * deg) / 2);
    cad.goalTgt.copy(c); cad.goalPos.copy(c).addScaledVector(dir, d); cad.tau = 0.28;
  }
  function cadStep(t) { // ease the camera toward the goal; orbit inertia after a flick
    const dt = Math.min(0.05, Math.max(0, (t - (cad.t || t)) / 1000)); cad.t = t;
    if (!drag && (Math.abs(cad.vyaw) > 1e-5 || Math.abs(cad.vpitch) > 1e-5)) { cadOrbit(cad.vyaw, cad.vpitch); const f = Math.exp(-dt / 0.12); cad.vyaw *= f; cad.vpitch *= f; }
    const k = 1 - Math.exp(-dt / cad.tau); cad.pos.lerp(cad.goalPos, k); cad.tgt.lerp(cad.goalTgt, k);
    const d = cad.pos.distanceTo(cad.tgt), near = THREE.MathUtils.clamp(d * 0.02, 0.0015, 0.01);
    if (Math.abs(camera.near - near) > near * 0.2) { camera.near = near; camera.updateProjectionMatrix(); }
    camera.position.copy(cad.pos); camera.lookAt(cad.tgt);
    if (camera.fov !== W.fov) { camera.fov = W.fov; camera.updateProjectionMatrix(); }
  }
  el.addEventListener('contextmenu', (e) => e.preventDefault());
  el.addEventListener('pointerdown', (e) => {
    const h = hitAt(e.clientX, e.clientY); cad.vyaw = cad.vpitch = 0;
    drag = { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, id: e.pointerId, pan: e.button === 2 || e.button === 1 || e.shiftKey, took: false, pivot: h.p };
    el.setPointerCapture(e.pointerId); el.style.cursor = 'grabbing';
  });
  el.addEventListener('pointermove', (e) => {
    if (!drag) return; const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.x = e.clientX; drag.y = e.clientY;
    if (!drag.took) { if (Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < 4) return; drag.took = true; cadTake(); cad.pivot.copy(drag.pivot); }
    if (drag.pan) cadPan(dx, dy);
    else { const yaw = -dx * 0.006, pitch = dy * 0.005; cadOrbit(yaw, pitch); cad.tau = 0.07; drag.vyaw = THREE.MathUtils.clamp(yaw, -0.02, 0.02); drag.vpitch = THREE.MathUtils.clamp(pitch, -0.015, 0.015); drag.tm = performance.now(); } // a flick keeps a little spin
  });
  el.addEventListener('pointerup', (e) => { const click = drag && !drag.took; if (drag?.tm && performance.now() - drag.tm < 60) { cad.vyaw = drag.vyaw; cad.vpitch = drag.vpitch; } drag = null; el.style.cursor = 'grab'; if (click) pick(e); });
  el.addEventListener('pointercancel', () => { drag = null; el.style.cursor = 'grab'; });
  el.addEventListener('wheel', (e) => {
    e.preventDefault(); cadTake();
    const mouse = !e.ctrlKey && e.deltaX === 0 && e.deltaMode === 0 && Math.abs(e.deltaY) >= 40 && Number.isInteger(e.deltaY);
    const dyPx = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
    if (e.ctrlKey || mouse || e.deltaMode === 1) { const h = hitAt(e.clientX, e.clientY); cadZoom(Math.exp(dyPx * (e.ctrlKey ? 0.01 : 0.0018)), h.p); } // pinch, or a mouse wheel
    else { cad.pivot.copy(hitAt(e.clientX, e.clientY).p); cadPan(e.deltaX, e.deltaY); } // two fingers on a trackpad
  }, { passive: false });
  el.addEventListener('dblclick', (e) => {
    const h = hitAt(e.clientX, e.clientY);
    if (h.part) { cadTake(); cadFrame(h.part); } else { hideLabel(); cadGive(1.4); }
  });
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && cad.on) cadGive(1.4); });
  // Back to the phase's wide shot in 0.5 s. Never baseShot: after focus() that is the close-up itself.
  function resetView() {
    hideLabel(); macroTarget = 0;
    const wide = phase === 'plan' ? SHOTS.plan() : phase === 'done' ? SHOTS.done() : phase === 'layout' ? topShot() : SHOTS.inventory();
    baseShot = wide; if (cad.on) cadGive(0.5); else shoot(wide, 0.5);
    return true;
  }
  const NAMES = { 'chassis-plate': 'Chassis plate', 'tt-motor': 'TT gear motor', 'motor-bracket': 'Motor bracket', 'wheel-65mm': '65 mm wheel', l298n: 'L298N motor driver', 'raspberry-pi-5': 'Raspberry Pi 5', 'battery-pack': 'Battery pack (disconnected)', 'm3-screw': 'M3 screw', jumper: 'Jumper wire', 'jumper-mm': 'Jumper wire, male to male', 'arduino-uno': 'Arduino Uno' };
  const label = document.createElement('div');
  Object.assign(label.style, { position: 'absolute', left: '0', top: '0', pointerEvents: 'none', font: '500 13px -apple-system, system-ui, sans-serif', padding: '6px 10px', borderRadius: '999px', opacity: '0', transition: 'opacity .25s ease', whiteSpace: 'nowrap', transform: 'translate(-50%, -140%)' });
  container.appendChild(label);
  let labelAt = null, labelTimer = 0;
  function hideLabel() { label.style.opacity = '0'; labelAt = null; }
  const ray = new THREE.Raycaster();
  function pick(e) {
    const r = el.getBoundingClientRect(); ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
    const roots = [...parts.values(), ...jumperA, redB].filter((o) => o.visible);
    const hit = ray.intersectObjects(roots, true)[0]; if (!hit) return;
    let o = hit.object; while (o.parent && !roots.includes(o)) o = o.parent;
    const def = o.userData.def || (o === redB ? parts.get('redjumper').userData.def : { id: 'jumper' });
    const box = new THREE.Box3().setFromObject(o), c = box.getCenter(new THREE.Vector3()), sz = box.getSize(new THREE.Vector3()).length();
    stopPT();
    if (!cad.on) shoot({ aim: c, r: Math.max(0.07, sz * 2.6), polar: Math.min(W.polar + user.polar, 62 * deg), az: W.az + user.az, fov: 24, drift: 0.4, isPick: true }, 1.4); // the maker is driving: name it, don't move
    label.textContent = NAMES[def.id] || def.id; labelAt = c.clone().setY(box.max.y); label.style.opacity = '1';
    clearTimeout(labelTimer); labelTimer = setTimeout(hideLabel, 3200);
  }
  let baseShot = null;
  const frozenShot = (s) => ({ aim: s.aim.clone(), r: s.r, polar: s.polar, az: s.az, fov: s.fov });
  function current() { return { aim: W.aim.clone(), r: W.r, polar: W.polar, az: W.az, fov: W.fov }; }
  function shoot(target, dur = 2.2, opts = {}) { // returns Promise when landed
    const from = current(); if (!target.keepUser) user.back = { az: user.az, polar: user.polar, zoom: user.zoom, t0: now(), d: Math.max(600, dur * 1000) };
    if (!target.isPick) baseShot = target;
    Object.assign(shotNow, target); shotNow.aim = target.aim.clone(); orbit = target.orbit || null;
    if (reduced || dur <= 0 || document.hidden) { move = null; return Promise.resolve(); }
    return new Promise((res) => {
      const m = { from, t0: now(), dur: dur * 1000, res, stagger: opts.stagger || 0 }; move = m;
      setTimeout(() => { if (move === m) { move = null; Object.assign(W, frozenShot(shotNow)); } res(); }, dur * 1000 + 500); // lands even with no frames
    });
  }
  function evalCamera(t) {
    if (cad.on) { cadStep(t); return; }
    const target = frozenShot(shotNow);
    if (orbit) { const a = orbit.rate * (t - orbit.t0) / 1000; target.az += orbit.max ? orbit.max * Math.tanh(a / orbit.max) : a; if (orbit.push) target.r *= 1 - orbit.push * Math.tanh((t - orbit.t0) / 7000); }
    let out = target;
    if (move) {
      const s = clamp01((t - move.t0) / move.dur), f = move.from;
      const sR = ease.inOut(clamp01(s * (1 + move.stagger))), sP = ease.inOut(clamp01((s - move.stagger) / (1 - move.stagger)));
      let daz = target.az - f.az; daz = Math.atan2(Math.sin(daz), Math.cos(daz));
      out = { aim: f.aim.clone().lerp(target.aim, ease.inOut(s)), r: f.r * Math.pow(target.r / f.r, sR), polar: f.polar + (target.polar - f.polar) * sP, az: f.az + daz * ease.inOut(s), fov: f.fov + (target.fov - f.fov) * ease.inOut(s) };
      if (s >= 1) { const r = move.res; move = null; r(); }
    }
    Object.assign(W, out);
    if (!drag) { user.vaz *= 0.9; user.vpol *= 0.9; if (Math.abs(user.vaz) > 1e-5) user.az += user.vaz; if (Math.abs(user.vpol) > 1e-5) user.polar += user.vpol; }
    user.zoom = Math.max(-1.3, Math.min(1.0, user.zoom + user.vzoom)); user.vzoom *= 0.85;
    if (user.back) { const k = 1 - ease.inOut(clamp01((t - user.back.t0) / user.back.d)); user.az = user.back.az * k; user.polar = user.back.polar * k; user.zoom = user.back.zoom * k; if (k === 0) user.back = null; }
    user.polar = Math.max(-W.polar + 0.0005, Math.min(82 * deg - W.polar, user.polar));
    drift += (driftTarget * (shotNow.drift ?? 1) - drift) * 0.03;
    parallax.lerp(pointer, 0.04);
    const d = drift; // no idle breathing: a still frame costs nothing; the pointer still leans the view a touch
    { let dv = viewer.target - viewer.az; dv = Math.atan2(Math.sin(dv), Math.cos(dv)); const dt = Math.min(0.1, Math.max(0, (t - (viewer.t || t)) / 1000)); viewer.t = t; viewer.az += Math.abs(dv) < 1e-4 ? dv : dv * (1 - Math.exp(-dt / 0.3)); } // the maker's seat, eased (about 1.5 s)
    const az = W.az + viewer.az + user.az + d * 0.02 * parallax.x;
    const polar = Math.max(0.0005, W.polar + user.polar + d * 0.012 * parallax.y);
    const r = W.r * Math.exp(user.zoom);
    camera.position.set(Math.sin(polar) * Math.sin(az), Math.cos(polar), Math.sin(polar) * Math.cos(az)).multiplyScalar(r).add(W.aim);
    camera.lookAt(W.aim);
    if (camera.fov !== W.fov) { camera.fov = W.fov; camera.updateProjectionMatrix(); }
  }
  Object.assign(W, frozenShot(shotNow));
  const deg = Math.PI / 180;
  const SHOTS = {
    plan: () => ({ aim: new THREE.Vector3(-0.02, 0.0, -0.01), r: 0.82, polar: 56 * deg, az: -8 * deg, fov: 26, drift: 1 }),
    inventory: () => { // frame what is actually on the mat: centroid of the drawn parts, close enough to feel intimate
      const shown = onBench(), b = new THREE.Box3();
      if (photoHeld()) return photoShot(null);
      shown.forEach((o) => b.expandByObject(o));
      if (b.isEmpty()) return { aim: new THREE.Vector3(), r: 0.5, polar: 48 * deg, az: -14 * deg, fov: 26, drift: 1, wide: true };
      return { ...fitShot(b, 48 * deg, -14 * deg, 26), drift: 1, wide: true, orbit: { rate: 0.01, max: 2 * deg, t0: now() } }; // the parts large and centred in the clear area, from the maker's seat
    },
    build: () => SHOTS.inventory(),
    done: () => !(parts.get('plate')?.visible && parts.get('plate').userData.hd) ? finishedShot() : ({ aim: ASM.clone().add(new THREE.Vector3(0, 0.02, -0.01)), r: 0.42, polar: 58 * deg, az: 30 * deg, fov: 26, drift: 0.6, orbit: { rate: 0.05, max: 14 * deg, t0: now() } }),
  };
  // The clear part of the frame, where nothing of Bob's interface sits: the middle 70% of the width and the top 62% of
  // the height (the caption, buttons and dock fill the bottom; the camera card the top right corner).
  // every part the scene draws or is about to draw (seen on the bench), loaded or not, so the wide shot never leaves one out
  const onBench = () => [...new Set([...seenNow, ...[...parts.values()].filter((o) => o.visible)])];
  const SAFE = { x0: -0.7, x1: 0.55, y0: -0.2, y1: 0.84 }; // NDC: y up; 8%..60% from the top; right edge stops short of the camera card (x 0.58..0.98)
  const fitCam = new THREE.PerspectiveCamera(26, 1, 0.01, 12), _fc = new THREE.Vector3();
  function boxNdc(b, cam) { // the box's 8 corners on screen: their NDC bounds
    const o = { x0: 9, x1: -9, y0: 9, y1: -9 };
    for (let i = 0; i < 8; i++) { _fc.set(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z).project(cam); o.x0 = Math.min(o.x0, _fc.x); o.x1 = Math.max(o.x1, _fc.x); o.y0 = Math.min(o.y0, _fc.y); o.y1 = Math.max(o.y1, _fc.y); }
    return o;
  }
  function placeFit(aim, r, polar, az) { fitCam.position.set(Math.sin(polar) * Math.sin(az), Math.cos(polar), Math.sin(polar) * Math.cos(az)).multiplyScalar(r).add(aim); fitCam.lookAt(aim); fitCam.updateMatrixWorld(); }
  // A shot from the maker's seat that holds the box inside the clear area with a margin, centred in it.
  function fitShot(box, polar, az, fov) {
    fitCam.fov = fov; fitCam.aspect = size.w / Math.max(1, size.h); fitCam.updateProjectionMatrix();
    const seatAz = az + viewer.target, aim = box.getCenter(new THREE.Vector3()).setY(0.01), m = 0.88; // fill 88% of the clear area
    const cx = (SAFE.x0 + SAFE.x1) / 2, cy = (SAFE.y0 + SAFE.y1) / 2, hw = ((SAFE.x1 - SAFE.x0) / 2) * m, hh = ((SAFE.y1 - SAFE.y0) / 2) * m;
    let r = 0.5;
    for (let it = 0; it < 4; it++) {
      let lo = 0.08, hi = 3;
      for (let k = 0; k < 24; k++) { r = (lo + hi) / 2; placeFit(aim, r, polar, seatAz); const n = boxNdc(box, fitCam); if (n.x1 - n.x0 > 2 * hw || n.y1 - n.y0 > 2 * hh) lo = r; else hi = r; }
      r = hi; placeFit(aim, r, polar, seatAz); const n = boxNdc(box, fitCam), ox = (n.x0 + n.x1) / 2 - cx, oy = (n.y0 + n.y1) / 2 - cy;
      const h = r * Math.tan((fov * deg) / 2); // move the aim so the box's middle lands in the clear area's middle
      const right = new THREE.Vector3().setFromMatrixColumn(fitCam.matrixWorld, 0).setY(0).normalize(), fwd = new THREE.Vector3(-Math.sin(seatAz), 0, -Math.cos(seatAz));
      aim.addScaledVector(right, ox * h * fitCam.aspect).addScaledVector(fwd, oy * h / Math.cos(polar));
    }
    return { aim, r, polar, az, fov };
  }
  // Once the tracked parts come to rest, and only when the step's wide shot is on and the maker is not driving: if a
  // part sits outside the clear area, ease the shot (0.6 s) so all of them are inside it.
  function reframeIfNeeded() {
    if (cad.on || move || drag || baseShot?.macro || !(baseShot?.wide || phase === 'inventory')) return; // the wide shot (or any inventory shot) only, never a close-up
    const b = new THREE.Box3(); onBench().forEach((o) => b.union(bodyBox(o))); if (b.isEmpty()) return;
    camera.updateMatrixWorld(); const n = boxNdc(b, camera);
    if (n.x0 >= SAFE.x0 && n.x1 <= SAFE.x1 && n.y0 >= SAFE.y0 && n.y1 <= SAFE.y1) return;
    shoot(SHOTS.inventory(), 0.6, { stagger: 0.05 });
  }
  function finishedShot() { // the finished twin fills the frame: every drawn part, a slow orbit that comes to rest
    const shown = [...parts.values()].filter((o) => o.visible && o.userData.hd), b = new THREE.Box3();
    shown.forEach((o) => b.union(bodyBox(o)));
    if (b.isEmpty()) return SHOTS.inventory();
    const sph = b.getBoundingSphere(new THREE.Sphere()), aspect = Math.max(1, size.w / Math.max(1, size.h)), fov = 24;
    const r = Math.max(0.12, sph.radius * 0.9 / Math.sin(Math.min(fov / 2, Math.atan(Math.tan(fov * deg / 2) * aspect) / deg) * deg));
    return { aim: sph.center.clone().setY(Math.max(0.004, b.min.y + (b.max.y - b.min.y) * 0.4)), r, polar: 54 * deg, az: 24 * deg, fov, drift: 0.6, orbit: { rate: 0.035, max: 28 * deg, t0: now() } };
  }
  function topShot() { // frame the overhead footprint exactly ("cover")
    const a = Math.max(0.1, size.w / Math.max(1, size.h)), pw = FRAME.w * photo.scale.x, ph = FRAME.h * photo.scale.z, vh = Math.min(ph, pw / a);
    return { aim: new THREE.Vector3(0, 0, 0), r: (vh / 2) / Math.tan(14 * deg), polar: 0.0005, az: 0, fov: 28, drift: 0 };
  }

  // ---------- post ----------
  const finish = createFinish(renderer, scene, camera);
  const size = { w: 1, h: 1 };
  function resize() {
    const w = Math.max(1, container.clientWidth), h = Math.max(1, container.clientHeight);
    if (w === size.w && h === size.h) return; size.w = w; size.h = h;
    renderer.setSize(w, h, false); camera.aspect = w / h;
    camera.setViewOffset(w, h, 0, Math.round(h * 0.09), w, h); // lens shift: the subject sits at ~41% height, clear of the caption card below
    camera.updateProjectionMatrix(); finish.resize(w, h); pt?.reset?.();
  }
  const ro = new ResizeObserver(resize); ro.observe(container);

  // ---------- theme ----------
  function setTheme(t) {
    theme = t === 'dark' ? 'dark' : 'light';
    const bg = acesInverseGrey(BG[theme], EXPOSURE);
    scene.background = bg; fog.color.copy(bg);
    deskMat.color.set(theme === 'dark' ? 0x5a5550 : 0xffffff);
    Object.assign(label.style, theme === 'dark' ? { background: 'rgba(27,27,27,.86)', color: '#f2f2f2', border: '1px solid rgba(255,255,255,.12)' } : { background: 'rgba(255,255,255,.9)', color: '#141414', border: '1px solid rgba(0,0,0,.08)' });
    key.intensity = theme === 'dark' ? 0.22 : 0.3; scene.environmentIntensity = theme === 'dark' ? 0.12 : 0.16;
    pt?.updateEnvironment?.();
  }
  setTheme(theme);

  // ---------- tweens ----------
  const tweens = new Set(); let timeScale = 1; // 0 while a step's parts have no HD model: its moves land instantly, unseen
  const now = () => performance.now();
  function tween(dur, fn, e = (x) => x) {
    const d = (reduced ? dur * 0.4 : dur) * timeScale;
    return new Promise((res) => {
      if (d <= 0.002 || document.hidden) { fn(e(1), 1); res(); return; } // hidden: no frames will come, land now
      const tw = { t0: now(), d: d * 1000, fn, e, res }; tweens.add(tw);
      // hard stop: a hidden or occluded window gets no animation frames, so a timer lands every tween anyway
      tw.guard = setTimeout(() => { if (tweens.delete(tw)) { try { fn(e(1), 1); } catch {} res(); } }, d * 1000 + 500);
    });
  }
  const wait = (s) => tween(s, () => {});
  document.addEventListener('visibilitychange', () => { // covered mid-move: land every tween and the camera at once
    if (!document.hidden) { invalidate(); return; }
    for (const tw of [...tweens]) { tweens.delete(tw); clearTimeout(tw.guard); try { tw.fn(tw.e(1), 1); } catch {} tw.res(); }
    if (move) { const r = move.res; move = null; r(); }
  });
  function seat(part, o, depth = 0.0007) {
    container.dispatchEvent(new CustomEvent('twin:seat', { detail: { part } }));
    const base = o.position.y;
    return tween(0.26, (u) => { o.position.y = base - depth * Math.sin(Math.PI * u) * (1 - u); });
  }
  async function arc(o, to, { dur = 1.8, lift = 0.035, rot = [0.15, 0.85] } = {}) {
    const p0 = o.position.clone(), q0 = o.quaternion.clone();
    await tween(dur, (s) => {
      const e = ease.inOut(s);
      o.position.lerpVectors(p0, to.p, e); o.position.y += lift * Math.pow(Math.sin(Math.PI * s), 0.9);
      o.quaternion.slerpQuaternions(q0, to.q, ease.inOut(clamp01((s - rot[0]) / (rot[1] - rot[0]))));
    });
  }
  async function slide(o, to, dur = 0.8, e = ease.out, spinAxis = null, turns = 0) {
    const p0 = o.position.clone(), q0 = o.quaternion.clone();
    await tween(dur, (s) => {
      const k = e(s); o.position.lerpVectors(p0, to.p, k); o.quaternion.slerpQuaternions(q0, to.q, k);
      if (spinAxis) o.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(spinAxis, turns * 2 * Math.PI * (1 - k)));
    });
  }
  const offsetPose = (pose, d) => ({ p: pose.p.clone().add(d), q: pose.q.clone() });

  // Entrance: a part settles onto the mat where it lies (scale 0.96 to 1, opacity 0 to 1, 350 ms), its shadow growing in.
  function materials(o) { const out = []; o.traverse((m) => { if (m.isMesh) out.push(m.material); }); return out; }
  // Fades can overlap (a tracked part drops off the list and comes back a moment later). Each develop/vanish takes a
  // fresh token: the newest one takes over from the level the part had reached, and an older one never lands its
  // ending (no part left invisible while it's seen, or half see-through for good). A leaving part is 'hidden' at once,
  // so whoever sees it again just develops it, and it comes straight back from where its fade-out had got to.
  const fadeLevel = (o, mats, e) => { o.userData.appear = e; mats.forEach((m) => (m.opacity = m.userData.op * e)); o.scale.setScalar(0.96 + 0.04 * e); syncContact(o); syncGhost(o); };
  const fadeMats = (objs) => { const mats = [...new Set(objs.flatMap(materials))]; mats.forEach((m) => { m.userData.op ??= m.opacity; m.userData.tr ??= m.transparent; m.transparent = true; }); return mats; }; // the model's own opacity, kept from the first fade
  async function develop(o, delay = 0, extra = []) {
    if (o.userData.state !== 'hidden') return;
    const t = (o.userData.fade = (o.userData.fade || 0) + 1), live = () => t === o.userData.fade;
    o.userData.state = 'kit'; await wait(delay); if (!live()) return;
    const objs = [o, ...extra], mats = fadeMats(objs), from = o.visible ? clamp01(o.userData.appear ?? 1) : 0;
    objs.forEach((x) => (x.visible = true)); fadeLevel(o, mats, from);
    await tween(0.35 * (1 - from), (s) => { if (live()) fadeLevel(o, mats, from + (1 - from) * ease.out(s)); });
    if (!live()) return;
    mats.forEach((m) => { m.opacity = m.userData.op; m.transparent = m.userData.tr; }); o.scale.setScalar(1); o.userData.appear = 1; syncContact(o); syncGhost(o);
  }
  async function vanish(o, extra = []) {
    if (o.userData.state === 'hidden') return;
    const t = (o.userData.fade = (o.userData.fade || 0) + 1), live = () => t === o.userData.fade;
    o.userData.state = 'hidden';
    const objs = [o, ...extra];
    if (!o.visible) { objs.forEach((x) => (x.visible = false)); o.userData.appear = 0; return; } // still waiting to develop: nothing to fade
    const mats = fadeMats(objs), from = clamp01(o.userData.appear ?? 1);
    await tween(0.5 * from, (s) => { if (live()) fadeLevel(o, mats, from * (1 - s)); });
    if (!live()) return;
    objs.forEach((x) => (x.visible = false)); mats.forEach((m) => { m.opacity = m.userData.op; m.transparent = m.userData.tr; });
    o.scale.setScalar(1); o.userData.appear = 0; syncContact(o); syncGhost(o);
  }
  const extrasFor = (key) => (key.startsWith('jumper:') ? [jumperA[+key.split(':')[1]]] : key === 'redjumper' ? [redB] : []);

  // ---------- library parts: only HD models from library/manifest.json are ever drawn ----------
  // Manifest entry: { id, file, units?: 'm'|'mm', frame?: 'bob', anchors?: { '5V': [x, y, z] } | [{ name, pos }] }.
  // frame 'bob' (or any anchors) means the GLB is already Y-up in Bob's part frame: only units are applied.
  // Pin anchors: manifest anchors (GLB coordinates) or empty nodes named 'anchor:5V' / 'pin_5V' inside the GLB.
  const libUrl = params.get('manifest') ? new URL(params.get('manifest'), location.href).href : here('../../library/manifest.json') /* ?manifest= for look-dev only */, libDone = new Map(); let libText = '', libTimer = 0;
  const pinKey = (n) => String(n).toUpperCase().replace(/^(ANCHOR|PIN)[:_\-\s]*/, '').replace(/[^A-Z0-9.]/g, '');
  // Each model file is fetched and parsed once; every copy of the part (a 2nd MG996R, a part seen again) clones it,
  // so it appears at once instead of re-parsing megabytes. A new version of the file replaces the cached one.
  const glbs = new Map(); // file url -> { v, promise of gltf }
  function glbFor(loader, file, entry) {
    const v = String(entry.version || entry.sha256 || entry.mtime || ''), hit = glbs.get(file);
    if (hit && hit.v === v) return hit.p;
    const p = loader.loadAsync(file + '?v=' + encodeURIComponent(v));
    glbs.set(file, { v, p }); p.catch(() => { if (glbs.get(file)?.p === p) glbs.delete(file); }); // a failed load is tried again next time
    return p;
  }
  let libChain = Promise.resolve();
  function loadLibrary() { return (libChain = libChain.then(loadLibraryNow, loadLibraryNow)); } // one load at a time: overlapping loads fitted a model twice
  async function loadLibraryNow() {
    let text;
    try { const r = await fetch(libUrl, { cache: 'no-store' }); if (!r.ok) return false; text = await r.text(); } catch { return false; }
    if (text === libText) return true; libText = text;
    let manifest; try { manifest = JSON.parse(text); } catch { return true; }
    const list = (Array.isArray(manifest) ? manifest : manifest.parts || []).filter((e) => e && e.id && (e.file || e.glb));
    if (!list.some((e) => e.id === 'esp32-devkit')) list.push(ESP32);
    libIds = new Set(list.flatMap((e) => [e.id, ...(e.aliases || [])]));
    const loader = new GLTFLoader(), fresh = [];
    let failed = false;
    await Promise.all(list.map(async (entry) => {
      const sig = JSON.stringify(entry), ids = [entry.id, ...(entry.aliases || [])];
      const all = [...parts.values()].filter((o) => ids.includes(o.userData.def.id));
      const targets = libDone.get(entry.id) === sig ? all.filter((o) => !o.userData.hd) : all;
      if (!targets.length) return;
      try {
        const g = entry.make ? { scene: entry.make() } : await glbFor(loader, new URL(entry.file || entry.glb, libUrl).href, entry);
        for (const o of targets) { fitInto(o.userData.inner, g.scene.clone(true), entry); if (Array.isArray(entry.front)) o.userData.front = new THREE.Vector3(...entry.front); o.userData.hd = true; o.userData.inner.visible = true; fresh.push(o); }
        libDone.set(entry.id, sig);
      } catch (e) { failed = true; console.warn('twin: library part skipped', entry.id, e?.message); }
    }));
    if (failed) libText = '';   // the next poll tries the parts that failed again
    if (!fresh.length) { if (photo.visible && !photoHeld() && phase !== 'layout') dissolvePhoto(2.6); return true; }
    for (const o of fresh) {
      o.userData.ground = null; o.userData.leads = null;
      if (o.userData.seen) o.userData.kitPose = poseFromSeen(o, o.userData.seen); else o.userData.kitPose = kitPose(o, o.userData.def.kit);
      if (o.userData.state !== 'mounted') applyPose(o, o.userData.kitPose);
      if (o.userData.state === 'kit') { clearMark(o); o.userData.state = 'hidden'; o.visible = false; develop(o, 0, extrasFor(o.name)); } // the twin arrives: it develops in place
    }
    if (!fresh.some((o) => isMeasured(o.userData.seen))) separate([...parts.values()].filter((o) => o.userData.state !== 'hidden' || fresh.includes(o)));
    fresh.forEach(syncContact);
    if ((phase === 'inventory' || phase === 'build') && !move && !baseShot?.macro) shoot(SHOTS.inventory(), 2.6, { stagger: 0.2 }); // reframe to include it, slowly
    syncExtras(); markShadows(); updateHoles(); if (photo.visible && !photoHeld() && phase !== 'layout') dissolvePhoto(2.6);
    const vis = fresh.map((o) => o.visible); fresh.forEach((o) => (o.visible = true)); const compiled = compileFor(scene); fresh.forEach((o, i) => (o.visible = vis[i])); await compiled;
    container.dispatchEvent(new CustomEvent('twin:library', { detail: { ids: available() } }));
    return true;
  }
  function available() { return [...new Set([...parts.values()].filter((o) => o.userData.hd).map((o) => o.userData.def.id))]; }
  function pollLibrary() { clearTimeout(libTimer); libTimer = setTimeout(async () => { if (disposed) return; if (!document.hidden) await loadLibrary(); pollLibrary(); }, libText ? 3000 : 8000); } // picks up new and changed models
  // Fit a GLB into a part. Canonical models keep their own size and orientation; others get the closest
  // axis-aligned rotation to the reference box and a uniform scale. Then centre in x/z and rest on the base.
  function fitInto(inner, glb, entry = {}) {
    // Solder mask is a matte lacquer: with full specular the overhead lamp mirrors off it at a top-down view and the
    // board reads pale mint with white chips. A low specular keeps it green FR4 from straight above too.
    glb.traverse((m) => { if (m.isMesh) [].concat(m.material).forEach((x) => { if (x?.name === 'pcb_top' && 'specularIntensity' in x) { x.specularIntensity = 0.1; x.clearcoat = 0; } }); });
    const ref = new THREE.Box3().setFromObject(inner.children.length ? wrap(inner) : inner);
    if (ref.isEmpty()) ref.set(new THREE.Vector3(), new THREE.Vector3()); // a library-only part: its own frame, resting on y = 0
    const rs = ref.getSize(new THREE.Vector3()), rc = ref.getCenter(new THREE.Vector3());
    glb.position.set(0, 0, 0); glb.rotation.set(0, 0, 0); glb.scale.setScalar(1); glb.updateMatrixWorld(true);
    const canonical = entry.frame === 'bob' || !!entry.anchors || rs.lengthSq() === 0;
    if (canonical) {
      const raw = new THREE.Box3().setFromObject(glb).getSize(new THREE.Vector3());
      const unit = entry.units === 'mm' ? 0.001 : entry.units === 'cm' ? 0.01 : entry.units === 'm' ? 1 : Math.max(raw.x, raw.y, raw.z) > 1.5 ? 0.001 : 1;
      glb.scale.setScalar(unit);
    } else {
      let best = null;
      const rots = []; for (const x of [0, 1, 2, 3]) for (const y of [0, 1, 2, 3]) for (const z of [0, 1]) rots.push(new THREE.Euler(x * Math.PI / 2, y * Math.PI / 2, z * Math.PI / 2));
      for (const e of rots) {
        glb.rotation.copy(e); glb.updateMatrixWorld(true);
        const s = new THREE.Box3().setFromObject(glb).getSize(new THREE.Vector3());
        const k = (rs.x / s.x + rs.y / s.y + rs.z / s.z) / 3, err = Math.abs(Math.log(rs.x / (s.x * k))) + Math.abs(Math.log(rs.y / (s.y * k))) + Math.abs(Math.log(rs.z / (s.z * k)));
        if (!best || err < best.err - 1e-6) best = { e, k, err };
      }
      glb.rotation.copy(best.e); glb.scale.setScalar(best.k);
    }
    glb.updateMatrixWorld(true);
    const b = new THREE.Box3().setFromObject(glb), c = b.getCenter(new THREE.Vector3());
    glb.position.set(rc.x - c.x, ref.min.y - b.min.y, rc.z - c.z);
    glb.traverse((m) => { if (m.isMesh) { m.castShadow = m.receiveShadow = true; m.material = m.material.clone(); if (m.material.map) m.material.map.anisotropy = renderer.capabilities.getMaxAnisotropy(); } });
    for (const ch of [...inner.children]) inner.remove(ch);
    inner.add(glb);
    if (inner.scale.x < 0) { inner.scale.x = 1; inner.rotation.y = Math.PI; } // right-hand twin: turned, never mirrored (text stays readable)
    // pin anchors, resolved to world space on demand
    const anchors = new Map();
    glb.traverse((n) => { if (/^(anchor|pin)[:_\-\s]/i.test(n.name)) anchors.set(pinKey(n.name), () => n.getWorldPosition(new THREE.Vector3())); });
    const list = Array.isArray(entry.anchors) ? entry.anchors : Object.entries(entry.anchors || {}).map(([name, pos]) => ({ name, pos }));
    for (const a of list) { const v = a.pos || a.position || a.p || a.xyz; if (Array.isArray(v)) { const pt = new THREE.Vector3(...v); anchors.set(pinKey(a.name), () => glb.localToWorld(pt.clone())); } }
    inner.userData.anchors = anchors; inner.userData.ends = null;
  }
  const LEAD_SERVO = /^(sg90|mg996r)$/;
  const servoWire = (pin) => { const k = String(pin || '').toUpperCase(); return /GND|BROWN|BLACK|GROUND|NEG/.test(k) ? 1 : /SIG|PWM|ORANGE|YELLOW|WHITE|DATA|PULSE|CONTROL/.test(k) ? -1 : /VCC|5V|V\+|VIN|VDD|RED|POWER|PWR/.test(k) ? 0 : null; }; // the socket across the plug: orange, red, brown
  function leadSocket(o, pin) { // a servo's wire ends in the plug on its lead, lying on the mat: that socket's mouth
    if (!o || !LEAD_SERVO.test(o.userData.def?.id) || servoWire(pin) === null) return null;
    if (!o.userData.lead) ensureServoLeads(true);
    const L = o.userData.lead; if (!L || L.attached?.length) return null;
    L.a.updateMatrixWorld(true); return L.a.localToWorld(new THREE.Vector3(servoWire(pin) * PITCH, 0, 0));
  }
  function anchorOf(o, pin) { const s = leadSocket(o, pin); if (s) return s; const a = o?.userData.inner.userData.anchors; const f = a && (a.get(pinKey(pin)) || a.get(pinKey('D' + pin)) || a.get(pinKey('GPIO' + pin)) || a.get(pinKey('PIN' + pin)) || a.get(pinKey(String(pin).replace(/^\s*(GPIO|IO)[\s_-]*/i, 'D')))); return f ? f() : null; }
  function syncExtras() { // the second housing of each jumper wears the same model as the first
    const pairs = [[parts.get('redjumper'), redB], ...jumperA.map((a, i) => [parts.get(`jumper:${i}`), a])];
    for (const [src, dst] of pairs) {
      if (!src.userData.hd || dst.userData.hd) continue; dst.remove(dst.children[0]); const c = src.userData.inner.clone(true); c.visible = true; dst.add(c); dst.userData.hd = true;
      // the HD model has its own size: rest it on the mat again (its kitPose came from the placeholder, 8 mm into the mat)
      dst.updateMatrixWorld(true); const b = new THREE.Box3().setFromObject(dst, true);
      if (!b.isEmpty() && dst.parent === scene) { dst.position.y += surface(dst.position.x, dst.position.z) + 0.00005 - b.min.y; dst.updateMatrixWorld(true); dst.userData.kitPose = { p: dst.position.clone(), q: dst.quaternion.clone() }; }
    }
  }
  function compileFor(root) { // compile into the composer's target (linear, no tone map), as the real frame renders
    const rt = renderer.getRenderTarget(); renderer.setRenderTarget(finish.composer.readBuffer);
    const p = renderer.compileAsync(root, camera, scene); renderer.setRenderTarget(rt); return p.catch(() => {});
  }
  function wrap(inner) { const g = new THREE.Group(); g.add(inner.clone(true)); g.children[0].scale.set(1, 1, 1); g.updateMatrixWorld(true); return g; }

  // ---------- step actions ----------
  const partKey = (s) => {
    const kind = { plate: 'plate', bracket: 'bracket', motor: 'motor', wheel: 'wheel', driver: 'driver', battery: 'battery', pi: 'pi', screw: 'screw', cable: 'cable', jumper: 'jumper' }[s.part] || s.part;
    return { kind, side: s.side || 'left' };
  };
  function focusOf(kind, side) {
    const sx = side === 'right' ? 1 : -1, A = ASM;
    switch (kind) {
      case 'plate': return A.clone().add(new THREE.Vector3(0, 0.01, 0.01));
      case 'battery': return parts.get('battery').userData.mountPose.p.clone().lerp(A, 0.5).setY(0.015);
      case 'bracket': case 'motor': return A.clone().add(new THREE.Vector3(sx * 0.04, 0.026, 0.03));
      case 'screw': return A.clone().add(new THREE.Vector3(sx * 0.03, 0.032, 0.014));
      case 'wheel': return A.clone().add(new THREE.Vector3(sx * 0.055, 0.03, 0.032));
      case 'driver': return A.clone().add(new THREE.Vector3(0, 0.014, 0.024));
      case 'cable': return terminalHole(side, 0).add(new THREE.Vector3(sx * 0.004, 0.002, -0.008));
      case 'pi': return A.clone().add(new THREE.Vector3(0, 0.02, -0.06));
      case 'jumper': return parts.get('pi').localToWorld(parts.get('pi').userData.gpio(0, 6));
      case 'macro': return targetHole(side).add(new THREE.Vector3(0, 0.003, 0));
      default: return A.clone();
    }
  }
  function shotFor(sc, kind, side) {
    const sx = side === 'right' ? 1 : -1, aim = focusOf(kind, side);
    const az = { bracket: 30, motor: 34, screw: -24, wheel: 46, cable: 42, jumper: 58, pi: 30, driver: 20, plate: 18, battery: 10 }[kind] ?? 24;
    switch (sc.shot) {
      case 'top': return { aim: ASM.clone().add(new THREE.Vector3(0.03, 0, 0)), r: 0.62, polar: 0.0005, az: 0, fov: 26, drift: 0 };
      case 'close': return { aim, r: kind === 'jumper' ? 0.085 : kind === 'cable' ? 0.12 : 0.2, polar: (kind === 'jumper' ? 52 : 48) * deg, az: sx * az * deg, fov: kind === 'jumper' ? 22 : 24, drift: 0.5 };
      case 'orbit': return { aim, r: 0.34, polar: 52 * deg, az: sx * az * deg, fov: 26, drift: 0.4, orbit: { rate: (sx < 0 ? 1 : -1) * 0.08, max: 20 * deg, t0: now() } };
      default: return { aim: ASM.clone().add(new THREE.Vector3(0.02, 0.01, 0)), r: 0.56, polar: 52 * deg, az: 22 * deg, fov: 26, drift: 1 };
    }
  }

  function targetHole(target) { // 'arduino-uno:5V' | 'raspberry-pi-5:11'
    const [id, pin = '5V'] = String(target || 'arduino-uno:5V').split(':');
    const host = parts.get(id === 'raspberry-pi-5' ? 'pi' : 'arduino'), anchored = anchorOf(host, pin);
    if (anchored) return anchored;
    if (id === 'raspberry-pi-5') { const pi = parts.get('pi'), n = Math.max(1, Math.min(40, parseInt(pin.replace(/\D/g, ''), 10) || 11)); return pi.localToWorld(pi.userData.gpio((n + 1) % 2, Math.floor((n - 1) / 2))); }
    return parts.get('arduino').localToWorld(unoHole(pin));
  }
  // A jumper's two working points in its own frame: the pin tip and where the cable leaves the housing.
  // From the model's anchors ("tip", "wire") when it has them, else from its bounds.
  function jumperEnds(o) {
    const inner = o.userData.inner; if (inner.userData.ends) return inner.userData.ends;
    const sv = { p: o.position.clone(), q: o.quaternion.clone() }; o.position.set(0, 0, 0); o.quaternion.identity(); o.updateMatrixWorld(true);
    const b = new THREE.Box3().setFromObject(inner), tip = anchorOf(o, 'tip'), wire = anchorOf(o, 'wire');
    const ends = { tip: tip || new THREE.Vector3(0, b.min.y, 0), wire: wire || new THREE.Vector3(0, b.max.y, 0) };
    o.position.copy(sv.p); o.quaternion.copy(sv.q); o.updateMatrixWorld(true);
    return (inner.userData.ends = ends);
  }
  async function plugMale(target) {
    const h = parts.get('redjumper'), hole = targetHole(target), q = new THREE.Quaternion();
    const tip = jumperEnds(h).tip, seatY = hole.y - tip.y - 0.0068; // 6.8 mm of pin goes into the socket
    hole.x -= tip.x; hole.z -= tip.z; // the model's pin tip need not sit on its origin
    if (h.userData.state === 'mounted') { await arc(h, h.userData.kitPose, { dur: 0.9, lift: 0.02 }); }
    await arc(h, { p: new THREE.Vector3(hole.x, seatY + 0.0062 + 0.011, hole.z), q }, { dur: 2.0, lift: 0.04, rot: [0.08, 0.7] });
    await slide(h, { p: new THREE.Vector3(hole.x, seatY + 0.0062 + 0.0022, hole.z), q }, 0.7, ease.inOut);
    const y = h.position.y; // the hesitation: a breath, a hair of lateral correction
    await tween(0.42, (u) => { h.position.x = hole.x + 0.00018 * Math.sin(u * Math.PI * 2) * (1 - u); h.position.y = y + 0.0003 * Math.sin(u * Math.PI); });
    h.position.x = hole.x;
    await tween(0.34, (u) => { h.position.y = y + (seatY - 0.00035 - y) * (u * u); });
    container.dispatchEvent(new CustomEvent('twin:seat', { detail: { part: 'jumper' } }));
    await tween(0.3, (u) => { h.position.y = seatY - 0.00035 * (1 - ease.out(u)); });
    h.position.y = seatY; h.userData.state = 'mounted';
  }
  async function act(sc, kind, side) {
    if (kind === 'jumper' && sc.target) return plugMale(sc.target);
    const key = ['plate', 'driver', 'battery', 'pi'].includes(kind) ? kind : `${kind}:${side}`;
    const o = parts.get(key);
    const replay = async (x) => { if (x.userData.state === 'mounted') { await arc(x, x.userData.kitPose, { dur: 0.8, lift: 0.02 }); x.userData.state = 'kit'; } };
    if (kind === 'screw') {
      const screws = [0, 1].map((i) => parts.get(`screw:${side}:${i}`));
      await Promise.all(screws.map(async (s, i) => {
        await replay(s); await wait(i * 0.45);
        const m = s.userData.mountPose, axis = new THREE.Vector3(0, -1, 0).applyQuaternion(m.q);
        await arc(s, offsetPose(m, axis.clone().multiplyScalar(-0.03)), { dur: 1.3, lift: 0.03, rot: [0.1, 0.7] });
        await slide(s, offsetPose(m, axis.clone().multiplyScalar(-0.022)), 0.35, ease.inOut);
        const p0 = s.position.clone();
        await tween(1.5, (u) => { const k = ease.inOut(u); s.position.lerpVectors(p0, m.p, k); s.quaternion.copy(m.q).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -k * Math.PI * 2 * 7)); });
        s.quaternion.copy(m.q); s.userData.state = 'mounted'; await seat('screw', s, 0.0002);
      }));
      return;
    }
    if (kind === 'cable') {
      const tip = leadTip[side]; if (tip.state === 'seated') { tip.state = 'loose'; }
      const hole = terminalHole(side, 0).lerp(terminalHole(side, 1), 0.5), dIn = new THREE.Vector3(side === 'right' ? -1 : 1, 0, 0);
      const p0 = tip.p.clone(), d0 = tip.d.clone(); tip.anim = true;
      const pre = hole.clone().addScaledVector(dIn, -0.018);
      await tween(1.6, (s) => { const e = ease.inOut(s); tip.p.lerpVectors(p0, pre, e); tip.p.y += 0.02 * Math.sin(Math.PI * s); tip.d.copy(d0).lerp(dIn, e).normalize(); });
      await tween(0.7, (s) => tip.p.lerpVectors(pre, hole.clone().addScaledVector(dIn, 0.004), ease.out(s)));
      tip.anim = null; tip.state = 'seated'; tip.d.copy(dIn);
      container.dispatchEvent(new CustomEvent('twin:seat', { detail: { part: 'cable' } }));
      await wait(0.35); return;
    }
    if (kind === 'jumper') {
      const drv = parts.get('driver'), pi = parts.get('pi'), top = drv.userData.top ?? DRIVER_STANDOFF + 0.0016;
      const gp = [[0, 5], [0, 6], [0, 7], [1, 7]];
      const plugOnto = async (h, pin, delay) => {
        await wait(delay);
        const q = new THREE.Quaternion(), down = { p: pin, q };
        await arc(h, offsetPose(down, new THREE.Vector3(0, 0.016, 0)), { dur: 1.2, lift: 0.025, rot: [0.05, 0.6] });
        await slide(h, down, 0.55, ease.inOut); await seat('jumper', h, 0.0004);
      };
      await Promise.all([0, 1, 2, 3].map((i) => plugOnto(jumperA[i], drv.localToWorld(new THREE.Vector3(BOARD * 0 + (0.009 - 0.00635 + i * 0.00254), top + 0.0026, 0.0164)), i * 0.22)));
      await Promise.all([0, 1, 2, 3].map((i) => plugOnto(parts.get(`jumper:${i}`), pi.localToWorld(pi.userData.gpio(...gp[i]).add(new THREE.Vector3(0, -0.0058, 0))), (3 - i) * 0.3)));
      [0, 1, 2, 3].forEach((i) => (parts.get(`jumper:${i}`).userData.state = 'mounted'));
      return;
    }
    if (!o) return wait(1.0);
    if (sc.action === 'inspect') return wait(2.4);
    await replay(o);
    const m = o.userData.mountPose;
    if (sc.action === 'attach' && kind === 'motor') {
      const inward = new THREE.Vector3(side === 'right' ? -1 : 1, 0, 0);
      await arc(o, offsetPose(m, inward.clone().multiplyScalar(0.03)), { dur: 1.9, lift: 0.04 });
      await slide(o, m, 0.9, ease.inOut);
    } else if (sc.action === 'attach' && kind === 'wheel') {
      const out = new THREE.Vector3(side === 'right' ? 1 : -1, 0, 0);
      await arc(o, offsetPose(m, out.clone().multiplyScalar(0.035)), { dur: 2.0, lift: 0.05, rot: [0.1, 0.75] });
      await slide(o, m, 1.0, ease.inOut, new THREE.Vector3(1, 0, 0), 0.5);
    } else if (kind === 'pi' || kind === 'driver') {
      await arc(o, offsetPose(m, new THREE.Vector3(0, 0.03, 0)), { dur: 1.9, lift: 0.04 });
      await slide(o, m, 0.8, ease.inOut);
    } else {
      await arc(o, m, { dur: sc.action === 'flip' ? 2.4 : 2.0, lift: sc.action === 'flip' ? 0.07 : kind === 'battery' ? 0.02 : 0.04 });
    }
    o.userData.state = 'mounted'; await seat(kind, o);
  }

  let busy = Promise.resolve();
  const serial = (fn) => { // one step at a time; a failing or stuck step never blocks the ones after it
    const run = busy.then(fn, fn);
    busy = Promise.race([run, new Promise((r) => setTimeout(r, 30000))]).catch((e) => console.warn('twin: step failed', e?.message || e));
    return run.catch((e) => console.warn('twin: step failed', e?.message || e));
  };
  function macroShot(target) {
    const aim = targetHole(target).add(new THREE.Vector3(0, 0.006, -0.002)); // mid-housing: the seated jumper, its pin row and the 5V silkscreen in one frame
    return { aim, r: 0.115, polar: 40 * deg, az: 200 * deg, fov: 20, drift: 0.3, macro: true, orbit: { rate: 0.03, max: 9 * deg, push: 0.16, t0: now() } };
  }
  function aimMacroLight(p) { macro.position.copy(p).add(new THREE.Vector3(-0.05, 0.075, 0.06)); macro.target.position.copy(p); macro.target.updateMatrixWorld(); }
  function stepShown(sc, kind, side) { // a close-up only when its parts have HD models; otherwise hold the bench shot
    const hd = (k) => !!parts.get(k)?.userData.hd;
    const onPlate = ['pi', 'driver', 'battery', 'bracket', 'motor', 'wheel', 'screw', 'cable'].includes(kind);
    if (onPlate && !(hd('plate') && parts.get('plate').visible)) return false; // never mount onto a plate that isn't on the bench: it would float
    if (kind === 'jumper' && sc.target) return hd('redjumper') && hd(String(sc.target).startsWith('raspberry') ? 'pi' : 'arduino');
    if (kind === 'jumper') return hd('jumper:0');
    if (kind === 'cable') return hd(`motor:${side}`) && hd('driver');
    if (kind === 'screw') return hd(`screw:${side}:0`);
    return hd(['plate', 'driver', 'battery', 'pi'].includes(kind) ? kind : `${kind}:${side}`);
  }
  function stepPart(kind, side) { // the detected part a step is about, if inventory saw it
    const keys = kind === 'screw' ? [...parts.keys()].filter((k) => k.startsWith(`screw:${side}`) || k.startsWith('screw:')) : [['plate', 'driver', 'battery', 'pi'].includes(kind) ? kind : `${kind}:${side}`];
    return keys.map((k) => parts.get(k)).find((o) => o && seenNow.includes(o)) || seenNow.find((o) => o.userData.def.id === parts.get(keys[0])?.userData.def.id);
  }
  // Every playStep call takes a number. A queued step that is no longer the newest (a fast Next) lands instantly in its
  // end state: the wire in place, the part mounted, no hand, no camera move. Only the newest step is shown.
  let stepSeq = 0;
  async function playStep(step) {
    const mine = ++stepSeq;
    return serial(async () => {
      const skipped = mine !== stepSeq;
      if (!skipped) { stopPT(); cadGive(null); } // a new step takes the camera back
      const sc = step?.scene; if (benchScan && !skipped) fadeScan();
      wireHint = step?.say || '';
      if (!sc || !sc.part) { if (skipped) return; await shoot(SHOTS.build(), 1.6); await wait(1.0); settle(); return; }
      const [tid, tpin] = String(sc.target || '').split(':'), kit = /^(plate|bracket|motor|wheel|driver|battery|pi|screw|cable|jumper)$/.test(sc.part), lib = !kit && (drawn(sc.part) || drawn(tid));
      for (const o of parts.values()) releaseHold(o); // the last step's demonstration gives way to what the camera sees
      if (skipped) {
        if (lib) { const host = drawn(tid) || lib, pin = tpin || sc.pin, at = closeShot(host, pin).aim.clone(); await handLib(sc, host, pin, at, true).catch((e) => console.warn('twin: skipped step', e?.message || e)); return; }
        const { kind, side } = partKey(sc); timeScale = 0; try { await act(sc, kind, side); } finally { timeScale = 1; } return;
      }
      if (lib) { // a library part: a hand shows the step at the exact pin, then the camera pushes in on it and holds
        const host = drawn(tid) || lib, pin = tpin || sc.pin, shot = closeShot(host, pin);
        hideLabel();
        if (hands && !reduced) { try { await handLib(sc, host, pin, shot.aim.clone()); } catch (e) { console.warn('twin: hand step', e?.message || e); } }
        else if (baseShot?.macro && baseShot.aim.distanceTo(shot.aim) > 0.04) { macroTarget = 0; await shoot(SHOTS.inventory(), reduced ? 0 : 1.4, { stagger: 0.1 }); } // the last step's close-up pulls back wide first
        if (pin) shot.aim = anchorOf(host, pin) || shot.aim; // the pin may have been carried with its board
        baseShot = shot; macroTarget = 1; aimMacroLight(shot.aim);
        if (hands && !reduced) { await shoot(shot, 2.4, { stagger: 0.22 }); await wait(1.6); macroTarget = 0; await shoot(SHOTS.inventory(), 2.0, { stagger: 0.1 }); settle(); return; } // push in, hold, then back
        await shoot(shot, reduced ? 0 : 2.4, { stagger: 0.22 }); return;
      }
      const { kind, side } = partKey(sc);
      const ps = photoHeld() && !stepShown(sc, kind, side) ? stepPart(kind, side)?.userData.seen : null;
      const shot = !stepShown(sc, kind, side) ? (photoHeld() ? photoShot(ps) : SHOTS.build()) : sc.target && kind === 'jumper' ? macroShot(sc.target) : shotFor(sc, kind, side);
      if (photo.visible) photoFocus(ps, ps ? 1 : 0);
      baseShot = shot; hideLabel();
      const cam = shoot(shot, shot.macro ? 3.4 : 1.8, { stagger: shot.macro ? 0.3 : 0.12 }); macroTarget = shot.macro ? 1 : 0;
      if (shot.macro) aimMacroLight(shot.aim);
      if (!stepShown(sc, kind, side)) { // unseen parts keep the build state in step, instantly; a part on the bench stays where it lies
        const own = parts.get(['plate', 'driver', 'battery', 'pi'].includes(kind) ? kind : `${kind}:${side}`);
        if (!own?.visible) { timeScale = 0; try { await act(sc, kind, side); } finally { timeScale = 1; } }
        await cam; return;
      }
      await wait(reduced ? 0 : 0.7);
      if (hands && !reduced) { await cam; await handKit(sc, kind, side).catch((e) => console.warn('twin: hand step', e?.message || e)); }
      else { await act(sc, kind, side); await cam; }
      await wait(0.4);
      settle();
    });
  }

  // A step check names what it is looking at: fly into a sharp macro of that part, framed like the check's zoom box.
  // focus({ part: 'raspberry-pi-5', pin: '1' }) | focus({ part: 'mg996r', box: { x, y, w, h } (0..1 of the overhead) })
  // focus('raspberry-pi-4:1' | 'pca9685:SDA' | 'mg996r', opts) or focus({ part, pin, box }): a framed close-up; false if
  // the part is not on the bench. The brain calls this for "can you zoom in here".
  function focus(target, opts = {}) {
    let { part, pin, box } = typeof target === 'string' ? { part: target.split(':')[0], pin: target.split(':').slice(1).join(':') || null } : target || {};
    if (opts.box) box = opts.box;
    if (!drawn(part)) return Promise.resolve(false);
    return serial(async () => {
      const o = drawn(part);
      if (!o) return false; // nothing drawn to look at: hold the shot, Bob's caption carries it
      stopPT(); cadGive(null); const shot = closeShot(o, pin, box);
      baseShot = shot; hideLabel(); macroTarget = 1; aimMacroLight(shot.aim);
      await shoot(shot, reduced ? 0 : 2.2, { stagger: 0.2 }); return true;
    });
  }
  const drawn = (ref) => ref && [...parts.values()].find((x) => (x.userData.key === ref || x.userData.def.id === ref) && x.visible && x.userData.hd);
  function bodyCentre(o) { const b = bodyBox(o); return { c: b.getCenter(new THREE.Vector3()), span: b.getSize(new THREE.Vector3()).length() }; }
  // A close shot of a part: the named pin (manifest anchor), else the check's zoom box, else the body.
  function closeShot(o, pin, box) {
    const id = o.userData.def.id;
    let aim = pin ? anchorOf(o, pin) || (/^(arduino-uno|raspberry-pi-5)$/.test(id) ? targetHole(`${id}:${pin}`) : null) : null, span = pin ? 0.016 : 0;
    if (!aim && box) { const F = frameSize(); aim = new THREE.Vector3((clamp01(box.x + box.w / 2) - 0.5) * F.w, 0.006, (clamp01(box.y + box.h / 2) - 0.5) * F.h); span = Math.max(box.w * F.w, box.h * F.h); }
    // Framed with fitShot, so the subject sits in the clear area (above the caption, left of the camera card). A pin:
    // about a third of the part's long side in frame round it (the header end, the edge, the corner). The whole part:
    // all of it, with a margin.
    const body = bodyBox(o), long = Math.max(...body.getSize(new THREE.Vector3()).toArray());
    let b;
    if (aim) { const h = Math.max(0.012, pin ? 0.3 * long : span) / 2; b = new THREE.Box3(aim.clone().add(new THREE.Vector3(-h, -0.002, -h)), aim.clone().add(new THREE.Vector3(h, 0.002, h))); }
    else b = body;
    const fov = 22, f = fitShot(b, 44 * deg, W.az, fov);
    return { ...f, r: Math.max(0.05, f.r), drift: 0.3, macro: true, orbit: { rate: 0.015, max: 5 * deg, push: 0.06, t0: now() } };
  }
  // Inventory tour: the camera sweeps across the parts one by one in the order Bob names them, then back out wide.
  // tour(['raspberry-pi-4', 'mg996r#2', ...]) -> resolves when it is back on the wide shot
  function tour(keys = []) {
    return serial(async () => {
      for (const k of keys) {
        const o = drawn(k); if (!o) continue;
        const { c, span } = bodyCentre(o);
        await shoot({ aim: c, r: Math.max(0.14, span * 2.4), polar: 46 * deg, az: W.az + 4 * deg, fov: 26, drift: 0.5, orbit: { rate: 0.012, max: 3 * deg, t0: now() } }, 1.6, { stagger: 0.12 });
        await wait(1.1);
      }
      await shoot(SHOTS.inventory(), 1.8, { stagger: 0.1 });
    });
  }

  // ---------- phases ----------
  let phase = 'plan';
  function setPhase(p) {
    phase = p; stopPT(); macroTarget = 0; hideLabel();
    if (p === 'plan') return shoot(SHOTS.plan(), 2.6);
    if (p === 'layout') { photoMat.uniforms.uReveal.value = 0; return shoot(topShot(), 2.4, { stagger: 0.2 }); }
    if (p === 'inventory') return shoot(SHOTS.inventory(), 2.6, { stagger: 0.15 });
    if (p === 'build') return serial(async () => { if (!photoHeld()) dissolvePhoto(); await shoot(SHOTS.build(), 2.4); settle(); });
    if (p === 'done') return serial(async () => { // the finished twin, not the bench photo (the photo stays only if nothing is drawn)
      const any = [...parts.values()].some((o) => o.visible && o.userData.hd);
      if (!any && photoHeld()) { photoFocus(null, 0); await shoot(photoShot(null), 2.6); return; }
      if (photo.visible) photoFocus(null, 0); dissolvePhoto(2.0); await shoot(SHOTS.done(), 2.6);
    });
    return Promise.resolve();
  }

  let photoGen = 0;
  async function showCapture(url) {
    if (!url) return;
    const gen = ++photoGen;
    const t = await new Promise((res) => texLoader.load(url, res, undefined, () => res(null)));
    if (!t) return;
    if (gen !== photoGen) { t.dispose(); return; }   // a newer capture arrived first
    t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    photoMat.uniforms.map.value?.dispose?.(); photoMat.uniforms.map.value = t;
    const a = t.image.width / t.image.height; captureAspect = a; photo.scale.set(1, 1, (FRAME.w / a) / FRAME.h);
    if (frameM) { frameM.h = frameM.w / a; photo.scale.set(frameM.w / FRAME.w, 1, frameM.h / FRAME.h); }
    photo.visible = true; photoMat.uniforms.uReveal.value = 0; stopPT(); for (const o of ghosts.keys()) syncGhost(o);
    await tween(0.6, (s) => (photoMat.uniforms.uOpacity.value = s));
  }
  function dissolvePhoto(dur = 2.2) {
    if (!photo.visible) return Promise.resolve();
    const gen = photoGen;
    return tween(dur, (s) => { if (gen === photoGen) photoMat.uniforms.uReveal.value = ease.inOut(s); }).then(() => { if (gen !== photoGen) return; photo.visible = false; photoMat.uniforms.uOpacity.value = 0; for (const o of ghosts.keys()) syncGhost(o); });
  }
  async function flyIn() {
    stopPT();
    if (photo.visible && !move) await shoot(topShot(), 0.0);
    const d = photoHeld() ? Promise.resolve() : dissolvePhoto(2.6);
    await shoot(SHOTS.build(), reduced ? 0 : 3.6, { stagger: 0.28 });
    await d; phase = 'build'; settle();
  }

  // ESP32 dev board (30-pin ESP32-WROOM-32 DevKit, 51.5 x 28 mm, standing on its own pins): built here, in metres, long
  // axis along x with the antenna at +x and the USB socket at -x. Pin rows are 25.4 mm apart at 2.54 mm pitch.
  const ESP = { l: 0.0515, w: 0.028, t: 0.0016, y: 0.0085, row: 0.0127, pin: (k) => (7 - k) * 0.00254 };
  function esp32Model() {
    const g = new THREE.Group(), T = ESP.y + ESP.t, mmm = (v) => v / 1000, PX = 40;          // canvas pixels per millimetre
    const LEFT = ['EN', 'VP', 'VN', 'D34', 'D35', 'D32', 'D33', 'D25', 'D26', 'D27', 'D14', 'D12', 'D13', 'GND', 'VIN'];
    const RIGHT = ['D23', 'D22', 'TX0', 'RX0', 'D21', 'D19', 'D18', 'D5', 'TX2', 'RX2', 'D4', 'D2', 'D15', 'GND', '3V3'];
    const tex = (c) => { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
    const canvas = (wmm, dmm) => { const c = document.createElement('canvas'); c.width = Math.round(wmm * PX); c.height = Math.round(dmm * PX); return c; };
    // everything below is placed in millimetres: x along the board (antenna at +x), z across it, y0 = height above the board
    const add = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(mmm(x), y, mmm(z)); g.add(m); return m; };
    const box = (w, h, d, mat, x, z, y0 = 0) => add(new THREE.BoxGeometry(mmm(w), mmm(h), mmm(d)), mat, x, T + mmm(y0 + h / 2), z);
    const plate = (c, wmm, dmm, x, z, y0, mat) => { const m = add(new THREE.PlaneGeometry(mmm(wmm), mmm(dmm)).rotateX(-Math.PI / 2), mat, x, T + mmm(y0), z); m.renderOrder = 1; return m; };
    const mat = (o) => new THREE.MeshPhysicalMaterial(o);
    const mask = mat({ color: 0x101214, roughness: 0.6, specularIntensity: 0.25 }), chip = mat({ color: 0x141517, roughness: 0.42, specularIntensity: 0.4 });
    const tin = M.tin, gold = M.gold, steel = M.steel, plastic = M.header;
    const cer = mat({ color: 0xb49a70, roughness: 0.65 }), tant = mat({ color: 0xd29a2c, roughness: 0.5 }), brown = mat({ color: 0x5a3a16, roughness: 0.6 });

    // --- the board: rounded corners, four mounting holes, printed top (traces, pads, white silk labels)
    const L = 51.5, W = 28, R = 1.4, hole = [[-23.4, -11.3], [-23.4, 11.3], [23.4, -11.3], [23.4, 11.3]];
    const sh = new THREE.Shape(); sh.moveTo(-L / 2 + R, -W / 2); sh.lineTo(L / 2 - R, -W / 2); sh.absarc(L / 2 - R, -W / 2 + R, R, -Math.PI / 2, 0); sh.lineTo(L / 2, W / 2 - R);
    sh.absarc(L / 2 - R, W / 2 - R, R, 0, Math.PI / 2); sh.lineTo(-L / 2 + R, W / 2); sh.absarc(-L / 2 + R, W / 2 - R, R, Math.PI / 2, Math.PI); sh.lineTo(-L / 2, -W / 2 + R); sh.absarc(-L / 2 + R, -W / 2 + R, R, Math.PI, 1.5 * Math.PI);
    for (const [hx, hz] of hole) { const h = new THREE.Path(); h.absarc(hx, -hz, 1.5, 0, Math.PI * 2, true); sh.holes.push(h); }
    const body = new THREE.Mesh(new THREE.ExtrudeGeometry(sh, { depth: ESP.t * 1000, bevelEnabled: false, curveSegments: 20 }).rotateX(-Math.PI / 2).scale(0.001, 0.001, 0.001), mask);
    body.position.y = ESP.y - 0.00001; g.add(body);
    const c = canvas(L, W), x = c.getContext('2d'), X = (v) => (v + L / 2) * PX, Z = (v) => (v + W / 2) * PX;
    x.beginPath(); x.roundRect(0, 0, c.width, c.height, R * PX); x.clip();                 // the print stops at the rounded corners
    x.fillStyle = '#131518'; x.fillRect(0, 0, c.width, c.height);
    x.strokeStyle = '#1e2329'; x.lineCap = 'round'; x.lineJoin = 'round';                 // copper under the mask: a shade lighter
    for (let k = 0; k < 15; k++) for (const s of [-1, 1]) {
      const px = (7 - k) * 2.54, tx = k < 8 ? 2 + k * 1.27 : px, w = k % 3 === 0 ? 0.42 : 0.24;
      x.lineWidth = w * PX; x.beginPath(); x.moveTo(X(px), Z(s * 12.7)); x.lineTo(X(px), Z(s * 11.2)); x.lineTo(X(tx), Z(s * 9.9)); if (k < 8) x.lineTo(X(tx), Z(s * 9.1)); else x.lineTo(X(tx + s * 1.2), Z(s * 7.4)); x.stroke();
    }
    x.lineWidth = 0.3 * PX; for (const [x0, z0, x1, z1] of [[-20, -2.6, -15.2, -2.6], [-20, 2.6, -17, 2.6], [-17, 2.6, -17, 4.2], [-9.8, -4.5, -5, -4.5], [-5, -4.5, -2, -7.2], [-10, 4.2, -8.3, 4.2], [-4.6, 4.5, 0.6, 4.5], [-12.5, -7.2, -12.5, -9], [-12.5, -9, -19, -9], [-7.5, -0.3, 0.6, -0.3], [-19.5, 0.9, -19.5, 6.2]]) { x.beginPath(); x.moveTo(X(x0), Z(z0)); x.lineTo(X(x1), Z(z1)); x.stroke(); }
    x.fillStyle = '#1e2329'; for (const [vx, vz] of [[-15.2, -2.6], [-5, -4.5], [-8.3, 4.2], [-19, -9], [-2, 7.6], [-3.2, -1.8], [-16.4, 7.6], [-9.2, 8.4], [-19.5, 6.2]]) { x.beginPath(); x.arc(X(vx), Z(vz), 0.32 * PX, 0, 7); x.fill(); }
    const pad = (cx, cz, w, d, col = '#c9a94f') => { x.fillStyle = col; x.fillRect(X(cx) - w * PX / 2, Z(cz) - d * PX / 2, w * PX, d * PX); };
    for (let k = 0; k < 15; k++) for (const s of [-1, 1]) {                                // header pads: gold ring, drilled hole
      const cx = X((7 - k) * 2.54), cz = Z(s * 12.7);
      x.fillStyle = '#c9a94f'; x.beginPath(); x.arc(cx, cz, 0.9 * PX, 0, 7); x.fill(); x.fillStyle = '#0a0b0c'; x.beginPath(); x.arc(cx, cz, 0.45 * PX, 0, 7); x.fill();
    }
    for (let k = 0; k < 14; k++) for (const s of [-1, 1]) pad(2 + k * 1.27, s * 9.25, 0.75, 1.3);   // the module's castellated pads
    for (let k = 0; k < 10; k++) pad(0.1, -5.715 + k * 1.27, 1.3, 0.75);
    x.fillStyle = '#eceeee'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = `600 ${Math.round(0.82 * PX)}px Helvetica, Arial, sans-serif`;
    for (let k = 0; k < 15; k++) { x.fillText(LEFT[k], X((7 - k) * 2.54), Z(-10.75)); x.fillText(RIGHT[k], X((7 - k) * 2.54), Z(10.75)); }
    x.font = `700 ${Math.round(0.95 * PX)}px Helvetica, Arial, sans-serif`; x.fillText('ESP32 DEVKIT V1', X(-13.3), Z(0.15)); x.fillText('EN', X(-22.4), Z(-5.2)); x.fillText('BOOT', X(-22.2), Z(5.2));
    x.strokeStyle = '#eceeee'; x.lineWidth = 0.12 * PX;                                    // silk outlines round the parts
    for (const [ox, oz, ow, od] of [[-13.6, 4.6, 7.4, 4.3], [-12.5, -4.6, 5.8, 5.8], [-6.2, 4.6, 4.2, 2.4], [-22.6, -8.3, 5.2, 4], [-22.6, 8.3, 5.2, 4]]) x.strokeRect(X(ox) - ow * PX / 2, Z(oz) - od * PX / 2, ow * PX, od * PX);
    x.beginPath(); x.moveTo(X(19.4), Z(-9.4)); x.lineTo(X(19.4), Z(9.4)); x.stroke();
    x.globalCompositeOperation = 'destination-out';                                        // corners and mounting holes are cut out
    for (const [hx, hz] of hole) { x.beginPath(); x.arc(X(hx), Z(hz), 1.5 * PX, 0, 7); x.fill(); }
    x.globalCompositeOperation = 'source-over'; x.strokeStyle = '#c9a94f'; x.lineWidth = 0.35 * PX; for (const [hx, hz] of hole) { x.beginPath(); x.arc(X(hx), Z(hz), 1.75 * PX, 0, 7); x.stroke(); }
    const top = mat({ map: tex(c), roughness: 0.5, specularIntensity: 0.1, alphaTest: 0.5 }); top.name = 'pcb_top';
    plate(c, L, W, 0, 0, 0.02, top);

    // --- pin headers: a plastic block per pin under the board, a gold square pin through it, a solder cone and pin tip on top
    const blockG = new THREE.BoxGeometry(mmm(2.44), mmm(2.5), mmm(2.44)), pinG = new THREE.BoxGeometry(mmm(0.64), ESP.y, mmm(0.64)), tipG = new THREE.BoxGeometry(mmm(0.64), mmm(1.5), mmm(0.64));
    const coneG = new THREE.CylinderGeometry(mmm(0.34), mmm(0.86), mmm(0.75), 14);
    for (let k = 0; k < 15; k++) for (const s of [-1, 1]) {
      const px = (7 - k) * 2.54, pz = s * 12.7;
      add(blockG, plastic, px, ESP.y - mmm(1.25), pz); add(pinG, gold, px, ESP.y / 2, pz); add(coneG, tin, px, T + mmm(0.375), pz); add(tipG, gold, px, T + mmm(0.75), pz);
    }

    // --- the ESP-WROOM-32 module: its own thin board, gold castellations, the shield can with its etched label, the antenna
    box(25.5, 0.8, 18, mat({ color: 0x0e1012, roughness: 0.55 }), 13, 0);
    for (let k = 0; k < 14; k++) for (const s of [-1, 1]) box(0.7, 0.82, 0.45, gold, 2 + k * 1.27, s * 9.0, 0.01);
    for (let k = 0; k < 10; k++) box(0.45, 0.82, 0.7, gold, 0.27, -5.715 + k * 1.27, 0.01);
    box(17.6, 2.4, 15.8, mat({ color: 0xc4c7cb, metalness: 1, roughness: 0.34 }), 10.05, 0, 0.8);
    box(18.0, 0.25, 16.2, mat({ color: 0xb4b7bb, metalness: 1, roughness: 0.4 }), 10.05, 0, 0.8);          // the can's soldered rim
    const cc = canvas(17.2, 15.4), y = cc.getContext('2d');
    y.fillStyle = '#c7cacd'; y.fillRect(0, 0, cc.width, cc.height);
    for (let r = 0; r < cc.height; r += 2) { y.fillStyle = `rgba(${r % 6 ? 255 : 90},${r % 6 ? 255 : 95},${r % 6 ? 255 : 100},${0.03 + 0.03 * ((r * 7919) % 5) / 5})`; y.fillRect(0, r, cc.width, 1); }   // brushed grain
    y.fillStyle = '#7c8086'; y.textAlign = 'center'; y.textBaseline = 'middle';
    y.font = `700 ${Math.round(1.9 * PX)}px Helvetica, Arial, sans-serif`; y.fillText('ESP-WROOM-32', cc.width / 2, cc.height * 0.34);
    y.font = `500 ${Math.round(1.0 * PX)}px Helvetica, Arial, sans-serif`; y.fillText('Wi-Fi 802.11 b/g/n   Bluetooth 4.2', cc.width / 2, cc.height * 0.56); y.fillText('ESP32-D0WDQ6   4 MB flash', cc.width / 2, cc.height * 0.7);
    y.beginPath(); y.arc(1.3 * PX, cc.height - 1.3 * PX, 0.45 * PX, 0, 7); y.fill();                         // pin 1 dimple
    plate(cc, 17.2, 15.4, 10.05, 0, 3.205, mat({ map: tex(cc), metalness: 1, roughness: 0.36 }));
    const ac = canvas(6.2, 18), z = ac.getContext('2d'); z.fillStyle = '#0e1012'; z.fillRect(0, 0, ac.width, ac.height);
    z.strokeStyle = '#c9a94f'; z.lineWidth = 0.5 * PX; z.lineJoin = 'miter'; z.beginPath(); z.moveTo(0.4 * PX, 16.6 * PX);
    for (let k = 0; k < 6; k++) { const zz = (16.6 - k * 2.6) * PX, zn = (16.6 - (k + 1) * 2.6) * PX; z.lineTo((k % 2 ? 1.3 : 5.2) * PX, zz); z.lineTo((k % 2 ? 1.3 : 5.2) * PX, zn); }
    z.lineTo(3.2 * PX, 1.0 * PX); z.stroke(); z.fillStyle = '#c9a94f'; z.fillRect(0.2 * PX, 15.9 * PX, 1.0 * PX, 1.5 * PX);
    plate(ac, 6.2, 18, 22.6, 0, 0.805, mat({ map: tex(ac), roughness: 0.5, specularIntensity: 0.15 }));

    // --- USB socket: steel shell hanging over the board edge, dark mouth, tongue, two solder tabs
    box(5.8, 2.7, 7.6, steel, -23.5, 0); box(0.5, 1.75, 6.5, mat({ color: 0x050506, roughness: 0.8 }), -26.2, 0, 0.48); box(1.2, 0.5, 5.2, chip, -25.6, 0, 1.1);
    for (const s of [-1, 1]) { box(1.9, 0.5, 1.1, tin, -22.2, s * 4.3); box(0.5, 2.7, 0.25, mat({ color: 0xaeb2b7, metalness: 1, roughness: 0.3 }), -24.6, s * 3.85); }
    // --- EN and BOOT buttons: steel frame, black plunger, four legs
    for (const s of [-1, 1]) {
      box(4.2, 1.5, 3.2, steel, -22.6, s * 8.3); const cap = add(new THREE.CylinderGeometry(mmm(0.95), mmm(0.95), mmm(0.6), 24), chip, -22.6, T + mmm(1.8), s * 8.3); cap.castShadow = true;
      for (const e of [-1, 1]) for (const f of [-1, 1]) box(0.7, 0.35, 0.5, tin, -22.6 + e * 2.35, s * 8.3 + f * 1.05);
    }
    // --- 3.3 V regulator (SOT-223): body, wide tab, three legs
    box(6.5, 1.6, 3.5, chip, -13.6, 4.6); box(3.0, 0.9, 1.7, tin, -13.6, 7.0); for (const e of [-2.3, 0, 2.3]) box(0.75, 0.9, 1.7, tin, -13.6 + e, 2.2);
    // --- USB to serial chip (QFN): body, pin 1 dot, a row of pads on each side
    box(5, 0.85, 5, chip, -12.5, -4.6); add(new THREE.CylinderGeometry(mmm(0.28), mmm(0.28), mmm(0.02), 16), mat({ color: 0x55585c, roughness: 0.5 }), -14.4, T + mmm(0.86), -6.5);
    for (let k = 0; k < 7; k++) for (const s of [-1, 1]) { box(0.28, 0.2, 0.5, tin, -14.0 + k * 0.5, -4.6 + s * 2.6); box(0.5, 0.2, 0.28, tin, -12.5 + s * 2.6, -6.1 + k * 0.5); }
    // --- two SOT-23 transistors (auto reset), a tantalum capacitor, ceramic capacitors, resistors, two LEDs
    for (const tz of [-1.4, 1.2]) { box(2.9, 1.0, 1.3, chip, -7.4, tz); for (const e of [-0.95, 0.95]) box(0.45, 0.45, 0.6, tin, -7.4 + e, tz + 0.9); box(0.45, 0.45, 0.6, tin, -7.4, tz - 0.9); }
    box(3.3, 1.7, 1.7, tant, -6.2, 4.6); box(0.5, 1.72, 1.72, brown, -7.5, 4.6); for (const e of [-1, 1]) box(0.5, 1.0, 1.4, tin, -6.2 + e * 1.75, 4.6);
    const smd = (cx, cz, along, m, h = 0.5) => { const w = along ? 1.0 : 0.5, d = along ? 0.5 : 1.0; box(w, h, d, m, cx, cz); for (const e of [-1, 1]) box(along ? 0.24 : 0.52, h + 0.02, along ? 0.52 : 0.24, tin, cx + (along ? e * 0.5 : 0), cz + (along ? 0 : e * 0.5)); };
    for (const [cx, cz, al] of [[-18.2, -8.6, 1], [-16.4, -8.6, 1], [-9.0, -8.2, 1], [-7.3, -8.2, 1], [-17.6, -1.5, 0], [-16.2, -1.5, 0], [-9.6, 8.0, 1], [-3.4, 1.6, 0], [-2.2, 1.6, 0], [-3.0, -3.6, 1]]) smd(cx, cz, al, cer);
    for (const [cx, cz, al] of [[-18.4, 7.9, 1], [-16.8, 7.9, 1], [-4.4, -6.2, 0], [-3.0, -6.2, 0], [-9.6, 2.0, 0], [-19.2, -1.5, 0], [-2.6, 6.4, 1]]) smd(cx, cz, al, chip, 0.38);
    const led = (cx, cz, col) => { box(1.6, 0.6, 0.8, mat({ color: 0xf2efe4, roughness: 0.35, emissive: col, emissiveIntensity: 1.6, transmission: 0 }), cx, cz); for (const e of [-1, 1]) box(0.3, 0.62, 0.82, tin, cx + e * 0.8, cz); };
    led(-5.6, -8.3, 0xff2a1e); led(-5.6, 8.3, 0x2a66ff);
    return g;
  }
  const ESP32 = { id: 'esp32-devkit', aliases: ['esp32', 'esp32-devkit-v1', 'esp32-wroom-32', 'esp32-wroom', 'esp32-dev-board'], make: esp32Model, units: 'm', frame: 'bob',
    anchors: { GND: [ESP.pin(13), ESP.y + ESP.t, -ESP.row], VIN: [ESP.pin(14), ESP.y + ESP.t, -ESP.row], '5V': [ESP.pin(14), ESP.y + ESP.t, -ESP.row],
      '3V3': [ESP.pin(14), ESP.y + ESP.t, ESP.row], D18: [ESP.pin(6), ESP.y + ESP.t, ESP.row], D19: [ESP.pin(5), ESP.y + ESP.t, ESP.row], D5: [ESP.pin(7), ESP.y + ESP.t, ESP.row], D13: [ESP.pin(12), ESP.y + ESP.t, -ESP.row] } };
  // A detected part with no built-in layout (e.g. an MG996R) gets an empty slot that only its HD model can fill.
  function genericPart(id, n) {
    const o = new THREE.Group(), inner = new THREE.Group(); o.add(inner);
    o.name = `${id}#${n}`; o.visible = false;
    o.userData = { def: { id, key: o.name, kit: { at: [0, 0] } }, inner, state: 'hidden', hd: false, generic: true };
    o.userData.kitPose = o.userData.mountPose = { p: new THREE.Vector3(), q: new THREE.Quaternion() };
    scene.add(o); parts.set(o.name, o); return o;
  }
  // A part with no model yet is drawn honestly: its exact measured footprint, a thin crisp outline in the mat's own
  // ink, with its name beside it. Never a stand-in body. When its model lands, the twin takes the outline's place.
  const INK = 0xc4c7c8, ghosts = new Map();
  const ghostInk = new THREE.MeshBasicMaterial({ color: INK, transparent: true, opacity: 0.8, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -3 });
  function labelTex(text) {
    const c = document.createElement('canvas'), x = c.getContext('2d'), px = 64; x.font = `500 ${px}px Helvetica, Arial, sans-serif`;
    c.width = Math.ceil(x.measureText(text).width) + 8; c.height = Math.round(px * 1.3);
    x.font = `500 ${px}px Helvetica, Arial, sans-serif`; x.fillStyle = '#c4c7c8'; x.textBaseline = 'middle'; x.fillText(text, 4, c.height / 2);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return { t, aspect: c.width / c.height };
  }
  // A loose jumper the camera saw: a wire of its own colour lying on the mat along its measured line, a housing on each
  // end (a pin where the end is male). It leaves the pile when a step picks it up.
  const WIRE_WORDS = { black: 0x202020, red: 0xd81f1f, white: 0xe8e8e2, yellow: 0xf0c419, green: 0x1d9e48, blue: 0x2366d8, orange: 0xf07818, brown: 0x5a3420, purple: 0x7d3cc8, grey: 0x8c8c8c, gray: 0x8c8c8c };
  const wireColour = (t) => { const m = /\b(black|red|white|yellow|green|blue|orange|brown|purple|grey|gray)\b(?=[\s-]+(?:jumper|wire|cable|dupont))/i.exec(t || ''); return m ? WIRE_WORDS[m[1].toLowerCase()] : null; };
  let wireHint = '', looseN = 0;
  function looseWire(o) {
    if (o.userData.wire) return;
    const s = o.userData.seen || {}, F = frameSize(), len = Math.min(0.2, Math.max(0.1, Math.max(s.w || 0, s.h || 0) * F.w));
    const col = wireColour(s.label) ?? EXTRA_WIRE[extraWire++ % EXTRA_WIRE.length], id = o.userData.def.id, k = looseN++;
    const half = len / 2 - HOUSING, amp = len * 0.06, ph = k * 2.4, pts = [];
    for (let i = 0; i <= 24; i++) { const u = i / 24; pts.push(new THREE.Vector3((u - 0.5) * 2 * half, WIRE_R, amp * Math.sin(u * Math.PI * 2 + ph) * Math.sin(u * Math.PI))); }
    const g = new THREE.Group(), curve = new THREE.CatmullRomCurve3(pts), plastic = plasticMat.clone(), gold = M.gold.clone(), t = PITCH - 0.00012;
    const wire = new THREE.Mesh(new THREE.TubeGeometry(curve, 96, WIRE_R, 10), wireMat(col).clone()); wire.name = 'wire'; g.add(wire);
    const male = /-mm$/.test(id) ? [1, 1] : /-ff$/.test(id) ? [0, 0] : [1, 0];
    [0, 1].forEach((e) => {
      const d = curve.getTangent(e).setY(0).normalize(); if (!e) d.negate(); // out of the wire's end
      const h = new THREE.Group(); h.position.copy(pts[e ? 24 : 0]).setY(t / 2 + 0.0001); h.quaternion.setFromUnitVectors(Y_AXIS, d);
      const body = new THREE.Mesh(new RoundedBoxGeometry(t, HOUSING, t, 2, 0.0003), plastic); body.position.y = HOUSING / 2; body.name = 'wire-housing'; h.add(body);
      if (male[e]) { const pin = new THREE.Mesh(new THREE.BoxGeometry(0.00064, PIN_LEN, 0.00064), gold); pin.position.y = HOUSING + PIN_LEN / 2; pin.name = 'wire-pin'; h.add(pin); }
      g.add(h);
    });
    g.traverse((m) => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
    o.userData.inner.add(g); o.userData.wire = { col }; invalidate();
  }
  function takeLoose(col) { const loose = [...parts.values()].filter((o) => o.userData.wire && o.userData.inner.visible); const o = loose.find((x) => x.userData.wire.col === col) || loose[0]; if (o) { o.userData.inner.visible = false; invalidate(); } }
  const nice = (id) => id.replace(/[-_]/g, ' ').replace(/\b(\w)/g, (m) => m.toUpperCase());
  function markPending(o) {
    if (/jumper|wire|cable/i.test(o.userData.def.id)) { if (!o.userData.hd) looseWire(o); return; } // a loose wire is drawn as a wire, never boxed
    if (o.userData.hd || ghosts.has(o)) return;
    const g = new THREE.Group(), frame = new THREE.Group(); g.add(frame);
    for (let k = 0; k < 4; k++) { const b = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), ghostInk); b.renderOrder = 3; frame.add(b); }
    const { t, aspect } = labelTex(o.userData.seen?.label || nice(o.userData.def.id));
    const label = new THREE.Mesh(new THREE.PlaneGeometry(0.0045 * aspect, 0.0045).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, toneMapped: false, opacity: 0.9 }));
    label.renderOrder = 3; g.add(label); g.userData = { frame, label, aspect, dims: '' };
    scene.add(g); ghosts.set(o, g); syncGhost(o); invalidate();
  }
  function syncGhost(o) {
    const g = ghosts.get(o); if (!g) return;
    const s = o.userData.seen || {}, F = frameSize(), L = Math.max(0.008, (s.w || 0.06) * F.w), S = Math.max(0.006, (s.h || 0.04) * F.w), lw = 0.0005;
    const dims = `${L.toFixed(5)}x${S.toFixed(5)}`;
    if (g.userData.dims !== dims) { // four hairlines, mitred at the corners
      const [a, b, c, d] = g.userData.frame.children; g.userData.dims = dims;
      a.scale.set(L + lw, 1, lw); a.position.set(0, 0, -S / 2); b.scale.set(L + lw, 1, lw); b.position.set(0, 0, S / 2);
      c.scale.set(lw, 1, S); c.position.set(-L / 2, 0, 0); d.scale.set(lw, 1, S); d.position.set(L / 2, 0, 0);
    }
    const yaw = o.userData.live ? o.userData.live.yaw : Math.atan2(Math.cos((s.angle || 0) * deg), Math.sin((s.angle || 0) * deg));
    g.position.set(o.position.x, 0.00035, o.position.z); g.userData.frame.rotation.y = yaw;
    const ez = Math.abs(Math.sin(yaw)) * L / 2 + Math.abs(Math.cos(yaw)) * S / 2; // the outline's reach towards the viewer
    g.userData.label.position.set(0, 0, ez + 0.0055);
    const a = o.userData.appear ?? 1; ghostInk.opacity = 0.8; g.userData.label.material.opacity = 0.9 * a; g.visible = o.visible && !o.userData.hd && a > 0 && !photo.visible; // the capture already shows the real part
  }
  function clearMark(o) {
    const g = ghosts.get(o); if (!g) return; ghosts.delete(o); const m = g.userData.label.material;
    tween(0.35, (u) => { g.scale.setScalar(1 + 0.02 * u); m.opacity = 0.9 * (1 - u); g.userData.frame.visible = u < 0.5; }).then(() => { scene.remove(g); m.map.dispose(); m.dispose(); g.traverse((x) => x.geometry?.dispose()); });
  }
  function pending() { return [...parts.values()].filter((o) => o.userData.state !== 'hidden' && !o.userData.hd).map((o) => o.userData.def.id); }

  // placeParts(seen, { scale, live }): seen = [{ id, x, y, angle, face, w, h, measured }], scale = { mmPerFrameWidth }.
  // live: about 8 calls a second from tracking; each part springs to its new pose, the camera stays put.
  async function placeParts(seen = [], opts = {}) {
    setScale(opts.scale || seen.scale);
    if (opts.live) return track(seen);
    const used = new Set(), jobs = [], count = {};
    seen.forEach((s, n) => {
      const o = partFor(s, used); used.add(o); o.userData.seen = s;
      if (o.userData.state !== 'hidden' && o.userData.live && s.measured === false) return; // lost for now: keeps its pose
      if (o.userData.state !== 'hidden' && o.userData.live && isMeasured(s)) { // already on the bench: it glides, never re-enters
        const m = measuredPose(o, s), L = o.userData.live; L.tp.copy(m.p); L.tyaw = m.yaw; L.tq = m.qface.clone(); L.rest = false; o.userData.kitPose = { p: m.p.clone(), q: m.q.clone() }; return;
      }
      o.userData.kitPose = poseFromSeen(o, s);
      if (o.userData.state === 'hidden') { applyPose(o, o.userData.kitPose); jobs.push(develop(o, 0.12 * n, extrasFor(o.name))); }
      else jobs.push(arc(o, o.userData.kitPose, { dur: 0.9, lift: 0.01 }));
    });
    if (!seen.some(isMeasured)) separate([...used]); // measured poses are the truth: never pushed apart
    for (const o of used) if (!o.userData.hd) markPending(o);
    if ([...used].some((o) => !o.userData.hd)) { libText = ''; loadLibrary(); } // re-match the manifest against what was just seen
    for (const o of parts.values()) if (!used.has(o) && o.userData.state === 'kit') { clearMark(o); jobs.push(vanish(o, extrasFor(o.name))); }
    const ids = pending(); if (ids.length) container.dispatchEvent(new CustomEvent('twin:pending', { detail: { ids } }));
    seenNow = [...used]; updateHoles();
    const fade = photoHeld() ? photoFocus(null, 0) : dissolvePhoto(2.6);
    await Promise.all(jobs); await fade;
    reframeIfNeeded(); // parts placed without a spring (measured:false) never trigger the settle reframe
  }
  // The part for a seen entry: by its key (unique per object, e.g. "mg996r#2"), else by model id, nearest first.
  function partFor(s, used) {
    const key = s.key || null, near = (o) => { const p = o.userData.seen; return p ? Math.hypot(p.x - s.x, p.y - s.y) : 9; };
    const free = (x) => !used.has(x) && x.userData.state !== 'mounted' && x.userData.def.id === s.id;
    let o = key ? [...parts.values()].find((x) => x.userData.key === key) : null;
    o ||= [...parts.values()].filter((x) => free(x) && (!key || !x.userData.key)).sort((a, b) => near(a) - near(b))[0];
    o ||= genericPart(s.id, 1 + [...parts.values()].filter((x) => x.userData.def.id === s.id).length);
    if (key) o.userData.key = key; return o;
  }
  // Real parts never sit inside each other, so the twin's never do: when two footprints on the mat would overlap (a
  // measurement a few millimetres off, a part the camera lost under a hand), the less certain one is moved straight
  // away from the other until they only touch. Parts mounted on each other are left alone.
  function footprint(o) {
    const L = o.userData.live, g = o.userData.ground; if (!L || !g || o.userData.state === 'mounted') return null;
    const c = g.c.clone().setY(0).applyAxisAngle(Y_AXIS, L.tyaw), ux = Math.cos(L.tyaw), uz = -Math.sin(L.tyaw);
    return { o, L, x: L.tp.x + c.x, z: L.tp.z + c.z, hx: g.foot[0] / 2, hz: g.foot[1] / 2, ax: [[ux, uz], [-uz, ux]] };
  }
  function overlap(a, b) { // separating-axis test of two turned rectangles: true when they share area
    const dx = b.x - a.x, dz = b.z - a.z;
    for (const r of [a, b]) for (const [ex, ez] of r.ax) {
      const ra = a.hx * Math.abs(a.ax[0][0] * ex + a.ax[0][1] * ez) + a.hz * Math.abs(a.ax[1][0] * ex + a.ax[1][1] * ez);
      const rb = b.hx * Math.abs(b.ax[0][0] * ex + b.ax[0][1] * ez) + b.hz * Math.abs(b.ax[1][0] * ex + b.ax[1][1] * ez);
      if (Math.abs(dx * ex + dz * ez) >= ra + rb) return false;
    }
    return true;
  }
  function apart(list) {
    const f = list.map(footprint).filter(Boolean), sure = (r) => (r.o.userData.seen?.measured === false ? 0 : 1);
    for (let i = 0; i < f.length; i++) for (let j = i + 1; j < f.length; j++) {
      const [keep, move] = sure(f[i]) > sure(f[j]) || (sure(f[i]) === sure(f[j]) && f[i].hx * f[i].hz >= f[j].hx * f[j].hz) ? [f[i], f[j]] : [f[j], f[i]];
      let dx = move.x - keep.x, dz = move.z - keep.z; const d = Math.hypot(dx, dz) || 1; if (d === 1 && !dx && !dz) dx = 1;
      for (let n = 0; n < 120 && overlap(keep, move); n++) { move.x += (dx / d) * 0.001; move.z += (dz / d) * 0.001; move.L.tp.x += (dx / d) * 0.001; move.L.tp.z += (dz / d) * 0.001; move.L.rest = false; }
    }
  }
  // Live tracking (15 Hz): an existing part springs to its new pose (never re-enters); a new one enters and the camera
  // pays it a short visit, then goes back to the shot it was in.
  function track(seen) {
    const used = new Set(), fresh = [];
    for (const s of seen) {
      const o = partFor(s, used); used.add(o);
      const first = !o.userData.live || o.userData.state === 'hidden'; o.userData.seen = s;
      const m = measuredPose(o, s), L = o.userData.live;
      if (first) {
        poseFromSeen(o, s); applyPose(o, { p: m.p, q: m.q }); o.userData.kitPose = { p: m.p.clone(), q: m.q.clone() };
        if (o.userData.state === 'hidden') { develop(o, 0, extrasFor(o.name)); fresh.push(o); if (!o.userData.hd) { markPending(o); libText = ''; loadLibrary(); } }
        continue;
      }
      if (s.measured === false) continue; // lost for now: it keeps its last pose, never fades or hides
      if (!L.tq.equals(m.qface)) { L.tq = m.qface.clone(); } // turned over: the face eases too
      // The tracker samples at ~15 Hz: keep the measured pose and its velocity, and let the spring chase the pose
      // carried forward to now (at most half a sample ahead), so a moving part rides on its real one, never a beat
      // behind and never stepping. Sub-millimetre noise on a still part is ignored (dead-band).
      const tNow = now(), mp = (L.mp ||= L.tp.clone()), dts = (tNow - (L.ts || 0)) / 1000;
      let dyw = m.yaw - L.tyaw; dyw = Math.atan2(Math.sin(dyw), Math.cos(dyw));
      if (m.p.distanceTo(mp) < 0.0006 && Math.abs(dyw) < 0.008 && L.tq.equals(m.qface)) { L.tv?.set(0, 0, 0); L.ts = tNow; continue; }
      L.tv ||= new THREE.Vector3(); if (dts > 0.02 && dts < 0.3) L.tv.copy(m.p).sub(mp).divideScalar(dts).setY(0); else L.tv.set(0, 0, 0);
      mp.copy(m.p); L.ts = tNow; L.tp.copy(m.p); L.tyaw = m.yaw; L.rest = false;
      if (L.hold && o.position.distanceTo(m.p) < 0.012) releaseHold(o); // the maker did what the hand showed
    }
    apart([...used]);
    // a tracked part that is no longer in the list has left the bench (or was a stale copy of one that moved): it fades out
    const gone = seenNow.filter((o) => !used.has(o) && o.userData.live && o.userData.state !== 'mounted' && o.userData.state !== 'hidden');
    for (const o of gone) { o.userData.live = null; o.userData.seen = null; clearMark(o); if (o.userData.contact) o.userData.contact.visible = false; vanish(o, extrasFor(o.name)).then(invalidate); }
    if (gone.length) seenNow = seenNow.filter((o) => !gone.includes(o));
    if (used.size) { seenNow = [...new Set([...seenNow, ...used])]; markMoved(); }
    if (fresh.length && tracked) visit(fresh[0]);
    tracked = true;
    return Promise.resolve({ placed: used.size });
  }
  let tracked = false;
  function visit(o) { // a brief pan and push-in to a part that just arrived, then back
    if (move || baseShot?.macro || phase === 'build') return;
    const back = baseShot, b = new THREE.Box3().setFromObject(o), c = b.isEmpty() ? o.position.clone() : b.getCenter(new THREE.Vector3());
    const span = b.isEmpty() ? 0.06 : Math.max(0.05, b.getSize(new THREE.Vector3()).length());
    shoot({ aim: c.setY(0.008), r: Math.max(0.16, span * 2.6), polar: 46 * deg, az: W.az, fov: 26, drift: 0.6, keepUser: true, isPick: true }, 1.2, { stagger: 0.15 })
      .then(() => wait(0.5)).then(() => { if (!move && back) shoot({ ...back, keepUser: true }, 1.4, { stagger: 0.1 }); });
  }
  function markMoved() { for (const o of seenNow) if (o.userData.contact || o.userData.hd) syncContact(o); updateHoles(); invalidate(); }
  // Keep at least 15 mm between detected parts' footprints (the detector's centres can crowd them together).
  function separate(list) {
    const shown = list.filter((o) => o.userData.hd);
    const box = (o) => { const sv = { p: o.position.clone(), q: o.quaternion.clone() }; applyPose(o, o.userData.kitPose); const b = new THREE.Box3().setFromObject(o); applyPose(o, sv); return b; };
    for (let it = 0; it < 12; it++) {
      let moved = false;
      for (let i = 0; i < shown.length; i++) for (let j = i + 1; j < shown.length; j++) {
        const a = box(shown[i]).expandByScalar(0.0075), b = box(shown[j]).expandByScalar(0.0075);
        if (!a.intersectsBox(b)) continue;
        const ox = Math.min(a.max.x, b.max.x) - Math.max(a.min.x, b.min.x), oz = Math.min(a.max.z, b.max.z) - Math.max(a.min.z, b.min.z);
        const ca = a.getCenter(new THREE.Vector3()), cb = b.getCenter(new THREE.Vector3()), push = new THREE.Vector3();
        if (ox < oz) push.x = (ca.x < cb.x ? -1 : 1) * ox / 2; else push.z = (ca.z < cb.z ? -1 : 1) * oz / 2;
        shown[i].userData.kitPose.p.add(push); shown[j].userData.kitPose.p.sub(push); moved = true;
      }
      if (!moved) break;
    }
    for (const o of shown) if (o.userData.state === 'hidden') applyPose(o, o.userData.kitPose);
  }

  // Optional TRELLIS scan of the bench: shown on the mat until the build starts.
  async function loadModel(src) {
    if (!src) return false; // optional bonus layer: with no twin GLB the bench is the library parts from placeParts
    const loader = new GLTFLoader();
    let g;
    try { g = typeof src === 'string' ? await loader.loadAsync(src) : await new Promise((res, rej) => loader.parse(src, '', res, rej)); } catch (e) { console.warn('twin: model not loaded', e?.message || e); return false; }
    const o = g.scene; const b = new THREE.Box3().setFromObject(o), s = b.getSize(new THREE.Vector3());
    o.scale.setScalar(FRAME.w / Math.max(s.x, s.z, 1e-6)); o.updateMatrixWorld(true);
    const b2 = new THREE.Box3().setFromObject(o), c = b2.getCenter(new THREE.Vector3());
    o.position.set(-c.x, -b2.min.y, -c.z);
    o.traverse((m) => { if (m.isMesh) { m.castShadow = m.receiveShadow = true; m.material = m.material.clone(); } });
    if (benchScan) scene.remove(benchScan); benchScan = o; scene.add(o); markShadows();
    return true;
  }
  function fadeScan() { const o = benchScan; benchScan = null; const mats = materials(o); mats.forEach((m) => (m.transparent = true)); tween(0.8, (s) => mats.forEach((m) => (m.opacity = 1 - s))).then(() => scene.remove(o)); }

  // ---------- demonstration hands: each step is shown once by a hand on the twin, then the hand fades away ----------
  // hands.js poses and moves the hand; this file picks the side whose arm stays out of the view, frames the work, and
  // makes a carried part land exactly on the pose the step puts it in (it eases there from the way it was picked up).
  let hands = null; const handMats = [];
  import('./hands.js').then(({ createHands }) => {
    if (disposed) return;
    const h = createHands(scene);
    return h.ready.then((ok) => { if (!ok || disposed) { h.dispose(); return; } hands = h; prepHands(); }, (e) => { console.warn('twin: hands off', e?.message); h.dispose(); });
  }).catch((e) => console.warn('twin: hands off', e?.message));
  function prepHands() { // fade by plain opacity over a depth-only copy: an even fade, no dither mesh, never an x-ray of its own fingers
    const depthOnly = new THREE.MeshBasicMaterial({ colorWrite: false });
    for (const name of ['bob-hand-right', 'bob-hand-left']) {
      const root = scene.getObjectByName(name), meshes = []; root?.traverse((m) => { if (m.isMesh && m.material?.userData?.fade) meshes.push(m); });
      for (const m of meshes) {
        const d = m.isSkinnedMesh ? new THREE.SkinnedMesh(m.geometry, depthOnly) : new THREE.Mesh(m.geometry, depthOnly);
        if (m.isSkinnedMesh) d.bind(m.skeleton, m.bindMatrix);
        d.position.copy(m.position); d.quaternion.copy(m.quaternion); d.scale.copy(m.scale); d.frustumCulled = false; d.visible = false; m.parent.add(d);
        let e = handMats.find((x) => x.m === m.material); if (!e) handMats.push((e = { m: m.material, depth: [] })); e.depth.push(d);
      }
    }
  }
  function handFade() { // hands.js asks for a dithered fade each update; draw that fade as opacity instead
    for (const x of handMats) { const f = x.m.userData.fade.value; x.m.userData.fade.value = 1; x.m.opacity = f; const mid = f > 0.002 && f < 0.998; x.depth.forEach((d) => (d.visible = mid)); }
  }
  const HAND_ACT = { place: 'place', attach: 'attach', screw: 'screw', plug: 'plug', flip: 'flip', inspect: 'point', point: 'point' };
  function handBox(o) { // the part's extents in its own frame and its world box centre, measured the way hands.js does
    o.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(o.matrixWorld).invert(), box = new THREE.Box3(), b = new THREE.Box3(), m = new THREE.Matrix4();
    o.traverse((c) => { if (c.isMesh && c.geometry) { if (!c.geometry.boundingBox) c.geometry.computeBoundingBox(); b.copy(c.geometry.boundingBox).applyMatrix4(m.multiplyMatrices(inv, c.matrixWorld)); box.union(b); } });
    if (box.isEmpty()) return { size: new THREE.Vector3(), centre: o.getWorldPosition(new THREE.Vector3()) };
    return { size: box.getSize(new THREE.Vector3()).multiply(new THREE.Vector3().setFromMatrixScale(o.matrixWorld)), centre: box.getCenter(new THREE.Vector3()).applyMatrix4(o.matrixWorld) };
  }
  function handGrip(action, o, from, size) { // the grip hands.js picks for this part, and where its grip point really lands
    const big = Math.max(size.x, size.z) > 0.03;
    const kind = { place: big ? 'span' : 'pinch', plug: 'pinch', attach: big ? 'span' : 'pinch', screw: 'pinch', flip: 'span' }[action] || 'point';
    let dy = 0;
    if (kind === 'pinch') { // a pinch takes a tall part near its top: the smallest mesh under the fingertips sets how far up
      let best = null, vol = Infinity; const b = new THREE.Box3(), s = new THREE.Vector3();
      o.traverse((c) => { if (!c.isMesh) return; b.setFromObject(c); if (!b.clone().expandByScalar(0.001).containsPoint(from)) return; b.getSize(s); const v = s.x * s.y * s.z; if (v < vol) { vol = v; best = b.clone(); } });
      if (best) { best.getSize(s); dy = Math.max(0, best.max.y - Math.min(0.004, s.y * 0.35) - from.y); }
    }
    return { dy, minY: kind === 'span' ? 0.005 : kind === 'pinch' ? 0.0045 : 0 };
  }
  // While a hand holds a part, the part eases from how it was picked up to how it must end, so the release is exact.
  let carry = null; const _cq = new THREE.Quaternion(), _cv = new THREE.Vector3();
  function stepCarry() {
    const c = carry; if (!c) return;
    const par = c.o.parent, held = par?.name === 'grip' && /^bob-hand/.test(par.parent?.name || '');
    if (!c.anchor) {
      if (!held) return;
      c.anchor = par; par.updateMatrixWorld(true);
      c.D0 = Math.max(1e-4, par.getWorldPosition(_cv).distanceTo(c.Af)); c.p0 = c.o.position.clone(); c.q0 = c.o.quaternion.clone();
      const inv = par.getWorldQuaternion(_cq).invert(); // the hand keeps this heading while it carries
      c.qL = inv.clone().multiply(c.final.q); c.pL = c.final.p.clone().sub(c.Af).applyQuaternion(inv);
    }
    if (par !== c.anchor || !c.lerp) return;
    const d = par.getWorldPosition(_cv).distanceTo(c.Af), u = clamp01((c.D0 - d) / Math.max(1e-4, c.D0 - 0.02)), k = u * u * (3 - 2 * u);
    c.o.position.lerpVectors(c.p0, c.pL, k); c.o.quaternion.slerpQuaternions(c.q0, c.qL, k); c.o.updateMatrixWorld(true);
    c.onMove?.(k);
  }
  // A hand picks the part up and puts it down at `final` (its world pose), whatever the hand's own path.
  async function handCarry(action, o, final, side, { from = null, onMove = null } = {}) {
    const g = handBox(o); from ||= g.centre.clone();
    const rel = o.worldToLocal(from.clone()), sv = { p: o.position.clone(), q: o.quaternion.clone() };
    applyPose(o, final); const target = o.localToWorld(rel); applyPose(o, sv);
    const grip = handGrip(action, o, from, g.size), Af = target.clone(); Af.y = Math.max(Af.y + grip.dy, grip.minY);
    const L = o.userData.live; if (L) L.hold = true; // the hand owns it now; tracking takes over again once the desk agrees
    carry = { o, final, Af, onMove, lerp: action !== 'flip' && action !== 'screw' };
    try { await hands.play(action, { object: o, from, target, side }); } finally { carry = null; }
    if (o.parent?.name === 'grip') scene.attach(o);
    if (action === 'flip') await slide(o, final, 0.45, ease.inOut);
    else if (action === 'screw') applyPose(o, { p: final.p, q: o.quaternion.clone() }); // the turns stay; only the sink is squared away
    else applyPose(o, final);
  }
  function releaseHold(o) { // tracking takes the part back from where the hand left it, without a jump
    const L = o.userData.live; if (!L?.hold) return;
    L.hold = false; L.v.set(0, 0, 0); L.vyaw = 0; L.yaw = L.tyaw; L.qface = new THREE.Quaternion().setFromAxisAngle(Y_AXIS, -L.yaw).multiply(o.quaternion); L.rest = false;
  }
  // The arm comes in on the side the camera is not on, so it never crosses the line of sight to the pin.
  const handSide = (az) => (Math.sin(az) > 0 ? 'left' : 'right');
  function handShot(points, side) { // the hand's working view: everything it touches, from the side its arm stays clear of
    const b = new THREE.Box3().setFromPoints(points), c = b.getCenter(new THREE.Vector3()), span = b.getSize(new THREE.Vector3()).length();
    return { aim: c.setY(c.y + 0.015), r: Math.max(0.3, span * 1.5 + 0.2), polar: 40 * deg, az: (side === 'right' ? -1 : 1) * 100 * deg, fov: 26, drift: 0.3 }; // the arm reaches in from the maker's side: watch from beyond square to it, and from higher, so it never stands between the lens and the pin
  }
  const roomy = (s) => s && !s.macro && s.r >= 0.28 && s.polar >= 25 * deg; // wide enough to watch a hand in
  function topOf(o) { const b = bodyBox(o); return b.getCenter(new THREE.Vector3()).setY(b.max.y); }

  // A library step: the hand does scene.action at the named pin (or on the part), carrying the part when there is one.
  async function handLib(sc, host, pin, at, instant = false) { // instant: a skipped step lands in its end state, no hand, no camera
    const action = HAND_ACT[sc.action] || 'point';
    if (!pin) at = topOf(host);
    // a jumper the camera has not seen still shows up for the lesson: one end already on the `from` pin, the other loose
    if (action === 'plug' && pin && host.userData.def.id !== 'arduino-uno' && (/jumper|dupont|wire/i.test(sc.part) || drawn(sc.part))) return lessonPlug(sc, host, pin, at, instant);
    const obj = drawn(sc.part), mover = obj && obj !== host ? obj : null;
    let final = null;
    if (mover && ['place', 'attach', 'plug'].includes(action)) final = landing(mover, at, action, host);
    else if (mover && action === 'flip') { const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI).multiply(mover.quaternion); final = grounded(mover, { p: mover.position.clone(), q }); }
    if (instant) { if (final) applyPose(mover, final); return; }
    const side = handSide(W.az + viewer.az + user.az), pts = [at]; if (final) pts.push(handBox(mover).centre);
    macroTarget = 0; await shoot(handShot(pts, side), reduced ? 0 : 1.8, { stagger: 0.15 });
    if (final) return handCarry(action, mover, final, side);
    const gesture = action === 'flip' ? 'point' : action;
    return hands.play(gesture, { target: at, side });
  }
  // ---------- lesson wires: female Dupont jumpers and servo leads, pushed over male header pins ----------
  // The Pi's GPIO and every PCA9685 header are male pins, so the wire is female-female: each end a 2.54 x 2.54 x 14 mm
  // housing that slides over the pin until its mouth meets the header's plastic. Wires placed in earlier steps stay.
  const PIN_LEN = 0.006, HOUSING = 0.014, PITCH = 0.00254, WIRE_R = 0.00065, UPV = new THREE.Vector3(0, 1, 0);
  const plasticMat = new THREE.MeshPhysicalMaterial({ color: 0x161616, roughness: 0.42, clearcoat: 0.25, clearcoatRoughness: 0.45, specularIntensity: 0.6 });
  const holeMat = new THREE.MeshStandardMaterial({ color: 0x030303, roughness: 0.9 });
  const wireMats = new Map(), wireMat = (c) => { if (!wireMats.has(c)) wireMats.set(c, new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.42, clearcoat: 0.5, clearcoatRoughness: 0.25, emissive: c, emissiveIntensity: 0.06 })); return wireMats.get(c); };
  const lessons = new Map();
  function housing(n) { // mouth (the open end) at the origin, body up +Y, the wire leaves the closed top end
    const g = new THREE.Group(), w = PITCH * n - 0.00012, t = PITCH - 0.00012;
    const body = new THREE.Mesh(new RoundedBoxGeometry(w, HOUSING, t, 2, 0.0003), plasticMat); body.position.y = HOUSING / 2; g.add(body);
    const latch = new THREE.Mesh(new THREE.BoxGeometry(Math.min(0.0012, w * 0.45) + PITCH * (n - 1), 0.0038, 0.0002), holeMat); latch.position.set(0, HOUSING * 0.6, t / 2 - 0.00008); g.add(latch); // the latch window
    for (let i = 0; i < n; i++) { const m = new THREE.Mesh(new THREE.PlaneGeometry(0.00105, 0.00105).rotateX(Math.PI / 2), holeMat); m.position.set((i - (n - 1) / 2) * PITCH, -0.00002, 0); g.add(m); } // square mouths
    g.traverse((m) => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
    g.visible = false; scene.add(g); return g;
  }
  function hostLocalBox(host, re) { // a part's named meshes, boxed in the part's own frame (true even when it is turned)
    host.updateMatrixWorld(true); const inv = new THREE.Matrix4().copy(host.matrixWorld).invert(), box = new THREE.Box3(), b = new THREE.Box3(), m = new THREE.Matrix4();
    host.traverse((c) => { if (c.isMesh && re.test(c.name)) { if (!c.geometry.boundingBox) c.geometry.computeBoundingBox(); box.union(b.copy(c.geometry.boundingBox).applyMatrix4(m.multiplyMatrices(inv, c.matrixWorld))); } });
    return box;
  }
  function pinDir(host, at) { // a right-angle header's pin sticks out past the board edge, level: the way the housing slides on
    const b = hostLocalBox(host, /pcb/i); if (b.isEmpty()) return null;
    const l = host.worldToLocal(at.clone()), d = l.clone().sub(b.clampPoint(l, new THREE.Vector3())).setY(0);
    if (d.length() < 0.002) return null;
    return d.normalize().transformDirection(host.matrixWorld).setY(0).normalize();
  }
  function femaleOn(host, at, along, n) { // the pose of a housing pushed fully over the pin(s) at `at`
    const d = pinDir(host, at);
    if (d) { const x = d.clone().cross(UPV).normalize(); return { p: at.clone().addScaledVector(d, -PIN_LEN), q: new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, d, x.clone().cross(d))) }; }
    const x = (along ? along.clone() : new THREE.Vector3(1, 0, 0).transformDirection(host.matrixWorld)).setY(0).normalize(), z = x.clone().cross(UPV);
    return { p: at.clone().setY(at.y - PIN_LEN), q: new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, UPV, z)) };
  }
  function lyingPose(at, toward) { // a housing lying on the mat, mouth toward `toward`
    const y = toward.clone().sub(at).setY(0).normalize().negate(), x = y.clone().cross(UPV).normalize();
    return { p: at.clone().setY(PITCH / 2 + 0.0001), q: new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, x.clone().cross(y))) };
  }
  // One colour per wire so the eye can follow it: power red, ground black (its gloss reads grey), SDA yellow, SCL green;
  // any other wire takes the next of blue, white, orange, purple.
  const EXTRA_WIRE = [0x2366d8, 0xe8e8e2, 0xf07818, 0x7d3cc8]; let extraWire = 0;
  const pinColour = (pin) => (/GND/i.test(pin) ? 0x202020 : /VCC|V\+|5V|3V3|3\.3V|VIN/i.test(pin) ? 0xd81f1f : /SDA/i.test(pin) ? 0xf0c419 : /SCL/i.test(pin) ? 0x1d9e48 : EXTRA_WIRE[extraWire++ % EXTRA_WIRE.length]);
  // ---------- wire physics: every lesson wire is a rope (ropes.js) pinned to the back of its housings ----------
  const ropes = []; const ROPE_STATE = { ms: 0 };
  const partFrames = new Map(); // part -> { m, inv, key }: its pose as the ropes last saw it
  // A part's obstacle frame stands upright whatever way the part lies (a servo on its side too): turned only about the
  // vertical to the part's heading, with its boxes re-fitted around the part's own boxes in that frame. So "up" in
  // the frame is up in the world: a wall is a wall, a board top is a top.
  const _corner = new THREE.Vector3(), _ax = new THREE.Vector3();
  function uprightFrame(mw, c, f) {
    let best = -1, yaw = 0;
    for (let a = 0; a < 3; a++) { _ax.setFromMatrixColumn(mw, a); const h = Math.hypot(_ax.x, _ax.z); if (h > best + 1e-6 && (a !== 1 || h > 0.7)) { best = h; yaw = Math.atan2(-_ax.z, _ax.x); } if (a === 0 && h > 0.7) break; }
    f.m.makeRotationY(yaw).setPosition(_corner.setFromMatrixPosition(mw).setY(0)); f.inv.copy(f.m).invert();
    const refit = (b, out) => { out.makeEmpty(); for (let i = 0; i < 8; i++) out.expandByPoint(_corner.set(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z).applyMatrix4(mw).applyMatrix4(f.inv)); return out; };
    refit(c.body, f.body); f.surface = c.surface ? refit(c.surface, f.surface || new THREE.Box3()) : null;
  }
  function ropeObstacles() { // every drawn part: its body box in its own frame (a wall), and its board (a surface near its pins)
    const out = []; let moved = false;
    for (const o of parts.values()) {
      if (!o.visible || !o.userData.hd) continue;
      let c = o.userData.ropeBox;
      if (!c) { c = o.userData.ropeBox = { body: hostLocalBox(o, /^(?!.*(wire|cable|lead|plug|connector|contact)).*$/i), surface: hostLocalBox(o, /pcb/i) }; if (c.surface.isEmpty()) c.surface = null; }
      // matrixWorld is current: every pose change goes through applyPose or the render
      let f = partFrames.get(o); if (!f) { f = { seen: new THREE.Matrix4().set(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0), m: new THREE.Matrix4(), inv: new THREE.Matrix4(), body: new THREE.Box3(), surface: null }; partFrames.set(o, f); }
      if (!f.seen.equals(o.matrixWorld)) { f.seen.copy(o.matrixWorld); uprightFrame(o.matrixWorld, c, f); moved = true; }
      out.push({ host: o, m: f.m, inv: f.inv, body: f.body, surface: f.surface });
    }
    return { out, moved };
  }
  function housingEnd(h, xoff = 0) { // where a wire leaves the back of a housing, and its direction (the housing's +Y)
    const p = new THREE.Vector3(), d = new THREE.Vector3(), off = new THREE.Vector3(xoff, HOUSING, 0);
    return () => { h.updateMatrixWorld(true); p.copy(off).applyMatrix4(h.matrixWorld); d.set(0, 1, 0).transformDirection(h.matrixWorld); return { p, d }; };
  }
  function attach(L, h, host) { // a seated housing rides with its board when the board is moved
    host.updateMatrixWorld(true); h.updateMatrixWorld(true);
    L.attached = (L.attached || []).filter((a) => a.h !== h);
    L.attached.push({ h, host, local: new THREE.Matrix4().copy(host.matrixWorld).invert().multiply(h.matrixWorld) });
  }
  const _am = new THREE.Matrix4();
  function followHosts() {
    for (const L of lessons.values()) for (const a of L.attached || []) {
      if (a.h.parent !== scene) continue; // in a hand
      _am.multiplyMatrices(a.host.matrixWorld, a.local);
      if (!_am.equals(a.h.matrixWorld)) { _am.decompose(a.h.position, a.h.quaternion, a.h.scale); a.h.updateMatrixWorld(true); }
    }
  }
  function settleRope(R, obs, steps = 420) { for (let s = 0; s < steps; s++) { R.rope.step(obs); if (s % 2 === 0) separateRopes(ropes.map((r) => r.rope)); } R.rope.awake = true; R.rope.win = 0; R.rope.age = 0; drawRope(R); }
  let leadCheck = 0;
  function stepRopes(dt) {
    if (++leadCheck % 30 === 0) ensureServoLeads(); // a servo that has its model gets its own lead, lying beside it
    if (!ropes.length) return false;
    const t0 = performance.now();
    followHosts();
    const { out: obs, moved } = ropeObstacles();
    for (const R of ropes) if (R.rope.pins() > 1e-6 || moved) R.rope.wake(); // a wire never grows: past its length it runs taut and straight
    const live = ropes.filter((R) => R.rope.awake); if (!live.length) return false;
    R_acc = Math.min(R_acc + dt, ROPE_SUB * 3);
    while (R_acc >= ROPE_SUB) {
      R_acc -= ROPE_SUB;
      for (const R of ropes) if (R.rope.awake) { R.rope.step(obs); R.rope.rest(); }
      separateRopes(ropes.map((r) => r.rope));
    }
    for (const R of live) drawRope(R);
    ROPE_STATE.ms = performance.now() - t0;
    return true;
  }
  let R_acc = 0;
  const _c = [], _side = new THREE.Vector3(), _t = new THREE.Vector3(), _tp = new THREE.Vector3(), _h = new THREE.Vector3(), _q2 = new THREE.Quaternion();
  function drawRope(R) {
    const r = R.rope, T0 = R.tubes[0], M = T0.M, c = (R.c ||= new Float32Array(M * 3));
    Tube.centre(r.x, r.n, T0.per, c);
    if (R.tubes.length === 1) { T0.write(c); return; }
    // a flat ribbon: three conductors side by side; the side vector is carried along the wire with as little twist as
    // possible, and lies flat wherever the ribbon is on the mat
    const k = R.tubes.length, outs = (R.outs ||= R.tubes.map(() => new Float32Array(M * 3)));
    R.sideOf(_side);
    for (let i = 0; i < M; i++) {
      const a = Math.max(0, i - 1) * 3, z = Math.min(M - 1, i + 1) * 3; _t.set(c[z] - c[a], c[z + 1] - c[a + 1], c[z + 2] - c[a + 2]).normalize();
      if (i > 0) { _q2.setFromUnitVectors(_tp, _t); _side.applyQuaternion(_q2); }
      _side.addScaledVector(_t, -_side.dot(_t)).normalize(); _tp.copy(_t);
      const low = clamp01(1 - (c[i * 3 + 1] - 0.0015) / 0.006); // near the mat: flat
      if (low > 0) { _h.crossVectors(_t, Y_AXIS); if (_h.lengthSq() > 1e-6) { _h.normalize(); if (_h.dot(_side) < 0) _h.negate(); _side.lerp(_h, low).normalize(); } }
      const s = i / (M - 1) * r.length, pitch = s < 0.012 ? 0.00254 + (0.00125 - 0.00254) * (s / 0.012) : 0.00125; // fanned out at the connector
      for (let j = 0; j < k; j++) { const o = outs[j], f = (j - (k - 1) / 2) * pitch; o[i * 3] = c[i * 3] + _side.x * f; o[i * 3 + 1] = Math.max(R.tubes[j].radius, c[i * 3 + 1] + _side.y * f); o[i * 3 + 2] = c[i * 3 + 2] + _side.z * f; }
    }
    R.tubes.forEach((T, j) => T.write(outs[j]));
  }
  function newRope(L, { ends, hosts, colours, length, ribbon = false, seed }) {
    const n = ribbon ? 64 : 52, rope = new Rope({ n, length, radius: ribbon ? 0.0019 : WIRE_R, floorR: ribbon ? 0.0006 : WIRE_R, ends, hosts, seed, minBend: ribbon ? 0.015 : 0.008 });
    const tubes = colours.map((col) => { const T = new Tube(wireMat(col), ribbon ? 0.0006 : WIRE_R, n, { per: 6, radial: 12 }); scene.add(T.mesh); return T; });
    const R = { rope, tubes, ribbon, sideOf: (v) => v.set(1, 0, 0) }; ropes.push(R); L.rope = R; return R;
  }
  function layRope(R, toward) { // first lie: around the parts it is not plugged into, then solved to rest before it is ever drawn
    const { out: obs } = ropeObstacles(), r = R.rope; r.pins();
    const a = new THREE.Vector3().fromArray(r.x, r.k * 3), b = new THREE.Vector3().fromArray(r.x, (r.n - 1 - r.k) * 3);
    const walls = obs.filter((o) => o.host !== r.hosts[0] && o.host !== r.hosts[1]);
    const path = route(a, b, walls); path[0] = a.clone(); path[path.length - 1] = b.clone();
    const ab = b.clone().sub(a), side = toward ? Math.sign(-ab.z * toward.x + ab.x * toward.z) || 1 : undefined; // bow to the given side
    r.lay(path, side); settleRope(R, obs);
  }
  function freeSpot(p, walls, step) { // nudge a point on the mat until it is clear of every part
    for (let i = 0; i < 12; i++) { if (!walls.some((w) => { const l = p.clone().applyMatrix4(w.inv); return l.x > w.body.min.x - 0.012 && l.x < w.body.max.x + 0.012 && l.z > w.body.min.z - 0.012 && l.z < w.body.max.z + 0.012; })) return p; p.add(step); }
    return p;
  }
  // The MG996R's own lead: a flat brown-red-orange ribbon, 300 mm, out of the bottom edge of the case end away from the
  // output shaft, ending in a 3-pin female connector that lies on the mat beside the servo until a step plugs it in.
  function ensureServoLeads(now = false) {
    for (const s of parts.values()) {
      if (!LEAD_SERVO.test(s.userData.def.id) || !s.visible || !s.userData.hd || s.userData.lead) continue;
      const leadLen = s.userData.def.id === 'sg90' ? 0.25 : 0.3;
      const still = s.userData.leadM ||= new THREE.Matrix4().set(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0);
      if (!now && !still.equals(s.matrixWorld)) { still.copy(s.matrixWorld); continue; } // lay the lead only once the servo has come to rest
      const box = hostLocalBox(s, /case/i); if (box.isEmpty()) continue;
      const horn = anchorOf(s, 'horn'), hl = horn ? s.worldToLocal(horn.clone()) : box.getCenter(new THREE.Vector3());
      const size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3()), ax = size.x >= size.z ? 'x' : 'z', sgn = hl[ax] > c[ax] ? -1 : 1;
      const exitL = c.clone(); exitL[ax] = sgn > 0 ? box.max[ax] + 0.0005 : box.min[ax] - 0.0005; exitL.y = box.min.y + 0.0028;
      const dirL = new THREE.Vector3(); dirL[ax] = sgn;
      const p = new THREE.Vector3(), d = new THREE.Vector3(), end = () => { p.copy(exitL).applyMatrix4(s.matrixWorld); d.copy(dirL).transformDirection(s.matrixWorld); return { p, d }; };
      const e = end(), out = e.d.clone().setY(0).normalize(), perp = new THREE.Vector3(-out.z, 0, out.x);
      const mb = new THREE.Box3().setFromObject(mat), mc = mb.getCenter(new THREE.Vector3()); if (perp.dot(mc.clone().sub(e.p)) < 0) perp.negate(); // curls toward the middle of the mat
      // As it lies on a real desk: a small relaxed coil (about 7 cm across, 1.35 turns, opening slowly so the turns don't
      // sit on each other) right beside the servo, leaving along the cable exit and curling toward the middle of the mat
      // (or the other way if that side is blocked). The rope is laid exactly along it, so nothing is compressed.
      const walls = ropeObstacles().out, lead = 0.012, Larc = (leadLen - 2 * lead) * 0.985, turn = 1.35 * 2 * Math.PI;
      const coil = (sd, k) => { const pts = []; for (let i = 0; i <= 96; i++) { const th = (i / 96) * turn, r = k * (0.03 + 0.007 * th / turn); pts.push(e.p.clone().setY(0).addScaledVector(out, lead + r * Math.sin(th)).addScaledVector(perp, sd * (0.03 * k - r * Math.cos(th)))); } return pts; };
      const len = (pts) => pts.reduce((a, q, i) => a + (i ? q.distanceTo(pts[i - 1]) : 0), 0);
      const arcFor = (sd) => coil(sd, Larc / len(coil(sd, 1)));
      const blocked = (pts) => pts.filter((q) => q.x < mb.min.x + 0.02 || q.x > mb.max.x - 0.02 || q.z < mb.min.z + 0.02 || q.z > mb.max.z - 0.02 || walls.some((w) => { const l = q.clone().applyMatrix4(w.inv); return l.x > w.body.min.x - 0.006 && l.x < w.body.max.x + 0.006 && l.z > w.body.min.z - 0.006 && l.z < w.body.max.z + 0.006; })).length;
      const A = arcFor(1), B = arcFor(-1), arc = blocked(B) < blocked(A) ? B : A;
      const tan = arc[arc.length - 1].clone().sub(arc[arc.length - 2]).setY(0).normalize(), spot = arc[arc.length - 1].clone().addScaledVector(tan, HOUSING + lead); // the housing's back (where the ribbon leaves it) at the arc's end
      const L = lessonFor(`servo-lead:${s.name}`, 3); L.servo = s;
      applyPose(L.a, lyingPose(spot, spot.clone().add(tan))); L.a.visible = true;
      const R = newRope(L, { ends: [housingEnd(L.a), end], hosts: [null, s], colours: [0xe5751f, 0xc8231d, 0x5a3420], length: leadLen, ribbon: true, seed: 5 });
      R.sideOf = (v) => v.set(1, 0, 0).transformDirection(L.a.matrixWorld);
      { const r = R.rope; r.pins(); const path = arc.slice().reverse(); path[0] = new THREE.Vector3().fromArray(r.x, r.k * 3); path[path.length - 1] = new THREE.Vector3().fromArray(r.x, (r.n - 1 - r.k) * 3); r.lay(path, 1); settleRope(R, ropeObstacles().out); }
      s.userData.lead = L;
    }
  }
  function lessonFor(key, n) {
    let L = lessons.get(key); if (L) return L;
    L = { a: housing(n), b: null }; lessons.set(key, L); return L;
  }
  // scene: { part: 'jumper-ff', action: 'plug', from: 'raspberry-pi-4:3', target: 'pca9685:SDA' } or { part: 'mg996r', target: 'pca9685:ch0-PWM' }
  async function lessonPlug(sc, host, pin, at, instant = false) {
    const servo = /jumper|dupont|wire/i.test(sc.part) ? null : drawn(sc.part), n = servo ? 3 : 1;
    let along = null, L, start, lead = null;
    if (servo) {
      const ch = String(pin).replace(/-.*$/, ''), pw = anchorOf(host, `${ch}-PWM`), vp = anchorOf(host, `${ch}-V+`), gn = anchorOf(host, `${ch}-GND`);
      if (pw && gn) { at = vp || pw.clone().lerp(gn, 0.5); along = gn.clone().sub(pw).normalize(); }
      ensureServoLeads(true); L = servo.userData.lead; if (!L) return; start = L.a.getWorldPosition(new THREE.Vector3());
      L.rope.rope.hosts[0] = host;
      if (L.attached?.length) { L.attached = []; applyPose(L.a, lyingPose(start, start.clone().add(new THREE.Vector3(0, 0, 1)))); } // a replay starts from the mat
    } else {
      const sock = leadSocket(host, pin); if (sock) { lead = host.userData.lead; at = sock; } // a servo: the jumper goes into the plug on its lead, flat on the mat
      const key = `${sc.from || ''}>${sc.target}`; L = lessonFor(key, 1);
      if (lead && !L.a.userData.pin) { const pm = new THREE.Mesh(new THREE.BoxGeometry(0.00064, PIN_LEN, 0.00064), M.gold); pm.position.y = -PIN_LEN / 2; pm.castShadow = true; L.a.add(pm); L.a.userData.pin = pm; } // this end is male
      const [fid, fpin] = String(sc.from || '').split(':'), fh = fid && drawn(fid); start = fh && fpin ? anchorOf(fh, fpin) : null;
      if (!start) start = at.clone().add(new THREE.Vector3(-0.06, 0, 0.05)).setY(0);
      if (fh && fpin) { L.b ||= housing(1); applyPose(L.b, femaleOn(fh, start, null, 1)); L.b.visible = true; attach(L, L.b, fh); }
      const walls = ropeObstacles().out;
      const rest = freeSpot(start.clone().lerp(at, 0.55).add(new THREE.Vector3(0, 0, 0.045)).setY(0), walls, new THREE.Vector3(0, 0, 0.015)); // the loose end lies on the mat on the maker's side
      L.attached = (L.attached || []).filter((x) => x.h !== L.a);
      applyPose(L.a, lyingPose(rest, at)); L.a.visible = true;
      const gap = start.distanceTo(at), length = gap > 0.18 ? gap * 1.1 : 0.2;
      if (!L.rope) {
        const fromEnd = L.b ? housingEnd(L.b) : (() => { const p = start.clone().setY(WIRE_R), d = new THREE.Vector3(-1, 0, 0); return () => ({ p, d }); })();
        const col = wireColour(wireHint) ?? pinColour(pin); takeLoose(col); // the wire the maker was told to pick up leaves the pile
        newRope(L, { ends: [housingEnd(L.a), fromEnd], hosts: [lead ? null : host, fh || null], colours: [col], length, seed: lessons.size + 1 });
      }
      layRope(L.rope);
    }
    const seatOn = lead ? lead.a : host, mouth = lead && new THREE.Vector3(0, -1, 0).transformDirection(lead.a.matrixWorld);
    const final = lead ? lyingPose(at.clone().addScaledVector(mouth, 0.0015), at) : femaleOn(host, at, along, n), side = handSide(W.az + viewer.az + user.az);
    if (instant) { applyPose(L.a, final); attach(L, L.a, seatOn); layRope(L.rope); return; } // skipped: the wire is simply there, at rest
    macroTarget = 0; await shoot(handShot([at, L.a.getWorldPosition(new THREE.Vector3()), start], side), reduced ? 0 : 1.8, { stagger: 0.15 });
    await handCarry('plug', L.a, final, side);
    attach(L, L.a, seatOn);
    container.dispatchEvent(new CustomEvent('twin:seat', { detail: { part: 'jumper' } }));
  }
  function landing(o, at, action, host) { // where a carried library part ends: a jumper's tip in the pin, else its foot on the spot
    const sv = { p: o.position.clone(), q: o.quaternion.clone() };
    if (action === 'plug' && anchorOf(o, 'tip')) { // a male jumper into a socket (Arduino, breadboard), standing upright
      const q = new THREE.Quaternion().setFromAxisAngle(Y_AXIS, new THREE.Euler().setFromQuaternion(o.quaternion, 'YXZ').y), tip = jumperEnds(o).tip.clone().applyQuaternion(q);
      return { p: at.clone().sub(tip).setY(at.y - tip.y - 0.0068), q };
    }
    const b = bodyBox(o), foot = b.getCenter(new THREE.Vector3()).setY(b.min.y);
    return { p: o.position.clone().add(at.clone().sub(foot)), q: o.quaternion.clone() };
  }
  function grounded(o, pose) { // the same pose, resting on the mat
    const sv = { p: o.position.clone(), q: o.quaternion.clone() }; applyPose(o, pose); const b = bodyBox(o); applyPose(o, sv);
    return { p: pose.p.clone().setY(pose.p.y - b.min.y), q: pose.q };
  }

  // A built-in step (the demo build): the hand moves the real twin part to its mount, or does the move it names.
  async function handKit(sc, kind, side) {
    const action = HAND_ACT[sc.action] || 'point', hs = handSide(W.az + viewer.az + user.az);
    let shot = null; const work = (pts) => { if (roomy(baseShot)) return Promise.resolve(); shot = baseShot; return shoot(handShot(pts, hs), reduced ? 0 : 1.6, { stagger: 0.12 }); };
    const replay = async (x) => { if (x.userData.state === 'mounted') { await arc(x, x.userData.kitPose, { dur: 0.8, lift: 0.02 }); x.userData.state = 'kit'; } };
    if (kind === 'jumper' && sc.target) { // the red jumper, carried upright into its header socket
      const h = parts.get('redjumper'), hole = targetHole(sc.target), tip = jumperEnds(h).tip;
      await replay(h); await work([hole, handBox(h).centre]);
      await handCarry('plug', h, { p: new THREE.Vector3(hole.x - tip.x, hole.y - tip.y - 0.0068, hole.z - tip.z), q: new THREE.Quaternion() }, hs);
      h.userData.state = 'mounted'; container.dispatchEvent(new CustomEvent('twin:seat', { detail: { part: 'jumper' } }));
    } else if (kind === 'cable') { // the motor lead's end, carried into the driver's screw terminal
      const tip = leadTip[side], hole = terminalHole(side, 0).lerp(terminalHole(side, 1), 0.5), dIn = new THREE.Vector3(side === 'right' ? -1 : 1, 0, 0);
      tip.state = 'loose'; updateWires(); const end = new THREE.Object3D(); end.position.copy(tip.p); scene.add(end); end.updateMatrixWorld(true);
      const d0 = tip.d.clone(); tip.anim = true; await work([hole, tip.p.clone()]);
      try { await handCarry('plug', end, { p: hole.clone().addScaledVector(dIn, 0.004), q: new THREE.Quaternion() }, hs, { from: tip.p.clone(), onMove: (k) => { end.getWorldPosition(tip.p); tip.d.copy(d0).lerp(dIn, k).normalize(); } }); }
      finally { scene.remove(end); }
      tip.anim = null; tip.state = 'seated'; tip.d.copy(dIn); wiresDirty = true;
      container.dispatchEvent(new CustomEvent('twin:seat', { detail: { part: 'cable' } }));
    } else if (kind === 'screw' || kind === 'jumper') { // many small parts: they go in, then the hand does the last of it once
      await act(sc, kind, side);
      const s = kind === 'screw' ? parts.get(`screw:${side}:0`) : parts.get('pi');
      const at = kind === 'screw' ? s.localToWorld(new THREE.Vector3(0, 0, 0)) : s.localToWorld(s.userData.gpio(0, 6));
      const up = kind === 'screw' ? new THREE.Vector3(0, 1, 0).applyQuaternion(s.getWorldQuaternion(new THREE.Quaternion())) : null;
      await work([at]);
      if (kind === 'screw' && up.y > 0.9) { const m = s.userData.mountPose; await handCarry('screw', s, m, hs, { from: handBox(s).centre.setY(new THREE.Box3().setFromObject(s).max.y) }); }
      else await hands.play(kind === 'screw' ? 'point' : 'attach', { target: kind === 'screw' ? new THREE.Box3().setFromObject(s).getCenter(new THREE.Vector3()) : at, side: hs });
    } else {
      const o = parts.get(['plate', 'driver', 'battery', 'pi'].includes(kind) ? kind : `${kind}:${side}`);
      if (!o) return wait(1.0);
      if (action === 'point') { const at = topOf(o); await work([at]); await hands.play('point', { target: at, side: hs }); }
      else {
        await replay(o); const m = o.userData.mountPose;
        await work([handBox(o).centre, m.p.clone()]);
        await handCarry(action, o, m, hs);
        o.userData.state = 'mounted'; await seat(kind, o);
      }
    }
    if (shot) await shoot(shot, reduced ? 0 : 1.4, { stagger: 0.1 });
  }

  // ---------- path tracer: converges the held frame ----------
  async function settle() {
    if (ptFailed) return;
    const token = ++settleToken;
    driftTarget = 0; await wait(0.9); if (token !== settleToken || move || tweens.size) return;
    try {
      ptMod ||= await import('../vendor/three-gpu-pathtracer/index.module.js');
      if (token !== settleToken) return;
      if (!pt) {
        pt = new ptMod.WebGLPathTracer(renderer);
        Object.assign(pt, { renderScale: Math.min(1, 1.25 / renderer.getPixelRatio()), minSamples: 4, fadeDuration: 900, renderDelay: 0, bounces: 5, filterGlossyFactor: 0.4 }); pt.tiles.set(2, 2);
        pt.rasterizeSceneCallback = () => finish.render();
      }
      const hide = [photo].filter((x) => x.visible); hide.forEach((x) => (x.visible = false));
      pt.setScene(scene, camera); ptOn = true; ptHidden = hide;
    } catch (e) { console.warn('twin: path tracer off', e?.message); ptFailed = true; ptOn = false; }
  }
  function stopPT() { settleToken++; driftTarget = 1; if (ptOn) { ptOn = false; ptHidden.forEach((x) => (x.visible = true)); ptHidden = []; } }

  // ---------- frame loop: renders only while something moves (a part, a spring, the camera) ----------
  function markShadows() { shadowDirty = true; wiresDirty = true; invalidate(); }
  let dirty = 2, lastT = 0, lastDraw = 0; const lastCam = new THREE.Matrix4();
  function invalidate() { dirty = 2; }
  const perf = { log: [], prev: 0 }; // [ms since the previous drawn frame, ms of CPU in render] for back-to-back frames
  function camMoved() {
    camera.updateMatrixWorld(); const a = camera.matrixWorld.elements, b = lastCam.elements;
    for (let i = 0; i < 16; i++) if (Math.abs(a[i] - b[i]) > 2e-6) { lastCam.copy(camera.matrixWorld); return true; }
    return false;
  }
  function frame() {
    if (disposed) return; raf = requestAnimationFrame(frame);
    if (document.hidden || !container.clientWidth) { perf.prev = 0; return; }
    resize();
    const t = now(), dt = Math.min(0.05, (t - (lastT || t)) / 1000); lastT = t;
    for (const tw of tweens) { const s = clamp01((t - tw.t0) / tw.d); tw.fn(tw.e(s), s); if (s >= 1) { tweens.delete(tw); clearTimeout(tw.guard); tw.res(); } }
    const handBusy = hands ? hands.update() : false; if (handBusy) { stepCarry(); handFade(); }
    const ropeBusy = stepRopes(dt);
    const active = tweens.size > 0 || handBusy || ropeBusy, springing = stepSprings(dt);
    if (wasSpringing && !springing) reframeIfNeeded(); wasSpringing = springing; // the bench changed and came to rest
    if (t - fitCheckT > 1000) { fitCheckT = t; fitMat(); reframeIfNeeded(); } // and once a second, also while parts are still springing
    if (ptOn && (active || move || springing)) stopPT();
    if (active || springing || wiresDirty) { updateWires(); wiresDirty = false; shadowDirty = true; for (const o of seenNow) { syncContact(o); syncGhost(o); } }
    const mi = macroTarget * 0.012; if (Math.abs(macro.intensity - mi) > 1e-5) { macro.intensity += (mi - macro.intensity) * 0.05; dirty = 2; }
    if (!ptOn) evalCamera(t);
    const moved = camMoved();
    if (ptOn) { try { pt.renderSample(); } catch (e) { console.warn('twin: path tracer stopped', e?.message); ptFailed = true; stopPT(); } return; }
    if (!dirty && !active && !springing && !moved && !move && t - lastDraw < 1000) { perf.prev = 0; return; }
    renderer.shadowMap.needsUpdate = shadowDirty; shadowDirty = false; // one shadow-casting light, redrawn only when a part moved
    if (labelAt) { const v = labelAt.clone().project(camera); label.style.left = `${(v.x * 0.5 + 0.5) * size.w}px`; label.style.top = `${(-v.y * 0.5 + 0.5) * size.h}px`; }
    const c0 = performance.now(); const veiled = veil(); finish.render(); for (const o of veiled) o.visible = true; const cpu = performance.now() - c0;
    if (perf.prev) { perf.log.push([t - perf.prev, cpu]); if (perf.log.length > 1200) perf.log.shift(); }
    perf.prev = t; lastDraw = t; dirty = Math.max(0, dirty - 1);
  }
  // Nothing may stand between the lens and what a close-up is showing: a part whose body crosses the line from the
  // camera to the subject (and does not hold the subject) is left out of that frame. Only for close views.
  const _seg = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3();
  function veil() {
    const aim = cad.on ? cad.tgt : W.aim, dist = camera.position.distanceTo(aim), out = [];
    if (dist > 0.4) return out;
    for (const [o, f] of partFrames) {
      if (!o.visible || !o.parent) continue;
      _a.copy(camera.position).applyMatrix4(f.inv); _b.copy(aim).applyMatrix4(f.inv);
      const B = f.body, pad = 0.004;
      if (_b.x > B.min.x - pad && _b.x < B.max.x + pad && _b.y > B.min.y - pad && _b.y < B.max.y + pad && _b.z > B.min.z - pad && _b.z < B.max.z + pad) continue; // it holds the subject
      _b.lerp(_a, 0.02 / Math.max(0.02, dist)); // stop 2 cm short of the subject
      let t0 = 0, t1 = 1; _seg.copy(_b).sub(_a);
      for (const k of ['x', 'y', 'z']) {
        const d = _seg[k], lo = B.min[k] - _a[k], hi = B.max[k] - _a[k];
        if (Math.abs(d) < 1e-9) { if (lo > 0 || hi < 0) { t0 = 2; break; } continue; }
        let u = lo / d, v = hi / d; if (u > v) [u, v] = [v, u]; t0 = Math.max(t0, u); t1 = Math.min(t1, v); if (t0 > t1) break;
      }
      if (t0 <= t1 && t0 <= 1) { o.visible = false; out.push(o); }
    }
    return out;
  }
  let wasSpringing = false, fitCheckT = 0;
  function stepSprings(dt) { // live tracking: each part eases to its measured pose on a critically damped spring
    let any = false; const w = 55; // rad/s: a still part settles in about 0.12 s, no overshoot
    const tNow = now();
    // The exact solution of the critically damped spring over dt (not an Euler step): stable at any frame time, and a
    // step from rest never overshoots, so a part that moved 2 px glides there and stops.
    const e = Math.exp(-w * dt), sp = (x0, v0) => { const c = v0 + w * x0; return [(x0 + c * dt) * e, (v0 - w * c * dt) * e]; };
    for (const o of parts.values()) {
      const L = o.userData.live; if (!L || L.rest || L.hold) continue;
      if (L.mp && L.tv) { const ahead = Math.min(0.033, Math.max(0, (tNow - L.ts) / 1000)); L.tp.copy(L.mp).addScaledVector(L.tv, ahead); if (ahead >= 0.033) L.tv.multiplyScalar(0.9); } // carried forward between samples
      for (const k of ['x', 'y', 'z']) { const [x, v] = sp(o.position[k] - L.tp[k], L.v[k]); o.position[k] = L.tp[k] + x; L.v[k] = v; }
      let dy = L.tyaw - L.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      { const [x, v] = sp(-dy, L.vyaw); L.yaw = L.tyaw + x; L.vyaw = v; }
      const faceLeft = L.qface.angleTo(L.tq); if (faceLeft > 1e-4) L.qface.slerp(L.tq, 1 - Math.exp(-w * 0.6 * dt)); else L.qface.copy(L.tq);
      o.quaternion.setFromAxisAngle(Y_AXIS, L.yaw).multiply(L.qface); o.updateMatrixWorld(true);
      if (o.position.distanceTo(L.tp) < 3e-5 && Math.abs(dy) < 5e-4 && L.v.length() < 1e-4 && Math.abs(L.vyaw) < 1e-3 && faceLeft < 1e-4) { o.position.copy(L.tp); L.yaw = L.tyaw; L.v.set(0, 0, 0); L.vyaw = 0; L.rest = true; o.quaternion.setFromAxisAngle(Y_AXIS, L.yaw).multiply(L.qface); o.updateMatrixWorld(true); }
      o.userData.kitPose = { p: o.position.clone(), q: o.quaternion.clone() }; any = true;
    }
    return any;
  }
  function perfStats() {
    const d = perf.log.map((x) => x[0]).sort((a, b) => a - b), c = perf.log.map((x) => x[1]);
    if (!d.length) return null; const q = (p) => d[Math.min(d.length - 1, Math.floor(p * d.length))];
    return { frames: d.length, avgMs: +(d.reduce((a, b) => a + b, 0) / d.length).toFixed(2), p50: +q(0.5).toFixed(2), p95: +q(0.95).toFixed(2), p99: +q(0.99).toFixed(2), max: +d[d.length - 1].toFixed(2), over20ms: d.filter((x) => x > 20).length, cpuAvgMs: +(c.reduce((a, b) => a + b, 0) / c.length).toFixed(2), dpr: renderer.getPixelRatio(), px: [renderer.domElement.width, renderer.domElement.height] };
  }
  resize(); raf = requestAnimationFrame(frame);

  function dispose() {
    disposed = true; clearTimeout(libTimer); cancelAnimationFrame(raf); ro.disconnect(); removeEventListener('pointermove', onPointer);
    pt?.dispose?.(); finish.dispose(); envRT?.dispose(); envHDR?.dispose();
    scene.traverse((m) => { if (m.isMesh) { m.geometry.dispose(); [].concat(m.material).forEach((x) => { for (const v of Object.values(x)) if (v?.isTexture) v.dispose(); x.dispose(); }); } });
    renderer.dispose(); renderer.domElement.remove();
  }

  return {
    ready, setPhase, showCapture, flyIn, placeParts, loadModel, playStep, focus, resetView, tour, setTheme, resize, dispose, available, setViewer,
    get phase() { return phase; },
    debug: { ropes, ropeState: ROPE_STATE, veil, scene, camera, renderer, parts, finish, perf, perfStats, invalidate, get pt() { return pt; }, get ptOn() { return ptOn; } },
  };
}
