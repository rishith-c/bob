// gravitycheck (varun/claude): does the 3D twin obey gravity? Read-only: it measures the scene and changes nothing.
// Run in the scene's page (web/scene/dev.html, or Bob with the twin open):
//   const { gravitycheck } = await import('/tools/gravitycheck.js');   // file:// in Bob: import('../tools/gravitycheck.js')
//   gravitycheck(window.twin || window.bobTwin)  ->  { ok, problems: [...], parts, wires }
// Rules, with real-world numbers (Dupont jumpers: 26 AWG stranded, ~1.6 mm over the insulation, 2.54 mm housings about
// 14 mm long; MG996R lead: 300 mm; jumpers come in 100/150/200/300 mm):
//   parts  - nothing goes into the mat (more than 0.5 mm) and nothing floats: a part's lowest point is on the mat or on
//            another part under it (a part held by a 3D hand is skipped). Parts don't pass through each other.
//   wires  - no point under the mat. Away from its ends (the first and last ~20 mm stay stiff out of a housing or a
//            crimp, which can stand up out of a housing plugged straight down), a wire can't rise more than that
//            above the higher of its two ends: a flexible wire hangs, it doesn't arch. Jumper housings count as parts.
//            It lies on the mat, or on a part, wherever it is below 3 mm (resting, not hovering a hair above).
const MM = 0.001;

