"""L298N dual H-bridge module -> library/parts/l298n.glb.
Custom geometry (l298n_custom.py: PCB, Multiwatt15, heat sink, screw/nut, KF301 terminals, jumpers, solder) and
KiCad 3D models (CP_Radial_D8.0mm_P3.50mm scaled to 12 mm tall, D_SMA, TO-252-2, LED/R/C 0805, PinHeader 1x06,
1x02, 1x01), each tessellated with step_cache.py into CACHE/<key>; maps from l298n_tex.py in TEX.
usage: build_l298n.py CACHE_DIR TEX_DIR out.glb"""
import sys, os, json, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from PIL import Image
import make_glb as M, textures as T, l298n_layout as L

CD, TD, OUT = sys.argv[1:4]
J = lambda p, q=90: M.img_bytes(Image.open(os.path.join(TD, p)), 'JPEG', q)
small = lambda im, n=256: M.img_bytes(im.resize((n, n), Image.LANCZOS), 'JPEG', 90)
nP, oP = T.plastic(512, 0.38, 0.05, 1.0); nB, oB = T.brushed(512, 0.3, 0.05, 1.4, axis=0)
nP, oP, nB, oB = small(nP), small(oP), small(nB), small(oB)
mats = {
    'pcb_top':    {'color': '#ffffff', 'metal': 1.0, 'rough': 1.0, 'base': J('l298n_base.jpg', 88),
                   'normal': M.img_bytes(Image.open(os.path.join(TD, 'l298n_normal.png')), 'JPEG', 92),
                   'orm': M.img_bytes(Image.open(os.path.join(TD, 'l298n_orm.png')), 'JPEG', 92), 'normal_scale': 1.0},
    'pcb_bottom': {'color': '#8c0d15', 'rough': 0.34, 'normal': nP, 'normal_scale': 0.2, 'uv': 1},
    'pcb_edge':   {'color': '#b4a67f', 'rough': 0.78},
    'chip_mark':  {'color': '#ffffff', 'rough': 0.6, 'base': J('chip_front.jpg')},
    'epoxy':      {'color': '#161617', 'rough': 0.58, 'normal': nP, 'normal_scale': 0.15, 'uv': 1},
    'reg_mark':   {'color': '#ffffff', 'rough': 0.6, 'base': J('reg_top.jpg')},
    'tin':        {'color': '#cfd0cc', 'metal': 1.0, 'rough': 0.28},
    'tab':        {'color': '#c9cac6', 'metal': 1.0, 'rough': 0.3, 'normal': nB, 'normal_scale': 0.25, 'uv': 1, 'aniso': (0.4, 0.0)},
    'solder':     {'color': '#d7d8d5', 'metal': 1.0, 'rough': 0.16},
    'heatsink':   {'color': '#151517', 'metal': 0.4, 'rough': 0.52, 'normal': nB, 'normal_scale': 0.35, 'uv': 1, 'aniso': (0.3, 1.5708)},
    'zinc':       {'color': '#c7cbcf', 'metal': 1.0, 'rough': 0.3, 'normal': nB, 'normal_scale': 0.2, 'uv': 1},
    'zinc_dark':  {'color': '#7d8186', 'metal': 1.0, 'rough': 0.45},
    'term_blue':  {'color': '#1c5fd4', 'rough': 0.42, 'normal': nP, 'orm': oP, 'normal_scale': 0.15, 'uv': 1, 'clearcoat': (0.25, 0.3)},
    'hdr_black':  {'color': '#0c0c0d', 'rough': 0.3, 'normal': nP, 'orm': oP, 'normal_scale': 0.15, 'uv': 1, 'clearcoat': (0.3, 0.2)},
    'jumper':     {'color': '#0e0e0f', 'rough': 0.45, 'normal': nP, 'normal_scale': 0.2, 'uv': 1},
    'gold':       {'color': '#e9c06c', 'metal': 1.0, 'rough': 0.18},
    'sleeve':     {'color': '#ffffff', 'rough': 0.28, 'base': J('cap_sleeve.jpg'), 'clearcoat': (0.6, 0.12)},
    'alu':        {'color': '#d8d9db', 'metal': 1.0, 'rough': 0.32, 'normal': nB, 'normal_scale': 0.2, 'uv': 1},
    'diode_body': {'color': '#19191a', 'rough': 0.62},
    'diode_band': {'color': '#b9bbbd', 'rough': 0.5},
    'ceramic':    {'color': '#8a6b4c', 'rough': 0.62},
    'res_body':   {'color': '#e8e7df', 'rough': 0.6},
    'res_top':    {'color': '#121212', 'rough': 0.55},
    'led_red':    {'color': '#e2231a', 'rough': 0.08, 'clearcoat': (1.0, 0.04)},
    'led_die':    {'color': '#3b3b3b', 'rough': 0.4},
}

