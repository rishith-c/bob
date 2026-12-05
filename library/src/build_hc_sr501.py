"""hc_sr501.step (hc_sr501.py) + KiCad 3D models + generated Fresnel dome -> library/parts/hc-sr501.glb.
Resting dome up on its header pin tips (pin tips at y = 0). Dome: 23 mm hemisphere of flat-ish lenslets (pole cap +
5 staggered rings of 6/10/14/16/18 cells) with moulded grooves between them, generated here as real geometry.
KiCad (CC-BY-SA 4.0): PinHeader 2.54 mm pins (VCC/OUT/GND + 3-pin retrigger jumper), SOIC-16 (BISS0001), 0805 R/C,
CP_Radial_D8.0mm scaled to the 6.3 mm and 5 mm cans. Board maps (lens side + component side) generated here.
usage: build_hc_sr501.py pir_cache_prefix_dir kicad_cache_dir header_cache_dir out.glb [--flip]"""
import sys, os, json, math
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import make_glb as M, textures as T
from PIL import Image, ImageDraw, ImageFont, ImageFilter
C, K, KH, OUT = sys.argv[1:5]; FLIP = '--flip' in sys.argv
TP = 1.6
HDR = {'VCC': (2.54, -9.6), 'OUT': (0.0, -9.6), 'GND': (-2.54, -9.6)}
JUMP = [(13.0, -9.4), (13.0, -6.86), (13.0, -4.32)]
PEG = [(sx * 10.2, sy * 10.2) for sx in (-1, 1) for sy in (-1, 1)]
POTS = [(4.2, 7.2), (-4.2, 7.2)]; REG = (10.8, 6.0); DIODE = (9.8, 1.2)
CAPS = [(-11.8, -5.6, 0.78, 0.9), (-11.6, 5.6, 0.62, 0.72)]     # centre x, y, radial scale of the 8 mm can, height scale
CHIP = (0.0, -1.5)
PASS = [('r0805', 6.3, -4.1, 0), ('c0805', -8.2, 2.6, 0), ('r0805', -7.0, -0.5, 90), ('c0805', -8.9, -0.5, 90),
        ('c0805', -5.6, -6.6, 0), ('r0805', 7.0, -1.6, 90), ('c0805', 8.9, -1.6, 90)]
rng = np.random.default_rng(11)
def rotz(P, deg):
    a = np.radians(deg); c, s = np.cos(a), np.sin(a)
    return np.stack([c * P[:, 0] - s * P[:, 1], s * P[:, 0] + c * P[:, 1], P[:, 2]], 1)
prims = []
def add(cls, P, N, F, uv=None): prims.append([cls, np.asarray(P, float), np.asarray(N, float), np.asarray(F), uv])

# ---------------- board maps, rect x -16..16, y -12..12 (back: mirrored in x so it reads right from the component side)
X0, Y0, X1, Y1 = -16.0, -12.0, 16.0, 12.0
WI = 2048; PX = WI / 32.0; HI = int(round(24 * PX))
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
def rect(d, x, y, w, h, back=False, lw=None):
    a, b = px(x - w / 2, y + h / 2, back), px(x + w / 2, y - h / 2, back)
    q = [min(a[0], b[0]), a[1], max(a[0], b[0]), b[1]]
    if lw: d.rectangle(q, outline=255, width=int(lw * PX))
    else: d.rectangle(q, fill=255)
def trace(d, pts, w, back=False):
    q = [px(x, y, back) for x, y in pts]; d.line(q, fill=255, width=max(2, int(w * PX)), joint='curve')
    for x, y in q: d.ellipse([x - w * PX / 2, y - w * PX / 2, x + w * PX / 2, y + w * PX / 2], fill=255)
