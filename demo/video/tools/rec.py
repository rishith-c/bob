"""Record a running Bob window through its Chrome debug port, for the demo video.

python3 rec.py PORT OUTDIR [SECONDS]      (stops after SECONDS, or when OUTDIR/STOP exists, or on Ctrl-C)

Writes, all stamped with the page's own wall clock (ms since epoch), so picture and sound line up:
  OUTDIR/frames/<ms>.jpg      the window as the app paints it (2x Retina, up to 2560 wide)
  OUTDIR/audio/<id>.mp3       every line Bob speaks: the exact ElevenLabs audio the app plays
  OUTDIR/mic/<id>.webm        every push-to-talk clip the app records from the maker's mic
  OUTDIR/cam/<ms>.mp4         the overhead camera feed the app shows, in 20 s files, at the camera's resolution
  OUTDIR/events.jsonl         when each line starts, pauses and ends; when each mic clip starts and stops

Nothing in the app changes: the page script only listens (wraps play() and MediaRecorder.start to see them) and
reads the camera stream the app already has open. Python stdlib only.
"""
import base64, json, os, select, socket, struct, sys, time, urllib.request

HOOK = r"""
(() => {
  if (window.__bobRec) return 'already';
  const rec = window.__bobRec = { q: [] };
  const push = (o) => rec.q.push(o);
  const b64 = async (blob) => {
    const u = new Uint8Array(await blob.arrayBuffer()); let s = '';
    for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
    return btoa(s);
  };
  const P = HTMLMediaElement.prototype, play = P.play;
  P.play = function () {
    try {
      const el = this;
      if (el.tagName === 'AUDIO' && el.src && el.src.startsWith('blob:') && !el.__rid) {
        const id = el.__rid = Date.now() + '-' + Math.random().toString(36).slice(2, 7);
        fetch(el.src).then((r) => r.blob()).then(b64).then((data) => push({ k: 'clip', id, data }));
        el.addEventListener('playing', () => push({ k: 'playing', id, t: Date.now(), ct: el.currentTime }));
        el.addEventListener('pause', () => push({ k: 'pause', id, t: Date.now(), ct: el.currentTime }));
        el.addEventListener('ended', () => push({ k: 'ended', id, t: Date.now() }));
      }
    } catch (e) {}
    return play.apply(this, arguments);
  };
  const MR = window.MediaRecorder, start = MR.prototype.start;
  MR.prototype.start = function () {
    try {
      if (!this.__ours) {
        const r = this, id = 'mic' + Date.now(), parts = []; let t0 = 0;
        r.addEventListener('start', () => { t0 = Date.now(); push({ k: 'mic-start', id, t: t0 }); });
        r.addEventListener('dataavailable', (e) => e.data && e.data.size && parts.push(e.data));
        r.addEventListener('stop', () => {
          const t1 = Date.now();
          setTimeout(() => b64(new Blob(parts, { type: r.mimeType })).then((data) =>
            push({ k: 'mic', id, t0, t1, mime: r.mimeType, data })), 0);
        });
      }
    } catch (e) {}
    return start.apply(this, arguments);
  };
  // the overhead camera, recorded from the stream the app already shows
  let cam = null, camStream = null;
  let camOff = false;
  setInterval(() => {
    const v = document.getElementById('camera'), s = v && v.srcObject;
    if (camOff || s === camStream) return;
    if (cam && cam.state !== 'inactive') cam.stop();
    camStream = s; cam = null;
    if (!s || !s.getVideoTracks().length) return;
    const type = MR.isTypeSupported('video/mp4;codecs=avc1') ? 'video/mp4;codecs=avc1' : 'video/webm;codecs=vp9';
    const r = cam = new MR(s, { mimeType: type, videoBitsPerSecond: 8e6 }); r.__ours = true;
    const id = 'cam' + Date.now(), parts = []; let t0 = 0;
    const tr = s.getVideoTracks()[0];
    r.addEventListener('start', () => { t0 = Date.now(); push({ k: 'cam-start', id, t: t0, mime: type, settings: tr.getSettings(), label: tr.label }); });
    r.addEventListener('dataavailable', (e) => e.data && e.data.size && parts.push(e.data));
    r.addEventListener('stop', () => { const t1 = Date.now(); setTimeout(() => b64(new Blob(parts, { type })).then((data) => push({ k: 'cam', id, t0, t1, mime: type, data })), 0); });
    r.start();
  }, 1000);
  rec.stopCam = () => { camOff = true; if (cam && cam.state !== 'inactive') cam.stop(); };
  rec.startCam = () => { camOff = false; camStream = undefined; };
  return 'hooked';
})()
"""


