"""Ray-cast anchors of a library GLB along a per-anchor direction (GLB frame). Each ray starts 1 mm before the anchor;
prints the distance from the anchor to the first surface and its material, plus the free depth behind an entry.
usage: pca9685_check.py part.glb anchors.json dirs.json   (dirs: {prefix_or_name: [dx,dy,dz]}, longest match wins)"""
import sys, json, os
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import glbtool as G
js, b = G.load(sys.argv[1]); T, names = G.triangles(js, b)
an = json.load(open(sys.argv[2])); dirs = json.load(open(sys.argv[3]))
out = {}
for k, p in an.items():
    key = max((d for d in dirs if k.startswith(d)), key=len, default=None)
    if key is None: continue
    d = np.array(dirs[key], float); d /= np.linalg.norm(d)
    o = np.array(p, float) - d * 0.001
    e1 = T[:, 1] - T[:, 0]; e2 = T[:, 2] - T[:, 0]; pv = np.cross(d, e2); det = (e1 * pv).sum(1)
    ok = np.abs(det) > 1e-18; inv = np.where(ok, 1 / np.where(ok, det, 1), 0)
    tv = o - T[:, 0]; u = (tv * pv).sum(1) * inv; qv = np.cross(tv, e1); v = (qv * d).sum(1) * inv; t = (qv * e2).sum(1) * inv
    hit = ok & (u >= 0) & (v >= 0) & (u + v <= 1) & (t > 0)
    if not hit.any(): out[k] = None; continue
    i = np.nonzero(hit)[0]; j = i[np.argmin(t[i])]
    out[k] = [round(float(t[j]) * 1000 - 1.0, 3), str(names[j])]
print(json.dumps(out))