def compose(Ls):
    A = {k: np.asarray(v.filter(ImageFilter.GaussianBlur(0.6)), np.float32)[..., None] / 255 for k, v in Ls.items()}
    lo = np.asarray(Image.fromarray((rng.standard_normal((HI // 4, WI // 4)) * 40 + 128).clip(0, 255).astype(np.uint8)).resize((WI, HI), Image.BICUBIC), np.float32)[..., None] / 255 - 0.5
    mask, mcu = np.array([14, 82, 44], np.float32), np.array([30, 118, 62], np.float32)     # green mask, lighter over copper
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
def common(d, back):
    for sx in (-1, 1): circ(d['pad'], sx * 14, 0, 1.9, back); circ(d['hole'], sx * 14, 0, 1.0, back)
    for x, y in PEG: circ(d['hole'], x, y, 0.85, back)
    for x, y in JUMP + list(HDR.values()): circ(d['pad'], x, y, 0.9, back); circ(d['hole'], x, y, 0.5, back)
    for cx, cy, s, _ in CAPS:
        for o in (-1.75 * s, 1.75 * s): circ(d['pad'], cx + o, cy, 0.8, back); circ(d['hole'], cx + o, cy, 0.35, back)

F_ = layers(); d = {k: ImageDraw.Draw(v) for k, v in F_.items()}
common(d, False)
rect(d['silk'], 0, 0, 23.9, 23.9, lw=0.15)
for cx, cy in ((-2.54, 0), (0, 2.54), (2.54, 0)): circ(d['pad'], cx, cy, 0.8)          # PIR element pads (under the lens)
trace(d['cu'], [(13.0, -4.32), (13.0, -2.6), (11.9, -1.5), (11.9, 4.0), (10.0, 6.0)], 0.4)
trace(d['cu'], [(13.0, -9.4), (14.6, -7.8), (14.6, -2.6)], 0.4)
trace(d['cu'], [(-13.165, -5.6), (-14.6, -4.2), (-14.6, 3.2), (-12.7, 5.6)], 0.6)
trace(d['cu'], [(-10.435, -5.6), (-9.0, -4.2), (-2.54, -4.2), (-2.54, -9.6)], 0.5)
trace(d['cu'], [(14.0, 1.9), (14.0, 9.0), (12.4, 10.6)], 0.5); trace(d['cu'], [(-14.0, 1.9), (-14.0, 2.6)], 0.5)
fb, fo, fn = compose(F_)

B_ = layers(); d = {k: ImageDraw.Draw(v) for k, v in B_.items()}
common(d, True)
pads = []
for i in range(8):
    for s in (-1, 1): pads.append((CHIP[0] + (i - 3.5) * 1.27, CHIP[1] + s * 2.7, 0.6, 1.5))
NCH = len(pads)
for nm, x, y, r in PASS:
    for s in (-1, 1): pads.append((x + (s * 0.95 if r == 0 else 0), y + (0 if r == 0 else s * 0.95), 1.0 if r == 0 else 1.3, 1.3 if r == 0 else 1.0))
for lx in (-1.5, 0, 1.5): pads.append((REG[0] + lx, REG[1] + 1.85, 0.7, 1.3))        # (mirrored in y by the turn-over)
pads.append((REG[0], REG[1] - 1.75, 1.9, 1.3))
for s in (-1, 1): pads.append((DIODE[0] + s * 1.6, DIODE[1], 1.1, 1.8))
for x, y in POTS:
    for lx, ly in ((-2.5, 3.6), (2.5, 3.6), (0, -3.6)): pads.append((x + lx, y + ly, 1.5, 1.0))
for x, y, w, h in pads: rect(d['pad'], x, y, w, h, True)
targets = pads[NCH:] + [(x, y, 0, 0) for x, y in list(HDR.values()) + JUMP]
def route(a, b, w):
    (x0, y0), (x1, y1) = a, b; dx, dy = x1 - x0, y1 - y0
    if abs(dx) > abs(dy): pts = [(x0, y0), (x1 - np.sign(dx) * abs(dy), y0), (x1, y1)]
    else: pts = [(x0, y0), (x0, y1 - np.sign(dy) * abs(dx)), (x1, y1)]
    trace(d['cu'], pts, w, True)
for i, q in enumerate(pads[:NCH]):
    if i % 3 == 2: continue
    cand = sorted(targets, key=lambda t: (t[0] - q[0]) ** 2 + (t[1] - q[1]) ** 2)[:5]
    t = cand[int(rng.integers(len(cand)))]
    route((q[0], q[1] + np.sign(q[1] - CHIP[1]) * 0.9), (t[0], t[1]), float(rng.choice([0.25, 0.3])))
trace(d['cu'], [HDR['VCC'], (4.6, -9.6), (6.2, -8.0), (12.2, -8.0), (13.0, -6.86)], 0.5, True)
trace(d['cu'], [HDR['GND'], (-4.4, -9.6), (-6.4, -7.6), (-9.6, -7.6), (-10.435, -5.6)], 0.6, True)
trace(d['cu'], [HDR['OUT'], (0.0, -6.2), (-1.1, -5.1)], 0.3, True)
trace(d['cu'], [(REG[0] + 1.5, REG[1] + 1.85), (13.4, 9.4), (14.9, 7.9), (14.9, 2.4)], 0.5, True)
trace(d['cu'], [(DIODE[0] + 1.6, DIODE[1]), (12.0, 3.2), (REG[0] - 1.5, REG[1] + 1.85)], 0.4, True)
rect(d['silk'], CHIP[0], CHIP[1], 10.5, 4.3, True, 0.15); circ(d['silk'], CHIP[0] + 5.9, CHIP[1] + 2.6, 0.3, True)
for x, y in POTS: rect(d['silk'], x, y, 7.3, 7.3, True, 0.15)
rect(d['silk'], 0, -9.6, 8.0, 2.9, True, 0.15); rect(d['silk'], 13.0, -6.86, 2.9, 8.0, True, 0.15)
rect(d['silk'], REG[0], REG[1], 5.0, 3.0, True, 0.15); rect(d['silk'], DIODE[0], DIODE[1], 2.6, 2.0, True, 0.12)
for cx, cy, s, _ in CAPS:
    circ(d['silk'], cx, cy, 4.0 * s + 0.25, True, 0.15); txt(d['silk'], '+', cx + 1.75 * s, cy + 4.0 * s + 0.9, 1.1, True, FB)
for nm, (x, y) in HDR.items(): txt(d['silk'], nm, x, -7.35, 0.82, True, FB)
txt(d['silk'], 'H', 10.7, -4.5, 1.0, True, FB); txt(d['silk'], 'L', 10.7, -8.1, 1.0, True, FB)
txt(d['silk'], 'Tx', POTS[0][0], 11.35, 0.95, True, FB); txt(d['silk'], 'Sx', POTS[1][0], 11.35, 0.95, True, FB)
txt(d['silk'], 'HC-SR501', 7.6, -6.1, 1.0, True, FB)
txt(d['silk'], 'U1', -6.4, -3.4, 0.8, True); txt(d['silk'], 'C1', -11.8, -10.2, 0.8, True); txt(d['silk'], 'C2', -14.4, 9.6, 0.8, True)
txt(d['silk'], 'D1', 9.8, -0.3, 0.7, True); txt(d['silk'], 'U2', 10.8, 9.0, 0.8, True)
bb_, bo, bn = compose(B_)

# ---------------- custom geometry
RX = (X0, Y0, X1, Y1)
for g in M.load_cache(os.path.join(C, 'pir')):
    lab = g['path'][-1]; P, N, F = g['P'], g['N'], g['F']
    if lab == 'pcb':
        c = P[F].mean(1); n = N[F].mean(1)
        fr = (n[:, 2] > 0.95) & (c[:, 2] > TP - 0.01); bk = (n[:, 2] < -0.95) & (c[:, 2] < 0.01)
        add('pcb_front', P, N, F[fr], M.rect_uv(P, RX))
        uvb = M.rect_uv(P, RX); uvb[:, 0] = 1 - uvb[:, 0]
        add('pcb_back', P, N, F[bk], uvb); add('pcb_edge', P, N, F[~fr & ~bk])
    elif lab == 'reg':
        Px, Py = P[:, 0] - REG[0], P[:, 1] - REG[1]
        add('chip_reg', P, N, F, M.rect_uv(np.stack([-Px, Py, Px * 0], 1), (-2.25, -1.25, 2.25, 1.25)))
    else: add(lab, P, N, F)

# ---------------- Fresnel dome (numpy): flat-ish lenslets with grooves, hemisphere centre at z = TP + 3.0
R, ZC, D0 = 11.5, TP + 3.0, 0.26
S = np.array([0, .035, .085, .3, .5, .7, .915, .965, 1.0]); WG = np.array([1, .42, 0, 0, 0, 0, 0, .42, 1.0])
def sph(th, ph): return np.stack([np.sin(th) * np.cos(ph), np.sin(th) * np.sin(ph), np.cos(th)], -1)
def grid_mesh(Pg):
    n0, n1 = Pg.shape[:2]
    du = np.gradient(Pg, axis=0); dv = np.gradient(Pg, axis=1); Nn = np.cross(du, dv)
    Nn /= np.maximum(np.linalg.norm(Nn, axis=-1, keepdims=True), 1e-12)
    Nn *= np.sign((Nn * Pg).sum(-1, keepdims=True) + 1e-12)
    i = np.arange(n0 * n1).reshape(n0, n1)
    a, b, c_, d_ = i[:-1, :-1].ravel(), i[1:, :-1].ravel(), i[1:, 1:].ravel(), i[:-1, 1:].ravel()
    F = np.concatenate([np.stack([a, b, c_], 1), np.stack([a, c_, d_], 1)])
    P = Pg.reshape(-1, 3); Nn = Nn.reshape(-1, 3)
    fn = np.cross(P[F[:, 1]] - P[F[:, 0]], P[F[:, 2]] - P[F[:, 0]])
    bad = (fn * Nn[F[:, 0]]).sum(1) < 0; F[bad] = F[bad][:, [0, 2, 1]]
    return P, Nn, F.astype(np.uint32)
def cell(th0, th1, ph0, ph1):
    t, s = np.meshgrid(S, S, indexing='ij'); th = th0 + (th1 - th0) * t; ph = ph0 + (ph1 - ph0) * s
    dirs = sph(th, ph); c = sph(np.array((th0 + th1) / 2), np.array((ph0 + ph1) / 2))
    corners = sph(np.array([th0, th0, th1, th1]), np.array([ph0, ph1, ph0, ph1]))
    h = R * (corners @ c).min()
    rflat = 0.55 * h / (dirs @ c) + 0.45 * R
    w = np.maximum(WG[:, None], WG[None, :])
    r = rflat * (1 - w) + (R - D0) * w
    return grid_mesh(dirs * r[..., None])
dome = []
TH = np.radians([12, 27.6, 43.2, 58.8, 74.4, 90]); NSEG = [6, 10, 14, 16, 18]
for k, n in enumerate(NSEG):
    for j in range(n):
        p0 = 2 * np.pi * (j + 0.5 * (k % 2)) / n
        dome.append(cell(TH[k], TH[k + 1], p0, p0 + 2 * np.pi / n))
# pole cap: radial grid, groove at the rim
tt = np.array([0.02, .3, .6, .84, .93, 1.0]) * TH[0]; wc = np.array([0, 0, 0, 0, .42, 1.0])
ph = np.linspace(0, 2 * np.pi, 49); th_, ph_ = np.meshgrid(tt, ph, indexing='ij')
dirs = sph(th_, ph_); rfl = 0.55 * R * np.cos(TH[0]) / dirs[..., 2] + 0.45 * R
r = rfl * (1 - wc[:, None]) + (R - D0) * wc[:, None]
Pc, Nc, Fc = grid_mesh(dirs * r[..., None])
n0 = len(Pc); apex = np.array([[0, 0, r[0, 0]]]); ring = np.arange(48)
Fc = np.concatenate([Fc, np.stack([np.full(48, n0), ring, ring + 1], 1).astype(np.uint32)])
Pc = np.concatenate([Pc, apex]); Nc = np.concatenate([Nc, [[0, 0, 1.0]]]); Nc[:49] = [0, 0, 1.0]
dome.append((Pc, Nc, Fc))
# backing sphere just under the groove bottoms (closes hairline T-junctions between rings)
tb = np.radians(np.linspace(0.5, 90, 19)); pb = np.linspace(0, 2 * np.pi, 65); a_, b_ = np.meshgrid(tb, pb, indexing='ij')
dome.append(grid_mesh(sph(a_, b_) * (R - D0 - 0.02)))
for P, N, F in dome: add('lens', P + [0, 0, ZC], N, F)

# ---------------- KiCad parts
def kicad(cdir, name, colmap, rot, dx, dy, back=True, pre=None, zmax=None):
    for g in M.load_cache(os.path.join(cdir, name)):
        P, N = g['P'].copy(), g['N'].copy()
        if pre: P, N = pre(P, N)
        P, N = rotz(P, rot), rotz(N, rot)
        if back: P[:, 1:] *= -1; N[:, 1:] *= -1
        else: P[:, 2] += TP
        if zmax is not None: P[:, 2] = np.minimum(P[:, 2], zmax)
        P[:, 0] += dx; P[:, 1] += dy
        add(colmap[g['color']], P, N, g['F'])
PH = {'#050505': 'header_black', '#b58136': 'gold'}
for x, y in HDR.values(): kicad(KH, 'ph1', PH, 0, x, y, zmax=TP - 0.05)       # tails end inside the board (under the lens)
for x, y in JUMP: kicad(KH, 'ph1', PH, 0, x, y)                                 # tails come through beside the lens
kicad(K, 'so16', {'#2a2a2a': 'chip_biss', '#d1d0c6': 'tin', '#afa897': 'pin1'}, 90, *CHIP)
for nm, x, y, r in PASS:
    kicad(K, nm, {'#d1d0c6': 'tin', '#e3e2ce': 'white_body', '#1c1c1e': 'resistor_top', '#61473a': 'mlcc'}, r, x, y)
for cx, cy, s, sz in CAPS:
    def pre(P, N, s=s, sz=sz):
        P = (P - [1.75, 0, 0]) * [s, s, sz]; N = N / [s, s, sz]; N /= np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-12); return P, N
    kicad(K, 'cap8', {'#d1d0c6': 'alu', '#2866b8': 'cap_sleeve', '#afa897': 'cap_stripe', '#2a2a2a': 'black_plastic'}, 0, cx, cy, pre=pre, zmax=TP - 0.05)

# chip markings (laser etched)
def mark(lines, w, h, y0=0.2):
    im = Image.new('RGB', (w, h), (22, 22, 24)); dd = ImageDraw.Draw(im); y = h * y0
    for s, sz in lines:
        f = ImageFont.truetype(FT, sz); tw = dd.textlength(s, font=f); dd.text(((w - tw) / 2, y), s, font=f, fill=(122, 122, 124)); y += sz * 1.3
    return im
m_biss = mark([('BISS0001', 120), ('1947 KB8', 84)], 1000, 400, 0.18); ImageDraw.Draw(m_biss).ellipse([40, 300, 90, 350], fill=(12, 12, 13))
m_reg = mark([('7133-1', 150), ('A2U', 110)], 720, 400, 0.08)
for p in prims:
    if p[0] == 'chip_biss':
        Px, Py = p[1][:, 0] - CHIP[0], p[1][:, 1] - CHIP[1]
        p[4] = M.rect_uv(np.stack([-Px, Py, Px * 0], 1), (-4.95, -1.95, 4.95, 1.95))
if FLIP:        # component side up, for checking only
    for p in prims: p[1] = p[1] * [1, -1, -1]; p[2] = p[2] * [1, -1, -1]

J = lambda im, q=88: M.img_bytes(im, 'JPEG', q)
nP, oP = T.plastic(256, 0.42, 0.05, 1.0); nP, oP = J(nP, 85), J(oP, 85)
nL, oL = T.plastic(256, 0.36, 0.04, 0.5); nL, oL = J(nL, 85), J(oL, 85)
mats = {
 'pcb_front': {'color': '#ffffff', 'rough': 1.0, 'metal': 1.0, 'base': J(fb), 'orm': J(fo, 90), 'normal': J(fn, 90), 'normal_scale': 0.5, 'clearcoat': (0.15, 0.35)},
 'pcb_back': {'color': '#ffffff', 'rough': 1.0, 'metal': 1.0, 'base': J(bb_), 'orm': J(bo, 90), 'normal': J(bn, 90), 'normal_scale': 0.5, 'clearcoat': (0.15, 0.35)},
 'pcb_edge': {'color': '#3a4630', 'rough': 0.6},
 'lens': {'color': '#e6e5df', 'rough': 0.36, 'normal': nL, 'orm': oL, 'normal_scale': 0.08, 'uv': 1, 'clearcoat': (0.45, 0.22)},
 'pot_body': {'color': '#e0701a', 'rough': 0.42, 'normal': nP, 'orm': oP, 'normal_scale': 0.15, 'uv': 1, 'clearcoat': (0.2, 0.3)},
 'pot_rotor': {'color': '#f0a232', 'rough': 0.4, 'clearcoat': (0.2, 0.3)},
 'jumper_yellow': {'color': '#f0bc14', 'rough': 0.4, 'normal': nP, 'orm': oP, 'normal_scale': 0.15, 'uv': 1, 'clearcoat': (0.3, 0.25)},
 'chip_reg': {'color': '#ffffff', 'rough': 0.45, 'base': J(m_reg)},
 'chip_biss': {'color': '#ffffff', 'rough': 0.45, 'base': J(m_biss)},
 'diode_glass': {'color': '#c2501e', 'rough': 0.08, 'clearcoat': (1.0, 0.04)},
 'diode_band': {'color': '#0c0c0d', 'rough': 0.4},
 'solder': {'color': '#d6d7d4', 'metal': 1.0, 'rough': 0.16},
 'tin': {'color': '#c6c8ca', 'metal': 1.0, 'rough': 0.28},
 'gold': {'color': '#e8c47c', 'metal': 1.0, 'rough': 0.22},
 'alu': {'color': '#d9dadb', 'metal': 1.0, 'rough': 0.3},
 'header_black': {'color': '#0f0f10', 'rough': 0.34, 'normal': nP, 'orm': oP, 'normal_scale': 0.15, 'uv': 1, 'clearcoat': (0.3, 0.25)},
 'pin1': {'color': '#3a3a3c', 'rough': 0.6},
 'white_body': {'color': '#e9e6da', 'rough': 0.45},
 'resistor_top': {'color': '#151515', 'rough': 0.5},
 'mlcc': {'color': '#8a7252', 'rough': 0.55},
 'cap_sleeve': {'color': '#17171a', 'rough': 0.35, 'clearcoat': (0.6, 0.15)},
 'cap_stripe': {'color': '#8d8f94', 'rough': 0.35, 'clearcoat': (0.6, 0.15)},
 'black_plastic': {'color': '#202022', 'rough': 0.6},
}
out = []
for cls, P, N, F, uv in prims:
    if len(F) == 0: continue
    if len(F) > 4000 and cls in ('cap_sleeve', 'cap_stripe', 'tin'):
        P, N, F = M.cluster(P, N, F, 0.03, 4)
    if uv is None and mats[cls].get('uv'): uv = M.box_uv(P, N, 3.0)
    out.append((cls, P, N, F, uv))
frame = M.Frame([{'P': p[1]} for p in out])
st = M.write_glb(OUT, out, mats, frame, 'hc-sr501')
st['dims_mm'] = frame.size_mm
an = {nm: frame([[x, y, -8.54]])[0] for nm, (x, y) in HDR.items()}
st['anchors'] = {k: [round(float(v), 6) for v in p] for k, p in an.items()}
st['board_top_y_m'] = round(float(frame([[0, 0, TP]])[0][1]), 6)
st['dome_top_y_m'] = round(float(frame([[0, 0, ZC + R]])[0][1]), 6)
print(json.dumps(st))
