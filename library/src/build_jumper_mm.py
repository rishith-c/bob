"""jumper_mm.step (jumper_mm.py) -> library/parts/jumper-mm.glb. usage: build_jumper_mm.py cache_prefix out.glb"""
import sys, os, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
import make_glb as M, textures as T

gs = M.load_cache(sys.argv[1])
nP, oP = T.plastic(512, 0.42, 0.06, 1.0); nB, oB = T.brushed(256, 0.2, 0.04, 0.8)
nW, oW = T.plastic(256, 0.4, 0.05, 0.6)
nP, oP, nB, oB, nW, oW = (M.img_bytes(i, 'PNG') for i in (nP, oP, nB, oB, nW, oW))
mats = {
    'housing': {'color': '#101011', 'rough': 0.42, 'normal': nP, 'orm': oP, 'normal_scale': 0.25, 'uv': 1},
    'pin':     {'color': '#e2b866', 'metal': 1.0, 'rough': 0.3, 'normal': nB, 'normal_scale': 0.15, 'uv': 1},
    'wire':    {'color': '#b0140d', 'rough': 0.42, 'normal': nW, 'orm': oW, 'normal_scale': 0.15, 'uv': 1, 'clearcoat': (0.35, 0.25)},
    'copper':  {'color': '#c87444', 'metal': 1.0, 'rough': 0.35},
}
prims = []
for g in gs:
    lab = g['path'][-1]
    d = np.linalg.norm(g['P'].max(0) - g['P'].min(0))
    g['P'], g['N'], g['F'] = M.cluster(g['P'], g['N'], g['F'], 0.03 if lab == 'wire' else 0.006, 4)
    prims.append((lab, g['P'], g['N'], g['F'], M.box_uv(g['P'], g['N'], 1.5) if mats[lab].get('uv') else None))
frame = M.Frame(gs)
st = M.write_glb(sys.argv[2], prims, mats, frame, 'jumper-mm')
st['dims_mm'] = frame.size_mm
tip = frame([[0, 0, 0]])[0]; back = frame([[0, 0, 1]])[0]
ax = (back - tip) / np.linalg.norm(back - tip)
cu = [g for g in gs if g['path'][-1] == 'copper'][0]['P']      # cut wire end = centre of the exposed copper core face
wend = frame([cu.mean(0)])[0]
st['anchors'] = {'tip': [round(v, 6) for v in tip.tolist()], 'wire': [round(v, 6) for v in wend.tolist()], 'axis': [round(v, 6) for v in ax.tolist()]}
print(json.dumps(st))
