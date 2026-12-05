"""Minimal GLB reader/writer + scene helpers (pure python + numpy)."""
import json, struct
import numpy as np

CT = {5126: np.float32, 5125: np.uint32, 5123: np.uint16, 5121: np.uint8, 5122: np.int16, 5120: np.int8}
NC = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}


def load(path):
    b = open(path, 'rb').read()
    magic, ver, length = struct.unpack_from('<III', b, 0)
    assert magic == 0x46546C67
    off = 12; js = None; binb = b''
    while off < length:
        clen, ctype = struct.unpack_from('<II', b, off); off += 8
        chunk = b[off:off + clen]; off += clen
        if ctype == 0x4E4F534A: js = json.loads(chunk)
        elif ctype == 0x004E4942: binb = chunk
    return js, binb


def save(path, js, binb):
    jb = json.dumps(js, separators=(',', ':')).encode()
    jb += b' ' * ((4 - len(jb) % 4) % 4)
    binb = bytes(binb) + b'\0' * ((4 - len(binb) % 4) % 4)
    total = 12 + 8 + len(jb) + 8 + len(binb)
    with open(path, 'wb') as f:
        f.write(struct.pack('<III', 0x46546C67, 2, total))
        f.write(struct.pack('<II', len(jb), 0x4E4F534A)); f.write(jb)
        f.write(struct.pack('<II', len(binb), 0x004E4942)); f.write(binb)


def accessor(js, binb, i):
    a = js['accessors'][i]; bv = js['bufferViews'][a['bufferView']]
    n = NC[a['type']]; dt = CT[a['componentType']]
    off = bv.get('byteOffset', 0) + a.get('byteOffset', 0)
    stride = bv.get('byteStride', 0)
    isz = np.dtype(dt).itemsize * n
    if stride and stride != isz:
        raw = np.frombuffer(binb, np.uint8, count=stride * (a['count'] - 1) + isz, offset=off)
        raw = np.lib.stride_tricks.as_strided(raw, (a['count'], isz), (stride, 1))
        v = np.ascontiguousarray(raw).view(dt).reshape(a['count'], n)
    else:
        v = np.frombuffer(binb, dt, count=a['count'] * n, offset=off).reshape(a['count'], n)
    if a.get('normalized'):
        v = v.astype(float) / float(np.iinfo(dt).max)
    return v


def q2m(q):
    x, y, z, w = q
    return np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
                     [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
                     [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])


def local(n):
    if 'matrix' in n: return np.array(n['matrix'], float).reshape(4, 4).T
    M = np.eye(4)
    S = np.diag(n.get('scale', [1, 1, 1]))
    R = q2m(n.get('rotation', [0, 0, 0, 1]))
    M[:3, :3] = R @ S
    M[:3, 3] = n.get('translation', [0, 0, 0])
    return M


def walk(js):
    """yield (node_index, world_matrix, path_names) for every node reachable from the scene."""
    sc = js['scenes'][js.get('scene', 0)]
    stack = [(i, np.eye(4), []) for i in sc['nodes']]
    while stack:
        i, P, names = stack.pop()
        n = js['nodes'][i]; W = P @ local(n); nm = names + [n.get('name', '')]
        yield i, W, nm
        for c in n.get('children', []): stack.append((c, W, nm))


def triangles(js, binb):
    """all world-space triangles (M,3,3) with their material names"""
    out, names = [], []
    for ni, mi, pi, P, nm in world_points(js, binb):
        p = js['meshes'][mi]['primitives'][pi]
        I = accessor(js, binb, p['indices']).reshape(-1, 3).astype(np.int64) if 'indices' in p else np.arange(len(P)).reshape(-1, 3)
        out.append(P[I]); names += [js['materials'][p['material']]['name'] if 'material' in p else '?'] * len(I)
    return np.concatenate(out), np.array(names)


def raycast(T, o, d):
    """Moller-Trumbore against all triangles; returns sorted hit distances."""
    e1 = T[:, 1] - T[:, 0]; e2 = T[:, 2] - T[:, 0]
    pv = np.cross(d, e2); det = (e1 * pv).sum(1)
    ok = np.abs(det) > 1e-18; inv = np.where(ok, 1 / np.where(ok, det, 1), 0)
    tv = o - T[:, 0]; u = (tv * pv).sum(1) * inv
    qv = np.cross(tv, e1); v = (qv * d).sum(1) * inv; t = (qv * e2).sum(1) * inv
    hit = ok & (u >= 0) & (v >= 0) & (u + v <= 1) & (t > 0)
    return np.sort(t[hit]), hit


def world_points(js, binb):
    """yield (node_idx, mesh_idx, prim_idx, world_positions Nx3, path)"""
    for i, W, nm in walk(js):
        n = js['nodes'][i]
        if 'mesh' not in n: continue
        for pi, p in enumerate(js['meshes'][n['mesh']]['primitives']):
            if p.get('mode', 4) != 4: continue
            P = accessor(js, binb, p['attributes']['POSITION']).astype(float)
            if P.ndim != 2 or P.shape[1] != 3 or len(P) == 0: continue
            yield i, n['mesh'], pi, P @ W[:3, :3].T + W[:3, 3], nm
