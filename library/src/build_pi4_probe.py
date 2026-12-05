import sys, os, json
sys.path.insert(0, os.path.dirname(__file__))
import numpy as np, make_glb as M
gs = M.load_cache(sys.argv[1])
# this STEP is Y-up: rotate to Z-up board frame (bx = x, by = -z, bz = y)
for g in gs:
    P = g['P']; N = g['N']
    g['P'] = np.stack([P[:, 0], -P[:, 2], P[:, 1]], 1); g['N'] = np.stack([N[:, 0], -N[:, 2], N[:, 1]], 1)
fr = M.Frame(gs)
pal = ['#c0392b','#2980b9','#27ae60','#8e44ad','#f39c12','#16a085','#d35400','#2c3e50','#7f8c8d','#e84393']
mats = {}; prims = []
for g in gs:
    k = 'pcb' if g['g'] == 0 else f"s{g['g']}"
    mats[k] = {'color': '#1f7a3a' if k == 'pcb' else pal[g['g'] % len(pal)], 'rough': 0.5}
    prims.append((k, g['P'], g['N'], g['F'], None))
print(json.dumps(M.write_glb(sys.argv[2], prims, mats, fr, 'probe')))
