"""wheel_65mm.step cache -> library/parts/wheel-65mm.glb. usage: build_wheel_65mm.py cache_prefix out.glb"""
import sys, json, os
sys.path.insert(0, os.path.dirname(__file__))
import numpy as np
import make_glb as M, textures as T

groups = M.load_cache(sys.argv[1])
frame = M.Frame(groups)
# ORM roughness is multiplied by roughnessFactor: textured materials keep factor 1.0
nP, oP = T.plastic(512, 0.46, 0.07, 1.4); nR, oR = T.rubber(512, 0.86)
J = lambda im: M.img_bytes(im, 'PNG')
nP, oP, nR, oR = map(J, (nP, oP, nR, oR))
mats = {
  'yellow': {'color': '#f2b705', 'rough': 1.0, 'normal': nP, 'orm': oP, 'normal_scale': 0.18, 'uv': 1, 'clearcoat': (0.15, 0.35)},
  'rubber': {'color': '#1a1a1a', 'rough': 1.0, 'normal': nR, 'orm': oR, 'normal_scale': 0.35, 'uv': 1},
}
CLS = {'tyre': 'rubber', 'hub': 'yellow'}
prims = []
for g in groups:
    d = np.linalg.norm(g['P'].max(0) - g['P'].min(0))
    g['P'], g['N'], g['F'] = M.cluster(g['P'], g['N'], g['F'], min(max(d / 1500, 0.012), 0.04))
    cls = CLS[g['path'][-1]]
    prims.append((cls, g['P'], g['N'], g['F'], M.box_uv(g['P'], g['N'], 5.0)))
st = M.write_glb(sys.argv[2], prims, mats, frame, 'wheel-65mm')
st['dims_mm'] = frame.size_mm
st['anchors'] = {'axle': [round(v, 6) for v in frame([(0, 5.0, 0)])[0].tolist()]}
print(json.dumps(st))
