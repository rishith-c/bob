"""1/4 W axial carbon-film resistor, 220 ohm 5 % (red red brown gold), lying on the mat -> library/parts/resistor.glb.
Outline from the common CF1/4W datasheets (Yageo CFR-25 / Stackpole CF14): body 6.3 x 2.3 mm dog-bone with end caps
under the lacquer, 0.55 mm tinned copper leads 28 mm long each side. Bands are separate surfaces cut exactly at the
band edges (crisp paint), not a texture. usage: build_resistor.py"""
import math, numpy as np
import small_common as S
CAP, WAIST, RL, HALF, LEAD = 1.15, 0.98, 0.275, 3.15, 28.0
bands = [(-2.32, -1.72, 'red'), (-1.18, -0.62, 'red'), (-0.20, 0.36, 'brown'), (1.72, 2.32, 'gold')]
def r(z):
    a = abs(z)
    if a > 2.55: return RL + (CAP - RL) * math.sqrt(max(0.0, 1 - ((a - 2.55) / 0.6) ** 2))
    t = min(max((a - 1.05) / 0.6, 0), 1); return WAIST + (CAP - WAIST) * t * t * (3 - 2 * t)
zs = sorted(set(np.round(np.concatenate([np.linspace(-HALF, HALF, 241), -HALF + 0.6 * (1 - np.cos(np.linspace(0, math.pi / 2, 24))),
                                         HALF - 0.6 * (1 - np.cos(np.linspace(0, math.pi / 2, 24)))] + [[a, b] for a, b, _ in bands]), 5).tolist()))
prof = [(r(z), z) for z in zs]
P, N, F = S.lathe(prof, n=128, crease=60)
n2 = 2 * 128; prims = []
segmat = []
for i in range(len(zs) - 1):
    zm = (zs[i] + zs[i + 1]) / 2; segmat.append(next((m for a, b, m in bands if a < zm < b), 'body'))
def sub(mask_tris):
    Fm = F[mask_tris]; used, inv = np.unique(Fm.reshape(-1), return_inverse=True)
    return P[used], N[used], inv.reshape(-1, 3).astype(np.uint32)
tri_mat = np.repeat(np.array(segmat), n2)
assert len(tri_mat) == len(F), (len(tri_mat), len(F))
for m in ('body', 'red', 'brown', 'gold'): prims.append((m, *sub(tri_mat == m), None))
# leads: tinned copper wire, a little bowed sideways the way they come off the tape, square-cut ends
tips = {}
for sgn, name in ((-1, '1'), (1, '2')):
    s = np.linspace(0, 1, 40); z = sgn * (HALF - 0.25 + s * (LEAD + 0.25)); x = sgn * 0.55 * s ** 2
    path = np.stack([x, np.zeros_like(s), z], 1)
    prims.append(('tinned', *S.tube(path, RL, 24), None))
    tips[name] = [float(x[-1] - sgn * 0.55 * 2 * 0.3 / LEAD), RL, float(z[-1] - sgn * 0.3)]
mats = {'body': {'color': '#cda56c', 'rough': 0.5, 'clearcoat': (0.35, 0.3)},
        'red': {'color': '#b11d16', 'rough': 0.38, 'clearcoat': (0.35, 0.3)},
        'brown': {'color': '#55290f', 'rough': 0.38, 'clearcoat': (0.35, 0.3)},
        'gold': {'color': '#c39a45', 'metal': 0.85, 'rough': 0.36},
        'tinned': {'color': '#c6c7c3', 'metal': 1.0, 'rough': 0.3}}
pose = np.array([[0, 0, 1.0], [1.0, 0, 0], [0, 1.0, 0]])   # body axis -> X
S.finish('resistor', prims, mats, tips, {
    'name': '220 ohm 1/4 W axial resistor (red red brown gold)', 'aliases': ['resistor-220', 'resistor-axial'], 'category': 'component',
    'source_url': 'numpy lathe model library/src/build_resistor.py to the common 1/4 W carbon-film outline (Yageo CFR-25 / Stackpole CF14 datasheets: body 6.3 x 2.3 mm, 0.55 mm leads 28 mm each side); KiCad Resistor_THT R_Axial_DIN0207 is the same body with the leads bent for the board, so it was not used',
    'license': 'original model, same license as this repo',
    'frame_note': 'GLB metres, Y up, origin bottom-centre; lying on the mat as put down, body axis along X, first band (red) toward -X, gold tolerance band toward +X; the body touches the mat, the leads sit 0.9 mm above it',
    'approx_note': 'dog-bone profile and band positions are typical, band widths 0.6 mm; leads bowed 0.55 mm sideways',
    'anchors_note': '1 / 2 = top of each lead 0.3 mm from its cut end (1 is the lead at the first-band end, -X; a resistor has no polarity)'},
    pose=pose, shots=[('thumb', '&az=28&el=34&fit=0.5'), ('macro', '&az=20&el=30&dist=0.028&fov=30')])
