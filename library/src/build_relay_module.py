"""1-channel 5 V relay module -> library/parts/relay-module.glb.
Custom geometry (relay_module_custom.py: PCB, Songle SRD relay, KF301-style 3-way terminal, PC817 DIP-4, solder) and
KiCad 3D models (PinHeader_1x01 x3, SOT-23, R/LED 0805, D_SMA) tessellated into CACHE/<key>; maps from
relay_module_tex.py in TEX. usage: build_relay_module.py CACHE_DIR KICAD_CACHE_DIRS(comma) TEX_DIR out.glb"""
import sys, os, json, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from PIL import Image
import make_glb as M, textures as T, glbtool as G, relay_module_layout as L

CD, KD, TD, OUT = sys.argv[1:5]
J = lambda p, q=90: M.img_bytes(Image.open(os.path.join(TD, p)), 'JPEG', q)
small = lambda im, n=256: M.img_bytes(im.resize((n, n), Image.LANCZOS), 'JPEG', 90)
nP, oP = T.plastic(512, 0.38, 0.05, 1.0); nB, oB = T.brushed(512, 0.3, 0.05, 1.4, axis=0)
nP, oP, nB, oB = small(nP), small(oP), small(nB), small(oB)
mats = {
    'pcb_top':    {'color': '#ffffff', 'metal': 1.0, 'rough': 1.0, 'base': J('relay_base.jpg', 88),
                   'normal': J('relay_normal.png', 92), 'orm': J('relay_orm.png', 92), 'normal_scale': 1.0, 'clearcoat': (0.15, 0.35)},
    'pcb_bottom': {'color': '#091b54', 'rough': 0.34, 'normal': nP, 'normal_scale': 0.2, 'uv': 1},
    'pcb_edge':   {'color': '#8f9478', 'rough': 0.78},
    'relay_top':  {'color': '#ffffff', 'rough': 0.4, 'base': J('relay_top.jpg', 92), 'clearcoat': (0.25, 0.3)},
    'relay_blue': {'color': '#2160c6', 'rough': 0.4, 'normal': nP, 'orm': oP, 'normal_scale': 0.12, 'uv': 1, 'clearcoat': (0.25, 0.3)},
    'relay_base': {'color': '#1a1a1b', 'rough': 0.5},
    'opto_mark':  {'color': '#ffffff', 'rough': 0.58, 'base': J('opto_top.jpg')},
    'epoxy':      {'color': '#161617', 'rough': 0.58, 'normal': nP, 'normal_scale': 0.15, 'uv': 1},
    'tin':        {'color': '#cfd0cc', 'metal': 1.0, 'rough': 0.28},
    'solder':     {'color': '#d7d8d5', 'metal': 1.0, 'rough': 0.16},
    'zinc':       {'color': '#c7cbcf', 'metal': 1.0, 'rough': 0.3, 'normal': nB, 'normal_scale': 0.2, 'uv': 1},
    'zinc_dark':  {'color': '#7d8186', 'metal': 1.0, 'rough': 0.45},
    'term_blue':  {'color': '#1c5fd4', 'rough': 0.42, 'normal': nP, 'orm': oP, 'normal_scale': 0.15, 'uv': 1, 'clearcoat': (0.25, 0.3)},
    'hdr_black':  {'color': '#0c0c0d', 'rough': 0.3, 'normal': nP, 'orm': oP, 'normal_scale': 0.15, 'uv': 1, 'clearcoat': (0.3, 0.2)},
    'gold':       {'color': '#e9c06c', 'metal': 1.0, 'rough': 0.18},
    'diode_body': {'color': '#19191a', 'rough': 0.62},
    'diode_band': {'color': '#b9bbbd', 'rough': 0.5},
    'marker':     {'color': '#2a2a2b', 'rough': 0.3},
    'res_body':   {'color': '#e8e7df', 'rough': 0.6},
    'res_top':    {'color': '#121212', 'rough': 0.55},
    'led_red':    {'color': '#e2231a', 'rough': 0.08, 'clearcoat': (1.0, 0.04)},
    'led_green':  {'color': '#3fcf5c', 'rough': 0.08, 'clearcoat': (1.0, 0.04)},
    'led_die':    {'color': '#3b3b3b', 'rough': 0.4},
}

def rotz(P, deg):
    c, s = math.cos(math.radians(deg)), math.sin(math.radians(deg))
    return P @ np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]]).T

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

