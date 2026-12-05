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
  const lamp = new THREE.SpotLight(0xffc285, 2.2, 1.8, 0.4, 0.8, 2); // ~2700 K; a pool about 45 cm across, soft edge
  lamp.position.set(-0.08, 0.6, -0.12); lamp.target.position.set(0.01, 0, 0.02);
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
  const matMat = new THREE.MeshPhysicalMaterial({ map: matTexture(), roughness: 1, roughnessMap: matWearTexture(), sheen: 0.15, sheenRoughness: 0.8 });
  const mat = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.002, 0.32), matMat);
  mat.position.y = -0.001; mat.receiveShadow = true; bench.add(mat);

  const ready = Promise.all([
    new HDRLoader().loadAsync(here('./assets/studio_small_09_1k.hdr')).then((hdr) => {
      // equirect straight in: three prefilters it for raster, and the path tracer samples it directly
      hdr.mapping = THREE.EquirectangularReflectionMapping; scene.environment = hdr; envHDR = hdr;
    }).catch(() => {}),
    Promise.all([loadTex(here('./assets/oak_veneer_01_diffuse_2k.jpg'), true), loadTex(here('./assets/oak_veneer_01_rough_2k.jpg'), false), loadTex(here('./assets/oak_veneer_01_nor_gl_2k.jpg'), false)])
      .then(([d, r, n]) => { for (const t of [d, r, n]) t?.repeat.set(7.5, 3.75); /* ~0.32 m of grain per tile */ if (d) deskMat.map = d; if (r) deskMat.roughnessMap = r; if (n) { deskMat.normalMap = n; deskMat.normalScale.set(0.6, 0.6); } deskMat.needsUpdate = true; }),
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
  const isLead = (m) => /wire|cable|lead|plug|connector/i.test(m.name + ' ' + (m.material?.name || ''));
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
    let show = face === 'top';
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
    const g = o.userData.ground; let m = o.userData.contact;
    if (!g || !o.userData.hd || !o.visible) { if (m) m.visible = false; return; }
    if (!m) { m = o.userData.contact = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x000000, alphaMap: contactTex, transparent: true, depthWrite: false, opacity: 0.6, polygonOffset: true, polygonOffsetFactor: -2 })); m.renderOrder = 1; scene.add(m); }
    const lift = Math.max(0, o.position.y - g.y), L = o.userData.live, yaw = L ? L.yaw : new THREE.Euler().setFromQuaternion(o.quaternion, 'YXZ').y;
    const c = g.c.clone().setY(0).applyAxisAngle(Y_AXIS, yaw);
    m.visible = true; m.position.set(o.position.x + c.x, 0.0003, o.position.z + c.z); m.rotation.y = yaw;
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
      const top = (o) => o.localToWorld(new THREE.Vector3(0, 0.014, 0)), dir = (o) => new THREE.Vector3(0, 1, 0).applyQuaternion(o.quaternion);
      const p0 = top(a), p3 = top(b), d0 = dir(a), d3 = dir(b);
      const p1 = p0.clone().addScaledVector(d0, 0.012), p2 = p3.clone().addScaledVector(d3, 0.012), mid = p1.clone().lerp(p2, 0.5);
      if (d0.y > 0.5 || d3.y > 0.5) mid.y = Math.max(p1.y, p2.y) + 0.018 + i * 0.002; else mid.y = surface(mid.x, mid.z) + 0.0008;
      setTube(m, curve([p0, p1, mid, p2, p3]), 0.00062);
    });
    { // red male-male jumper: stiff for 2 cm out of each housing, then a soft sag onto the bench
      const a = parts.get('redjumper'), b = redB; redWire.visible = a.visible && a.userData.hd;
      if (redWire.visible) {
        const w = jumperEnds(a).wire, top = (o) => o.localToWorld(w.clone()), dir = (o) => new THREE.Vector3(0, 1, 0).applyQuaternion(o.quaternion);
        const p0 = top(a), d0 = dir(a), p5 = top(b), d5 = dir(b);
        const h = p5.clone().sub(p0).setY(0).normalize(); // the wire leans over toward the other end once it leaves the stiff crimp
        const p1 = p0.clone().addScaledVector(d0, 0.006), p2 = p0.clone().addScaledVector(d0, 0.017).addScaledVector(h, 0.011);
        const p4 = p5.clone().addScaledVector(d5, 0.005), p3 = p5.clone().addScaledVector(d5, 0.012).addScaledVector(h, -0.007);
        const span = p2.distanceTo(p3), m1 = p2.clone().lerp(p3, 0.38), m2 = p2.clone().lerp(p3, 0.72);
        m1.y = Math.max(surface(m1.x, m1.z) + 0.00085, m1.y - span * 0.22); m2.y = Math.max(surface(m2.x, m2.z) + 0.00085, m2.y - span * 0.4); // stiff near the crimp, sagging toward the free end
        setTube(redWire, curve([p0, p1, p2, m1, m2, p3, p4, p5]), 0.00078);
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
  const photoHeld = () => photo.visible && seenNow.some((o) => !o.userData.hd);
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
  const el = renderer.domElement; el.style.touchAction = 'none'; el.style.cursor = 'grab';
  let drag = null;
  el.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, id: e.pointerId }; el.setPointerCapture(e.pointerId); el.style.cursor = 'grabbing'; user.back = null; });
  el.addEventListener('pointermove', (e) => {
    if (!drag) return; const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.x = e.clientX; drag.y = e.clientY;
    user.vaz = -dx * 0.0045; user.vpol = -dy * 0.0035; user.az += user.vaz; user.polar += user.vpol; if (Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) > 4) stopPT();
  });
  el.addEventListener('pointerup', (e) => { const click = drag && Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < 4; drag = null; el.style.cursor = 'grab'; if (click) pick(e); });
  el.addEventListener('wheel', (e) => { e.preventDefault(); user.vzoom += e.deltaY * 0.0006; user.back = null; stopPT(); }, { passive: false });
  el.addEventListener('dblclick', () => { hideLabel(); shoot(baseShot, 1.6); });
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
    shoot({ aim: c, r: Math.max(0.07, sz * 2.6), polar: Math.min(W.polar + user.polar, 62 * deg), az: W.az + user.az, fov: 24, drift: 0.4, isPick: true }, 1.4);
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
    const az = W.az + user.az + d * 0.02 * parallax.x;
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
      const shown = [...parts.values()].filter((o) => o.visible && o.userData.hd), b = new THREE.Box3();
      if (photoHeld()) return photoShot(null);
      shown.forEach((o) => b.expandByObject(o));
      const aim = b.isEmpty() ? new THREE.Vector3() : b.getCenter(new THREE.Vector3()).setY(0.01), span = b.isEmpty() ? 0.2 : Math.max(0.12, b.getSize(new THREE.Vector3()).length());
      return { aim, r: Math.max(0.26, span * 1.9), polar: 48 * deg, az: -14 * deg, fov: 26, drift: 1, orbit: { rate: 0.01, max: 4 * deg, t0: now() } }; // drift settles in ~15 s, then the frame is still and costs nothing
    },
    build: () => SHOTS.inventory(),
    done: () => !(parts.get('plate')?.visible && parts.get('plate').userData.hd) ? SHOTS.inventory() : ({ aim: ASM.clone().add(new THREE.Vector3(0, 0.02, -0.01)), r: 0.42, polar: 58 * deg, az: 30 * deg, fov: 26, drift: 0.6, orbit: { rate: 0.05, max: 14 * deg, t0: now() } }),
  };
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
    const loader = new GLTFLoader(), fresh = [];
    await Promise.all(list.map(async (entry) => {
      const sig = JSON.stringify(entry), ids = [entry.id, ...(entry.aliases || [])];
      const all = [...parts.values()].filter((o) => ids.includes(o.userData.def.id));
      const targets = libDone.get(entry.id) === sig ? all.filter((o) => !o.userData.hd) : all;
      if (!targets.length) return;
      try {
        const g = await glbFor(loader, new URL(entry.file || entry.glb, libUrl).href, entry);
        for (const o of targets) { fitInto(o.userData.inner, g.scene.clone(true), entry); if (Array.isArray(entry.front)) o.userData.front = new THREE.Vector3(...entry.front); o.userData.hd = true; o.userData.inner.visible = true; fresh.push(o); }
        libDone.set(entry.id, sig);
      } catch (e) { console.warn('twin: library part skipped', entry.id, e?.message); }
    }));
    if (!fresh.length) return true;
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
  function anchorOf(o, pin) { const a = o?.userData.inner.userData.anchors; const f = a && (a.get(pinKey(pin)) || a.get(pinKey('D' + pin)) || a.get(pinKey('GPIO' + pin)) || a.get(pinKey('PIN' + pin))); return f ? f() : null; }
  function syncExtras() { // the second housing of each jumper wears the same model as the first
    const pairs = [[parts.get('redjumper'), redB], ...jumperA.map((a, i) => [parts.get(`jumper:${i}`), a])];
    for (const [src, dst] of pairs) { if (!src.userData.hd || dst.userData.hd) continue; dst.remove(dst.children[0]); const c = src.userData.inner.clone(true); c.visible = true; dst.add(c); dst.userData.hd = true; }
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
  async function playStep(step) {
    return serial(async () => {
      stopPT();
      const sc = step?.scene; if (benchScan) fadeScan();
      if (!sc || !sc.part) { await shoot(SHOTS.build(), 1.6); await wait(1.0); settle(); return; }
      const [tid, tpin] = String(sc.target || '').split(':'), kit = /^(plate|bracket|motor|wheel|driver|battery|pi|screw|cable|jumper)$/.test(sc.part), lib = !kit && (drawn(sc.part) || drawn(tid));
      if (lib) { // a library part: push in on the exact pin or screw, hold with a very slow drift
        const shot = closeShot(drawn(tid) || lib, tpin || sc.pin);
        if (baseShot?.macro && baseShot.aim.distanceTo(shot.aim) > 0.04) { macroTarget = 0; await shoot(SHOTS.inventory(), reduced ? 0 : 1.4, { stagger: 0.1 }); } // the last step's close-up pulls back wide first
        baseShot = shot; hideLabel(); macroTarget = 1; aimMacroLight(shot.aim);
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
      await act(sc, kind, side); await cam; await wait(0.4);
      settle();
    });
  }

  // A step check names what it is looking at: fly into a sharp macro of that part, framed like the check's zoom box.
  // focus({ part: 'raspberry-pi-5', pin: '1' }) | focus({ part: 'mg996r', box: { x, y, w, h } (0..1 of the overhead) })
  function focus({ part, pin, box } = {}) {
    return serial(async () => {
      const o = drawn(part);
      if (!o) return false; // nothing drawn to look at: hold the shot, Bob's caption carries it
      stopPT(); const shot = closeShot(o, pin, box);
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
    if (!aim) { const b = bodyCentre(o); aim = b.c; span = b.span * 0.75; }
    const fov = 22, r = Math.max(0.05, Math.max(span, 0.012) * 1.5 / (2 * Math.tan(fov * deg / 2)));
    return { aim, r, polar: 44 * deg, az: W.az, fov, drift: 0.3, macro: true, orbit: { rate: 0.015, max: 5 * deg, push: 0.06, t0: now() } };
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
    if (p === 'done') return serial(async () => { if (photoHeld()) { photoFocus(null, 0); await shoot(photoShot(null), 2.6); return; } dissolvePhoto(); await shoot(SHOTS.done(), 2.6); });
    return Promise.resolve();
  }

  async function showCapture(url) {
    if (!url) return;
    const t = await new Promise((res) => texLoader.load(url, res, undefined, () => res(null)));
    if (!t) return;
    t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    photoMat.uniforms.map.value?.dispose?.(); photoMat.uniforms.map.value = t;
    const a = t.image.width / t.image.height; captureAspect = a; photo.scale.set(1, 1, (FRAME.w / a) / FRAME.h);
    if (frameM) { frameM.h = frameM.w / a; photo.scale.set(frameM.w / FRAME.w, 1, frameM.h / FRAME.h); }
    photo.visible = true; photoMat.uniforms.uReveal.value = 0; stopPT(); for (const o of ghosts.keys()) syncGhost(o);
    await tween(0.6, (s) => (photoMat.uniforms.uOpacity.value = s));
  }
  function dissolvePhoto(dur = 2.2) {
    if (!photo.visible) return Promise.resolve();
    return tween(dur, (s) => (photoMat.uniforms.uReveal.value = ease.inOut(s))).then(() => { photo.visible = false; photoMat.uniforms.uOpacity.value = 0; for (const o of ghosts.keys()) syncGhost(o); });
  }
  async function flyIn() {
    stopPT();
    if (photo.visible && !move) await shoot(topShot(), 0.0);
    const d = photoHeld() ? Promise.resolve() : dissolvePhoto(2.6);
    await shoot(SHOTS.build(), reduced ? 0 : 3.6, { stagger: 0.28 });
    await d; phase = 'build'; settle();
  }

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
  const nice = (id) => id.replace(/[-_]/g, ' ').replace(/\b(\w)/g, (m) => m.toUpperCase());
  function markPending(o) {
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
      if (!L.tq.equals(m.qface)) { L.tq = m.qface.clone(); } // turned over: the face eases too
      L.tp.copy(m.p); L.tyaw = m.yaw; L.rest = false;
    }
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
    const active = tweens.size > 0, springing = stepSprings(dt);
    if (ptOn && (active || move)) stopPT();
    if (active || springing || wiresDirty) { updateWires(); wiresDirty = false; shadowDirty = true; for (const o of seenNow) { syncContact(o); syncGhost(o); } }
    const mi = macroTarget * 0.018; if (Math.abs(macro.intensity - mi) > 1e-5) { macro.intensity += (mi - macro.intensity) * 0.05; dirty = 2; }
    if (!ptOn) evalCamera(t);
    const moved = camMoved();
    if (ptOn) { try { pt.renderSample(); } catch (e) { console.warn('twin: path tracer stopped', e?.message); ptFailed = true; stopPT(); } return; }
    if (!dirty && !active && !springing && !moved && !move && t - lastDraw < 1000) { perf.prev = 0; return; }
    renderer.shadowMap.needsUpdate = shadowDirty; shadowDirty = false; // one shadow-casting light, redrawn only when a part moved
    if (labelAt) { const v = labelAt.clone().project(camera); label.style.left = `${(v.x * 0.5 + 0.5) * size.w}px`; label.style.top = `${(-v.y * 0.5 + 0.5) * size.h}px`; }
    const c0 = performance.now(); finish.render(); const cpu = performance.now() - c0;
    if (perf.prev) { perf.log.push([t - perf.prev, cpu]); if (perf.log.length > 1200) perf.log.shift(); }
    perf.prev = t; lastDraw = t; dirty = Math.max(0, dirty - 1);
  }
  function stepSprings(dt) { // live tracking: each part eases to its measured pose on a critically damped spring
    let any = false; const w = 40; // rad/s: within 1 mm of a 20 mm move in about 120 ms, no overshoot
    for (const o of parts.values()) {
      const L = o.userData.live; if (!L || L.rest) continue;
      for (const k of ['x', 'y', 'z']) { const a = w * w * (L.tp[k] - o.position[k]) - 2 * w * L.v[k]; L.v[k] += a * dt; o.position[k] += L.v[k] * dt; }
      let dy = L.tyaw - L.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      L.vyaw += (w * w * dy - 2 * w * L.vyaw) * dt; L.yaw += L.vyaw * dt;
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
    ready, setPhase, showCapture, flyIn, placeParts, loadModel, playStep, focus, tour, setTheme, resize, dispose, available,
    get phase() { return phase; },
    debug: { scene, camera, renderer, parts, finish, perf, perfStats, invalidate, get pt() { return pt; }, get ptOn() { return ptOn; } },
  };
}
