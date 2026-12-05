"""Arduino UNO R3 -> library/parts/arduino-uno.glb.
KiCad 3D models (tessellated with step_cache.py into CACHE/<key>) placed by uno_layout.PLACE, plus the custom
PCB / female headers / solder (uno_custom.py) and USB-B (usb_b_receptacle.py); PCB maps from uno_pcb_texture.py.
usage: build_arduino_uno.py CACHE_DIR TEX_DIR out.glb"""
import sys, os, json, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from PIL import Image
import make_glb as M, textures as T, uno_layout as L

CD, TD, OUT = sys.argv[1:4]
J = lambda p, q=90: M.img_bytes(Image.open(os.path.join(TD, p)), 'JPEG', q)
nP, oP = T.plastic(512, 0.3, 0.05, 0.8); nB, oB = T.brushed(512, 0.22, 0.05, 1.2)
nP, oP, nB, oB = (M.img_bytes(i.resize((256, 256), Image.LANCZOS), 'JPEG', 90) for i in (nP, oP, nB, oB))
nrm = M.img_bytes(Image.open(os.path.join(TD, 'uno_normal.png')), 'JPEG', 93)
orm = M.img_bytes(Image.open(os.path.join(TD, 'uno_orm.png')), 'JPEG', 92)
mats = {
    'pcb_top':    {'color': '#ffffff', 'metal': 1.0, 'rough': 1.0, 'base': J('uno_base.jpg', 88), 'normal': nrm, 'orm': orm, 'normal_scale': 1.0},
    'pcb_bottom': {'color': '#0b7480', 'rough': 0.38, 'normal': nP, 'normal_scale': 0.2, 'uv': 1},
    'pcb_edge':   {'color': '#8f9a7c', 'rough': 0.75},
    'hdr_black':  {'color': '#0b0b0c', 'rough': 0.26, 'normal': nP, 'orm': oP, 'normal_scale': 0.15, 'uv': 1, 'clearcoat': (0.35, 0.18)},
    'plastic_black': {'color': '#161617', 'rough': 0.45, 'normal': nP, 'normal_scale': 0.2, 'uv': 1},
    'jack_black': {'color': '#121213', 'rough': 0.5, 'normal': nP, 'normal_scale': 0.25, 'uv': 1},
    'gold':       {'color': '#e9c06c', 'metal': 1.0, 'rough': 0.18},
    'tin':        {'color': '#c8c9c6', 'metal': 1.0, 'rough': 0.3},
    'solder':     {'color': '#d6d7d4', 'metal': 1.0, 'rough': 0.16},
    'nickel':     {'color': '#d2d3d0', 'metal': 1.0, 'rough': 0.34, 'normal': nB, 'normal_scale': 0.25, 'uv': 1},
    'steel':      {'color': '#babbb9', 'metal': 1.0, 'rough': 0.34, 'normal': nB, 'normal_scale': 0.3, 'uv': 1},
    'alu':        {'color': '#d8d9db', 'metal': 1.0, 'rough': 0.3},
    'cap_top':    {'color': '#ffffff', 'metal': 0.8, 'rough': 0.32, 'base': J('cap_top.jpg')},
    'epoxy':      {'color': '#151516', 'rough': 0.55},
    'chip_dip':   {'color': '#ffffff', 'rough': 0.55, 'base': J('chip_dip.jpg')},
    'chip_tqfp':  {'color': '#ffffff', 'rough': 0.55, 'base': J('chip_tqfp.jpg')},
    'marker':     {'color': '#2a2a2b', 'rough': 0.3},
    'ceramic':    {'color': '#8a6b4c', 'rough': 0.62},
    'ferrite':    {'color': '#2e2e30', 'rough': 0.6},
    'res_body':   {'color': '#e8e7df', 'rough': 0.6},
    'res_top':    {'color': '#121212', 'rough': 0.55},
    'led_yellow': {'color': '#f4d77a', 'rough': 0.06, 'clearcoat': (1.0, 0.04)},
    'led_green':  {'color': '#b6e6a2', 'rough': 0.06, 'clearcoat': (1.0, 0.04)},
    'led_die':    {'color': '#3b3b3b', 'rough': 0.4},
    'usb_white':  {'color': '#eeece5', 'rough': 0.5},
}

def rotz(P, deg):
    c, s = math.cos(math.radians(deg)), math.sin(math.radians(deg))
    R = np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]])
    return P @ R.T

def top_split(P, N, F, ztop, eps=0.06):
    """faces of the flat top (normal up, at the max height) vs the rest"""
    tri_n = N[F].mean(1); tri_z = P[F][:, :, 2].mean(1)
    m = (tri_n[:, 2] > 0.8) & (tri_z > ztop - eps)
    return F[m], F[~m]

prims = []   # (mat, P board mm, N, F, uv)
def add(mat, P, N, F, uv=None, tx=0, ty=0, tz=0, rot=0):
    zt = P[F][:, :, 2] + tz       # hidden: wholly inside the 1.6 mm board slab (pins and tails in their holes)
    F = F[~((zt > -1.58) & (zt < -0.02)).all(1)]
    if len(F) == 0: return
    used, inv = np.unique(F.reshape(-1), return_inverse=True)
    P, N = P[used], N[used]; F = inv.reshape(-1, 3).astype(np.uint32)
    if uv is not None: uv = uv[used]
    P = rotz(P, rot) + np.array([tx, ty, tz]); N = rotz(N, rot)
    if uv is None and mats[mat].get('uv'): uv = M.box_uv(P, N, 4.0)
    prims.append((mat, P, N, F, uv))

