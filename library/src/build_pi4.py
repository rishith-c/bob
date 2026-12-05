"""Raspberry Pi 4 Model B -> library/parts/raspberry-pi-4.glb
Base geometry: step.parts raspberry_pi_4_model_b.step (board, USB2 stack, USB-C, audio jack, CSI/DSI FFCs, microSD,
SoC lid/substrate, RAM, VL805, PMIC, wireless can). Replaced/added from the official KiCad 3D library (CC-BY-SA 4.0):
2x20 + 2x2 pin headers, RJ45 with LEDs, 2x micro-HDMI, 0402/0603/0805 passives, LEDs. USB3 stack = the USB2 stack
geometry with blue tongues. Heat sinks: heatsinks.py. Board maps: pi4_board_tex.py.
usage: build_pi4.py work_dir out.glb"""
import sys, os, json, subprocess
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import make_glb as M, textures as T
from PIL import Image
W_, OUT = sys.argv[1], sys.argv[2]
rng = np.random.default_rng(11)

def yup_to_board(P):  # step.parts Pi 4 STEP is Y up: board (bx, by, bz) = (x, -z, y)
    return np.stack([P[:, 0], -P[:, 2], P[:, 1]], 1)
def rotz(P, deg):
    a = np.radians(deg); c, s = np.cos(a), np.sin(a)
    return np.stack([c * P[:, 0] - s * P[:, 1], s * P[:, 0] + c * P[:, 1], P[:, 2]], 1)

prims = []      # (cls, P, N, F, uv)
def add(cls, P, N, F, uv=None): prims.append([cls, P, N, F, uv])

# ---------------- step.parts base
base = {g['g']: g for g in M.load_cache(os.path.join(W_, 'pi4s'))}
for g in base.values():
    g['P'] = yup_to_board(g['P']); g['N'] = yup_to_board(g['N'])
keep_cls = {37: 'nickel', 32: 'black_plastic', 33: 'tin', 34: 'tin', 35: 'tin', 36: 'tin',
            38: 'ffc_body', 55: 'ffc_body', 39: 'ffc_latch', 56: 'ffc_latch',
            72: 'can', 73: 'epoxy_pmic', 74: 'epoxy_vl805', 88: 'epoxy_ram', 86: 'soc_lid', 87: 'substrate',
            75: 'nickel', 76: 'black_plastic', 85: 'sdcard'}
for i in list(range(40, 55)) + list(range(57, 72)) + list(range(77, 85)): keep_cls[i] = 'gold'
for gid, cls in keep_cls.items():
    g = base[gid]; add(cls, g['P'], g['N'], g['F'])
# PCB: top face textured, rest = edge laminate
g = base[0]; P, N, F = g['P'], g['N'], g['F']
top = (N[F].mean(1)[:, 2] > 0.95) & (P[F].mean(1)[:, 2] > -0.05)
add('pcb_top', P, N, F[top], M.rect_uv(P, (0.0, 0.0, 85.0, 56.0)))
add('pcb_edge', P, N, F[~top])
# USB stacks: USB2 (black tongues) as modelled, USB3 = same part 18 mm further along +y with blue tongues
g = base[9]; P, N, F = g['P'], g['N'], g['F']
c = P[F].mean(1)
# regions in board frame (x depth, y across, z up) from the original Y-up analysis
inx = (c[:, 0] > 74) & (c[:, 0] < 87.6) & (c[:, 1] > 3.1) & (c[:, 1] < 14.9)
tongue = inx & (((c[:, 2] > 3.6) & (c[:, 2] < 5.4)) | ((c[:, 2] > 12.0) & (c[:, 2] < 13.8)))
contact = inx & ~tongue & (c[:, 0] > 79) & (((c[:, 2] >= 2.6) & (c[:, 2] <= 3.6)) | ((c[:, 2] >= 11.0) & (c[:, 2] <= 12.0)))
shell = ~(tongue | contact)
for dy, tcls in ((0.0, 'usb2_tongue'), (18.0, 'usb3_tongue')):
    Q = P + np.array([0, dy, 0])
    add('nickel_usb', Q, N, F[shell], M.box_uv(Q, N, 4.0)); add(tcls, Q, N, F[tongue]); add('gold', Q, N, F[contact])

