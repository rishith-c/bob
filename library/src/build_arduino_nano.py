"""Arduino Nano V3 -> library/parts/arduino-nano.glb.
Custom build123d parts (arduino_nano_custom.py: PCB, pin strips soldered from below, mini-USB B, reset switch,
resonator, CH340G) + KiCad 3D models from the tessellation cache (TQFP-32 ATmega328P, 2x3 ICSP header, SOT-223,
0603/0805 passives, LEDs, SMA diode) placed by arduino_nano_layout.PLACE; board maps from arduino_nano_tex.py.
usage: build_arduino_nano.py CUSTOM_CACHE_DIR KICAD_CACHE_DIR TEX_DIR out.glb"""
import sys, os, json, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from PIL import Image
import make_glb as M, textures as T, arduino_nano_layout as L
CC, KC, TD, OUT = sys.argv[1:5]
J = lambda p, q=90: M.img_bytes(Image.open(os.path.join(TD, p)), 'JPEG', q)
nP, oP = T.plastic(256, 0.36, 0.05, 1.0); nB, oB = T.brushed(256, 0.26, 0.05, 1.2)
nP, oP, nB, oB = (M.img_bytes(i, 'JPEG', 86) for i in (nP, oP, nB, oB))
PL = dict(normal=nP, orm=oP, normal_scale=0.15, uv=1)
mats = {
    'pcb_top':    {'color': '#ffffff', 'metal': 1.0, 'rough': 1.0, 'base': J('nano_base.jpg', 88), 'normal': J('nano_normal.jpg', 90), 'orm': J('nano_orm.jpg', 90),
                   'normal_scale': 0.6, 'clearcoat': (0.15, 0.35)},
    'pcb_bottom': {'color': '#0d2870', 'rough': 0.34, 'normal': nP, 'normal_scale': 0.2, 'uv': 1, 'clearcoat': (0.15, 0.35)},
    'pcb_edge':   {'color': '#6f7c66', 'rough': 0.75},
    'hdr_black':  dict(color='#0f0f10', rough=0.34, clearcoat=(0.3, 0.25), **PL),
    'plastic_black': dict(color='#161617', rough=0.45, **PL),
    'jack_black': dict(color='#121213', rough=0.5, **PL),
    'gold':       {'color': '#e8c47c', 'metal': 1.0, 'rough': 0.2},
    'tin':        {'color': '#c8c9c6', 'metal': 1.0, 'rough': 0.3},
    'solder':     {'color': '#d6d7d4', 'metal': 1.0, 'rough': 0.17},
    'nickel':     {'color': '#cfd0cd', 'metal': 1.0, 'rough': 0.3, 'normal': nB, 'orm': oB, 'normal_scale': 0.2, 'uv': 1},
    'steel':      {'color': '#babbb9', 'metal': 1.0, 'rough': 0.34, 'normal': nB, 'normal_scale': 0.3, 'uv': 1},
    'epoxy':      dict(color='#161618', rough=0.5, **PL),
    'chip_tqfp':  {'color': '#ffffff', 'rough': 0.5, 'base': J('nano_tqfp.jpg')},
    'marker':     {'color': '#2a2a2b', 'rough': 0.3},
    'ceramic':    {'color': '#8a7252', 'rough': 0.58},
    'res_white':  {'color': '#e6e2d6', 'rough': 0.5},
    'res_body':   {'color': '#e8e7df', 'rough': 0.6},
    'res_top':    {'color': '#141414', 'rough': 0.55},
    'led_clear':  {'color': '#efe6c4', 'rough': 0.08, 'clearcoat': (1.0, 0.05)},
    'led_die':    {'color': '#3b3b3b', 'rough': 0.4},
}
def rotz(P, deg):
    c, s = math.cos(math.radians(deg)), math.sin(math.radians(deg))
    return P @ np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]]).T
def top_split(P, N, F, ztop, eps=0.06):
    tn = N[F].mean(1); tz = P[F][:, :, 2].mean(1); m = (tn[:, 2] > 0.8) & (tz > ztop - eps)
    return F[m], F[~m]
prims = []
def add(mat, P, N, F, uv=None):
    zt = P[F][:, :, 2]                       # hidden: wholly inside the board slab (pins and tails in their holes)
    if mat not in ('pcb_top', 'pcb_bottom', 'pcb_edge', 'tin_barrel'):
        F = F[~((zt > -L.T + 0.02) & (zt < -0.02)).all(1)]
    if mat == 'tin_barrel': mat = 'tin'
    if len(F) == 0: return
    used, inv = np.unique(F.reshape(-1), return_inverse=True)
    P, N = P[used], N[used]; F = inv.reshape(-1, 3).astype(np.uint32)
    if uv is not None: uv = uv[used]
    if uv is None and mats[mat].get('uv'): uv = M.box_uv(P, N, 3.0)
    prims.append((mat, P, N, F, uv))

