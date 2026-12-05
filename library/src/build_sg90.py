"""sg90.step (sg90.py) -> library/parts/sg90.glb: blue micro servo, 21T spline, brown/red/orange lead (smooth bonded
3-conductor ribbon generated along the CAD centreline, as build_mg996r.py does) into a 3-pin female plug.
usage: build_sg90.py cache_prefix step_base out.glb   (step_base = path of sg90.step without .step, for the jsons)"""
import sys, os, json
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import make_glb as M, textures as T
from PIL import Image, ImageDraw, ImageFont
CP, SB, OUT = sys.argv[1], sys.argv[2], sys.argv[3]
lead = json.load(open(SB + '_lead.json')); plug = json.load(open(SB + '_plug.json'))

def lead_tubes(path, wd, pitch, sides=16, step=0.5):
    P = np.array(path, float); P = np.vstack([P[0] * 2 - P[1], P, P[-1] * 2 - P[-2]])
    pts = []
    for i in range(1, len(P) - 2):
        p0, p1, p2, p3 = P[i - 1], P[i], P[i + 1], P[i + 2]
        n = max(2, int(np.linalg.norm(p2 - p1) / step))
        for t in np.linspace(0, 1, n, endpoint=False):
            pts.append(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t ** 3))
    pts.append(P[-2]); Cn = np.array(pts)
    Tn = np.gradient(Cn, axis=0); Tn /= np.linalg.norm(Tn, axis=1, keepdims=True)
    side = np.cross(Tn, [0, 0, 1.0]); side /= np.maximum(np.linalg.norm(side, axis=1, keepdims=True), 1e-9)
    up = np.cross(side, Tn); out = []
    for k, cls in enumerate(('wire_brown', 'wire_red', 'wire_orange')):
        cen = Cn + side * (k - 1) * pitch
        ang = np.linspace(0, 2 * np.pi, sides, endpoint=False)
        dirs = np.cos(ang)[None, :, None] * side[:, None] + np.sin(ang)[None, :, None] * up[:, None]
        V = (cen[:, None] + dirs * wd / 2).reshape(-1, 3); Nn = dirs.reshape(-1, 3)
        m = len(Cn); a = (np.arange(m - 1)[:, None] * sides + np.arange(sides)[None]).reshape(-1)
        b = (np.arange(m - 1)[:, None] * sides + (np.arange(sides)[None] + 1) % sides).reshape(-1)
        F = np.concatenate([np.stack([a, a + sides, b], 1), np.stack([b, a + sides, b + sides], 1)]).astype(np.uint32)
        # end caps (copper cores are hidden inside the case and the plug)
        out.append((cls, V, Nn, F))
    return out

gs = M.load_cache(CP)
for g in gs:
    lab = g['path'][-1]
    d = np.linalg.norm(g['P'].max(0) - g['P'].min(0))
    cell = 0.03 if lab == 'screw' else min(max(d / 500, 0.008), 0.03)
    g['P'], g['N'], g['F'] = M.cluster(g['P'], g['N'], g['F'], cell, 4)
# side sticker: printed film, plain text
W_, H_ = 1600, 1016            # 12.6 x 8.0 mm
im = Image.new('RGB', (W_, H_), (20, 44, 120)); dr = ImageDraw.Draw(im)
FB = lambda s: ImageFont.truetype('/System/Library/Fonts/Supplemental/Arial Bold.ttf', s)
FR = lambda s: ImageFont.truetype('/System/Library/Fonts/Supplemental/Arial.ttf', s)
dr.text((70, 60), 'TowerPro', font=FB(150), fill=(238, 240, 244))
dr.text((70, 270), 'MICRO SERVO 9g', font=FB(128), fill=(238, 240, 244))
dr.line([70, 470, W_ - 70, 470], fill=(170, 182, 210), width=8)
dr.text((70, 520), 'SG90', font=FB(300), fill=(250, 250, 252))
dr.text((70, 870), '4.8 V  1.8 kg·cm  0.1 s/60°', font=FR(84), fill=(200, 208, 226))
def label_uv(P, flip):
    u = (P[:, 1] - 2.7) / 12.6; v = 1 - (P[:, 2] - 6.4) / 8.0
    return np.stack([1 - u if flip else u, v], 1)

nP, oP = T.plastic(512, 0.34, 0.05, 0.9); nB, oB = T.brushed(256, 0.3, 0.05, 1.2); nW, oW = T.plastic(256, 0.4, 0.05, 0.6)
J = lambda im, q=88: M.img_bytes(im, 'JPEG', q)
mats = {
 'case': {'color': '#1f56d4', 'rough': 0.3, 'normal': J(nP, 85), 'orm': J(oP, 85), 'normal_scale': 0.1, 'uv': 1, 'clearcoat': (0.7, 0.12)},
 'spline': {'color': '#e9e7e1', 'rough': 0.4},
 'screw': {'color': '#b9bcbf', 'metal': 1.0, 'rough': 0.3},
 'plug': {'color': '#121213', 'rough': 0.42, 'normal': J(nW, 85), 'orm': J(oW, 85), 'normal_scale': 0.2, 'uv': 1},
 'contact': {'color': '#d8c08a', 'metal': 1.0, 'rough': 0.25},
 'wire_brown': {'color': '#4a2a1a', 'rough': 0.42, 'clearcoat': (0.4, 0.3)},
 'wire_red': {'color': '#a5160f', 'rough': 0.42, 'clearcoat': (0.4, 0.3)},
 'wire_orange': {'color': '#e2760f', 'rough': 0.42, 'clearcoat': (0.4, 0.3)},
 'label': {'color': '#ffffff', 'rough': 0.3, 'base': J(im), 'clearcoat': (0.6, 0.12)},
}
prims = []
for cls, V, Nn, F in lead_tubes(lead['path'], lead['wd'], lead['pitch']):
    prims.append((cls, V, Nn, F, None))
for g in gs:
    lab = g['path'][-1]; cls = 'case' if lab.startswith('case') else lab; uv = None
    if lab.startswith('label'): cls = 'label'; uv = label_uv(g['P'], lab == 'label_neg')
    elif mats[cls].get('uv'): uv = M.box_uv(g['P'], g['N'], 3.0)
    prims.append((cls, g['P'], g['N'], g['F'], uv))
frame = M.Frame([{'P': p[1]} for p in prims])
st = M.write_glb(OUT, prims, mats, frame, 'sg90')
st['dims_mm'] = frame.size_mm
an = {'horn': plug['horn']}; an.update(plug['openings'])
st['anchors'] = {k: [round(float(v), 6) for v in frame([p])[0]] for k, p in an.items()}
st['plug_inward'] = M.to_gl(np.array([plug['inward']]))[0].tolist()
print(json.dumps(st))
