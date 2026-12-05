"""hc_sr04.step (hc_sr04.py) + KiCad 3D models -> library/parts/hc-sr04.glb, standing upright (transducers face +Z,
header pins point down, pin tips at y=0).
KiCad (CC-BY-SA 4.0): PinHeader_1x04_P2.54mm_Horizontal (front, bottom edge, pins out past the edge),
Crystal_HC49-4H_Vertical (front, between the cans), SOIC-16 (MAX232), SOIC-14 (LM324), SOIC-8 (EM78P153S) and 0805
passives on the back. Board maps (front + back) and the woven transducer mesh are generated here.
usage: build_hc_sr04.py cache_dir out.glb"""
import sys, os, json, math
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import make_glb as M, textures as T
from PIL import Image, ImageDraw, ImageFont, ImageFilter
C, OUT = sys.argv[1], sys.argv[2]
T_PCB, CX, CY, YP = 1.6, 13.0, 0.6, -5.96   # header pads: housing ends flush with the bottom edge
PINX = {'VCC': -3.81, 'TRIG': -1.27, 'ECHO': 1.27, 'GND': 3.81}
rng = np.random.default_rng(9)

def upright(P):   # board frame -> STEP frame (rotate +90 deg about X): front (+z) -> -Y, board up (+y) -> +Z
    P = np.asarray(P, float); return np.stack([P[:, 0], -P[:, 2], P[:, 1]], 1)
def rotz(P, deg):
    a = np.radians(deg); c, s = np.cos(a), np.sin(a)
    return np.stack([c * P[:, 0] - s * P[:, 1], s * P[:, 0] + c * P[:, 1], P[:, 2]], 1)
prims = []
def add(cls, P, N, F, uv=None): prims.append([cls, P, N, F, uv])

# ---------------- board maps (front z=1.6, back z=0), rect x -22.5..22.5, y -10..10
X0, Y0, X1, Y1 = -22.5, -10.0, 22.5, 10.0
WI = 2048; PX = WI / 45.0; HI = int(round(20 * PX))
def px(x, y, back=False): return (((-x if back else x) - X0) * PX, (Y1 - y) * PX)
FT = '/System/Library/Fonts/Supplemental/Arial.ttf'; FB = '/System/Library/Fonts/Supplemental/Arial Bold.ttf'
def layers(): return {k: Image.new('L', (WI, HI), 0) for k in ('cu', 'pad', 'silk', 'hole')}
def txt(d, s, x, y, size, back=False, font=FT):
    f = ImageFont.truetype(font, int(size * PX)); l, t, r, b = f.getbbox(s); cx, cy = px(x, y, back)
    d.text((cx - (l + r) / 2, cy - (t + b) / 2), s, font=f, fill=255)
def circ(d, x, y, r, back=False, w=None):
    cx, cy = px(x, y, back); rr = r * PX
    if w: d.ellipse([cx - rr, cy - rr, cx + rr, cy + rr], outline=255, width=int(w * PX))
    else: d.ellipse([cx - rr, cy - rr, cx + rr, cy + rr], fill=255)
def trace(d, pts, w, back=False):
    q = [px(x, y, back) for x, y in pts]; d.line(q, fill=255, width=max(2, int(w * PX)), joint='curve')
    for x, y in q: d.ellipse([x - w * PX / 2, y - w * PX / 2, x + w * PX / 2, y + w * PX / 2], fill=255)
