"""5 mm red through-hole LED (T-1 3/4), lying on its side on the mat -> library/parts/led-5mm.glb.
Dimensions from the common 5 mm LED outline (Kingbright L-53 / Cree C503 datasheets): lens 5.0 mm, flange 5.8 x 1.0 mm
with the cathode flat, 8.6 mm tall, 0.5 mm square leads on 2.54 mm, anode 27 mm, cathode 25.4 mm. Inside the epoxy:
cathode anvil with the reflector cup and die, anode post, gold bond wire. usage: build_led_5mm.py"""
import math, numpy as np
from build123d import *
import small_common as S
prims = []
def add(mat, shape, **k): P, N, F = S.tess(shape, **k); prims.append((mat, P, N, F, None))

# epoxy: flange 5.8 x 1.0, body 5.0, hemispherical dome, total 8.6; flat on the cathode (-x) side of the flange
with BuildPart() as ep:
    with BuildSketch(Plane.XZ):
        with BuildLine():
            Polyline((0, 0), (2.9, 0), (2.9, 1.0), (2.5, 1.0), (2.5, 6.1))
            ThreePointArc((2.5, 6.1), (2.5 * math.cos(math.pi / 4), 6.1 + 2.5 * math.sin(math.pi / 4)), (0, 8.6))
            Line((0, 8.6), (0, 0))
        make_face()
    revolve(axis=Axis.Z)
epoxy = ep.part - Pos(-2.55 - 1, 0, 0.5) * Box(2, 8, 1.4)
try:
    es = [e for e in epoxy.edges() if e.length > 3 and abs(e.center().Z - 1.0) < 0.05 or abs(e.center().Z) < 0.05 and e.length > 3]
    epoxy = fillet(es, 0.12)
except Exception as ex: print('no fillet', ex)
add('epoxy', epoxy, lin=0.006, ang=0.07)

def plate(pts, t=0.5):
    with BuildPart() as p:
        with BuildSketch(Plane.XZ.offset(-t / 2)):
            with BuildLine(): Polyline(*pts, close=True)
            make_face()
        extrude(amount=t)
    return p.part
# cathode: leg + anvil carrying the reflector cup; anode: leg + post. 0.5 mm square stock, tie-bar stubs under the flange
cath = plate([(-1.52, -25.4), (-1.02, -25.4), (-1.02, -1.9), (-0.82, -1.9), (-0.82, -1.3), (-1.02, -1.3), (-1.02, 3.3), (0.1, 4.3), (0.1, 5.25),
              (-2.0, 5.25), (-2.0, 4.3), (-1.52, 3.7), (-1.52, -1.3), (-1.72, -1.3), (-1.72, -1.9), (-1.52, -1.9)])
cup = Pos(-0.15, 0, 5.2) * Cone(0.62, 0.95, 0.75, align=(Align.CENTER, Align.CENTER, Align.MIN)) - Pos(-0.15, 0, 5.5) * Cone(0.36, 0.78, 0.46, align=(Align.CENTER, Align.CENTER, Align.MIN))
anod = plate([(1.02, -27.0), (1.52, -27.0), (1.52, -1.9), (1.72, -1.9), (1.72, -1.3), (1.52, -1.3), (1.52, 3.7), (2.0, 4.3), (2.0, 5.45), (1.1, 5.45), (1.1, 4.3), (1.02, 4.1),
              (1.02, -1.3), (0.82, -1.3), (0.82, -1.9), (1.02, -1.9)])
for sh in (cath + cup, anod): add('tinned', sh, lin=0.01, ang=0.15)
add('die', Pos(-0.15, 0, 5.5) * Box(0.3, 0.3, 0.12, align=(Align.CENTER, Align.CENTER, Align.MIN)))
t = np.linspace(0, 1, 40)[:, None]   # gold bond wire: die top -> post top, looping over the cup rim
a, b, c = np.array([-0.15, 0, 5.62]), np.array([0.75, 0, 6.5]), np.array([1.5, 0, 5.45])
prims.append(('gold', *S.tube((1 - t) ** 2 * a + 2 * t * (1 - t) * b + t ** 2 * c, 0.022, 10), None))

mats = {'epoxy': {'color': '#ff6a5c', 'rough': 0.05, 'metal': 0.0},
        'tinned': {'color': '#b4b5b1', 'metal': 1.0, 'rough': 0.26},
        'die': {'color': '#5a2520', 'metal': 0.3, 'rough': 0.35},
        'gold': {'color': '#e8c36a', 'metal': 1.0, 'rough': 0.25}}
glass = {'epoxy': {'transmission': 1.0, 'ior': 1.54, 'thickness_m': 0.003, 'att_color': '#f02a22', 'att_dist_m': 0.006}}
# lying on its side: LED axis -> +X, the two legs side by side in the mat plane, tilted so the flange rim and the
# anode tip both touch the mat
tilt = math.degrees(math.atan2(2.9 - 0.25, 27.0))
pose = S.rot('y', -tilt) @ np.array([[0, 0, 1.0], [1.0, 0, 0], [0, 1.0, 0]])
anchors = {'anode': [1.27, 0.25, -26.7], 'cathode': [-1.27, 0.25, -25.1]}
S.finish('led-5mm', prims, mats, anchors, {
    'name': '5 mm red LED (through-hole, T-1 3/4)', 'aliases': ['led', 'led-red'], 'category': 'component',
    'source_url': 'build123d model library/src/build_led_5mm.py to the standard 5 mm LED outline (Kingbright L-53 / Cree C503 datasheets: 5.0 mm lens, 5.8 x 1.0 mm flange with the cathode flat, 8.6 mm tall, 0.5 mm square leads on 2.54 mm, anode lead the longer)',
    'license': 'original model, same license as this repo',
    'frame_note': 'GLB metres, Y up, origin bottom-centre; lying on its side as put down: lens axis along +X (dome at +X, legs toward -X), legs side by side in the XZ plane, resting on the flange rim and the anode tip',
    'approx_note': 'lead-frame shape inside the epoxy (anvil, cup, post, bond wire) is the typical layout, not one maker\'s drawing; bond wire drawn 44 um thick so it reads',
    'anchors_note': 'anode / cathode = top of each leg 0.3 mm from its tip (anode is the longer leg; cathode is on the flat side of the flange)'},
    pose=pose, glass=glass,
    shots=[('thumb', '&az=140&el=32&fit=0.62&tx=0.004'), ('macro', '&az=150&el=25&dist=0.035&tx=0.0115&ty=0.003&tz=0&fov=30')])