# ---------------- KiCad models
_kc = {}
def kic(name):   # small SMD models come over-tessellated (1.3k tris per 0402): cluster once at ~1/18 of their size
    if name not in _kc:
        gs = M.load_cache(os.path.join(W_, 'k', name))
        if name in ('c0402', 'r0402', 'c0603', 'c0805', 'ind', 'sot23', 'xtal', 'led'):
            for g in gs:
                d = np.linalg.norm(g['P'].max(0) - g['P'].min(0))
                g['P'], g['N'], g['F'] = M.cluster(g['P'], g['N'], g['F'], max(d / 18, 0.02))
        _kc[name] = gs
    return _kc[name]
def place(name, rot, dx, dy, dz=0.0, colmap=None, splitx=None):
    for g in kic(name):
        P = rotz(g['P'], rot) + [dx, dy, dz]; N = rotz(g['N'], rot)
        cls = colmap.get(g['color'], 'tin') if colmap else 'tin'
        if cls == 'RJ_BLACK':   # KiCad paints parts of the outer shield black: outer skin -> nickel, inside the opening -> black
            lo, hi = np.array([67.0, 37.6, 0.0]), np.array([88.3, 53.9, 15.5])
            c3 = P[g['F']].mean(1)
            inside = (c3[:, 0] > 70) & (c3[:, 1] > 39.5) & (c3[:, 1] < 52.0) & (c3[:, 2] > 0.8) & (c3[:, 2] < 13.0)
            add('black_plastic', P, N, g['F'][inside]); add('nickel', P, N, g['F'][~inside]); continue
        if cls == 'SPLIT_LED':   # the two jack LEDs come as one body: left green, right amber (per triangle)
            cy = P[g['F']].mean(1)[:, 1]
            add('led_green', P, N, g['F'][cy > 45.75]); add('led_amber', P, N, g['F'][cy <= 45.75]); continue
        add(cls, P, N, g['F'])
HDR = {'#050505': 'header_plastic', '#b58136': 'gold'}
place('hdr40', 90, 8.37, 51.23, 0, HDR)
place('hdr4', 0, 60.23, 47.67, 0, HDR)
RJ = {'#a5a392': 'nickel', '#050505': 'RJ_BLACK', '#772707': 'gold',
      '#227205': 'SPLIT_LED'}
place('rj45', -90, 80.0, 49.3, 0, RJ)
HD = {'#a5a392': 'nickel', '#050505': 'black_plastic', '#383838': 'nickel', '#b58136': 'gold'}
for hx in (26.0, 39.5): place('hdmi', 0, hx, 1.4, 0, HD)
place('led', 90, 1.7, 7.6, 0, {'#c6c4a0': 'white_body', '#186b2a': 'led_red', '#b58136': 'tin'})
place('led', 90, 1.7, 12.4, 0, {'#c6c4a0': 'white_body', '#186b2a': 'led_green', '#b58136': 'tin'})
# heat sinks
for g in M.load_cache(os.path.join(W_, 'heatsinks')):
    lab = g['path'][-1]
    add('alu' if lab.startswith('hs') else 'thermal_pad', g['P'], g['N'], g['F'], M.box_uv(g['P'], g['N'], 3.0))

# ---------------- passives: decoupling rows around the chips, collision-checked against every placed part
occupied = [(a, b, c_, d) for a, b, c_, d in [
    (21.4, 24.8, 37.1, 40.4), (39.5, 24.9, 50.2, 40.0), (54.8, 19.3, 64.2, 28.7), (54.8, 34.3, 62.2, 41.7),
    (6.2, 35.8, 17.8, 49.4), (6.4, 0, 16.0, 7.8), (22.4, 0, 29.6, 6.6), (35.9, 0, 43.1, 6.6), (50.1, 0, 57.9, 12.8),
    (43.6, 0, 49.2, 23.0), (1.3, 16.5, 6.9, 39.5), (6.6, 49.6, 58.2, 55.4), (59.0, 43.6, 64.2, 49.0),
    (66.3, 0.8, 88.5, 55), (0, 0, 7, 7), (58, 0, 66, 7), (0, 49, 7, 56), (58, 49, 66, 56), (0.8, 6.5, 2.6, 13.5),
    (28.0, 44.8, 52.0, 48.6), (17.0, 16.0, 26.0, 21.0), (29.0, 9.0, 36.0, 22.0)]]