class CDP:
    def __init__(self, port):
        t = [x for x in json.load(urllib.request.urlopen(f'http://127.0.0.1:{port}/json/list')) if x['type'] == 'page'][0]
        path = t['webSocketDebuggerUrl'].split(str(port), 1)[1]
        self.s = socket.create_connection(('127.0.0.1', int(port)))
        key = base64.b64encode(os.urandom(16)).decode()
        self.s.send((f"GET {path} HTTP/1.1\r\nHost: 127.0.0.1\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
                     f"Sec-WebSocket-Key: {key}\r\nSec-WebSocket-Version: 13\r\n\r\n").encode())
        buf = b''
        while b'\r\n\r\n' not in buf:
            buf += self.s.recv(1)
        self.n = 0

    def send(self, method, params=None):
        self.n += 1
        p = json.dumps({'id': self.n, 'method': method, 'params': params or {}}).encode()
        m = os.urandom(4); n = len(p)
        h = bytes([0x81]) + (bytes([0x80 | n]) if n < 126 else bytes([0x80 | 126]) + struct.pack('>H', n) if n < 65536
                             else bytes([0x80 | 127]) + struct.pack('>Q', n))
        self.s.sendall(h + m + bytes(b ^ m[i % 4] for i, b in enumerate(p)))
        return self.n

    def _rx(self, k):
        d = bytearray()
        while len(d) < k:
            c = self.s.recv(min(1 << 20, k - len(d)))
            if not c:
                raise EOFError
            d += c
        return bytes(d)

    def recv(self):
        d = b''
        while True:
            b1, b2 = self._rx(2); n = b2 & 127
            if n == 126: n = struct.unpack('>H', self._rx(2))[0]
            elif n == 127: n = struct.unpack('>Q', self._rx(8))[0]
            d += self._rx(n)
            if b1 & 0x80:
                return json.loads(d)


def main():
    port, out = sys.argv[1], sys.argv[2]
    secs = float(sys.argv[3]) if len(sys.argv) > 3 else 1e9
    for d in ('frames', 'audio', 'mic', 'cam'):
        os.makedirs(os.path.join(out, d), exist_ok=True)
    ev = open(os.path.join(out, 'events.jsonl'), 'a')
    c = CDP(port)
    c.send('Page.enable')
    c.send('Page.addScriptToEvaluateOnNewDocument', {'source': HOOK})
    c.send('Runtime.evaluate', {'expression': HOOK + ';window.__bobRec.startCam()'})
    c.send('Page.startScreencast', {'format': 'jpeg', 'quality': 88, 'maxWidth': 2560, 'maxHeight': 1600})
    t0 = time.time(); drain_id = None; last_drain = 0; frames = 0; stopping = False; last_cut = time.time()
    print('recording', out, flush=True)

    def handle(items):
        for o in items:
            k = o.get('k')
            if k == 'clip':
                open(os.path.join(out, 'audio', o['id'] + '.mp3'), 'wb').write(base64.b64decode(o.pop('data')))
            elif k in ('mic', 'cam'):
                ext = 'mp4' if 'mp4' in o.get('mime', '') else 'webm'
                name = f"{o['t0']}.{ext}" if k == 'cam' else o['id'] + '.' + ext
                open(os.path.join(out, k, name), 'wb').write(base64.b64decode(o.pop('data')))
            ev.write(json.dumps(o) + '\n'); ev.flush()

    try:
        while True:
            now = time.time()
            done = now - t0 > secs or os.path.exists(os.path.join(out, 'STOP'))
            if done and not stopping:
                stopping = True; stop_at = now
                c.send('Runtime.evaluate', {'expression': 'window.__bobRec && window.__bobRec.stopCam()'})
            if stopping and now - stop_at > 4:
                break
            if not stopping and now - last_cut > 20:   # the camera in 20 s files, so the page never holds much
                last_cut = now
                c.send('Runtime.evaluate', {'expression': 'window.__bobRec && (window.__bobRec.stopCam(), window.__bobRec.startCam())'})
            if drain_id is None and now - last_drain > 0.5:
                drain_id = c.send('Runtime.evaluate', {'expression': 'JSON.stringify(window.__bobRec ? window.__bobRec.q.splice(0) : [])', 'returnByValue': True})
                last_drain = now
            if not select.select([c.s], [], [], 0.5)[0]:
                continue
            r = c.recv()
            if r.get('method') == 'Page.screencastFrame':
                p = r['params']
                ms = int(p['metadata']['timestamp'] * 1000)
                open(os.path.join(out, 'frames', f'{ms}.jpg'), 'wb').write(base64.b64decode(p['data']))
                c.send('Page.screencastFrameAck', {'sessionId': p['sessionId']})
                frames += 1
                if frames % 300 == 0:
                    print(f'{frames} frames, {now - t0:.0f} s', flush=True)
            elif r.get('id') == drain_id:
                drain_id = None
                v = r.get('result', {}).get('result', {}).get('value')
                if v:
                    handle(json.loads(v))
            elif r.get('method') == 'Page.loadEventFired':
                ev.write(json.dumps({'k': 'reload', 't': int(time.time() * 1000)}) + '\n')
    except KeyboardInterrupt:
        pass
    c.send('Page.stopScreencast')
    print('stopped:', frames, 'frames in', round(time.time() - t0, 1), 's', flush=True)


if __name__ == '__main__':
    main()
