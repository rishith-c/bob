"""Tessellation cache (step_cache.py) -> library GLB: PBR materials (glTF 2.0, KHR clearcoat/anisotropy),
merged per material, Y up, metres, origin at the bottom centre. Embedded PNG/JPEG textures.
Used as a module by the per-part build scripts (build_<part>.py)."""
import json, struct, io
import numpy as np

def load_cache(prefix):
    meta = json.load(open(prefix + '.json')); z = np.load(prefix + '.npz')
    for m in meta:
        g = m['g']; m['P'] = z[f'p{g}'].astype(np.float64); m['N'] = z[f'n{g}'].astype(np.float64); m['F'] = z[f'f{g}']
    return meta

def lin(h):
    h = h.lstrip('#'); c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c]

def cluster(P, N, F, cell, nb=3):
    """Vertex-clustering decimation that keeps creases: positions snap to the centroid of a grid cell,
    vertices merge only when their normals fall in the same direction bucket (nb steps per axis)."""
    if len(F) == 0: return P, N, F
    k = np.floor(P / cell).astype(np.int64)
    pk, pinv = np.unique(k, axis=0, return_inverse=True); pinv = pinv.reshape(-1)
    cnt = np.bincount(pinv); cen = np.stack([np.bincount(pinv, P[:, i]) for i in range(3)], 1) / cnt[:, None]
    nq = np.round(N * nb).astype(np.int64)
    key = np.concatenate([pinv[:, None], nq], 1)
    vk, vinv = np.unique(key, axis=0, return_inverse=True); vinv = vinv.reshape(-1)
    nv = len(vk)
    NN = np.stack([np.bincount(vinv, N[:, i], nv) for i in range(3)], 1)
    NN /= np.maximum(np.linalg.norm(NN, axis=1, keepdims=True), 1e-12)
    PP = cen[vk[:, 0]]
    F2 = vinv[F]; Fp = pinv[F]
    ok = (Fp[:, 0] != Fp[:, 1]) & (Fp[:, 1] != Fp[:, 2]) & (Fp[:, 0] != Fp[:, 2])
    F2 = F2[ok]
    F2 = np.unique(np.sort(F2, 1), axis=0, return_index=True)[1]
    F2 = vinv[F][ok][np.sort(F2)]
    return PP, NN, F2.astype(np.uint32)

def to_gl(P):   # STEP mm, Z up -> glTF m, Y up
    return np.stack([P[:, 0], P[:, 2], -P[:, 1]], 1) / 1000.0

class Frame:
    """STEP mm (Z up) -> GLB metres (Y up), bottom-centred."""
    def __init__(self, groups):
        allp = np.concatenate([to_gl(g['P']) for g in groups])
        lo, hi = allp.min(0), allp.max(0)
        self.off = np.array([-(lo[0] + hi[0]) / 2, -lo[1], -(lo[2] + hi[2]) / 2])
        self.size_mm = ((hi - lo) * 1000).round(2).tolist()
    def __call__(self, P):
        return to_gl(np.atleast_2d(np.asarray(P, float))) + self.off

def box_uv(P, N, tile_mm):
    """Per-vertex planar UV by the dominant normal axis (STEP mm coords)."""
    a = np.abs(N).argmax(1)
    u = np.where(a == 0, P[:, 1], P[:, 0]); v = np.where(a == 2, P[:, 1], P[:, 2])
    return np.stack([u, v], 1) / tile_mm

def rect_uv(P, rect, flip_v=True):
    x0, y0, x1, y1 = rect[:4]
    u0, v0, u1, v1 = rect[4] if len(rect) > 4 else (0, 0, 1, 1)
    s = (P[:, 0] - x0) / (x1 - x0); t = (P[:, 1] - y0) / (y1 - y0)
    uv = np.stack([u0 + s * (u1 - u0), v0 + t * (v1 - v0)], 1)
    if flip_v: uv[:, 1] = 1 - uv[:, 1]
    return uv

def img_bytes(im, fmt='PNG', q=90):
    b = io.BytesIO()
    if fmt == 'JPEG': im.convert('RGB').save(b, 'JPEG', quality=q, optimize=True)
    else: im.save(b, 'PNG', optimize=True)
    return b.getvalue(), 'image/jpeg' if fmt == 'JPEG' else 'image/png'

