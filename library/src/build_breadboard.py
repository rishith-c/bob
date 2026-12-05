"""breadboard.step (breadboard.py) -> library/parts/breadboard.glb
Top-face maps generated here, UV-exact from the same layout json: white ABS with fine moulding grain, printed red (+)
and blue (-) rail lines with +/- marks at both ends, row letters a-j at both ends, column numbers 1,5,...,30 on both
sides. Deep surfaces (hole shafts, DIP channel) get darker materials (baked occlusion stand-in).
usage: build_breadboard.py cache_prefix layout.json out.glb"""
import sys, os, json
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import make_glb as M, textures as T
from PIL import Image, ImageDraw, ImageFont, ImageFilter
CP, LJ, OUT = sys.argv[1], sys.argv[2], sys.argv[3]
lay = json.load(open(LJ)); ZT = lay['ZT']
X0, Y0, X1, Y1 = -41.3, -27.5, 41.3, 27.5
WI = 4096; PX = WI / (X1 - X0); HI = int(round((Y1 - Y0) * PX))
def px(x, y): return ((x - X0) * PX, (Y1 - y) * PX)

# ---------------- maps
rng = np.random.default_rng(5)
ink = Image.new('L', (WI, HI), 0); red = Image.new('L', (WI, HI), 0); blue = Image.new('L', (WI, HI), 0)
di, dr, db = ImageDraw.Draw(ink), ImageDraw.Draw(red), ImageDraw.Draw(blue)
FT = '/System/Library/Fonts/Supplemental/Arial.ttf'
def txt(d, s, x, y, size, bold=False):
    f = ImageFont.truetype('/System/Library/Fonts/Supplemental/Arial Bold.ttf' if bold else FT, int(size * PX))
    l, t, r, b = f.getbbox(s); cx, cy = px(x, y)
    d.text((cx - (l + r) / 2, cy - (t + b) / 2), s, font=f, fill=255)
def hline(d, y, x0, x1, w):
    a, b = px(x0, y + w / 2), px(x1, y - w / 2); d.rectangle([a[0], a[1], b[0], b[1]], fill=255)
rx = lay['rail_x']; xs0, xs1 = rx[0] - 1.6, rx[-1] + 1.6
for sy in (1, -1):
    hline(dr, sy * 19.55, xs0, xs1, 0.55)              # red line beside the + rail (inner side)
    hline(db, sy * 26.25, xs0, xs1, 0.55)              # blue line beside the - rail (outer side)
    for ex in (xs0 - 1.3, xs1 + 1.3):
        txt(dr, '+', ex, sy * 21.59, 2.0, True)
        txt(db, '–', ex, sy * 24.13 + 0.05, 2.0, True)
for r, y in lay['rows'].items():
    for ex in (lay['cols'][0] - 2.45, lay['cols'][-1] + 2.45):
        txt(di, r, ex, y + 0.15, 1.45)
for n in (1, 5, 10, 15, 20, 25, 30):
    x = lay['cols'][n - 1]
    for sy in (1, -1):
        txt(di, str(n), x, sy * 16.15, 1.3)
