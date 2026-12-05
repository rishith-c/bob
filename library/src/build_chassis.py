"""chassis.step cache -> library/parts/chassis-plate.glb. usage: build_chassis.py cache_prefix anchors_mm.json out.glb"""
import sys, os, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np, make_glb as M, textures as T
gs = M.load_cache(sys.argv[1]); frame = M.Frame(gs)
J = lambda im: M.img_bytes(im, 'JPEG', 86)
nP, oP = T.plastic(512, 0.12, 0.03, 0.6)
mats = {'acrylic': {'color': '#0a0a0b', 'rough': 0.14, 'clearcoat': (1.0, 0.04), 'normal': J(nP), 'orm': J(oP), 'normal_scale': 0.05, 'uv': 1},
        'acrylic_edge': {'color': '#1b1b1d', 'rough': 0.42, 'clearcoat': (0.3, 0.3)}}
prims = []
for g in gs:
    P, N, F = M.cluster(g['P'], g['N'], g['F'], 0.07)
    flat = np.abs(N[F].mean(1)[:, 2]) > 0.9
    for cls, sel in (('acrylic', flat), ('acrylic_edge', ~flat)):
        Fs = F[sel]; used = np.unique(Fs); rm = -np.ones(len(P), np.int64); rm[used] = np.arange(len(used))
        Pu, Nu = P[used], N[used].copy()
        if cls == 'acrylic':     # flat faces: exact face normals (clustered vertices near the edge break tilt them)
            Nu[:] = 0; Nu[:, 2] = np.where(Pu[:, 2] > 1.5, 1.0, -1.0)
        prims.append((cls, Pu, Nu, rm[Fs], M.box_uv(Pu, Nu, 40.0) if cls == 'acrylic' else None))
st = M.write_glb(sys.argv[3], prims, mats, frame, 'chassis-plate')
an = json.load(open(sys.argv[2]))
st['dims_mm'] = frame.size_mm
st['anchors'] = {k: [round(v, 6) for v in frame([p])[0].tolist()] for k, p in an.items()}
print(json.dumps(st))
