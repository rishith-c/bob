"""Shared helpers for the small hand-put-down parts (led-5mm, resistor, tactile-button, potentiometer, buzzer,
battery-9v, battery-holder-4aa): build123d/OCC tessellation with normals, numpy lathe and tube meshes, rigid pose,
GLB write (make_glb) + KHR_materials_transmission/volume/ior patch, manifest entry file, anchor ray-cast, thumb."""
import sys, os, json, math, subprocess
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import make_glb as M, glbtool as G
LIB = os.path.dirname(HERE)

def tess(shape, lin=0.006, ang=0.07):
    """build123d shape -> (P mm, N, F) with per-face smooth normals."""
    from OCP.BRepMesh import BRepMesh_IncrementalMesh
    from OCP.TopExp import TopExp_Explorer
    from OCP.TopAbs import TopAbs_FACE, TopAbs_REVERSED
    from OCP.TopoDS import TopoDS
    from OCP.BRep import BRep_Tool
    from OCP.BRepLib import BRepLib_ToolTriangulatedShape
    from OCP.TopLoc import TopLoc_Location
    s = shape.wrapped
    BRepMesh_IncrementalMesh(s, lin, False, ang, True)
    Ps, Ns, Fs, n = [], [], [], 0
    ex = TopExp_Explorer(s, TopAbs_FACE)
    while ex.More():
        f = TopoDS.Face_s(ex.Current()); ex.Next()
        loc = TopLoc_Location(); tri = BRep_Tool.Triangulation_s(f, loc)
        if tri is None: continue
        if not tri.HasNormals(): BRepLib_ToolTriangulatedShape.ComputeNormals_s(f, tri)
        T = loc.Transformation(); nn, nt = tri.NbNodes(), tri.NbTriangles()
        P = np.empty((nn, 3)); N = np.empty((nn, 3))
        for i in range(1, nn + 1):
            p = tri.Node(i).Transformed(T); P[i - 1] = (p.X(), p.Y(), p.Z())
            d = tri.Normal(i).Transformed(T); N[i - 1] = (d.X(), d.Y(), d.Z())
        F = np.empty((nt, 3), np.int64)
        for i in range(1, nt + 1):
            a, b, c = tri.Triangle(i).Get(); F[i - 1] = (a - 1, b - 1, c - 1)
        if f.Orientation() == TopAbs_REVERSED: F = F[:, [0, 2, 1]]; N = -N
        Ps.append(P); Ns.append(N); Fs.append(F + n); n += nn
    return np.concatenate(Ps), np.concatenate(Ns), np.concatenate(Fs).astype(np.uint32)

def lathe(prof, n=96, crease=35.0):
    """Revolve a profile [(r, z), ...] (ordered so the outside is on the right when walking it: bottom -> top for
    an outer wall) about Z. Normals are averaged across a profile vertex unless the turn exceeds `crease` degrees."""
    prof = np.asarray(prof, float); m = len(prof)
    d = np.diff(prof, axis=0); L = np.maximum(np.linalg.norm(d, axis=1), 1e-12)
    sn = np.stack([d[:, 1] / L, -d[:, 0] / L], 1)      # (nr, nz) outward for a wall walked upward
    cc = math.cos(math.radians(crease))
    ns = sn.copy(); ne = sn.copy()
    for i in range(1, m - 1):
        if (sn[i - 1] * sn[i]).sum() > cc:
            a = sn[i - 1] + sn[i]; a /= np.linalg.norm(a); ne[i - 1] = a; ns[i] = a
    th = np.linspace(0, 2 * math.pi, n + 1); c, s = np.cos(th), np.sin(th)
    Ps, Ns, Fs, k = [], [], [], 0
    for i in range(m - 1):
        if L[i] < 1e-9: continue
        for (r, z), (nr, nz) in ((prof[i], ns[i]), (prof[i + 1], ne[i])):
            Ps.append(np.stack([r * c, r * s, np.full(n + 1, z)], 1)); Ns.append(np.stack([nr * c, nr * s, np.full(n + 1, nz)], 1))
        a = k + np.arange(n); b = a + n + 1
        Fs.append(np.concatenate([np.stack([a, a + 1, b + 1], 1), np.stack([a, b + 1, b], 1)])); k += 2 * (n + 1)
    return np.concatenate(Ps), np.concatenate(Ns), np.concatenate(Fs).astype(np.uint32)

def tube(path, r, n=16, caps=True):
    """Round wire along a polyline (K,3) with parallel-transported frames and flat end caps."""
    path = np.asarray(path, float); K = len(path)
    t = np.gradient(path, axis=0); t /= np.linalg.norm(t, axis=1, keepdims=True)
    u = np.cross(t[0], [0, 0, 1.0]); u = np.cross(t[0], [0, 1.0, 0]) if np.linalg.norm(u) < 1e-6 else u; u /= np.linalg.norm(u)
    th = np.linspace(0, 2 * math.pi, n + 1); Ps, Ns = [], []
    for i in range(K):
        if i: u = u - t[i] * (u @ t[i]); u /= np.linalg.norm(u)
        v = np.cross(t[i], u)
        ring = np.outer(np.cos(th), u) + np.outer(np.sin(th), v)
        Ps.append(path[i] + r * ring); Ns.append(ring)
    P = np.concatenate(Ps); N = np.concatenate(Ns); Fs = []
    for i in range(K - 1):
        a = i * (n + 1) + np.arange(n); b = a + n + 1
        Fs.append(np.concatenate([np.stack([a, b, b + 1], 1), np.stack([a, b + 1, a + 1], 1)]))
    F = np.concatenate(Fs)
    if caps:
        for i, sgn in ((0, -1.0), (K - 1, 1.0)):
            k = len(P); ring = Ps[i]; P = np.concatenate([P, path[i][None], ring]); N = np.concatenate([N, np.tile(sgn * t[i], (n + 2, 1))])
            a = k + 1 + np.arange(n); f = np.stack([np.full(n, k), a + 1, a], 1) if sgn < 0 else np.stack([np.full(n, k), a, a + 1], 1)
            F = np.concatenate([F, f])
    return P, N, F.astype(np.uint32)