def rotz(P, deg):
    c, s = math.cos(math.radians(deg)), math.sin(math.radians(deg))
    return P @ np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]]).T

def split(P, N, F, mask_fn):
    m = mask_fn(P[F].mean(1), N[F].mean(1)); return F[m], F[~m]

prims = []
def add(mat, P, N, F, uv=None, tx=0, ty=0, tz=0, rot=0):
    if len(F) == 0: return
    Pw = rotz(P, rot) + np.array([tx, ty, tz])
    zt = Pw[F][:, :, 2]                       # hidden: wholly inside the board slab (leads in their holes)
    F = F[~((zt > -L.T + 0.02) & (zt < -0.02)).all(1)]
    if len(F) == 0: return
    used, inv = np.unique(F.reshape(-1), return_inverse=True)
    Pw, N = Pw[used], rotz(N[used], rot); F = inv.reshape(-1, 3).astype(np.uint32)
    if uv is not None: uv = uv[used]
    if uv is None and mats[mat].get('uv'): uv = M.box_uv(Pw, N, 4.0)
    prims.append((mat, Pw, N, F, uv))

def unweld_cyl(P, N, F, cx, cy, h):
    """non-indexed copy with cylindrical UV (u = angle / 2pi from +x, v = z / h), seam-safe"""
    Pt, Nt = P[F].reshape(-1, 3), N[F].reshape(-1, 3)
    u = (np.arctan2(Pt[:, 1] - cy, Pt[:, 0] - cx) / (2 * np.pi)) % 1.0
    u = u.reshape(-1, 3); wrap = (u.max(1) - u.min(1)) > 0.5
    u[wrap] = np.where(u[wrap] < 0.5, u[wrap] + 1.0, u[wrap])
    uv = np.stack([u.reshape(-1), 1 - Pt[:, 2] / h], 1)
    return Pt, Nt, np.arange(len(Pt), dtype=np.uint32).reshape(-1, 3), uv

cache = {}
def groups(k):
    if k not in cache:
        cache[k] = M.load_cache(os.path.join(CD, k))
        for g in cache[k]:
            d = np.linalg.norm(g['P'].max(0) - g['P'].min(0))
            g['P'], g['N'], g['F'] = M.cluster(g['P'], g['N'], g['F'], min(max(d / 300, 0.012), 0.05), 4)
    return cache[k]

