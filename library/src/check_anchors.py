"""Ray-cast each anchor straight down (-Y) on the final GLB; prints the distance to the first surface below a
point 1 mm above the anchor. usage: check_anchors.py part.glb anchors.json"""
import sys, json, os
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import glbtool as G
js, b = G.load(sys.argv[1])
# quantized meshes: glbtool.accessor de-normalises int16/int8 via 'normalized'
T, names = G.triangles(js, b)
an = json.load(open(sys.argv[2]))
out = {}
for k, p in an.items():
    o = np.array(p, float) + [0, 0.001, 0]
    d = np.array([0, -1.0, 0])
    t, hit = G.raycast(T, o, d)
    idx = np.nonzero(hit)[0]
    e1 = T[idx, 1] - T[idx, 0]; e2 = T[idx, 2] - T[idx, 0]; pv = np.cross(d, e2); det = (e1 * pv).sum(1)
    qv = np.cross(o - T[idx, 0], e1); tt = (qv * e2).sum(1) / det
    first = names[idx[np.argmin(tt)]] if len(idx) else None
    out[k] = (round(float(t[0]) * 1000 - 1.0, 3) if len(t) else None, first)
print(json.dumps(out))
