// Dev only: the render+measure half of tools/twincheck.py, as a module (dev.html's CSP has no eval).
// Regenerate from tools/twincheck.py when that changes.
export const run = () => (async () => {
  const seen = window.bobDebug && window.bobDebug.seen, scale = window.bobDebug && window.bobDebug.scale;
  const d = window.bobTwin && window.bobTwin.debug;
  if (!seen || !seen.length) return { error: 'Bob has no inventory yet (lay out parts and run the inventory first)' };
  if (!d) return { error: 'the 3D scene is not loaded' };
  const mmW = scale && scale.mmPerFrameWidth;
  if (!mmW) return { error: 'no real-world scale yet (needs a part of known size in view, e.g. the Pi)' };
  const { scene, camera, renderer } = d;
  const canvas = renderer.domElement, W = canvas.width, H = canvas.height;
  // Straight down from far above with a long lens (as good as orthographic), footprint = the camera frame's width.
  const cam = camera.clone();
  const widthM = mmW / 1000, heightM = widthM * H / W, dist = 60;
  if (cam.clearViewOffset) cam.clearViewOffset(); cam.zoom = 1; if (cam.filmOffset) cam.filmOffset = 0;
  cam.fov = 2 * Math.atan(heightM / 2 / dist) * 180 / Math.PI; cam.aspect = W / H; cam.near = 1; cam.far = 200;
  cam.position.set(0, dist, 0); cam.up.set(0, 0, -1); cam.lookAt(0, 0, 0); cam.updateProjectionMatrix(); cam.updateMatrixWorld(true);
  // Parts only, on white.
  const keep = new Set();
  for (const o of d.parts.values()) if (o.userData.seen && o.visible) { let p = o; while (p) { keep.add(p); p = p.parent; } o.traverse((c) => keep.add(c)); }
  const hidden = [];
  scene.traverse((o) => { if (!keep.has(o) && o.visible && (o.isMesh || o.isLine || o.isPoints || o.isSprite)) { o.visible = false; hidden.push(o); } });
  let Color = null; scene.traverse((o) => { if (!Color && o.material && o.material.color && o.material.color.isColor) Color = o.material.color.constructor; });
  const bg = scene.background, clear = Color ? renderer.getClearColor(new Color()) : null, alpha = renderer.getClearAlpha();
  // A part still fading in (or stuck faded out) is measured anyway, and reported.
  const faded = {}, mats = [];
  for (const o of d.parts.values()) if (o.userData.seen && o.visible) o.traverse((m) => { for (const mat of [].concat(m.material || [])) {
    if (mat.opacity < 0.99) faded[o.userData.seen.id] = Math.round(mat.opacity * 100) / 100;
    mats.push([mat, mat.opacity, mat.transparent]); mat.opacity = 1; mat.transparent = false; } });
  scene.background = null; renderer.setClearColor(0xffffff, 1);
  renderer.render(scene, cam);
  for (const [mat, op, tr] of mats) { mat.opacity = op; mat.transparent = tr; }
  const shot = document.createElement('canvas'); shot.width = 1280; shot.height = Math.round(1280 * H / W);
  const g = shot.getContext('2d', { willReadFrequently: true }); g.drawImage(canvas, 0, 0, shot.width, shot.height);
  scene.background = bg; if (clear && clear.isColor) renderer.setClearColor(clear, alpha); for (const o of hidden) o.visible = true;
  // The render covers the frame's width; its height may differ from the camera's 16:9. Convert hints into render space.
  const v = document.getElementById('camera');
  const frameAspect = v && v.videoWidth ? v.videoWidth / v.videoHeight : 16 / 9, shotAspect = shot.width / shot.height;
  const toShot = (p) => ({ ...p, y: 0.5 + (p.y - 0.5) * shotAspect / frameAspect });
  const fromShot = (p) => ({ ...p, y: 0.5 + (p.y - 0.5) * frameAspect / shotAspect });
  const hints = seen.map((p) => toShot({ id: p.id, x: p.x, y: p.y, angle: p.angle, w: p.w, h: p.h }));
  const r = await window.bob.track({ data: g.getImageData(0, 0, shot.width, shot.height).data, width: shot.width, height: shot.height, seen: hints });
  const twin = r.seen.map(fromShot);
  // Camera frame, small, for the side by side.
  let cameraPng = null;
  if (v && v.videoWidth) { const c = document.createElement('canvas'); c.width = 640; c.height = Math.round(640 / frameAspect); c.getContext('2d').drawImage(v, 0, 0, c.width, c.height); cameraPng = c.toDataURL('image/jpeg', 0.8).split(',')[1]; }
  const small = document.createElement('canvas'); small.width = 640; small.height = Math.round(640 / shotAspect); small.getContext('2d').drawImage(shot, 0, 0, small.width, small.height);
  let lowest = null;
  for (const o of d.parts.values()) if (o.userData.seen && o.visible) { o.updateMatrixWorld(true); let min = Infinity;
    o.traverse((m) => { if (!m.isMesh || !m.geometry) return; if (!m.geometry.boundingBox) m.geometry.computeBoundingBox(); const b = m.geometry.boundingBox, e = m.matrixWorld.elements;
      for (const x of [b.min.x, b.max.x]) for (const y of [b.min.y, b.max.y]) for (const z of [b.min.z, b.max.z]) min = Math.min(min, e[1] * x + e[5] * y + e[9] * z + e[13]); });
    (lowest ||= {})[o.userData.seen.id] = Math.round(min * 10000) / 10; }
  return { mmW, frameAspect, real: seen, twin, lowest, faded, hidden: document.hidden, cameraPng, twinPng: small.toDataURL('image/jpeg', 0.85).split(',')[1] };
})();
