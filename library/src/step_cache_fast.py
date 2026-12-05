"""Fast STEP -> tessellation cache (same format as step_cache.py): parallel BRepMesh + OCCT RWGltf_CafWriter
(C++), read back with glbtool. Positions stay in STEP mm, Z up. usage: step_cache_fast.py in.step out_prefix lin_mm ang_rad"""
import sys, json, time, os
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import glbtool as G
from OCP.STEPCAFControl import STEPCAFControl_Reader
from OCP.TDocStd import TDocStd_Document
from OCP.TCollection import TCollection_ExtendedString, TCollection_AsciiString
from OCP.XCAFDoc import XCAFDoc_DocumentTool
from OCP.TDF import TDF_LabelSequence
from OCP.BRepMesh import BRepMesh_IncrementalMesh
from OCP.RWGltf import RWGltf_CafWriter, RWGltf_WriterTrsfFormat
from OCP.RWMesh import RWMesh_CoordinateSystem_Zup
from OCP.TColStd import TColStd_IndexedDataMapOfStringString
from OCP.Message import Message_ProgressRange
src, out, LIN, ANG = sys.argv[1], sys.argv[2], float(sys.argv[3]), float(sys.argv[4])
t0 = time.time()
doc = TDocStd_Document(TCollection_ExtendedString('XmlOcaf'))
r = STEPCAFControl_Reader(); r.SetColorMode(True); r.SetNameMode(True)
r.ReadFile(src); r.Transfer(doc)
print('read', round(time.time() - t0, 1), flush=True)
st = XCAFDoc_DocumentTool.ShapeTool_s(doc.Main())
labels = TDF_LabelSequence(); st.GetFreeShapes(labels)
for i in range(1, labels.Length() + 1):
    BRepMesh_IncrementalMesh(st.GetShape_s(labels.Value(i)), LIN, False, ANG, True)
print('mesh', round(time.time() - t0, 1), flush=True)
raw = out + '.raw.glb'
w = RWGltf_CafWriter(TCollection_AsciiString(raw), True)
w.SetTransformationFormat(RWGltf_WriterTrsfFormat.RWGltf_WriterTrsfFormat_Compact)
w.SetMergeFaces(False); w.SetParallel(True)
cs = w.ChangeCoordinateSystemConverter()
cs.SetInputLengthUnit(0.001); cs.SetInputCoordinateSystem(RWMesh_CoordinateSystem_Zup)
cs.SetOutputLengthUnit(0.001); cs.SetOutputCoordinateSystem(RWMesh_CoordinateSystem_Zup)
w.Perform(doc, TColStd_IndexedDataMapOfStringString(), Message_ProgressRange())
print('write', round(time.time() - t0, 1), flush=True)
js, b = G.load(raw)
mats = js.get('materials', [])
arrs, meta = {}, []
groups = {}
for ni, W, nm in G.walk(js):
    n = js['nodes'][ni]
    if 'mesh' not in n: continue
    for pi, p in enumerate(js['meshes'][n['mesh']]['primitives']):
        if p.get('mode', 4) != 4: continue
        P = G.accessor(js, b, p['attributes']['POSITION']).astype(float)
        if len(P) == 0: continue
        Nn = G.accessor(js, b, p['attributes']['NORMAL']).astype(float) if 'NORMAL' in p['attributes'] else np.zeros_like(P)
        F = G.accessor(js, b, p['indices']).reshape(-1, 3).astype(np.uint32) if 'indices' in p else np.arange(len(P), dtype=np.uint32).reshape(-1, 3)
        P = P @ W[:3, :3].T + W[:3, 3]; Nn = Nn @ W[:3, :3].T
        if np.linalg.det(W[:3, :3]) < 0: F = F[:, [0, 2, 1]]
        bc = mats[p['material']].get('pbrMetallicRoughness', {}).get('baseColorFactor', [1, 1, 1, 1]) if 'material' in p else None
        col = '#%02x%02x%02x' % tuple(int(round(255 * (max(x, 0) ** (1 / 2.2)))) for x in bc[:3]) if bc else None
        key = (ni, col)
        g = groups.setdefault(key, [[], [], [], 0, [x for x in nm if x]])
        g[0].append(P); g[1].append(Nn); g[2].append(F + g[3]); g[3] += len(P)
for gi, ((ni, col), (Ps, Ns, Fs, nv, path)) in enumerate(groups.items()):
    P = np.concatenate(Ps).astype(np.float32)
    arrs[f'p{gi}'] = P; arrs[f'n{gi}'] = np.concatenate(Ns).astype(np.float32); arrs[f'f{gi}'] = np.concatenate(Fs).astype(np.uint32)
    meta.append({'g': gi, 'leaf': ni, 'path': path, 'color': col, 'tris': int(len(arrs[f'f{gi}'])),
                 'bbox': [round(float(x), 3) for x in list(P.min(0)) + list(P.max(0))]})
np.savez(out + '.npz', **arrs); json.dump(meta, open(out + '.json', 'w'), indent=0)
print('groups', len(meta), 'tris', sum(m['tris'] for m in meta), 'time', round(time.time() - t0, 1), flush=True)
