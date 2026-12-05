"""12 mm active buzzer (TMB12A05 class), set down on its two pin tips and the rim of its base
-> library/parts/buzzer.glb. Outline from the TMB12A05 / generic 12095 datasheets: 12.0 mm x 9.5 mm black PBT can,
2.0 mm sound hole, pins 0.6 mm on 7.6 mm pitch 6.5 mm long (the + pin the longer), potted black base, white seal
sticker ring with the + mark on top. usage: build_buzzer.py"""
import math, numpy as np
from build123d import *
import small_common as S
prims = []
def add(mat, shape, **k): P, N, F = S.tess(shape, **k); prims.append((mat, P, N, F, None))
R, H = 6.0, 9.5
arc = lambda cx, cz, r, a0, a1, k=10: [(cx + r * math.cos(math.radians(a)), cz + r * math.sin(math.radians(a))) for a in np.linspace(a0, a1, k)]
# can: lathe profile walked from the base centre outward, up the wall, across the top into the sound hole
prof = [(0, 0.35), (5.2, 0.35), (5.2, 0.0)] + arc(R - 0.3, 0.3, 0.3, -90, 0) + arc(R - 0.5, H - 0.5, 0.5, 0, 90) + \
       [(1.35, H)] + arc(1.35, H - 0.35, 0.35, 90, 180)[1:] + [(1.0, H - 1.6), (0, H - 1.6)]
prims.append(('can', *S.lathe(prof, n=128, crease=50), None))
prims.append(('epoxy', *S.lathe([(0, 0.36), (5.19, 0.36)], n=96), None))
# seal sticker ring on the top (paper, 0.06 thick) with a + printed on it over the + pin
prims.append(('sticker', *S.lathe([(1.9, H), (1.9, H + 0.06), (5.1, H + 0.06), (5.1, H)], n=128, crease=30), None))
for w, d in ((1.5, 0.34), (0.34, 1.5)):
    P, N, F = S.tess(Pos(3.5, 0, H + 0.06) * Box(w, d, 0.012, align=(Align.CENTER, Align.CENTER, Align.MIN))); prims.append(('ink', P, N, F, None))
# moulded + on the side wall rim is common too; here: a small raised + on the base next to the + pin
pins = {'+': (3.8, 7.6), '-': (-3.8, 6.0)}
for k, (x, L) in pins.items():
    P, N, F = S.lathe([(0, 0.4), (0.3, 0.4), (0.3, -L + 0.15), (0.2, -L), (0, -L)][::-1], n=32, crease=30)
    prims.append(('tinned', P + [x, 0, 0], N * [1, 1, 1], F[:, ::-1].copy(), None))
mats = {'can': {'color': '#131313', 'rough': 0.36}, 'epoxy': {'color': '#0c0c0c', 'rough': 0.18},
        'sticker': {'color': '#ece9e1', 'rough': 0.75}, 'ink': {'color': '#1b1b1b', 'rough': 0.6},
        'tinned': {'color': '#c6c7c3', 'metal': 1.0, 'rough': 0.28}}
# pose: three-point rest on the + pin tip, the - pin tip and the rim of the base. Ground normal n (part frame):
# n.P1 = n.P2 = d and the rim circle (r 6, z 0) tangent to the same plane -> a = 0.2105 c, a^2 + b^2 = (6.8/6)^2 c^2
c_ = 1.0; a_ = 1.6 / 7.6 * c_; b_ = math.sqrt((6.8 / R) ** 2 - a_ ** 2) * c_
n_ = np.array([a_, b_, c_]); n_ /= np.linalg.norm(n_)
e1 = np.array([1.0, 0, 0]) - n_[0] * n_; e1 /= np.linalg.norm(e1)
pose = np.stack([e1, np.cross(n_, e1), n_])
anchors = {'+': [3.8, 0, -7.6], '-': [-3.8, 0, -6.0]}
S.finish('buzzer', prims, mats, anchors, {
    'name': '12 mm active piezo buzzer (5 V)', 'aliases': ['piezo-buzzer', 'active-buzzer'], 'category': 'component',
    'source_url': 'numpy lathe model library/src/build_buzzer.py to the TMB12A05 / generic 12095 active buzzer outline (12.0 x 9.5 mm can, 2 mm sound hole, 0.6 mm pins on 7.6 mm, + pin the longer)',
    'license': 'original model, same license as this repo',
    'frame_note': 'GLB metres, Y up, origin bottom-centre; set down pins first, so it leans: resting on the pin tips and the rim of its base, top (sound hole, sticker) facing up and toward -Z; pins along X, + at +X',
    'approx_note': 'the seal sticker is a plain ring with a + (real ones carry maker text)',
    'anchors_note': '+ / - = pin tips (+ is the longer pin, under the + on the sticker); the pins lean, so a ray straight down from 1 mm above a tip meets the pin wall 0.4 mm above the tip'},
    pose=pose, shots=[('thumb', '&az=205&el=32&fit=1.2'), ('macro', '&az=25&el=30&fit=1.2')])