# ---- custom parts
HOLES = [(x, y, 0.89) for x, y in L.MOUNT] + [(x, y, 0.5) for x, y in L.header_pins() + L.icsp_pins()]
H = np.array(HOLES)
LAB = {'hdr_body': 'hdr_black', 'pin': 'gold', 'solder': 'solder', 'usb_shell': 'nickel', 'usb_insert': 'jack_black', 'usb_contacts': 'gold',
       'tin': 'tin', 'btn_base': 'plastic_black', 'btn_cover': 'steel', 'btn_cap': 'jack_black', 'res_base': 'res_white', 'res_lid': 'steel',
       'soic_body': 'epoxy', 'soic_leads': 'tin'}
for g in M.load_cache(os.path.join(CC, 'custom')):
    lab = g['path'][-1]; P, N, F = g['P'], g['N'], g['F']
    if lab == 'pcb':
        tn = N[F].mean(1); c = P[F].mean(1)
        top = tn[:, 2] > 0.9; bot = tn[:, 2] < -0.9; side = ~(top | bot)
        d = np.sqrt(((c[:, None, :2] - H[None, :, :2]) ** 2).sum(-1)) - H[None, :, 2]
        plated = side & (d.min(1) < 0.06)
        add('pcb_top', P, N, F[top], M.rect_uv(P, (0, 0, L.BW, L.BH)))
        add('pcb_bottom', P, N, F[bot]); add('tin_barrel', P, N, F[plated]); add('pcb_edge', P, N, F[side & ~plated])
        continue
    if lab == 'solder': P, N, F = M.cluster(P, N, F, 0.07, 3)
    add(LAB[lab], P, N, F)

# ---- KiCad parts
cache = {}
def groups(k):
    if k not in cache:
        cache[k] = M.load_cache(os.path.join(KC, 'led0805' if k == 'led' else k))
        for g in cache[k]:
            dd = np.linalg.norm(g['P'].max(0) - g['P'].min(0)); cell = min(max(dd / 300, 0.012), 0.05)
            g['P'], g['N'], g['F'] = M.cluster(g['P'], g['N'], g['F'], cell, 4)
    return cache[k]
for k, x, y, r, side in L.PLACE:
    for g in groups(k):
        P, N, F, c = g['P'].copy(), g['N'].copy(), g['F'], g['color']
        uv = None; mat = None
        if c == '#6f6651': P[:, 2] += 0.012; mat = 'marker'
        elif k == 'icsp': mat = 'hdr_black' if c == '#050505' else 'gold'
        elif k == 'led': mat = {'#c6c4a0': 'led_clear', '#b58136': 'tin', '#186b2a': 'led_die'}[c]
        elif c in ('#a5a392', '#221000'): mat = 'tin'
        elif k in ('c0603', 'c0805'): mat = 'ceramic'
        elif k in ('r0603', 'r0805', 'rn4'): mat = 'res_top' if c == '#020202' else 'res_body'
        else: mat = 'epoxy'
        split = None
        if k == 'tqfp32' and c == '#050505':
            uv = np.stack([(P[:, 0] + 3.5) / 7, 1 - (P[:, 1] + 3.5) / 7], 1); split = top_split(P, N, F, P[:, 2].max())
        if k == 'led': P = P * 0.8
        if side == 'bot': P = P * [1, -1, -1]; N = N * [1, -1, -1]
        P = rotz(P, r) + [x, y, 0 if side == 'top' else -L.T]; N = rotz(N, r)
        if split is not None:
            add('chip_tqfp', P, N, split[0], uv); add('epoxy', P, N, split[1])
        else: add(mat, P, N, F)

frame = M.Frame([{'P': p[1]} for p in prims])
st = M.write_glb(OUT, prims, mats, frame, 'arduino-nano')
an = {}
for names, y, suf in ((L.NAMES_LO, L.ROW_LO, ''), (L.NAMES_HI, L.ROW_HI, '_2')):
    for nm, x in zip(names, L.PIN_X):
        an[nm + (suf if nm in ('GND', 'RST') else '')] = frame([[x, y, L.PIN_UP]])[0]
for nm, (x, y) in zip(L.ICSP_NAMES, L.icsp_pins()): an['ICSP-' + nm] = frame([[x, y, 8.54]])[0]
st['anchors'] = {k: [round(float(v), 6) for v in p] for k, p in an.items()}
st['dims_mm'] = frame.size_mm
st['board_top_y_m'] = round(float(frame([[0, 0, 0]])[0][1]), 6)
print(json.dumps(st))