CAP_S = 12.0 / 8.0
for k, tx, ty, tz, rot in L.PLACE:
    pl = dict(tx=tx, ty=ty, tz=tz, rot=rot)
    for g in groups(k):
        P, N, F, c = g['P'], g['N'], g['F'], g['color']
        if k == 'cap8':
            P = P.copy(); P[:, 2] = np.where(P[:, 2] > 0, P[:, 2] * CAP_S, P[:, 2])
            Nn = N.copy(); Nn[:, 2] /= CAP_S; Nn /= np.linalg.norm(Nn, axis=1, keepdims=True)
            if c == '#a5a392':
                top, rest = split(P, Nn, F, lambda c_, n_: c_[:, 2] > 10.0)
                add('alu', P, Nn, top, **pl); add('tin', P, Nn, rest, **pl)
            else:
                Pt, Nt, Ft, uv = unweld_cyl(P, Nn, F, 1.75, 0.0, 12.0)
                add('sleeve', Pt, Nt, Ft, uv, **pl)
        elif k == 'dsma':
            add({'#050505': 'diode_body', '#6f6651': 'diode_band'}.get(c, 'tin'), P + ([0, 0, 0.01] if c == '#6f6651' else 0), N, F, **pl)
        elif k == 'dpak':
            if c == '#050505':
                zt = P[:, 2].max()
                t, r = split(P, N, F, lambda c_, n_: (n_[:, 2] > 0.8) & (c_[:, 2] > zt - 0.05))
                uv = np.stack([(P[:, 0] + 3.11) / 6.22, 1 - (P[:, 1] + 3.25) / 6.5], 1)
                # marking reads from the front edge: rotate so text runs along x, baseline towards -y
                add('reg_mark', P, N, t, uv, **pl); add('epoxy', P, N, r, **pl)
            else: add('tin', P, N, F, **pl)
        elif k == 'led0805':
            add({'#c6c4a0': 'led_red', '#186b2a': 'led_die'}.get(c, 'tin'), P, N, F, **pl)
        elif k == 'r0805':
            add({'#c6c4a0': 'res_body', '#020202': 'res_top'}.get(c, 'tin'), P, N, F, **pl)
        elif k == 'c0805':
            add('tin' if c == '#a5a392' else 'ceramic', P, N, F, **pl)
        else:   # pin headers
            add('hdr_black' if c == '#050505' else 'gold', P, N, F, **pl)

MAP = {'chip_tab': 'tab', 'chip_lead': 'tin', 'heatsink': 'heatsink', 'screw': 'zinc', 'nut': 'zinc', 'tb_body': 'term_blue',
       'tb_screw': 'zinc', 'tb_cage': 'zinc_dark', 'tb_pin': 'tin', 'jumper': 'jumper', 'solder': 'solder'}
for g in M.load_cache(os.path.join(CD, 'custom')):
    lab = g['path'][-1]; P, N, F = g['P'], g['N'], g['F']
    d = np.linalg.norm(P.max(0) - P.min(0))
    if lab == 'pcb':
        tn = N[F].mean(1); top = tn[:, 2] > 0.9; bot = tn[:, 2] < -0.9
        add('pcb_top', P, N, F[top], M.rect_uv(P, (0, 0, L.BW, L.BH))); add('pcb_bottom', P, N, F[bot]); add('pcb_edge', P, N, F[~(top | bot)])
        continue
    cell = 0.06 if lab == 'solder' else 0.02 if lab == 'heatsink' else 0.03
    P, N, F = M.cluster(P, N, F, cell, 4)
    if lab == 'chip_body':
        f, r = split(P, N, F, lambda c_, n_: (n_[:, 1] < -0.9) & (c_[:, 1] < L.CHIP_Y0 + 0.05))
        uv = np.stack([(P[:, 0] - (L.CX - 9.8)) / 19.6, 1 - (P[:, 2] - L.CHIP_Z0) / (L.CHIP_Z1 - L.CHIP_Z0)], 1)
        add('chip_mark', P, N, f, uv); add('epoxy', P, N, r)
    else:
        add(MAP[lab], P, N, F)

frame = M.Frame([{'P': p[1]} for p in prims])
st = M.write_glb(OUT, prims, mats, frame, 'l298n')
anc = {}
for nm, (px, py, ex, ey, rot) in L.term_poles().items():
    anc[nm] = (ex, ey, L.TB_ENTRY_Z)
for k, nm in enumerate(L.HDR_NAMES): anc[nm] = (L.HDR_X0 + 2.54 * k, L.HDR_Y, L.PIN_TIP)
st['anchors'] = {k: [round(v, 6) for v in frame([v])[0].tolist()] for k, v in anc.items()}
st['dims_mm'] = frame.size_mm
st['board_top_y_m'] = round(float(frame([[0, 0, 0]])[0][1]), 6)
print(json.dumps(st))