cache = {}
def groups(k):
    if k not in cache:
        cache[k] = M.load_cache(os.path.join(CD, k))
        for g in cache[k]:
            d = np.linalg.norm(g['P'].max(0) - g['P'].min(0))
            cell = 0.07 if k == 'dip28sock' else min(max(d / 300, 0.012), 0.05)
            g['P'], g['N'], g['F'] = M.cluster(g['P'], g['N'], g['F'], cell, 4)
    return cache[k]

led_i = 0
for k, tx, ty, tz, rot in L.PLACE:
    gs = groups(k); pl = dict(tx=tx, ty=ty, tz=tz, rot=rot)
    for gi, g in enumerate(gs):
        P, N, F, c = g['P'], g['N'], g['F'], g['color']
        if c == '#6f6651':                     # moulded pin-1 / cathode marks, lifted off the coplanar top
            add('marker', P + [0, 0, 0.012], N, F, **pl); continue
        if c in ('#a5a392', '#221000') and k != 'cape': add('tin', P, N, F, **pl); continue
        if c == '#b58136': add('gold', P, N, F, **pl); continue
        if k == 'dip28chip':
            t, r = top_split(P, N, F, P[:, 2].max())
            uv = np.stack([(1.27 - P[:, 1]) / 35.56, 1 - (P[:, 0] - 0.64) / 6.35], 1)
            add('chip_dip', P, N, t, uv, **pl); add('epoxy', P, N, r, **pl)
        elif k == 'tqfp32':
            t, r = top_split(P, N, F, P[:, 2].max())
            uv = np.stack([(P[:, 0] + 3.5) / 7, 1 - (P[:, 1] + 3.5) / 7], 1)
            add('chip_tqfp', P, N, t, uv, **pl); add('epoxy', P, N, r, **pl)
        elif k == 'cape':
            if c == '#050505': add('plastic_black', P, N, F, **pl)
            else:
                t, r = top_split(P, N, F, P[:, 2].max())
                uv = np.stack([(P[:, 0] + 3.3) / 6.6, 1 - (P[:, 1] + 3.3) / 6.6], 1)
                add('cap_top', P, N, t, uv, **pl); add('alu', P, N, r, **pl)
        elif k in ('dip28sock', 'icsp'): add('plastic_black' if k == 'dip28sock' else 'hdr_black', P, N, F, **pl)
        elif k == 'barrel': add('jack_black' if gi == 0 else 'tin', P, N, F, **pl)
        elif k == 'xtal': add('nickel', P, N, F, **pl)
        elif k == 'btn': add('steel' if c == '#383838' else 'plastic_black', P, N, F, **pl)
        elif k in ('c0805', 'c0603'): add('ceramic', P, N, F, **pl)
        elif k == 'l0805': add('ferrite', P, N, F, **pl)
        elif k in ('r0805', 'r0603', 'fuse', 'rn4'): add('res_top' if c == '#020202' else 'res_body', P, N, F, **pl)
        elif k == 'led0805':
            add('led_die' if c == '#186b2a' else ('led_green' if led_i == 3 else 'led_yellow'), P, N, F, **pl)
        else: add('epoxy', P, N, F, **pl)
    if k == 'led0805': led_i += 1

HOLES = [(x0 + 2.54 * i, y) for x0, y, n in [(18.796, 50.8, 10), (45.72, 50.8, 8), (27.94, 2.54, 8), (50.8, 2.54, 6)] for i in range(n)]
H = np.array(HOLES)
for g in M.load_cache(os.path.join(CD, 'custom')):
    lab = g['path'][-1]; P, N, F = g['P'], g['N'], g['F']
    if lab == 'pcb':
        tn = N[F].mean(1); c = P[F].mean(1)
        top = tn[:, 2] > 0.9; bot = tn[:, 2] < -0.9; side = ~(top | bot)
        dmin = np.sqrt(((c[:, None, :2] - H[None]) ** 2).sum(-1)).min(1)
        plated = side & (dmin < 0.7)
        add('pcb_top', P, N, F[top], M.rect_uv(P, (0, 0, 68.58, 53.34)))
        add('pcb_bottom', P, N, F[bot]); add('gold', P, N, F[plated]); add('pcb_edge', P, N, F[side & ~plated])
    else:
        if lab == 'solder': P, N, F = M.cluster(P, N, F, 0.09, 3)
        add({'hdr_body': 'hdr_black', 'hdr_contact': 'gold', 'solder': 'solder'}[lab], P, N, F)
for g in M.load_cache(os.path.join(CD, 'usb')):
    lab = g['path'][-1]
    add({'usb_shell': 'nickel', 'usb_insert': 'usb_white', 'usb_contacts': 'gold'}[lab], g['P'], g['N'], g['F'])

frame = M.Frame([{'P': p[1]} for p in prims])
st = M.write_glb(OUT, prims, mats, frame, 'arduino-uno')
names = {}
for i in range(14): names[f'D{i}'] = (63.5 - 2.54 * i, 50.8) if i < 8 else (41.656 - 2.54 * (i - 8), 50.8)
names['AREF'] = (23.876, 50.8); names['GND_TOP'] = (26.416, 50.8)      # extras (digital-header row)
for nm, i in zip(['NC', 'IOREF', 'RESET', '3.3V', '5V', 'GND', 'GND_PWR2', 'VIN'], range(8)): names[nm] = (27.94 + 2.54 * i, 2.54)
for i in range(6): names[f'A{i}'] = (50.8 + 2.54 * i, 2.54)
st['anchors'] = {k: [round(v, 6) for v in frame([[x, y, 8.5]])[0].tolist()] for k, (x, y) in names.items()}
st['dims_mm'] = frame.size_mm
st['board_top_y_m'] = round(float(frame([[0, 0, 0]])[0][1]), 6)
print(json.dumps(st))