def free(x0, y0, x1, y1):
    return all(x1 < a or x0 > c_ or y1 < b or y0 > d for a, b, c_, d in occupied) and 0.8 < x0 and x1 < 84.2 and 0.8 < y0 and y1 < 55.2
pads = []
PAS = {'c0402': (1.0, 0.5, 0.5, 0.5), 'r0402': (1.0, 0.5, 0.5, 0.5), 'c0603': (1.6, 0.8, 0.8, 0.8), 'c0805': (2.0, 1.25, 1.0, 1.25),
       'ind': (3.2, 2.5, 1.2, 2.6), 'sot23': (2.5, 3.0, 0, 0), 'xtal': (3.2, 2.5, 0, 0)}
def try_place(kind, x, y, rot):
    L, Wd, pl, pw = PAS[kind]
    hx, hy = (L / 2, Wd / 2) if rot in (0, 180) else (Wd / 2, L / 2)
    if not free(x - hx - 0.15, y - hy - 0.15, x + hx + 0.15, y + hy + 0.15): return False
    occupied.append((x - hx - 0.1, y - hy - 0.1, x + hx + 0.1, y + hy + 0.1))
    cm = {'#a5a392': 'tin', '#1e0f0a': 'mlcc', '#0f0f0f': 'ferrite', '#020202': 'resistor_top', '#c6c4a0': 'white_body',
          '#050505': 'epoxy', '#6f6651': 'tin', '#b58136': 'gold', '#060606': 'tin'}
    place(kind, rot, x, y, 0, cm)
    if pl:
        for s in (-1, 1):
            ox, oy = (s * (L / 2 - pl / 2 + 0.1), 0) if rot in (0, 180) else (0, s * (L / 2 - pl / 2 + 0.1))
            pads.append([x + ox, y + oy, (pl + 0.15) if rot in (0, 180) else (pw + 0.1), (pw + 0.1) if rot in (0, 180) else (pl + 0.15)])
    return True
rings = [((21.4, 24.8, 37.1, 40.4), 0.9), ((39.5, 24.9, 50.2, 40.0), 0.8), ((54.8, 19.3, 64.2, 28.7), 0.8),
         ((54.8, 34.3, 62.2, 41.7), 0.8), ((6.2, 35.8, 17.8, 49.4), 0.8)]
n = 0
for (a, b, c_, d), gap in rings:
    for ring in range(3):
        o = gap + ring * 1.3
        for t in np.arange(0, 1, 0.045):
            per = 2 * ((c_ - a) + (d - b)); s = t * per
            if s < c_ - a: x, y, r = a + s, b - o, 0
            elif s < c_ - a + d - b: x, y, r = c_ + o, b + s - (c_ - a), 90
            elif s < 2 * (c_ - a) + d - b: x, y, r = c_ - (s - (c_ - a) - (d - b)), d + o, 0
            else: x, y, r = a - o, d - (s - 2 * (c_ - a) - (d - b)), 90
            kind = rng.choice(['c0402', 'c0402', 'r0402', 'c0603'] if ring < 2 else ['c0402', 'c0603', 'c0805', 'r0402'])
            n += try_place(kind, x + rng.uniform(-0.2, 0.2), y + rng.uniform(-0.2, 0.2), r)
for (x, y, k, r) in [(18.0, 12.5, 'ind', 0), (18.0, 28.0, 'ind', 90), (64.0, 44.0, 'ind', 0), (20.5, 13.5, 'sot23', 0),
                     (52.5, 30.0, 'xtal', 0), (65.0, 12.0, 'sot23', 90), (34.0, 44.0, 'c0805', 0), (49.0, 43.0, 'c0805', 0)]:
    n += try_place(k, x, y, r)
