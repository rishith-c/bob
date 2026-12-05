"""PCA9685 16-channel 12-bit PWM / servo driver (Adafruit 815 layout, dark-blue clone finish) -> library/parts/pca9685.glb
Geometry: Adafruit's official STEP (Adafruit_CAD_Parts "815 Servo Driver 16 Channel": board with plated holes, PCA9685
TSSOP-28, TO-252 reverse-polarity FET, 3.5 mm 2-way terminal block, 4x 3x4 servo headers, resistor packs, LED) +
KiCad 3D library (CC-BY-SA 4.0): 8 mm radial electrolytic (C2, E3,5-8 footprint) lengthened to the 8 x 11.5 mm can,
1x06 right-angle headers on both ends, 0805 C1/R7. Coloured header housings: pca9685_parts.py. Board maps:
pca9685_tex.py from Adafruit's EagleCAD board.
usage: build_pca9685.py cache_dir tex_dir out.glb"""
import sys, os, json
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import make_glb as M, textures as T, glbtool as G
from PIL import Image, ImageDraw, ImageFont
C, TEX, OUT = sys.argv[1], sys.argv[2], sys.argv[3]
ZT = 1.57
prims = []
def add(cls, P, N, F, uv=None): prims.append([cls, np.asarray(P, float), np.asarray(N, float), np.asarray(F), uv])
def rotz(P, deg):
    a = np.radians(deg); c, s = np.cos(a), np.sin(a)
    return np.stack([c * P[:, 0] - s * P[:, 1], s * P[:, 0] + c * P[:, 1], P[:, 2]], 1)

base = M.load_cache(os.path.join(C, 'pca'))
for g in base:
    ref = g['path'][-1]; col = g['color']; P, N, F = g['P'], g['N'], g['F']
    if ref == 'Board:1':
        if col == '#776e48':     # laminate: top face gets the maps, the rest is FR4 edge
            top = (N[F].mean(1)[:, 2] > 0.95) & (P[F].mean(1)[:, 2] > ZT - 0.05)
            add('pcb_top', P, N, F[top], M.rect_uv(P, tuple(json.load(open(os.path.join(TEX, 'rect.json')))['rect'])))
            add('pcb_edge', P, N, F[~top])
        else:                    # plated pads, rings and barrels: 35 um proud of the laminate, HASL tin
            P = P.copy(); P[P[:, 2] > ZT - 0.01, 2] += 0.035; P[P[:, 2] < 0.01, 2] -= 0.035
            add('tin', P, N, F)
        continue
    if ref.startswith('3X04'):
        if col == '#f4e4a6': add('gold', P, N, F)
        continue                 # housings replaced by the coloured ones
    if ref.startswith('0805-NO'): continue   # crude boxes, replaced by KiCad 0805 models
    cls = {'TO252:Q1': {'#595959': 'epoxy', '#ffffff': 'tin'},
           'TERMBLOCK_1X2-3.5MM:J1': {'#7f7f7f': 'term_blue', '#e4e4e4': 'nickel'},
           'TSSOP28:U1': {'#1f1f1f': 'chip', '#d0cbbf': 'tin'},
           '_0805MP:R10': {'#332f3c': 'resistor_top', '#cbcbcb': 'tin'},
           'CHIPLED_0805_NOOUTLINE:LED1': {'#fafa7f': 'white_body', '#5a5a5a': 'tin', '#00bf00': 'led_green', '#007f00': 'led_green'}}
    if ref.startswith('RESPACK'): cls = {'#121212': 'resistor_top', '#bebebe': 'tin'}[col]
    else: cls = cls[ref][col]
    if len(F) > 3000:
        d = np.linalg.norm(P.max(0) - P.min(0)); P, N, F = M.cluster(P, N, F, max(d / 500, 0.006), 4)
    add(cls, P, N, F)

for g in M.load_cache(os.path.join(C, 'pcahdr')):
    add(g['path'][-1], g['P'], g['N'], g['F'])

def kicad(name, rot, dx, dy, colmap, zfun=None):
    for g in M.load_cache(os.path.join(C, name)):
        P = rotz(g['P'], rot) + [dx, dy, ZT]; N = rotz(g['N'], rot)
        if zfun is not None: P, N = zfun(P, N)
        add(colmap[g['color']], P, N, g['F'])
