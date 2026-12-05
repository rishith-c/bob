"""STEP (XCAF assembly) -> tessellated cache: one npz with per-group triangles (world mm, Z up as in STEP)
and a json listing each group (leaf name, parent names, colour, bbox, triangle count).
Group = one leaf solid x one face colour. Usage: step_cache.py in.step out_prefix [lin_mm] [ang_rad]"""
import sys, json, time
import numpy as np
from OCP.STEPCAFControl import STEPCAFControl_Reader
from OCP.TDocStd import TDocStd_Document
from OCP.TCollection import TCollection_ExtendedString
from OCP.XCAFDoc import XCAFDoc_DocumentTool, XCAFDoc_ColorType
from OCP.TDF import TDF_LabelSequence, TDF_Label
from OCP.TDataStd import TDataStd_Name
from OCP.Quantity import Quantity_Color
from OCP.TopLoc import TopLoc_Location
from OCP.BRepMesh import BRepMesh_IncrementalMesh
from OCP.TopExp import TopExp_Explorer
from OCP.TopAbs import TopAbs_FACE, TopAbs_REVERSED, TopAbs_SOLID
from OCP.TopoDS import TopoDS
from OCP.BRep import BRep_Tool
from OCP.BRepLib import BRepLib_ToolTriangulatedShape
from OCP.TopTools import TopTools_IndexedMapOfShape

src, out = sys.argv[1], sys.argv[2]
LIN = float(sys.argv[3]) if len(sys.argv) > 3 else 0.03
ANG = float(sys.argv[4]) if len(sys.argv) > 4 else 0.12
t0 = time.time()
doc = TDocStd_Document(TCollection_ExtendedString('d'))
r = STEPCAFControl_Reader(); r.SetColorMode(True); r.SetNameMode(True)
r.ReadFile(src); r.Transfer(doc)
print('read', round(time.time() - t0, 1), 's', flush=True)
st = XCAFDoc_DocumentTool.ShapeTool_s(doc.Main()); ct = XCAFDoc_DocumentTool.ColorTool_s(doc.Main())

def name(l):
    n = TDataStd_Name()
    return n.Get().ToExtString() if l.FindAttribute(TDataStd_Name.GetID_s(), n) else ''

def col_label(l):
    c = Quantity_Color()
    for t in (XCAFDoc_ColorType.XCAFDoc_ColorSurf, XCAFDoc_ColorType.XCAFDoc_ColorGen):
        if XCAFDoc_DocumentTool.ColorTool_s(doc.Main()).GetColor_s(l, t, c) if hasattr(ct, 'GetColor_s') else False:
            return (c.Red(), c.Green(), c.Blue())
    return None

def col_shape(s):
    c = Quantity_Color()
    for t in (XCAFDoc_ColorType.XCAFDoc_ColorSurf, XCAFDoc_ColorType.XCAFDoc_ColorGen):
        if ct.GetColor(s, t, c): return (c.Red(), c.Green(), c.Blue())
    return None

def col(l):
    c = Quantity_Color()
    for t in (XCAFDoc_ColorType.XCAFDoc_ColorSurf, XCAFDoc_ColorType.XCAFDoc_ColorGen):
        try:
            if ct.GetColor(l, t, c): return (c.Red(), c.Green(), c.Blue())
        except TypeError:
            return col_shape(st.GetShape_s(l))
    return None

leaves = []
def walk(l, loc, inh, path):
    if st.IsReference_s(l):
        ref = TDF_Label(); st.GetReferredShape_s(l, ref)
        loc = loc * st.GetLocation_s(l); inh = col(l) or inh; path = path + [name(l)]; l = ref
    inh = col(l) or inh
    if st.IsAssembly_s(l):
        seq = TDF_LabelSequence(); st.GetComponents_s(l, seq)
        for i in range(1, seq.Length() + 1): walk(seq.Value(i), loc, inh, path + [name(l)])
    else:
        sub = TDF_LabelSequence(); st.GetSubShapes_s(l, sub)
        subs = [(st.GetShape_s(sub.Value(i)), col(sub.Value(i))) for i in range(1, sub.Length() + 1)]
        leaves.append((l, loc, inh, path + [name(l)], [x for x in subs if x[1]]))

