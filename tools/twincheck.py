#!/usr/bin/env python3
"""twincheck: does the 3D twin match the real desk? One command, a few lines of output.

It talks to a running Bob over the Chrome DevTools port (start Bob with --remote-debugging-port=9333), and:
  1. reads what Bob last measured on the real desk (position, angle, size of every part, in the camera frame);
  2. renders the 3D twin straight down, parts only, over the same footprint as the camera frame;
  3. measures the parts in that render with the same code that measures the camera (main/pose.js);
  4. prints the error per part in millimetres and degrees, and saves camera | twin side by side.

  python3 tools/twincheck.py [--port 9333] [--out twincheck.png] [--tol-mm 5] [--tol-deg 5]

Exit code 0 when every part is within tolerance, 1 when not, 2 when Bob isn't reachable or has no inventory yet.
Standard library only (works on macOS and Windows).
"""
import argparse, base64, json, os, socket, struct, sys, urllib.request

def cdp(port, expression):
    pages = [t for t in json.load(urllib.request.urlopen(f'http://127.0.0.1:{port}/json/list')) if t['type'] == 'page']
    page = next((t for t in pages if t['url'].endswith('web/index.html')), pages[0])
    path = page['webSocketDebuggerUrl'].split(str(port), 1)[1]
    s = socket.create_connection(('127.0.0.1', port))
    key = base64.b64encode(os.urandom(16)).decode()
    s.send(f'GET {path} HTTP/1.1\r\nHost: 127.0.0.1\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: {key}\r\nSec-WebSocket-Version: 13\r\n\r\n'.encode())
    buf = b''
    while b'\r\n\r\n' not in buf: buf += s.recv(1)
    def rx(k):
        d = b''
        while len(d) < k: d += s.recv(k - len(d))
        return d
    payload = json.dumps({'id': 1, 'method': 'Runtime.evaluate', 'params': {'expression': expression, 'awaitPromise': True, 'returnByValue': True}}).encode()
    mask = os.urandom(4); n = len(payload)
    head = bytes([0x81]) + (bytes([0x80 | n]) if n < 126 else bytes([0x80 | 126]) + struct.pack('>H', n) if n < 65536 else bytes([0x80 | 127]) + struct.pack('>Q', n))
    s.send(head + mask + bytes(b ^ mask[i % 4] for i, b in enumerate(payload)))
    while True:
        b1, b2 = rx(2); n = b2 & 127
        if n == 126: n = struct.unpack('>H', rx(2))[0]
        elif n == 127: n = struct.unpack('>Q', rx(8))[0]
        data = rx(n)
        if b1 & 0x0f != 1: continue
        msg = json.loads(data)
        if msg.get('id') == 1:
            r = msg['result']
            if 'exceptionDetails' in r: raise RuntimeError(json.dumps(r['exceptionDetails'])[:600])
            return r['result'].get('value')

JS = r"""
(async () => {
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
  // Measure flat black silhouettes: a brightly lit model on white would break up into pieces.
  let sil = null; scene.traverse((o) => { if (!sil && o.isMesh && o.visible && o.material && !Array.isArray(o.material) && o.material.color) sil = o.material; });
  if (sil) { sil = new sil.constructor(); sil.color.set(0x000000); if ('roughness' in sil) sil.roughness = 1; if ('metalness' in sil) sil.metalness = 0; if ('envMapIntensity' in sil) sil.envMapIntensity = 0; }
  const over = scene.overrideMaterial; scene.overrideMaterial = sil;
  renderer.render(scene, cam);
  scene.overrideMaterial = over;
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
})()
"""

def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--port', type=int, default=9333); ap.add_argument('--out', default='twincheck')
    ap.add_argument('--tol-mm', type=float, default=5); ap.add_argument('--tol-deg', type=float, default=5)
    a = ap.parse_args()
    try: r = cdp(a.port, JS)
    except Exception as e:
        print(f'twincheck: cannot reach Bob on port {a.port}: {e}'); return 2
    if not r or r.get('error'):
        print('twincheck:', (r or {}).get('error', 'no result')); return 2
    mmW, asp = r['mmW'], r['frameAspect']
    print(f"frame = {mmW:.0f} mm wide; tolerance {a.tol_mm:g} mm, {a.tol_deg:g} deg")
    print(f"{'part':<18}{'real x,y mm':>16}{'twin x,y mm':>16}{'off mm':>8}{'real deg':>9}{'twin deg':>9}{'off':>6}{'real LxS mm':>13}{'twin LxS mm':>13}{'floor mm':>9}  ok")
    bad = 0
    for real, twin in zip(r['real'], r['twin']):
        mm = lambda p: ((p['x'] - 0.5) * mmW, (p['y'] - 0.5) * mmW / asp)
        (rx, ry), (tx, ty) = mm(real), mm(twin)
        found = twin.get('measured')
        off = ((rx - tx) ** 2 + (ry - ty) ** 2) ** 0.5 if found else float('nan')
        squarish = real.get('w') and real.get('h') and real['h'] / real['w'] > 0.87
        period = 90 if squarish else 180
        da = abs((real.get('angle', 0) - twin.get('angle', 0) + period / 2) % period - period / 2) if found else float('nan')
        size = lambda p: f"{p.get('w', 0) * mmW:.0f}x{p.get('h', 0) * mmW:.0f}"
        ds = max(abs(real.get('w', 0) - twin.get('w', 0)), abs(real.get('h', 0) - twin.get('h', 0))) * mmW if found else float('nan')
        floor = (r.get('lowest') or {}).get(real['id'])
        ok = found and off <= a.tol_mm and da <= a.tol_deg and ds <= 3 * a.tol_mm and (floor is None or abs(floor) <= 1)
        bad += not ok
        print(f"{real['id']:<18}{rx:>8.0f},{ry:>7.0f}{tx:>8.0f},{ty:>7.0f}{off:>8.1f}{real.get('angle', 0):>9.1f}{twin.get('angle', 0):>9.1f}{da:>6.1f}{size(real):>13}{size(twin) if found else 'NOT DRAWN':>13}{'' if floor is None else f'{floor:.1f}':>9}  {'yes' if ok else 'NO'}")
    for name, key in (('camera', 'cameraPng'), ('twin', 'twinPng')):
        if r.get(key):
            path = f"{a.out}-{name}.jpg"; open(path, 'wb').write(base64.b64decode(r[key])); print(f'saved {os.path.abspath(path)}')
    if r.get('faded'): print('invisible in the app right now (opacity):', r['faded'])
    if r.get('hidden'): print('note: the Bob window is hidden or covered, so its animations are paused')
    print('PASS' if not bad else f'FAIL: {bad} part(s) off')
    return 1 if bad else 0

if __name__ == '__main__':
    sys.exit(main())
