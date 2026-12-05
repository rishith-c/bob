"""tt_motor.step cache -> library/parts/tt-motor.glb. usage: build_tt_motor.py cache_prefix out.glb"""
import sys, json, os
sys.path.insert(0, os.path.dirname(__file__))
import numpy as np
import make_glb as M, textures as T

groups = M.load_cache(sys.argv[1])
frame = M.Frame(groups)
# ORM roughness is multiplied by roughnessFactor: textured materials keep factor 1.0 and carry their roughness here
nP, oP = T.plastic(512, 0.46, 0.07, 1.4); nB, oB = T.brushed(512, 0.42, 0.06, 1.5); nW, oW = T.plastic(256, 0.5, 0.05, 1.0)
J = lambda im: M.img_bytes(im, 'PNG')
nP, oP, nB, oB, nW, oW = map(J, (nP, oP, nB, oB, nW, oW))
mats = {
  'yellow':   {'color': '#f2b705', 'rough': 1.0, 'normal': nP, 'orm': oP, 'normal_scale': 0.18, 'uv': 1, 'clearcoat': (0.15, 0.35)},
  'pom':      {'color': '#ece9df', 'rough': 1.0, 'normal': nW, 'orm': oW, 'normal_scale': 0.15, 'uv': 1},
  'steel':    {'color': '#d9dcdf', 'metal': 1.0, 'rough': 1.0, 'normal': nB, 'orm': oB, 'normal_scale': 0.2, 'uv': 1},
  'endcap':   {'color': '#151516', 'rough': 1.0, 'normal': nW, 'orm': oW, 'normal_scale': 0.15, 'uv': 1},
  'bronze':   {'color': '#b48a55', 'metal': 1.0, 'rough': 0.38},
  'strap':    {'color': '#f1f1ec', 'rough': 0.32, 'clearcoat': (0.3, 0.2)},
  'tin':      {'color': '#d4d2cc', 'metal': 1.0, 'rough': 0.3},
  'solder':   {'color': '#bfc0c2', 'metal': 1.0, 'rough': 0.22},
  'wire_red': {'color': '#b3160e', 'rough': 0.4, 'clearcoat': (0.4, 0.3)},
  'wire_black': {'color': '#161616', 'rough': 0.4, 'clearcoat': (0.4, 0.3)},
  'copper':   {'color': '#c9ccce', 'metal': 1.0, 'rough': 0.35},
}
CLS = {'gear_a': 'yellow', 'gear_b': 'yellow', 'shaft': 'pom', 'can': 'steel', 'endcap': 'endcap', 'bushing': 'bronze',
       'strap': 'strap', 'terminal': 'tin', 'solder': 'solder'}
for g in groups:
    d = np.linalg.norm(g['P'].max(0) - g['P'].min(0))
    g['P'], g['N'], g['F'] = M.cluster(g['P'], g['N'], g['F'], min(max(d / 500, 0.01), 0.04))

def tube(C, r, sides=18):
    T_ = np.gradient(C, axis=0); T_ /= np.linalg.norm(T_, axis=1, keepdims=True)
    ref = np.where(np.abs(T_[:, 2:3]) > 0.9, [[0, 1.0, 0]], [[0, 0, 1.0]])
    side = np.cross(T_, ref); side /= np.linalg.norm(side, axis=1, keepdims=True); up = np.cross(side, T_)
    ang = np.linspace(0, 2 * np.pi, sides, endpoint=False)
    dirs = np.cos(ang)[None, :, None] * side[:, None] + np.sin(ang)[None, :, None] * up[:, None]
    V = (C[:, None] + dirs * r).reshape(-1, 3); Nn = dirs.reshape(-1, 3)
    F = []
    for i in range(len(C) - 1):
        for j in range(sides):
            a, b = i * sides + j, i * sides + (j + 1) % sides
            F += [(a, b, a + sides), (b, b + sides, a + sides)]
    # end caps (flat discs)
    V = np.vstack([V, C[0], C[-1]]); Nn = np.vstack([Nn, -T_[0], T_[-1]])
    c0, c1 = len(V) - 2, len(V) - 1; last = (len(C) - 1) * sides
    for j in range(sides):
        F += [(c0, (j + 1) % sides, j), (c1, last + j, last + (j + 1) % sides)]
    return V, Nn, np.array(F, np.uint32)

def catmull(P, step=0.35):
    P = np.array(P, float); P = np.vstack([P[0] * 2 - P[1], P, P[-1] * 2 - P[-2]]); out = []
    for i in range(1, len(P) - 2):
        p0, p1, p2, p3 = P[i - 1], P[i], P[i + 1], P[i + 2]
        n = max(2, int(np.linalg.norm(p2 - p1) / step))
        for t in np.linspace(0, 1, n, endpoint=False):
            out.append(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t ** 3))
    out.append(P[-2]); return np.array(out)

lj = json.load(open(os.path.splitext(sys.argv[1])[0] + '_lead.json'))
prims = []
for cls, pts in lj['lead'].items():
    C = catmull(pts)
    L_ = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(C, axis=0), axis=1))])
    cut = L_[-1] - lj['strip']
    ins = C[L_ <= cut]; cu = C[L_ >= cut - 0.01]
    V, Nn, F = tube(ins, lj['wd'] / 2); prims.append((cls, V, Nn, F, None))
    V, Nn, F = tube(cu, 0.36, 12); prims.append(('copper', V, Nn, F, None))
for g in groups:
    cls = CLS[g['path'][-1]]
    uv = M.box_uv(g['P'], g['N'], 6.0) if mats[cls].get('uv') else None
    prims.append((cls, g['P'], g['N'], g['F'], uv))
allp = np.concatenate([p[1] for p in prims])
class F2(M.Frame):
    def __init__(s, P):
        gl = M.to_gl(P); lo, hi = gl.min(0), gl.max(0)
        s.off = np.array([-(lo[0] + hi[0]) / 2, -lo[1], -(lo[2] + hi[2]) / 2]); s.size_mm = ((hi - lo) * 1000).round(2).tolist()
frame = F2(allp)
st = M.write_glb(sys.argv[2], prims, mats, frame, 'tt-motor')
st['dims_mm'] = frame.size_mm
SH = 18.3
st['anchors'] = {k: [round(v, 6) for v in frame([p])[0].tolist()] for k, p in
                 (('shaft_l', (0, SH, 0)), ('shaft_r', (0, -SH, 0)), ('mount', (-20.6, 0, 0)))}
print(json.dumps(st))