roots = TDF_LabelSequence(); st.GetFreeShapes(roots)
for i in range(1, roots.Length() + 1): walk(roots.Value(i), TopLoc_Location(), None, [])
print('leaves', len(leaves), flush=True)

groups = {}   # (leaf idx, colour) -> lists
meta = []
meshed = set()
for li, (l, loc, inh, path, subs) in enumerate(leaves):
    base = st.GetShape_s(l)
    key = id(base.TShape()) if hasattr(base, 'TShape') else li
    BRepMesh_IncrementalMesh(base, LIN, False, ANG, True)
    trsf = loc.Transformation()
    # face -> colour map from sub-shape labels (faces, or shells/solids containing faces)
    fcol = {}
    for s_, c_ in subs:
        m = TopTools_IndexedMapOfShape()
        ex = TopExp_Explorer(s_, TopAbs_FACE)
        while ex.More(): m.Add(ex.Current()); ex.Next()
        fcol[len(fcol)] = (m, c_)
    solids = []
    exs = TopExp_Explorer(base, TopAbs_SOLID)
    while exs.More(): solids.append(exs.Current()); exs.Next()
    if len(solids) < 2: solids = [base]
    faces = []
    for si, sol in enumerate(solids):
        ex = TopExp_Explorer(sol, TopAbs_FACE)
        while ex.More(): faces.append((si, ex.Current())); ex.Next()
    for si, fsh in faces:
        f = TopoDS.Face_s(fsh)
        floc = TopLoc_Location()
        tri = BRep_Tool.Triangulation_s(f, floc)
        if tri is None: continue
        c = inh
        for m, c_ in fcol.values():
            if m.Contains(f): c = c_; break
        if not tri.HasNormals(): BRepLib_ToolTriangulatedShape.ComputeNormals_s(f, tri)
        T = (loc * floc).Transformation() if not floc.IsIdentity() else trsf
        nn = tri.NbNodes(); nt = tri.NbTriangles()
        P = np.empty((nn, 3)); N = np.empty((nn, 3))
        for i in range(1, nn + 1):
            p = tri.Node(i).Transformed(T); P[i - 1] = (p.X(), p.Y(), p.Z())
            d = tri.Normal(i).Transformed(T); N[i - 1] = (d.X(), d.Y(), d.Z())
        F = np.empty((nt, 3), np.int64)
        for i in range(1, nt + 1):
            a, b, cc = tri.Triangle(i).Get(); F[i - 1] = (a - 1, b - 1, cc - 1)
        if f.Orientation() == TopAbs_REVERSED:
            F = F[:, [0, 2, 1]]; N = -N
        g = groups.setdefault((li, si, c), [[], [], [], 0])
        g[0].append(P); g[1].append(N); g[2].append(F + g[3]); g[3] += nn
    if li % 200 == 0: print('leaf', li, round(time.time() - t0, 1), flush=True)

arrs = {}
for gi, ((li, si, c), (Ps, Ns, Fs, n)) in enumerate(groups.items()):
    P = np.concatenate(Ps).astype(np.float32); N = np.concatenate(Ns).astype(np.float32); F = np.concatenate(Fs).astype(np.uint32)
    arrs[f'p{gi}'] = P; arrs[f'n{gi}'] = N; arrs[f'f{gi}'] = F
    meta.append({'g': gi, 'leaf': li, 'solid': si, 'path': leaves[li][3], 'color': '#%02x%02x%02x' % tuple(int(round(x * 255)) for x in c) if c else None,
                 'tris': int(len(F)), 'bbox': [round(float(x), 3) for x in list(P.min(0)) + list(P.max(0))]})
np.savez(out + '.npz', **arrs)
json.dump(meta, open(out + '.json', 'w'), indent=0)
tot = sum(m['tris'] for m in meta)
print('groups', len(meta), 'tris', tot, 'time', round(time.time() - t0, 1), flush=True)