def xf(R, t=(0, 0, 0)):
    R = np.asarray(R, float); t = np.asarray(t, float)
    return lambda P, N=None: (np.asarray(P, float) @ R.T + t) if N is None else (np.asarray(P, float) @ R.T + t, np.asarray(N, float) @ R.T)
def rot(axis, deg):
    a = math.radians(deg); c, s = math.cos(a), math.sin(a)
    return {'x': np.array([[1, 0, 0], [0, c, -s], [0, s, c]]), 'y': np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]]), 'z': np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]])}[axis]

def finish(pid, prims, mats, anchors_mm, entry, pose=None, glass=None, shots=()):
    """prims [(mat, P, N, F, UV|None)] in mm Z-up (pose: 3x3 rotation applied to everything, anchors included).
    glass: {mat_name: {'transmission', 'ior', 'thickness_m', 'att_color', 'att_dist_m'}}. Writes GLB, the manifest
    entry file src/<id>.manifest.json, ray-casts the anchors and renders the thumb + extra shots [(name, query)]."""
    if pose is not None:
        prims = [(m, P @ pose.T, N @ pose.T, F, UV) for m, P, N, F, UV in prims]
        anchors_mm = {k: (np.asarray(v, float) @ pose.T).tolist() for k, v in anchors_mm.items()}
    frame = M.Frame([{'P': p[1]} for p in prims])
    out = os.path.join(LIB, 'parts', pid + '.glb')
    st = M.write_glb(out, prims, mats, frame, pid)
    if glass:
        js, b = G.load(out); used = set(js.get('extensionsUsed', []))
        for node in js['nodes']:
            if 'mesh' not in node: continue
            m = js['materials'][js['meshes'][node['mesh']]['primitives'][0]['material']]; g = glass.get(m['name'])
            if not g: continue
            e = m.setdefault('extensions', {})
            e['KHR_materials_transmission'] = {'transmissionFactor': g.get('transmission', 1.0)}
            e['KHR_materials_ior'] = {'ior': g.get('ior', 1.5)}
            e['KHR_materials_volume'] = {'thicknessFactor': g['thickness_m'] / node['scale'][0], 'attenuationColor': M.lin(g['att_color']), 'attenuationDistance': g['att_dist_m']}
            used |= {'KHR_materials_transmission', 'KHR_materials_ior', 'KHR_materials_volume'}
        js['extensionsUsed'] = sorted(used); G.save(out, js, b); st['bytes'] = os.path.getsize(out)
    anchors = {k: [round(float(x), 6) for x in frame([v])[0]] for k, v in anchors_mm.items()}
    tmp = os.path.join('/private/tmp/claude-501/s/988514594307/scratchpad/small', pid + '.anchors.json'); json.dump(anchors, open(tmp, 'w'))
    chk = subprocess.run([sys.executable, os.path.join(HERE, 'check_anchors.py'), out, tmp], capture_output=True, text=True).stdout.strip()
    e = {'id': pid, 'units': 'm', 'frame': 'bob', 'version': 1, 'dims_mm': frame.size_mm, 'file': f'parts/{pid}.glb', 'bytes': st['bytes'], 'tris': st['tris']}
    e.update(entry); e['anchors'] = anchors; e['thumb'] = f'thumbs/{pid}.png'
    order = ['id', 'name', 'aliases', 'category', 'units', 'frame', 'version', 'dims_mm', 'file', 'bytes', 'tris', 'source_url', 'license', 'frame_note', 'approx_note', 'anchors_note', 'anchors', 'thumb']
    e = {k: e[k] for k in order if k in e} | {k: v for k, v in e.items() if k not in order}
    json.dump(e, open(os.path.join(HERE, pid + '.manifest.json'), 'w'), indent=1)
    print(pid, 'bytes', st['bytes'], 'tris', st['tris'], 'dims', frame.size_mm); print('anchors', anchors); print('raycast', chk)
    for name, q in (('thumb', shots[0][1] if shots else ''),) + tuple(shots[1:]):
        dst = os.path.join(LIB, 'thumbs', pid + '.png') if name == 'thumb' else f'/private/tmp/claude-501/s/988514594307/scratchpad/small/shots/{pid}_{name}.png'
        r = subprocess.run([sys.executable, os.path.join(HERE, 'shot.py'), dst, f'preview.html?glb=parts/{pid}.glb&v={st["bytes"]}' + q, '60'], capture_output=True, text=True)
        print(name, r.stdout.strip()[-300:], r.stderr.strip()[-300:])
    return e
