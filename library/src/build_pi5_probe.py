import sys, os, json
sys.path.insert(0, os.path.dirname(__file__))
import numpy as np, make_glb as M
gs = M.load_cache(sys.argv[1])
gs = [g for g in gs if g['color'] != '#6b7682']          # BGA balls under the SoC/RAM: never visible
tot = 0; prims = []; mats = {}
for g in gs:
    d = np.linalg.norm(g['P'].max(0) - g['P'].min(0))
    if len(g['F']) > 200:
        g['P'], g['N'], g['F'] = M.cluster(g['P'], g['N'], g['F'], min(max(d / 60, 0.02), 0.08))
    c = g['color'] or '#888888'; mats[c] = {'color': c, 'rough': 0.4, 'metal': 0.0}
    prims.append((c, g['P'], g['N'], g['F'], None)); tot += len(g['F'])
print(json.dumps(M.write_glb(sys.argv[2], prims, mats, M.Frame(gs), 'p')))
