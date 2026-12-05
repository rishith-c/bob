"""mg996r.step -> library/parts/mg996r.glb. usage: build_mg996r.py cache_prefix out.glb"""
import sys, json, os
sys.path.insert(0, os.path.dirname(__file__))
import numpy as np
import make_glb as M, textures as T

groups = M.load_cache(sys.argv[1])
frame = M.Frame(groups)
nP, oP = T.plastic(512, 0.5, 0.06, 1.0); nR, oR = T.rubber(256, 0.78); nB, oB = T.brushed(512, 0.26, 0.05, 1.5)
J = lambda im: M.img_bytes(im, 'PNG')
nP, oP, nR, oR, nB, oB = map(J, (nP, oP, nR, oR, nB, oB))
mats = {
  'case':       {'color': '#141415', 'rough': 0.5, 'normal': nP, 'orm': oP, 'normal_scale': 0.12, 'uv': 1},
  'spline':     {'color': '#c6c8ca', 'metal': 1.0, 'rough': 0.3, 'normal': nB, 'orm': oB, 'normal_scale': 0.3, 'uv': 1},
  'grommet':    {'color': '#121212', 'rough': 0.8, 'normal': nR, 'orm': oR, 'normal_scale': 0.3, 'uv': 1},
  'eyelet':     {'color': '#d6ad62', 'metal': 1.0, 'rough': 0.24},
  'screw':      {'color': '#b9bcbf', 'metal': 1.0, 'rough': 0.3},
  'wire_brown': {'color': '#4a2a1a', 'rough': 0.42, 'clearcoat': (0.4, 0.3)},
  'wire_red':   {'color': '#a5160f', 'rough': 0.42, 'clearcoat': (0.4, 0.3)},
  'wire_orange':{'color': '#e2760f', 'rough': 0.42, 'clearcoat': (0.4, 0.3)},
  'plug':       {'color': '#121213', 'rough': 0.4},
}
from PIL import Image
import subprocess
lp = os.path.join(os.path.dirname(sys.argv[2]), '..', 'src', 'mg996r_label.png')
subprocess.run([sys.executable, os.path.join(os.path.dirname(__file__), 'mg996r_label.py'), lp], check=True)
lim = Image.open(lp)
mats['label'] = {'color': '#ffffff', 'rough': 0.32, 'base': M.img_bytes(lim, 'JPEG', 88), 'clearcoat': (0.6, 0.15)}
def label_uv(P, flip):
    u = (P[:, 0] - (-1.0 - 14.7)) / 29.4; v = 1 - (P[:, 2] - (16.5 - 6.7)) / 13.4
    return np.stack([1 - u if flip else u, v], 1)
for g in groups:   # crease-preserving clustering: keeps 0.03-0.06 mm detail, drops the over-tessellated sweeps
    d = np.linalg.norm(g['P'].max(0) - g['P'].min(0))
    cell = 0.2 if g['path'][-1].startswith('wire') else min(max(d / 400, 0.012), 0.05)
    g['P'], g['N'], g['F'] = M.cluster(g['P'], g['N'], g['F'], cell)
prims = []
for g in groups:
    lab = g['path'][-1]
    cls = 'case' if lab.startswith('case') else lab
    uv = M.box_uv(g['P'], g['N'], 6.0) if mats.get(cls, {}).get('uv') else None
    if lab.startswith('label'):
        cls = 'label'; uv = label_uv(g['P'], lab == 'label_pos')
    prims.append((cls, g['P'], g['N'], g['F'], uv))
st = M.write_glb(sys.argv[2], prims, mats, frame, 'mg996r')
# spline top centre anchor (horn seat), in GLB metres
spl = [g for g in groups if g['path'][-1] == 'spline'][0]
top = spl['P'][:, 2].max()
axis = np.array([[(spl['P'][:, 0].min() + spl['P'][:, 0].max()) / 2, (spl['P'][:, 1].min() + spl['P'][:, 1].max()) / 2, top]])
st['dims_mm'] = frame.size_mm
st['anchors'] = {'horn': [round(v, 6) for v in frame(axis)[0].tolist()]}
print(json.dumps(st))