for _ in range(160):   # scattered support parts in the open areas
    x, y = rng.uniform(2, 65), rng.uniform(2, 54); r = int(rng.choice([0, 90]))
    n += try_place(str(rng.choice(['c0402', 'r0402', 'c0402', 'c0603'])), x, y, r)
print('passives', n, file=sys.stderr)
json.dump(pads, open(os.path.join(W_, 'pi4_pads.json'), 'w'))
subprocess.run([sys.executable, os.path.join(HERE, 'pi4_board_tex.py'), os.path.join(W_, 'tex'), os.path.join(W_, 'pi4_pads.json')], check=True)

# ---------------- chip markings (laser-etched text on black epoxy), one small atlas
from PIL import ImageDraw, ImageFont
FT = '/System/Library/Fonts/Supplemental/Arial.ttf'
def mark(lines, w=512, h=512, bg=(22, 22, 24)):
    im = Image.new('RGB', (w, h), bg); d = ImageDraw.Draw(im)
    y = h * 0.22
    for s_, sz in lines:
        f = ImageFont.truetype(FT, int(sz)); tw = d.textlength(s_, font=f); d.text(((w - tw) / 2, y), s_, font=f, fill=(118, 118, 120)); y += sz * 1.35
    d.ellipse([w * 0.08, h * 0.82, w * 0.14, h * 0.88], fill=(40, 40, 42))
    return im
marks = {'epoxy_vl805': mark([('VL805-Q6', 70), ('2034 BTA', 54), ('C5B 0A1', 54)]),
         'epoxy_ram': mark([('D9ZCL', 72), ('MT53E512M32', 44), ('D2NP-046 WT:E', 40)], 512, 720),
         'epoxy_pmic': mark([('MXL7704', 64), ('BTA 2033', 50)])}
rect_of = {'epoxy_vl805': (55.1, 19.6, 63.9, 28.4), 'epoxy_ram': (39.8, 25.2, 49.9, 39.7), 'epoxy_pmic': (55.1, 34.6, 61.9, 41.4)}
for p in prims:
    if p[0] in rect_of: p[4] = M.rect_uv(p[1], rect_of[p[0]])
lid = [p for p in prims if p[0] == 'soc_lid'][0]
lid[4] = M.rect_uv(lid[1], (21.9, 25.3, 36.5, 39.9))
lim = Image.new('RGB', (1024, 1024), (196, 198, 200)); dl = ImageDraw.Draw(lim)
for i, (s_, sz) in enumerate((('BROADCOM', 70), ('BCM2711B0T', 92), ('RFG', 60), ('2034 P11', 60), ('T22370 XE', 54))):
    f = ImageFont.truetype(FT, sz); tw = dl.textlength(s_, font=f); dl.text(((1024 - tw) / 2, 250 + i * 110), s_, font=f, fill=(150, 152, 155))

