"""standoff.step cache -> library/parts/m2.5-standoff.glb. usage: build_standoff.py cache_prefix out.glb"""
import sys, os, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np, make_glb as M, textures as T
gs = M.load_cache(sys.argv[1]); frame = M.Frame(gs)
J = lambda im: M.img_bytes(im, 'JPEG', 88)
nB, oB = T.brushed(512, 0.3, 0.06, 1.2)
mats = {'brass': {'color': '#e6c47a', 'metal': 1.0, 'rough': 0.26, 'normal': J(nB), 'orm': J(oB), 'normal_scale': 0.25, 'uv': 1, 'aniso': (0.3, 1.5708)}}
prims = [('brass', g['P'], g['N'], g['F'], M.box_uv(g['P'], g['N'], 1.5)) for g in gs]
st = M.write_glb(sys.argv[2], prims, mats, frame, 'm2.5-standoff')
st['dims_mm'] = frame.size_mm
st['anchors'] = {k: [round(v, 6) for v in frame([p])[0].tolist()] for k, p in
                 {'top': [0, 0, 11.0], 'shoulder': [0, 0, 0.0], 'tip': [0, 0, -6.0]}.items()}
print(json.dumps(st))