def write_glb(path, prims, mats, frame, name='part', extras=None):
    """prims: list of (mat_name, P mm, N, F, UV or None). mats: name -> spec dict:
    color '#hex', metal, rough, clearcoat (f, r), aniso (strength, rot), normal_scale,
    base / orm / normal: (bytes, mime) textures, double."""
    bins = []; off = [0]
    js = {'asset': {'version': '2.0', 'generator': 'bob library make_glb.py'}, 'scene': 0, 'scenes': [{'nodes': [0]}],
          'nodes': [{'name': name, 'children': []}], 'meshes': [], 'materials': [], 'accessors': [], 'bufferViews': [],
          'buffers': [{}], 'images': [], 'textures': [], 'samplers': [{'magFilter': 9729, 'minFilter': 9987, 'wrapS': 10497, 'wrapT': 10497}]}
    ext = set()
    def view(data, target=None):
        data = bytes(data); pad = (-len(data)) % 4
        bv = {'buffer': 0, 'byteOffset': off[0], 'byteLength': len(data)}
        if target: bv['target'] = target
        bins.append(data + b'\0' * pad); off[0] += len(data) + pad
        js['bufferViews'].append(bv); return len(js['bufferViews']) - 1
    def acc(arr, ctype, typ, target, minmax=False):
        a = {'bufferView': view(arr.tobytes(), target), 'componentType': ctype, 'count': len(arr), 'type': typ}
        if minmax: a['min'] = arr.min(0).tolist(); a['max'] = arr.max(0).tolist()
        js['accessors'].append(a); return len(js['accessors']) - 1
    texcache = {}
    def tex(t):
        key = id(t[0])
        if key not in texcache:
            js['images'].append({'bufferView': view(t[0]), 'mimeType': t[1]})
            js['textures'].append({'sampler': 0, 'source': len(js['images']) - 1})
            texcache[key] = len(js['textures']) - 1
        return {'index': texcache[key]}
    matidx = {}
    by = {}
    for mname, P, N, F, UV in prims:
        by.setdefault(mname, []).append((P, N, F, UV))
    for mname, lst in by.items():
        spec = mats[mname]
        Ps, Ns, Fs, UVs, n = [], [], [], [], 0
        for P, N, F, UV in lst:
            Ps.append(frame(P)); Nn = to_gl(N) * 1000; Nn /= np.maximum(np.linalg.norm(Nn, axis=1, keepdims=True), 1e-12); Ns.append(Nn)
            Fs.append(F.astype(np.uint32) + n); n += len(P)
            UVs.append(UV if UV is not None else np.zeros((len(P), 2)))
        P = np.concatenate(Ps).astype(np.float32); N = np.concatenate(Ns).astype(np.float32); F = np.concatenate(Fs).astype(np.uint32)
        UV = np.concatenate(UVs).astype(np.float32)
        # KHR_mesh_quantization: int16 positions (uniform scale, so normals need no correction), int8 normals,
        # uint16 indices per chunk of < 65536 vertices
        lo_, hi_ = P.min(0), P.max(0); cen = (lo_ + hi_) / 2; s = float(max((hi_ - lo_).max() / 2, 1e-9))
        textured = any(k in spec for k in ('base', 'orm', 'normal')) or spec.get('uv')
        prs = []
        step = max(1, int(len(F) * 60000 / max(len(P), 1) * 0.9)) if len(P) > 65535 else len(F)
        chunks, c0 = [], 0
        while c0 < len(F):   # shrink the chunk until it references < 65536 vertices (index order can be scattered)
            st_ = step
            while True:
                Fc = F[c0:c0 + st_]
                used, inv = np.unique(Fc.reshape(-1), return_inverse=True)
                if len(used) <= 65535: break
                st_ = max(1, st_ // 2)
            chunks.append((Fc, used, inv)); c0 += st_
        for Fc, used, inv in chunks:
            Pq = np.zeros((len(used), 4), np.int16); Pq[:, :3] = np.round((P[used] - cen) / s * 32767)
            Nq = np.zeros((len(used), 4), np.int8); Nq[:, :3] = np.round(N[used] * 127)
            a_p = {'bufferView': view(Pq.tobytes(), 34962), 'componentType': 5122, 'normalized': True, 'count': len(used), 'type': 'VEC3',
                   'min': Pq[:, :3].min(0).tolist(), 'max': Pq[:, :3].max(0).tolist()}
            js['bufferViews'][-1]['byteStride'] = 8; js['accessors'].append(a_p); ip = len(js['accessors']) - 1
            a_n = {'bufferView': view(Nq.tobytes(), 34962), 'componentType': 5120, 'normalized': True, 'count': len(used), 'type': 'VEC3'}
            js['bufferViews'][-1]['byteStride'] = 4; js['accessors'].append(a_n); inn = len(js['accessors']) - 1
            attrs = {'POSITION': ip, 'NORMAL': inn}
            if textured: attrs['TEXCOORD_0'] = acc(UV[used].astype(np.float32), 5126, 'VEC2', 34962)
            prs.append({'attributes': attrs, 'indices': acc(inv.astype(np.uint16), 5123, 'SCALAR', 34963)})
        ext.add('KHR_mesh_quantization')
        m = {'name': mname, 'pbrMetallicRoughness': {'baseColorFactor': lin(spec.get('color', '#ffffff')) + [1.0],
             'metallicFactor': spec.get('metal', 0.0), 'roughnessFactor': spec.get('rough', 0.5)}}
        if 'base' in spec: m['pbrMetallicRoughness']['baseColorTexture'] = tex(spec['base'])
        if 'orm' in spec:
            m['pbrMetallicRoughness']['metallicRoughnessTexture'] = tex(spec['orm'])
            if spec.get('ao'): m['occlusionTexture'] = tex(spec['orm'])
        if 'normal' in spec: m['normalTexture'] = dict(tex(spec['normal']), scale=spec.get('normal_scale', 1.0))
        if spec.get('double'): m['doubleSided'] = True
        if 'clearcoat' in spec:
            m.setdefault('extensions', {})['KHR_materials_clearcoat'] = {'clearcoatFactor': spec['clearcoat'][0], 'clearcoatRoughnessFactor': spec['clearcoat'][1]}
            ext.add('KHR_materials_clearcoat')
        if 'aniso' in spec:
            m.setdefault('extensions', {})['KHR_materials_anisotropy'] = {'anisotropyStrength': spec['aniso'][0], 'anisotropyRotation': spec['aniso'][1]}
            ext.add('KHR_materials_anisotropy')
        js['materials'].append(m)
        for pr in prs: pr['material'] = len(js['materials']) - 1
        js['meshes'].append({'name': mname, 'primitives': prs})
        js['nodes'].append({'name': mname, 'mesh': len(js['meshes']) - 1, 'translation': cen.tolist(), 'scale': [s / 32767 * 32767, s, s]})
        js['nodes'][-1]['scale'] = [s, s, s]
        js['nodes'][0]['children'].append(len(js['nodes']) - 1)
    if ext: js['extensionsUsed'] = sorted(ext)
    if 'KHR_mesh_quantization' in ext: js['extensionsRequired'] = ['KHR_mesh_quantization']
    if not js['images']: del js['images'], js['textures'], js['samplers']
    if extras: js['nodes'][0]['extras'] = extras
    binb = b''.join(bins); js['buffers'][0]['byteLength'] = len(binb)
    jb = json.dumps(js, separators=(',', ':')).encode(); jb += b' ' * ((-len(jb)) % 4)
    with open(path, 'wb') as f:
        f.write(struct.pack('<III', 0x46546C67, 2, 12 + 8 + len(jb) + 8 + len(binb)))
        f.write(struct.pack('<II', len(jb), 0x4E4F534A)); f.write(jb)
        f.write(struct.pack('<II', len(binb), 0x004E4942)); f.write(binb)
    tris = sum(len(x[3]) for x in prims)
    return {'bytes': 12 + 16 + len(jb) + len(binb), 'tris': int(tris), 'materials': list(by)}