export function gravitycheck(twin, { tolMm = 0.5, stiffMm = 20, hoverMm = 3 } = {}) {
  const scene = twin?.debug?.scene, parts = twin?.debug?.parts;
  if (!scene || !parts) return { ok: false, problems: ['no twin scene: pass window.twin (dev.html) or window.bobTwin (Bob)'] };
  let Box3 = null;
  scene.traverse((m) => { if (!Box3 && m.isMesh) { m.geometry.computeBoundingBox(); Box3 = m.geometry.boundingBox.constructor; } });
  const problems = [], tol = tolMm * MM;
  const box = (o) => new Box3().setFromObject(o, true);

  // ---- parts
  // the parts, plus the loose extras that wear a part's model (the second housing of each jumper)
  const extras = scene.children.filter((o) => o.isGroup && o.userData.hd && ![...parts.values()].includes(o));
  extras.forEach((o, k) => { if (!o.name) o.userData.checkName = `jumper housing #${k}`; });
  const shown = [...parts.values(), ...extras].filter((o) => o.visible && o.parent === scene).map((o) => [o, box(o)]).filter(([, b]) => !b.isEmpty());
  const nameOf = (o) => o.name || o.userData.checkName || 'part';
  const overlapXZ = (a, b) => a.max.x > b.min.x && a.min.x < b.max.x && a.max.z > b.min.z && a.min.z < b.max.z;
  for (const [o, b] of shown) {
    const low = b.min.y;
    if (low < -tol) { problems.push(`part ${nameOf(o)}: ${(-low / MM).toFixed(1)} mm into the mat`); continue; }
    if (low <= tol) continue;
    // on top of another part, or plugged into it (a housing on header pins sits inside the board's box)
    const resting = shown.some(([p, c]) => p !== o && overlapXZ(b, c) && low > c.min.y - tol && low < c.max.y + 2 * MM);
    if (!resting) problems.push(`part ${nameOf(o)}: floats ${(low / MM).toFixed(1)} mm above the mat with nothing under it`);
  }
  for (let i = 0; i < shown.length; i++) for (let j = i + 1; j < shown.length; j++) {
    const a = shown[i][1].clone().expandByScalar(-tol), c = shown[j][1].clone().expandByScalar(-tol);
    if (!a.intersectsBox(c)) continue;
    const vol = ['x', 'y', 'z'].map((k) => Math.min(a.max[k], c.max[k]) - Math.max(a.min[k], c.min[k]));
    // mounted parts sit on each other by design (a board on standoffs); flag only real interpenetration, both on the bench
    if (shown[i][0].userData.state !== 'mounted' && shown[j][0].userData.state !== 'mounted' && Math.min(...vol) > 2 * MM)
      problems.push(`parts ${nameOf(shown[i][0])} and ${nameOf(shown[j][0])} pass through each other (${vol.map((v) => (v / MM).toFixed(0)).join(' x ')} mm)`);
  }

  // ---- wires: every visible tube (jumpers, leads)
  const wires = [];
  const surfaceUnder = (p) => { // the highest part top under this point, else the mat (y = 0)
    let y = 0;
    for (const [, b] of shown) if (p.x > b.min.x && p.x < b.max.x && p.z > b.min.z && p.z < b.max.z && b.max.y <= p.y + 1 * MM) y = Math.max(y, b.max.y);
    return y;
  };
  scene.traverse((m) => {
    if (!m.isMesh || !m.visible || m.geometry?.type !== 'TubeGeometry') return;
    let v = m; while (v) { if (!v.visible) return; v = v.parent; }
    const path = m.geometry.parameters.path, r = m.geometry.parameters.radius || 0, len = path.getLength();
    const n = Math.max(12, Math.round(len / (5 * MM))), pts = path.getSpacedPoints(n).map((p) => p.clone().applyMatrix4(m.matrixWorld));
    const name = `wire #${wires.length} (#${m.material?.color?.getHexString?.() || '?'}, ${(len / MM).toFixed(0)} mm)`;
    const top = Math.max(pts[0].y, pts[n].y), stiff = Math.min(n / 2, Math.ceil((stiffMm * MM) / (len / n)));
    let under = 0, arch = 0, hover = 0;
    pts.forEach((p, k) => {
      if (p.y - r < -tol) under = Math.max(under, -(p.y - r));
      if (k < stiff || k > n - stiff) return;
      if (p.y > top + stiffMm * MM) arch = Math.max(arch, p.y - top);   // the stiff crimp can stand up out of a housing, no higher
      const gapBelow = p.y - r - surfaceUnder(p);
      if (gapBelow > tol && gapBelow < hoverMm * MM) hover++;
    });
    if (under) problems.push(`${name}: ${(under / MM).toFixed(1)} mm under the mat`);
    if (arch) problems.push(`${name}: arches ${(arch / MM).toFixed(0)} mm above its higher end (past its stiff ${stiffMm} mm a wire hangs, it can't stand up)`);
    if (hover > n * 0.15) problems.push(`${name}: hovers just above the surface along ${Math.round((100 * hover) / n)}% of it (should rest on it)`);
    wires.push({ name, lowMm: +(Math.min(...pts.map((p) => p.y)) / MM).toFixed(1), highMm: +(Math.max(...pts.map((p) => p.y)) / MM).toFixed(1) });
  });
  // ---- rope wires (web/scene/ropes.js, meshes named wire*): simulated rope, so check the shape it settled into.
  // No vertex under the mat, and a rope touches something somewhere: a lead held up by nothing is floating. A part in
  // the 3D hand (visible, not on the bench) holds its lead up, so touching a held part counts.
  const held = [...parts.values()].filter((o) => o.visible && o.parent && o.parent !== scene).map((o) => box(o).expandByScalar(5 * MM)).filter((b) => !b.isEmpty());
  scene.traverse((m) => {
    if (!m.isMesh || !/^wire/.test(m.name) || m.geometry?.type === 'TubeGeometry' || !m.geometry?.attributes?.position) return;
    let v = m; while (v) { if (!v.visible) return; v = v.parent; }
    m.updateMatrixWorld(true);
    const pos = m.geometry.attributes.position, p = new (scene.position.constructor)(), step = Math.max(1, Math.floor(pos.count / 400));
    let low = Infinity, high = -Infinity, touch = Infinity;
    for (let k = 0; k < pos.count; k += step) {
      p.fromBufferAttribute(pos, k).applyMatrix4(m.matrixWorld);
      low = Math.min(low, p.y); high = Math.max(high, p.y);
      touch = Math.min(touch, held.some((b) => b.containsPoint(p)) ? 0 : p.y - surfaceUnder(p));
    }
    if (!Number.isFinite(low)) return;
    const name = `rope ${m.name}`;
    if (low < -tol) problems.push(`${name}: ${(-low / MM).toFixed(1)} mm under the mat`);
    if (touch > hoverMm * MM) problems.push(`${name}: touches nothing - its lowest point is ${(touch / MM).toFixed(1)} mm above what's under it`);
    wires.push({ name, lowMm: +(low / MM).toFixed(1), highMm: +(high / MM).toFixed(1) });
  });
  return { ok: !problems.length, problems, parts: shown.map(([o]) => nameOf(o)), wires };
}