def compose(Ls, path):
    A = {k: np.asarray(v.filter(ImageFilter.GaussianBlur(0.6)), np.float32)[..., None] / 255 for k, v in Ls.items()}
    lo = np.asarray(Image.fromarray((rng.standard_normal((HI // 4, WI // 4)) * 40 + 128).clip(0, 255).astype(np.uint8)).resize((WI, HI), Image.BICUBIC), np.float32)[..., None] / 255 - 0.5
    mask, mcu = np.array([22, 74, 168], np.float32), np.array([38, 102, 205], np.float32)
    col = mask * (1 - A['cu']) + mcu * A['cu']; col = col * (1 + 0.05 * lo)
    silk = A['silk'] * (1 - A['pad'])
    col = col * (1 - A['pad']) + np.array([200, 201, 203], np.float32) * A['pad']
    col = col * (1 - silk) + np.array([238, 238, 232], np.float32) * silk
    col = col * (1 - A['hole']) + np.array([20, 20, 20], np.float32) * A['hole']
    rough = (0.34 + 0.03 * lo[..., 0]) * (1 - silk[..., 0]) + 0.7 * silk[..., 0]
    rough = rough * (1 - A['pad'][..., 0]) + 0.28 * A['pad'][..., 0]
    orm = np.stack([np.ones_like(rough), rough.clip(0, 1), A['pad'][..., 0]], -1)
    h = A['cu'][..., 0] * 0.6 + silk[..., 0] * 0.5 + A['pad'][..., 0] * 0.8 + 0.02 * lo[..., 0]
    return Image.fromarray(col.clip(0, 255).astype(np.uint8)), Image.fromarray((orm * 255).astype(np.uint8)), T.normal_from_height(h, 2.0)

F_ = layers(); d = {k: ImageDraw.Draw(v) for k, v in F_.items()}
for sx in (-1, 1):
    for sy in (-1, 1):
        circ(d['pad'], sx * 21, sy * 8.5, 1.9); circ(d['hole'], sx * 21, sy * 8.5, 1.1)
    circ(d['silk'], sx * CX, CY, 8.45, w=0.18)
for x in PINX.values():
    circ(d['pad'], x, YP, 0.85); circ(d['hole'], x, YP, 0.5)
for nm, x in PINX.items():
    txt(d['silk'], {'VCC': 'Vcc', 'TRIG': 'Trig', 'ECHO': 'Echo', 'GND': 'Gnd'}[nm], x, -3.45, 0.85)
txt(d['silk'], 'HC-SR04', 0, 2.4, 1.55, font=FB)
txt(d['silk'], 'T', -CX - 6.9, -7.4, 1.4, font=FB); txt(d['silk'], 'R', CX + 6.9, -7.4, 1.4, font=FB)
for x0 in (-2.44, 2.44): circ(d['pad'], x0, 6.5, 0.75)
trace(d['cu'], [(-3.81, YP), (-3.81, -5.6), (-6.0, -3.4), (-6.0, 4.0), (-4.8, 8.8), (4.8, 8.8)], 0.5)
trace(d['cu'], [(3.81, YP), (3.81, -5.4), (5.4, -3.8), (5.4, -1.0)], 0.5)
for x in (-1.27, 1.27): trace(d['cu'], [(x, YP), (x, -3.2)], 0.3)
fb, fo, fn = compose(F_, 'front')

B_ = layers(); d = {k: ImageDraw.Draw(v) for k, v in B_.items()}
back_parts = [('so16', -11.5, 0.6, 90), ('so14', 11.0, 0.6, 90), ('so8', 0.0, 3.2, 0)]
pads = []
for nm, x, y, r in back_parts:
    n = {'so16': 8, 'so14': 7, 'so8': 4}[nm]
    for i in range(n):
        for s in (-1, 1):
            o = (i - (n - 1) / 2) * 1.27
            pads.append((x + (s * 2.7 if r == 0 else o), y + (o if r == 0 else s * 2.7), 0.6 if r == 0 else 1.5, 1.5 if r == 0 else 0.6))
passives = [('r0805', -3.5, -2.5, 0), ('r0805', -7.0, -4.6, 0), ('c0805', 3.5, -2.5, 0), ('r0805', 7.0, -4.6, 0), ('c0805', -6.0, 6.8, 90),
            ('r0805', 6.0, 6.8, 90), ('c0805', -17.0, -6.5, 0), ('r0805', 17.0, -6.5, 0), ('c0805', 0.0, 7.6, 0), ('r0805', -8.0, -7.6, 0),
            ('r0805', 8.0, -7.6, 0), ('c0805', -17.5, 7.0, 90), ('c0805', 17.5, 7.0, 90)]
for nm, x, y, r in passives:
    for s in (-1, 1): pads.append((x + (s * 0.95 if r == 0 else 0), y + (0 if r == 0 else s * 0.95), 1.0 if r == 0 else 1.3, 1.3 if r == 0 else 1.0))
for x, y, w, h in pads:
    a, b = px(x - w / 2, y + h / 2, True), px(x + w / 2, y - h / 2, True)
    d['pad'].rectangle([min(a[0], b[0]), a[1], max(a[0], b[0]), b[1]], fill=255)
for sx in (-1, 1):
    for sy in (-1, 1):
        circ(d['pad'], sx * 21, sy * 8.5, 1.9, True); circ(d['hole'], sx * 21, sy * 8.5, 1.1, True)
    for sy in (-1, 1): circ(d['pad'], sx * (CX + 5.3), CY + sy * 2.5, 0.95, True)
for x in PINX.values(): circ(d['pad'], x, YP, 0.85, True); circ(d['hole'], x, YP, 0.5, True)
for x0 in (-2.44, 2.44): circ(d['pad'], x0, 6.5, 0.75, True)
chip_pads = [q for q in pads[:2 * (8 + 7 + 4)]]
targets = [q for q in pads[2 * (8 + 7 + 4):]] + [(sx * (CX + 5.3), CY + sy * 2.5, 0, 0) for sx in (-1, 1) for sy in (-1, 1)] + [(x, YP, 0, 0) for x in PINX.values()]
def route(a, b, w):   # out of the pad, straight run, one 45-degree jog into the target (how a CAD router leaves it)
    (x0, y0), (x1, y1) = a, b; dx, dy = x1 - x0, y1 - y0
    if abs(dx) > abs(dy):
        xm = x1 - np.sign(dx) * abs(dy); pts = [(x0, y0), (xm, y0), (x1, y1)]
    else:
        ym = y1 - np.sign(dy) * abs(dx); pts = [(x0, y0), (x0, ym), (x1, y1)]
    trace(d['cu'], pts, w, True)
for i, q in enumerate(chip_pads):
    if i % 3 == 2: continue
    t = targets[int(rng.integers(len(targets)))]
    route((q[0], q[1]), (t[0], t[1]), float(rng.choice([0.25, 0.3])))
for k in range(len(targets) - 1):
    if k % 2 == 0: route((targets[k][0], targets[k][1]), (targets[k + 1][0], targets[k + 1][1]), 0.4)
for nm, x, y, r in back_parts:
    w, h = ({'so16': 9.9, 'so14': 8.7}[nm], 3.9) if r == 90 else (3.9, 4.9)
    a, b = px(x - w / 2 - 0.3, y + h / 2 + 0.3, True), px(x + w / 2 + 0.3, y - h / 2 - 0.3, True)
    d['silk'].rectangle([min(a[0], b[0]), a[1], max(a[0], b[0]), b[1]], outline=255, width=int(0.15 * PX))
txt(d['silk'], 'U1', -11.5, -6.6, 0.9, True); txt(d['silk'], 'U2', 11.0, -6.6, 0.9, True); 
bb_, bo, bn = compose(B_, 'back')

# ---------------- geometry
for g in M.load_cache(os.path.join(C, 'hc')):
    lab = g['path'][-1]; P, N, F = g['P'], g['N'], g['F']
    if lab == 'pcb':
        c = P[F].mean(1); n = N[F].mean(1)
        fr = (n[:, 2] > 0.95) & (c[:, 2] > T_PCB - 0.01); bk = (n[:, 2] < -0.95) & (c[:, 2] < 0.01)
        add('pcb_front', P, N, F[fr], M.rect_uv(P, (X0, Y0, X1, Y1)))
        uvb = M.rect_uv(P, (X0, Y0, X1, Y1)); uvb[:, 0] = 1 - uvb[:, 0]
        add('pcb_back', P, N, F[bk], uvb)
        add('pcb_edge', P, N, F[~fr & ~bk])
    elif lab == 'mesh':
        cx = 1 if P[:, 0].mean() > 0 else -1
        add('mesh', P, N, F, M.rect_uv(P, (cx * CX - 6.75, CY - 6.75, cx * CX + 6.75, CY + 6.75)))
    elif lab == 'can':
        rim = P[F].mean(1)[:, 2] > T_PCB + 0.4 + 12.0 - 1.3
        add('can', P, N, F[~rim]); add('can_rim', P, N, F[rim])
    else: add('tin' if lab == 'solder' else lab, P, N, F)

def kicad(name, colmap, rot, dx, dy, back=False, remap=None):
    for g in M.load_cache(os.path.join(C, name)):
        P, N = g['P'].copy(), g['N'].copy()
        if remap: P, N = remap(P), remap(N)
        P, N = rotz(P, rot), rotz(N, rot)
        if back: P[:, 1:] *= -1; N[:, 1:] *= -1; P[:, 2] += 0.0
        else: P[:, 2] += T_PCB
        P[:, 0] += dx; P[:, 1] += dy
        add(colmap[g['color']], P, N, g['F'])
# right-angle header: KiCad (kx: pin direction, ky: row, kz: up) -> board (x = ky + 3.81, y = YP - kx, z = kz): a proper rotation
hdr = lambda Q: np.stack([Q[:, 1], -Q[:, 0], Q[:, 2]], 1)
kicad('ra4', {'#2a2a2a': 'header_black', '#dabb7e': 'gold'}, 0, 3.81, YP, remap=hdr)
kicad('xtal', {'#707070': 'xtal_can', '#664800': 'tin'}, 0, -2.44, 6.5)
CHIP = {'#2a2a2a': None, '#d1d0c6': 'tin', '#afa897': 'pin1'}
for nm, x, y, r in back_parts:
    kicad(nm, {'#2a2a2a': 'chip_' + nm, '#d1d0c6': 'tin', '#afa897': 'pin1'}, r, x, y, back=True)
for nm, x, y, r in passives:
    kicad(nm, {'#d1d0c6': 'tin', '#e3e2ce': 'white_body', '#1c1c1e': 'resistor_top', '#61473a': 'mlcc'}, r, x, y, back=True)

# chip markings
def mark(lines, w, h):
    im = Image.new('RGB', (w, h), (22, 22, 24)); dd = ImageDraw.Draw(im); y = h * 0.3
    for s, sz in lines:
        f = ImageFont.truetype(FT, sz); tw = dd.textlength(s, font=f); dd.text(((w - tw) / 2, y), s, font=f, fill=(120, 120, 122)); y += sz * 1.3
    return im
marks = {'chip_so16': (mark([('MAX232', 120), ('CSE 1925', 90)], 1000, 400), 90),
         'chip_so14': (mark([('LM324', 120), ('KA 1932', 90)], 880, 400), 90),
         'chip_so8': (mark([('EM78P', 70), ('153S', 70), ('1928B', 56)], 400, 500), 0)}

# ---------------- upright transform, UVs for chips (in board coords before the transform)
for p in prims:
    if p[0] in marks:
        im, r = marks[p[0]]
        x, y = [(bx, by) for nm, bx, by, rr in back_parts if 'chip_' + nm == p[0]][0]
        hw, hh = ({'chip_so16': 4.95, 'chip_so14': 4.35}[p[0]], 1.95) if r == 90 else (1.95, 2.45)
        Px, Py = p[1][:, 0] - x, p[1][:, 1] - y
        uv = M.rect_uv(np.stack([-Px, Py, Px * 0], 1), (-hw, -hh, hw, hh))
        p[4] = uv
for p in prims:
    p[1] = upright(p[1]); p[2] = upright(p[2])

J = lambda im, q=88: M.img_bytes(im, 'JPEG', q)
# woven mesh: 0.32 mm pitch plain weave over the 13.5 mm disc
n = 2048; u = np.linspace(0, 13.5 / 0.32, n, endpoint=False)
U, V = np.meshgrid(u, u)
wx = np.clip(1 - np.abs((U % 1) - 0.5) * 2.6, 0, 1); wy = np.clip(1 - np.abs((V % 1) - 0.5) * 2.6, 0, 1)
over = ((np.floor(U) + np.floor(V)) % 2) * 2 - 1
hx = wx * (0.6 + 0.4 * over * np.cos(np.pi * (V % 1 - 0.5) * 2) ** 2 * 0 + 0.3 * np.sin(np.pi * V) * over)
hy = wy * (0.6 - 0.3 * np.sin(np.pi * U) * over)
hm = np.maximum(hx, hy); wire = (hm > 0.05).astype(np.float32)
col = np.where(wire[..., None] > 0, (190 + 55 * hm[..., None]) * np.array([1.0, 1.0, 1.02]), np.array([22, 22, 22]))
mesh_base = Image.fromarray(col.clip(0, 255).astype(np.uint8)).resize((1024, 1024), Image.LANCZOS)
mesh_orm = Image.fromarray(np.stack([np.ones_like(hm), 0.3 + 0.55 * (1 - wire), wire], -1).__mul__(255).astype(np.uint8)).resize((1024, 1024), Image.LANCZOS)
mesh_n = T.normal_from_height(hm, 3.0).resize((1024, 1024), Image.LANCZOS)
nB, oB = T.brushed(512, 0.34, 0.05, 1.0, axis=0); nP, oP = T.plastic(256, 0.42, 0.05, 1.0); nF, oF = T.rubber(256, 0.95)
mats = {
 'pcb_front': {'color': '#ffffff', 'rough': 1.0, 'metal': 1.0, 'base': J(fb), 'orm': J(fo, 90), 'normal': J(fn, 90), 'normal_scale': 0.5, 'clearcoat': (0.15, 0.35)},
 'pcb_back': {'color': '#ffffff', 'rough': 1.0, 'metal': 1.0, 'base': J(bb_), 'orm': J(bo, 90), 'normal': J(bn, 90), 'normal_scale': 0.5, 'clearcoat': (0.15, 0.35)},
 'pcb_edge': {'color': '#2c3a2a', 'rough': 0.6},
 'can': {'color': '#cdcfd1', 'metal': 1.0, 'rough': 0.45, 'normal': J(nB, 85), 'orm': J(oB, 85), 'normal_scale': 0.25, 'uv': 1},
 'can_rim': {'color': '#d2d3d5', 'metal': 1.0, 'rough': 0.62},
 'mesh': {'color': '#ffffff', 'rough': 1.0, 'metal': 1.0, 'base': J(mesh_base), 'orm': J(mesh_orm), 'normal': J(mesh_n), 'normal_scale': 1.0},
 'felt': {'color': '#151515', 'rough': 0.95},
 'header_black': {'color': '#0f0f10', 'rough': 0.34, 'normal': J(nP, 85), 'orm': J(oP, 85), 'normal_scale': 0.15, 'uv': 1, 'clearcoat': (0.3, 0.25)},
 'gold': {'color': '#e8c47c', 'metal': 1.0, 'rough': 0.22},
 'tin': {'color': '#c6c8ca', 'metal': 1.0, 'rough': 0.28},
 'xtal_can': {'color': '#d4d5d6', 'metal': 1.0, 'rough': 0.42},
 'pin1': {'color': '#3a3a3c', 'rough': 0.6},
 'white_body': {'color': '#e9e6da', 'rough': 0.45},
 'resistor_top': {'color': '#151515', 'rough': 0.5},
 'mlcc': {'color': '#8a7252', 'rough': 0.55},
}
for k, (im, r) in marks.items(): mats[k] = {'color': '#ffffff', 'rough': 0.45, 'base': J(im)}
out = []
for cls, P, N, F, uv in prims:
    if len(F) == 0: continue
    if uv is None and mats[cls].get('uv'): uv = M.box_uv(P, N, 3.0)
    out.append((cls, P, N, F, uv))
frame = M.Frame([{'P': p[1]} for p in out])
st = M.write_glb(OUT, out, mats, frame, 'hc-sr04')
st['dims_mm'] = frame.size_mm
an = {nm: frame(upright([[x, YP - 10.04, T_PCB + 1.27]]))[0] for nm, x in PINX.items()}
st['anchors'] = {k: [round(float(v), 6) for v in p] for k, p in an.items()}
st['face_z_m'] = round(float(frame(upright([[0, 0, T_PCB + 0.4 + 12.0]]))[0][2]), 6)
print(json.dumps(st))
