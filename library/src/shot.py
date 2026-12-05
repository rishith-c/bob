"""Screenshot library/preview.html with headless Chrome over CDP (stdlib only).
usage: shot.py out.png 'preview.html?glb=...' [timeout_s]   (served at http://localhost:8781/library/)"""
import sys, json, time, base64, socket, os, struct, subprocess, urllib.request, random, tempfile
out, rel = sys.argv[1], sys.argv[2]; TO = float(sys.argv[3]) if len(sys.argv) > 3 else 120
port = random.randint(9300, 9800)
prof = tempfile.mkdtemp(prefix='shot')
chrome = subprocess.Popen(['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '--headless=new', f'--remote-debugging-port={port}',
    f'--user-data-dir={prof}', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader',
    '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding',
    '--window-size=2000,1600', '--hide-scrollbars', 'about:blank'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
try:
    for _ in range(100):
        try: tabs = json.load(urllib.request.urlopen(f'http://127.0.0.1:{port}/json')); break
        except Exception: time.sleep(0.2)
    ws_url = [t for t in tabs if t['type'] == 'page'][0]['webSocketDebuggerUrl']
    host, path = ws_url[5:].split('/', 1); h, p = host.split(':')
    s = socket.create_connection((h, int(p))); key = base64.b64encode(os.urandom(16)).decode()
    s.send(f'GET /{path} HTTP/1.1\r\nHost: {host}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: {key}\r\nSec-WebSocket-Version: 13\r\n\r\n'.encode())
    buf = b''
    while b'\r\n\r\n' not in buf: buf += s.recv(4096)
    buf = buf.split(b'\r\n\r\n', 1)[1]
    def send(obj):
        d = json.dumps(obj).encode(); m = os.urandom(4); hdr = bytes([0x81])
        n = len(d); hdr += bytes([0x80 | n]) if n < 126 else (bytes([0x80 | 126]) + struct.pack('>H', n) if n < 65536 else bytes([0x80 | 127]) + struct.pack('>Q', n))
        s.send(hdr + m + bytes(b ^ m[i % 4] for i, b in enumerate(d)))
    def recvn(n):
        global buf
        while len(buf) < n: buf += s.recv(1 << 20)
        r, buf = buf[:n], buf[n:]; return r
    def recv():
        data = b''
        while True:
            b0, b1 = recvn(2); n = b1 & 127
            if n == 126: n = struct.unpack('>H', recvn(2))[0]
            elif n == 127: n = struct.unpack('>Q', recvn(8))[0]
            data += recvn(n)
            if b0 & 0x80: return json.loads(data)
    mid = [0]
    def call(method, **params):
        mid[0] += 1; send({'id': mid[0], 'method': method, 'params': params})
        while True:
            r = recv()
            if r.get('id') == mid[0]: return r
            if r.get('method') == 'Runtime.exceptionThrown': print('PAGE EXC', json.dumps(r['params'])[:600])
            if r.get('method') == 'Runtime.consoleAPICalled': print('console', ' '.join(str(a.get('value', a.get('description', ''))) for a in r['params']['args'])[:300])
    call('Runtime.enable')
    call('Page.navigate', url='http://localhost:8781/library/' + rel)
    t0 = time.time()
    while time.time() - t0 < TO:
        r = call('Runtime.evaluate', expression='window.__ready ? JSON.stringify(window.__info) : ""', returnByValue=True)
        v = r.get('result', {}).get('result', {}).get('value')
        if v: print('info', v); break
        time.sleep(0.5)
    else: print('TIMEOUT')
    r = call('Runtime.evaluate', expression='(()=>{const c=document.querySelector("canvas");return c?[c.width,c.height]:null})()', returnByValue=True)
    w, hh = r['result']['result']['value'] or [1600, 1100]
    r = call('Page.captureScreenshot', format='png', clip={'x': 0, 'y': 0, 'width': w, 'height': hh, 'scale': 1})
    open(out, 'wb').write(base64.b64decode(r['result']['data'])); print('saved', out)
finally:
    chrome.kill()