# ---------------- materials
J = lambda im, q=88: M.img_bytes(im, 'JPEG', q)
nB, oB = T.brushed(512, 0.26, 0.05, 1.4); nB, oB = J(nB, 85), J(oB, 85)
nP, oP = T.plastic(256, 0.45, 0.05, 1.0); nP, oP = J(nP, 85), J(oP, 85)
tex = os.path.join(W_, 'tex')
mats = {
 'pcb_top': {'color': '#ffffff', 'rough': 1.0, 'metal': 1.0, 'base': J(Image.open(os.path.join(tex, 'pi4_board_base.jpg')), 86),
             'orm': J(Image.open(os.path.join(tex, 'pi4_board_orm.jpg')), 90), 'normal': J(Image.open(os.path.join(tex, 'pi4_board_normal.jpg')), 90),
             'normal_scale': 0.6, 'clearcoat': (0.3, 0.35)},
 'pcb_edge': {'color': '#1a5232', 'rough': 0.55},
 'nickel': {'color': '#c9c9c5', 'metal': 1.0, 'rough': 0.3, 'normal': nB, 'orm': oB, 'normal_scale': 0.25, 'uv': 1},
 'nickel_usb': {'color': '#c9c9c5', 'metal': 1.0, 'rough': 0.3, 'normal': nB, 'orm': oB, 'normal_scale': 0.25},
 'tin': {'color': '#c3c5c7', 'metal': 1.0, 'rough': 0.32},
 'gold': {'color': '#e8c47c', 'metal': 1.0, 'rough': 0.2},
 'can': {'color': '#cfd0d2', 'metal': 1.0, 'rough': 0.3},
 'soc_lid': {'color': '#ffffff', 'metal': 1.0, 'rough': 0.26, 'base': J(lim), 'aniso': (0.5, 0.0)},
 'substrate': {'color': '#3a4a2c', 'rough': 0.4, 'clearcoat': (0.4, 0.3)},
 'header_plastic': {'color': '#0b0b0b', 'rough': 0.32, 'clearcoat': (0.3, 0.25)},
 'black_plastic': {'color': '#121212', 'rough': 0.45, 'normal': nP, 'orm': oP, 'normal_scale': 0.15, 'uv': 1},
 'usb2_tongue': {'color': '#0e0e0e', 'rough': 0.42},
 'usb3_tongue': {'color': '#1b4fc4', 'rough': 0.38, 'clearcoat': (0.2, 0.3)},
 'ffc_body': {'color': '#e6e2d6', 'rough': 0.5},
 'ffc_latch': {'color': '#2b2622', 'rough': 0.45},
 'sdcard': {'color': '#1a1a1c', 'rough': 0.4},
 'alu': {'color': '#dfe1e3', 'metal': 1.0, 'rough': 0.45, 'normal': nB, 'orm': oB, 'normal_scale': 0.3, 'aniso': (0.35, 0.0), 'uv': 1},
 'thermal_pad': {'color': '#5f6265', 'rough': 0.85},
 'led_green': {'color': '#35d05a', 'rough': 0.15, 'clearcoat': (1.0, 0.05)},
 'led_amber': {'color': '#ffad1f', 'rough': 0.15, 'clearcoat': (1.0, 0.05)},
 'led_red': {'color': '#e5251e', 'rough': 0.15, 'clearcoat': (1.0, 0.05)},
 'white_body': {'color': '#e9e6da', 'rough': 0.45},
 'mlcc': {'color': '#7a6548', 'rough': 0.55},
 'ferrite': {'color': '#2a2a2a', 'rough': 0.6},
 'resistor_top': {'color': '#151515', 'rough': 0.5},
 'epoxy': {'color': '#161618', 'rough': 0.42},
}
for k, im in marks.items(): mats[k] = {'color': '#ffffff', 'rough': 0.42, 'base': J(im)}
# ---------------- decimate over-tessellated parts, write
out_prims = []
for cls, P, N, F, uv in prims:
    if len(F) == 0: continue
    used = np.unique(F); remap = -np.ones(len(P), np.int64); remap[used] = np.arange(len(used))
    P2, N2, F2 = P[used], N[used], remap[F]; uv2 = uv[used] if uv is not None else None
    if cls not in ('pcb_top', 'soc_lid') and len(F2) > 400:
        d = np.linalg.norm(P2.max(0) - P2.min(0))
        P2, N2, F2 = M.cluster(P2, N2, F2, min(max(d / 160, 0.02), 0.06))
        if uv is not None and cls in rect_of: uv2 = M.rect_uv(P2, rect_of[cls])
    if uv2 is None and mats[cls].get('uv'): uv2 = M.box_uv(P2, N2, 4.0)
    out_prims.append((cls, P2, N2, F2, uv2))
frame = M.Frame([{'P': p[1]} for p in out_prims])
st = M.write_glb(OUT, out_prims, mats, frame, 'raspberry-pi-4')
pins = {}
for k in range(1, 41):
    col, odd = (k - 1) // 2, k % 2
    pins[str(k)] = [round(v, 6) for v in frame([[8.37 + col * 2.54, 51.23 if odd else 53.77, 8.54]])[0].tolist()]
st['dims_mm'] = frame.size_mm; st['anchors'] = pins
st['pcb_top_y_m'] = round(float(frame([[0, 0, 0]])[0][1]), 6)
json.dump(st, open(os.path.join(W_, 'pi4_build.json'), 'w'))
print(json.dumps({k: v for k, v in st.items() if k != 'anchors'}))