def top_split(P, N, F, ztop, eps=0.03):
    m = (N[F].mean(1)[:, 2] > 0.8) & (np.abs(P[F][:, :, 2] - ztop) < eps).all(1)
    return F[m], F[~m]

cache = {}
def groups(k):
    if k not in cache:
        kk = 'led0805' if k.startswith('led_') else k
        d_ = next(d for d in KD.split(',') if os.path.exists(os.path.join(d, kk + '.json')))
        cache[k] = M.load_cache(os.path.join(d_, kk))
    return cache[k]

for k, tx, ty, tz, rot in L.PLACE:
    pl = dict(tx=tx, ty=ty, tz=tz, rot=rot)
    for g in groups(k):
        P, N, F, c = g['P'], g['N'], g['F'], g['color']
        if k == 'dsma':
            add({'#050505': 'diode_body', '#6f6651': 'diode_band'}.get(c, 'tin'), P + ([0, 0, 0.01] if c == '#6f6651' else 0), N, F, **pl)
        elif k.startswith('led_'):
            add({'#c6c4a0': 'led_red' if k == 'led_r' else 'led_green', '#186b2a': 'led_die'}.get(c, 'tin'), P, N, F, **pl)
        elif k == 'r0805':
            add({'#c6c4a0': 'res_body', '#020202': 'res_top'}.get(c, 'tin'), P, N, F, **pl)
        elif k == 'sot23':
            add({'#050505': 'epoxy', '#6f6651': 'marker'}.get(c, 'tin'), P + ([0, 0, 0.012] if c == '#6f6651' else 0), N, F, **pl)
        else:
            add('hdr_black' if c == '#050505' else 'gold', P, N, F, **pl)

MAP = {'relay_base': 'relay_base', 'relay_pin': 'tin', 'tb_body': 'term_blue', 'tb_screw': 'zinc', 'tb_cage': 'zinc_dark',
       'tb_pin': 'tin', 'opto_lead': 'tin', 'solder': 'solder'}
for g in M.load_cache(os.path.join(CD, 'custom')):
    lab = g['path'][-1]; P, N, F = g['P'], g['N'], g['F']
    if lab == 'pcb':
        tn = N[F].mean(1); top = tn[:, 2] > 0.9; bot = tn[:, 2] < -0.9
        add('pcb_top', P, N, F[top], M.rect_uv(P, (0, 0, L.BW, L.BH))); add('pcb_bottom', P, N, F[bot]); add('pcb_edge', P, N, F[~(top | bot)])
    elif lab == 'relay_body':
        t, r = top_split(P, N, F, L.RZ0 + L.RH)
        uv = np.stack([(P[:, 0] - (L.RX - L.RL / 2)) / L.RL, 1 - (P[:, 1] - (L.RY - L.RW / 2)) / L.RW], 1)
        add('relay_top', P, N, t, uv); add('relay_blue', P, N, r)
    elif lab == 'opto_body':
        sx, sy, z0, z1 = L.OPTO_BODY
        t, r = top_split(P, N, F, z1)
        uv = np.stack([(P[:, 0] - (L.OX - sx / 2)) / sx, 1 - (P[:, 1] - (L.OY - sy / 2)) / sy], 1)
        add('opto_mark', P, N, t, uv); add('epoxy', P, N, r)
    else:
        if lab == 'solder': P, N, F = M.cluster(P, N, F, 0.06, 4)
        add(MAP[lab], P, N, F)

frame = M.Frame([{'P': p[1]} for p in prims])
st = M.write_glb(OUT, prims, mats, frame, 'relay-module')
anc = {nm: (L.HDR_X, y, L.PIN_TIP) for nm, y in L.HDR.items()}
for nm, (px, py, ex, ey) in L.term_poles().items(): anc[nm] = (ex, ey, L.TB_ENTRY_Z)
st['anchors'] = {k: [round(v, 6) for v in frame([v])[0].tolist()] for k, v in anc.items()}
# free depth of each wire entry: ray along +X (board frame) from 2 mm outside the face, in GLB metres
js, b = G.load(OUT); TR, names = G.triangles(js, b)
st['entry_probe_mm'] = {}
for nm in L.term_poles():
    o = np.array(st['anchors'][nm]) + [-0.002, 0, 0]
    t, hit = G.raycast(TR, o, np.array([1.0, 0, 0]))
    st['entry_probe_mm'][nm] = round(float(t[0]) * 1000 - 2.0, 2) if len(t) else None
st['dims_mm'] = frame.size_mm
st['board_top_y_m'] = round(float(frame([[0, 0, 0]])[0][1]), 6)
print(json.dumps(st))
