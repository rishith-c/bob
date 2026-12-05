"""PCA9685 16-channel servo driver: board-top maps rendered from Adafruit's own EagleCAD board
(Adafruit-16-Channel-PWM-Servo-Driver-PCB, "Adafruit PCA9685 rev C.brd", CC-BY-SA 3.0): top copper (traces, pads,
vias) under a dark blue solder mask, white silkscreen (plain texts + package outlines), HASL tin on the exposed pads.
Logos (the Adafruit flower, "adafruit!") are left off, as on the common clone.
Eagle coordinates = the Adafruit STEP frame (mm), so the maps are UV-exact on the board rect.
usage: pca9685_tex.py board.brd out_dir   -> pca_base.jpg pca_orm.jpg pca_normal.jpg + rect.json"""
import sys, os, json, math
import xml.etree.ElementTree as ET
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter

BRD, OUT = sys.argv[1], sys.argv[2]
os.makedirs(OUT, exist_ok=True)
X0, Y0, X1, Y1 = -1.905, -6.477, 60.325, 18.923
PX = 4096 / (X1 - X0)
WI, HI = 4096, int(round((Y1 - Y0) * PX))
def px(x, y): return ((x - X0) * PX, (Y1 - y) * PX)

root = ET.parse(BRD).getroot(); board = root.find('drawing/board')
pk = {}
for lib in board.find('libraries'):
    for p in lib.iter('package'): pk[(lib.get('name'), p.get('name'))] = p

L = {k: Image.new('L', (WI, HI), 0) for k in ('cu', 'pad', 'silk', 'hole')}
D = {k: ImageDraw.Draw(v) for k, v in L.items()}
def line(d, a, b, w):
    (x1, y1), (x2, y2) = px(*a), px(*b); r = max(w * PX / 2, 0.8)
    d.line([x1, y1, x2, y2], fill=255, width=int(round(2 * r)))
    for x, y in ((x1, y1), (x2, y2)): d.ellipse([x - r, y - r, x + r, y + r], fill=255)
def arc_pts(a, b, curve, n=24):   # Eagle wire with curve (degrees, CCW positive)
    (x1, y1), (x2, y2) = a, b; th = math.radians(curve)
    c = math.hypot(x2 - x1, y2 - y1); R = c / (2 * math.sin(th / 2))
    mx, my = (x1 + x2) / 2, (y1 + y2) / 2; h = R * math.cos(th / 2)
    ux, uy = -(y2 - y1) / c, (x2 - x1) / c
    cx, cy = mx + ux * h, my + uy * h
    a0 = math.atan2(y1 - cy, x1 - cx)
    return [(cx + abs(R) * math.cos(a0 + th * t / n), cy + abs(R) * math.sin(a0 + th * t / n)) for t in range(n + 1)]
def wire(d, e, T=lambda x, y: (x, y)):
    a = T(float(e.get('x1')), float(e.get('y1'))); b = T(float(e.get('x2')), float(e.get('y2'))); w = float(e.get('width', 0.1))
    if e.get('curve'):
        ps = arc_pts((float(e.get('x1')), float(e.get('y1'))), (float(e.get('x2')), float(e.get('y2'))), float(e.get('curve')))
        ps = [T(*p) for p in ps]
        for p, q in zip(ps, ps[1:]): line(d, p, q, w)
    else: line(d, a, b, w)

def rot_of(s):
    s = s or 'R0'; m = 'M' in s; return m, float(s.replace('M', '').replace('S', '').replace('R', '') or 0)
FONT = '/System/Library/Fonts/Supplemental/Arial.ttf'
def text(d, s, x, y, size, rot):
    if not s or s.startswith('>'): return
    m, ang = rot_of(rot)
    f = ImageFont.truetype(FONT, max(6, int(size * PX * 1.12)))
    l, t, r, b = f.getbbox(s); w, h = r - l, size * PX
    im = Image.new('L', (int(w + 8), int(f.size * 1.4)), 0); ImageDraw.Draw(im).text((4 - l, 0), s, font=f, fill=255)
    asc = f.getmetrics()[0]
    ax, ay = px(x, y)
    if ang == 90:
        im = im.rotate(90, expand=True)
        Image.Image.paste(L['silk'], 255, (int(ax - asc), int(ay - im.size[1] + 4)), im)
    elif ang == 180:   # Eagle keeps R180 text readable: box to the left of and below the anchor
        L['silk'].paste(255, (int(ax - w - 4), int(ay)), im)
    else:
        L['silk'].paste(255, (int(ax - 4), int(ay - asc)), im)