A = lambda im, r=0.6: np.asarray(im.filter(ImageFilter.GaussianBlur(r)), np.float32)[..., None] / 255
ki, kr, kb = A(ink), A(red), A(blue)
lo = np.asarray(Image.fromarray((rng.standard_normal((HI // 8, WI // 8)) * 50 + 128).clip(0, 255).astype(np.uint8)).resize((WI, HI), Image.BICUBIC), np.float32)[..., None] / 255 - 0.5
fine = rng.standard_normal((HI, WI, 1)).astype(np.float32)
abs_ = np.array([236, 235, 229], np.float32) * (1 + 0.012 * lo + 0.006 * fine)
col = abs_ * (1 - ki) + np.array([52, 52, 54], np.float32) * ki
col = col * (1 - kr) + np.array([206, 32, 30], np.float32) * kr
col = col * (1 - kb) + np.array([28, 78, 196], np.float32) * kb
base_im = Image.fromarray(col.clip(0, 255).astype(np.uint8))
S2 = (2048, int(round(HI / 2)))
pr = np.maximum(np.maximum(ki, kr), kb)[..., 0]
rough = 0.4 + 0.04 * lo[..., 0] + 0.12 * pr
orm = Image.fromarray((np.stack([np.ones_like(rough), rough.clip(0, 1), np.zeros_like(rough)], -1) * 255).astype(np.uint8)).resize(S2, Image.LANCZOS)
h = T.fbm(2048, ((0, 1.0), (1, .6), (3, .3)))[:S2[1], :S2[0]] * 0.35 + np.asarray(Image.fromarray((pr * 255).astype(np.uint8)).resize(S2, Image.LANCZOS), np.float32) / 255 * 0.6
nrm = T.normal_from_height(h, 1.4)

# ---------------- geometry
gs = M.load_cache(CP)
prims = []
for g in gs:
    lab = g['path'][-1]; P, N, F = g['P'], g['N'], g['F']
    if lab == 'body':
        c = P[F].mean(1); n = N[F].mean(1)
        top = (n[:, 2] > 0.95) & (c[:, 2] > ZT - 0.01)
        inner = (np.abs(c[:, 0]) < 39.8) & (np.abs(c[:, 1]) < 26.6) & (n[:, 2] > -0.5)
        funnel = inner & ~top & (c[:, 2] >= ZT - 0.6) & (n[:, 2] > 0.2)
        deep = inner & ~top & ~funnel & (c[:, 2] < ZT - 0.45)
        deeper = deep & (c[:, 2] < ZT - 1.8)
        prims.append(('bb_top', P, N, F[top], M.rect_uv(P, (X0, Y0, X1, Y1))))
        prims.append(('bb_deep', P, N, F[deep & ~deeper], None))
        prims.append(('bb_deeper', P, N, F[deeper], None))
        prims.append(('bb_funnel', P, N, F[funnel], None))
        prims.append(('abs', P, N, F[~top & ~deep & ~funnel], M.box_uv(P, N, 3.0)))
    elif lab == 'clip': prims.append(('clip', P, N, F, None))
    else: prims.append(('foam', P, N, F, M.box_uv(P, N, 2.0)))
J = lambda im, q=88: M.img_bytes(im, 'JPEG', q)
nP, oP = T.plastic(512, 0.42, 0.05, 1.2); nF, oF = T.rubber(256, 0.85)
mats = {
 'bb_top': {'color': '#ffffff', 'rough': 1.0, 'base': J(base_im, 88), 'orm': J(orm, 90), 'normal': J(nrm, 88), 'normal_scale': 0.35},
 'abs': {'color': '#ecebe5', 'rough': 0.42, 'normal': J(nP, 85), 'orm': J(oP, 85), 'normal_scale': 0.3, 'uv': 1},
 'bb_funnel': {'color': '#c4c3bd', 'rough': 0.45},
 'bb_deep': {'color': '#5c5b56', 'rough': 0.55},
 'bb_deeper': {'color': '#262624', 'rough': 0.65},
 'clip': {'color': '#c9c6bd', 'metal': 1.0, 'rough': 0.32},
 'foam': {'color': '#e7e3d8', 'rough': 0.88, 'normal': J(nF, 85), 'orm': J(oF, 85), 'normal_scale': 0.4, 'uv': 1},
}
prims = [p for p in prims if len(p[3])]
frame = M.Frame([{'P': p[1]} for p in prims])
st = M.write_glb(OUT, prims, mats, frame, 'breadboard')
st['dims_mm'] = frame.size_mm
st['anchors'] = {k: [round(float(v), 6) for v in frame([[x, y, ZT]])[0]] for k, (x, y) in lay['holes'].items()}
st['top_y_m'] = round(float(frame([[0, 0, ZT]])[0][1]), 6)
print(json.dumps(st))