# C2: 8 mm can, + pad at (11.684, 14.732), - at 8.128 (E3,5-8 R180); 8 x 11.5 mm can: stretch z above the base
def tall(P, N):
    z = P[:, 2] - ZT; P = P.copy(); k = 10.5 / 7.0
    P[:, 2] = ZT + np.where(z > 1.0, 1.0 + (z - 1.0) * k, z)
    N = N.copy(); N[:, 2] /= k; N /= np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-12)
    return P, N
kicad('cap8', 180, 11.684, 14.732, {'#d1d0c6': 'alu', '#2866b8': 'cap_sleeve', '#afa897': 'cap_stripe', '#2a2a2a': 'black_plastic'}, tall)
RA = {'#2a2a2a': 'header_black', '#dabb7e': 'gold'}
kicad('ra6', 180, 0.0, 0.0, RA)          # left end: pin 1 (V+) at y=0, pins out along -X
kicad('ra6', 0, 58.42, 12.7, RA)         # right end: pin 1 (V+) at y=0 (from the top: GND..V+)
kicad('c0805', 90, 6.7785, 7.9375, {'#d1d0c6': 'tin', '#61473a': 'mlcc'})
kicad('r0805', 90, 4.953, 14.2875, {'#d1d0c6': 'tin', '#e3e2ce': 'white_body', '#1c1c1e': 'resistor_top'})

# ---- chip marking (laser-etched, along the long axis of the TSSOP)
FT = '/System/Library/Fonts/Supplemental/Arial.ttf'
im = Image.new('RGB', (1024, 480), (24, 24, 26)); d = ImageDraw.Draw(im)
for i, (s, sz) in enumerate((('PCA9685PW', 112), ('2C1723', 84), ('TnD18452', 84))):
    f = ImageFont.truetype(FT, sz); w = d.textlength(s, font=f); d.text(((1024 - w) / 2, 50 + i * 128), s, font=f, fill=(128, 128, 130))
d.ellipse([60, 360, 110, 410], fill=(14, 14, 15))
im = im.rotate(90, expand=True)   # u along x (short), v along y (long)
for p in prims:
    if p[0] == 'chip':
        p[4] = M.rect_uv(p[1], (26.96, 1.577, 31.46, 11.377))

J = lambda im, q=88: M.img_bytes(im, 'JPEG', q)
nP, oP = T.plastic(256, 0.42, 0.05, 1.0); nP, oP = J(nP, 85), J(oP, 85)
nB, oB = T.brushed(256, 0.28, 0.05, 1.2); nB, oB = J(nB, 85), J(oB, 85)
ld = lambda n, s=None: Image.open(os.path.join(TEX, n)) if s is None else Image.open(os.path.join(TEX, n)).resize(s, Image.LANCZOS)
mats = {
 'pcb_top': {'color': '#ffffff', 'rough': 1.0, 'metal': 1.0, 'base': J(ld('pca_base.jpg'), 88), 'orm': J(ld('pca_orm.jpg', (2048, 836)), 90),
             'normal': J(ld('pca_normal.jpg'), 90), 'normal_scale': 0.6, 'clearcoat': (0.15, 0.35)},
 'pcb_edge': {'color': '#2a2a1c', 'rough': 0.6},
 'tin': {'color': '#c6c8ca', 'metal': 1.0, 'rough': 0.28},
 'gold': {'color': '#e8c47c', 'metal': 1.0, 'rough': 0.22},
 'nickel': {'color': '#cfd0cd', 'metal': 1.0, 'rough': 0.3, 'normal': nB, 'orm': oB, 'normal_scale': 0.2, 'uv': 1},
 'alu': {'color': '#d9dadb', 'metal': 1.0, 'rough': 0.3},
 'epoxy': {'color': '#161618', 'rough': 0.45, 'normal': nP, 'orm': oP, 'normal_scale': 0.15, 'uv': 1},
 'chip': {'color': '#ffffff', 'rough': 0.45, 'base': J(im)},
 'term_blue': {'color': '#1f5fc2', 'rough': 0.42, 'normal': nP, 'orm': oP, 'normal_scale': 0.2, 'uv': 1, 'clearcoat': (0.15, 0.4)},
 'resistor_top': {'color': '#151515', 'rough': 0.5},
 'white_body': {'color': '#e9e6da', 'rough': 0.45},
 'mlcc': {'color': '#8a7252', 'rough': 0.55},
 'led_green': {'color': '#35d05a', 'rough': 0.12, 'clearcoat': (1.0, 0.05)},
 'cap_sleeve': {'color': '#17171a', 'rough': 0.35, 'clearcoat': (0.6, 0.15)},
 'cap_stripe': {'color': '#8d8f94', 'rough': 0.35, 'clearcoat': (0.6, 0.15)},
 'black_plastic': {'color': '#202022', 'rough': 0.6},
 'header_black': {'color': '#0f0f10', 'rough': 0.34, 'normal': nP, 'orm': oP, 'normal_scale': 0.15, 'uv': 1, 'clearcoat': (0.3, 0.25)},
 'hdr_black': {'color': '#0f0f10', 'rough': 0.34, 'normal': nP, 'orm': oP, 'normal_scale': 0.15, 'uv': 1, 'clearcoat': (0.3, 0.25)},
 'hdr_red': {'color': '#c41d16', 'rough': 0.36, 'normal': nP, 'orm': oP, 'normal_scale': 0.15, 'uv': 1, 'clearcoat': (0.3, 0.25)},
 'hdr_yellow': {'color': '#f0b812', 'rough': 0.36, 'normal': nP, 'orm': oP, 'normal_scale': 0.15, 'uv': 1, 'clearcoat': (0.3, 0.25)},
}
out = []
for cls, P, N, F, uv in prims:
    if uv is None and mats[cls].get('uv'): uv = M.box_uv(P, N, 1.5)
    out.append((cls, P, N, F, uv))