# ---- plain: silkscreen texts (top layer 21)
for e in board.find('plain'):
    if e.get('layer') != '21': continue
    if e.tag == 'text' and e.text != 'adafruit!': text(D['silk'], e.text, float(e.get('x')), float(e.get('y')), float(e.get('size')), e.get('rot'))
    elif e.tag == 'wire': wire(D['silk'], e)

# ---- elements: pads, smds, package silk
for el in board.find('elements'):
    m, ang = rot_of(el.get('rot'))
    if m: continue                                  # bottom-side parts (test points)
    if el.get('package', '').startswith(('ADAFRUIT', 'PCBFEAT')): continue   # logo / rev mark left off
    p = pk[(el.get('library'), el.get('package'))]
    ex, ey = float(el.get('x')), float(el.get('y')); c, s = math.cos(math.radians(ang)), math.sin(math.radians(ang))
    T = lambda x, y: (ex + c * x - s * y, ey + s * x + c * y)
    for e in p:
        if e.tag == 'smd' and e.get('layer') == '1':
            dx, dy = float(e.get('dx')) / 2, float(e.get('dy')) / 2; x, y = float(e.get('x')), float(e.get('y'))
            q = [px(*T(x + sx * dx, y + sy * dy)) for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
            D['pad'].polygon(q, fill=255)
        elif e.tag == 'pad':
            x, y = T(float(e.get('x')), float(e.get('y'))); dr = float(e.get('drill')); dia = float(e.get('diameter') or dr * 1.8)
            cx, cy = px(x, y); r = dia / 2 * PX
            if e.get('shape') == 'octagon':
                D['pad'].polygon([(cx + r / math.cos(math.pi / 8) * math.cos(math.pi / 8 + k * math.pi / 4),
                                   cy + r / math.cos(math.pi / 8) * math.sin(math.pi / 8 + k * math.pi / 4)) for k in range(8)], fill=255)
            else: D['pad'].ellipse([cx - r, cy - r, cx + r, cy + r], fill=255)
            rh = dr / 2 * PX; D['hole'].ellipse([cx - rh, cy - rh, cx + rh, cy + rh], fill=255)
        elif e.tag == 'hole':
            x, y = T(float(e.get('x')), float(e.get('y'))); cx, cy = px(x, y); rh = float(e.get('drill')) / 2 * PX
            D['hole'].ellipse([cx - rh, cy - rh, cx + rh, cy + rh], fill=255)
        elif e.tag == 'wire' and e.get('layer') == '21': wire(D['silk'], e, T)
        elif e.tag == 'circle' and e.get('layer') in ('21', '1'):
            x, y = T(float(e.get('x')), float(e.get('y'))); cx, cy = px(x, y); r = float(e.get('radius')) * PX; w = float(e.get('width')) * PX
            k = 'silk' if e.get('layer') == '21' else 'pad'
            if w == 0: D[k].ellipse([cx - r, cy - r, cx + r, cy + r], fill=255)
            else: D[k].ellipse([cx - r - w / 2, cy - r - w / 2, cx + r + w / 2, cy + r + w / 2], outline=255, width=max(1, int(w)))
        elif e.tag == 'rectangle' and e.get('layer') == '21':
            a = px(*T(float(e.get('x1')), float(e.get('y1')))); b = px(*T(float(e.get('x2')), float(e.get('y2'))))
            D['silk'].rectangle([min(a[0], b[0]), min(a[1], b[1]), max(a[0], b[0]), max(a[1], b[1])], fill=255)

# ---- signals: top copper traces, vias, top pours
for sig in board.find('signals'):
    for e in sig:
        if e.tag == 'wire' and e.get('layer') == '1': wire(D['cu'], e)
        elif e.tag == 'via':
            cx, cy = px(float(e.get('x')), float(e.get('y'))); dr = float(e.get('drill')); r = max(dr / 2 + 0.2, float(e.get('diameter') or 0) / 2) * PX
            D['cu'].ellipse([cx - r, cy - r, cx + r, cy + r], fill=255)
            rh = dr / 2 * PX; D['hole'].ellipse([cx - rh, cy - rh, cx + rh, cy + rh], fill=255)
        elif e.tag == 'polygon' and e.get('layer') == '1':
            q = [px(float(v.get('x')), float(v.get('y'))) for v in e if v.tag == 'vertex']
            D['cu'].polygon(q, fill=255)

A = {k: np.asarray(v, np.float32) / 255 for k, v in L.items()}
cu = np.maximum(A['cu'], A['pad'])
silk = A['silk'] * (1 - A['pad'])                       # silk is clipped off the pads
rng = np.random.default_rng(3)
noise = np.asarray(Image.fromarray((rng.standard_normal((HI // 4, WI // 4)) * 40 + 128).clip(0, 255).astype(np.uint8)).resize((WI, HI), Image.BICUBIC), np.float32) / 255 - 0.5
fine = rng.standard_normal((HI, WI)).astype(np.float32)

mask = np.array([16, 36, 112], np.float32)      # dark blue solder mask (clone)
mask_cu = np.array([30, 62, 160], np.float32)   # mask over copper reads lighter
tin = np.array([196, 198, 200], np.float32)
silkc = np.array([236, 236, 230], np.float32)
blur = lambda a, r: np.asarray(Image.fromarray((a * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(r)), np.float32) / 255
cus = blur(A['cu'], 1.2)
col = mask[None, None] * (1 - cus[..., None]) + mask_cu[None, None] * cus[..., None]
col *= (1 + 0.05 * noise[..., None])
pad = blur(A['pad'], 0.7)[..., None]
col = col * (1 - pad) + (tin[None, None] * (1 + 0.04 * fine[..., None])) * pad
sl = blur(silk, 0.6)[..., None]
col = col * (1 - sl) + silkc[None, None] * (1 + 0.03 * fine[..., None]) * sl
ho = blur(A['hole'], 0.5)[..., None]
col = col * (1 - ho) + np.array([18, 18, 18], np.float32) * ho
Image.fromarray(col.clip(0, 255).astype(np.uint8)).save(os.path.join(OUT, 'pca_base.jpg'), quality=90)
# ORM: mask glossy (0.32), silk matte (0.7), tin metallic (0.28)
rough = 0.32 + 0.03 * noise
rough = rough * (1 - sl[..., 0]) + 0.7 * sl[..., 0]
rough = rough * (1 - pad[..., 0]) + (0.28 + 0.05 * fine * 0.3) * pad[..., 0]
metal = pad[..., 0]
orm = np.stack([np.ones_like(rough), rough.clip(0, 1), metal], -1)
Image.fromarray((orm * 255).astype(np.uint8)).save(os.path.join(OUT, 'pca_orm.jpg'), quality=92)
# normal: copper under mask 35 um, silk 20 um, tin pads domed
h = blur(A['cu'], 1.5) * 0.6 + blur(silk, 0.8) * 0.5 + blur(A['pad'], 1.5) * 0.8 + 0.02 * noise
dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * 2.2; dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * 2.2
n = np.stack([-dx, dy, np.ones_like(h)], -1); n /= np.linalg.norm(n, axis=-1, keepdims=True)
Image.fromarray(((n * 0.5 + 0.5) * 255).astype(np.uint8)).save(os.path.join(OUT, 'pca_normal.jpg'), quality=92)
json.dump({'rect': [X0, Y0, X1, Y1], 'size': [WI, HI]}, open(os.path.join(OUT, 'rect.json'), 'w'))
print('maps', WI, HI)