frame = M.Frame([{'P': p[1]} for p in out])
st = M.write_glb(OUT, out, mats, frame, 'pca9685')
st['dims_mm'] = frame.size_mm

# ---- anchors (GLB metres)
an = {}
CHX = [5.08, 7.62, 10.16, 12.7, 17.78, 20.32, 22.86, 25.4, 33.02, 35.56, 38.1, 40.64, 45.72, 48.26, 50.8, 53.34]
gold = np.concatenate([p[1] for p in out if p[0] == 'gold'])
ztop = float(gold[(np.abs(gold[:, 0] - 5.08) < 0.4) & (np.abs(gold[:, 1]) < 0.4), 2].max())
for n, x in enumerate(CHX):
    for nm, y in (('PWM', 0.0), ('V+', -2.54), ('GND', -5.08)):
        an[f'ch{n}-{nm}'] = frame([[x, y, ztop]])[0]
for nm, y in (('V+', 0.0), ('VCC', 2.54), ('SDA', 5.08), ('SCL', 7.62), ('OE', 10.16), ('GND', 12.7)):
    an[nm] = frame([[-10.04, y, ZT + 1.27]])[0]          # tip of the left right-angle pin
# terminal block wire entries: probe along +/-Y at each pole for the open side (deepest free path into the body)
J1 = np.concatenate([p[1][p[3]].reshape(-1, 3, 3) for p in out if p[0] in ('term_blue', 'nickel')])
def first_hit(o, dvec):
    t, _ = G.raycast(J1, np.array(o, float), np.array(dvec, float)); return t[0] if len(t) else None
entry = {}
for nm, x in (('V+in', 27.46), ('GNDin', 30.96)):
    best = None
    for side in (-1, 1):
        o0 = 15.05 - side * 12.0
        face = first_hit([x, o0, 9.0], [0, side, 0])          # the body face at the top of that side
        for z in np.arange(2.0, 8.0, 0.2):
            t = first_hit([x, o0, z], [0, side, 0])
            if t is None or face is None or t > face + 7.0: continue   # passed under/around the body
            if best is None or t - face > best[0]: best = (t - face, side, z, face)
    depth, side, z, face = best
    zs = [zz for zz in np.arange(2.0, 8.0, 0.2) if (lambda t: t is not None and t - face > depth - 0.6)(first_hit([x, 15.05 - side * 12.0, zz], [0, side, 0]))]
    zc = (min(zs) + max(zs)) / 2
    entry[nm] = (side, zc, depth)
    an[nm] = frame([[x, 15.05 - side * 12.0 + side * face, zc]])[0]
st['anchors'] = {k: [round(float(v), 6) for v in p] for k, p in an.items()}
st['entry_probe'] = {k: [int(v[0]), round(float(v[1]), 2), round(float(v[2]), 2)] for k, v in entry.items()}
st['frame_off_mm'] = (frame.off * 1000).round(3).tolist()
print(json.dumps(st))
