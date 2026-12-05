"""6 x 6 mm through-hole tactile switch, 5 mm tall (Omron B3F-1000 class), standing on its four legs
-> library/parts/tactile-button.glb. Dimensions from the B3F / generic TS-1109 datasheets: 6.0 x 6.0 mm body 3.4 mm
high, round 3.5 mm plunger to 5.0 mm, stamped steel cover held by four heat-staked posts, legs 0.7 x 0.3 mm on
6.5 x 4.5 mm with the snap-in kink, 3.5 mm below the seating plane. usage: build_tactile_button.py"""
import numpy as np
from build123d import *
import small_common as S
prims = []
def add(mat, shape, **k): P, N, F = S.tess(shape, **k); prims.append((mat, P, N, F, None))
MIN = (Align.CENTER, Align.CENTER, Align.MIN)
# moulded base 6 x 6 x 3.1 with chamfered vertical corners, four standoff pads under it, leg slots on the +-X sides
base = Box(6.0, 6.0, 3.1, align=MIN)
base = chamfer(base.edges().filter_by(Axis.Z), 0.35)
base = chamfer(base.edges().group_by(Axis.Z)[0], 0.12)
for sx in (-1, 1):
    for sy in (-1, 1):
        base += Pos(sx * 2.2, sy * 2.2, -0.15) * Cylinder(0.45, 0.2, align=MIN)
    base -= Pos(sx * 3.0, 0, 1.9) * Box(0.5, 2.6, 0.9)          # side window under the cover tab
add('body', base, lin=0.01, ang=0.12)
# steel cover: 0.25 plate with clipped corners, embossed ring round the plunger hole, four stake holes, two side tabs
with BuildPart() as cv:
    with BuildSketch(Plane.XY.offset(3.1)):
        Rectangle(6.0, 6.0); chamfer(vertices(), 0.45)
        Circle(1.9, mode=Mode.SUBTRACT)
        with Locations(*[(sx * 2.2, sy * 2.2) for sx in (-1, 1) for sy in (-1, 1)]): Circle(0.5, mode=Mode.SUBTRACT)
    extrude(amount=0.25)
    with BuildSketch(Plane.XY.offset(3.35)):
        Circle(2.45); Circle(1.9, mode=Mode.SUBTRACT)
    extrude(amount=0.12)
cover = cv.part
try: cover = fillet(cover.edges().filter_by(GeomType.CIRCLE).group_by(Axis.Z)[-1], 0.05)
except Exception as ex: print('no cover fillet', ex)
for sx in (-1, 1): cover += Pos(sx * 3.0 + sx * 0.1, 0, 2.0) * Box(0.2, 2.2, 1.35, align=MIN)
add('steel', cover, lin=0.006, ang=0.08)
# heat-staked posts (mushroomed heads) and the plunger
for sx in (-1, 1):
    for sy in (-1, 1):
        add('body', Pos(sx * 2.2, sy * 2.2, 3.0) * Cylinder(0.5, 0.3, align=MIN) + Pos(sx * 2.2, sy * 2.2, 3.3) * (Sphere(0.62) & Pos(0, 0, 0.35) * Box(2, 2, 0.3)).moved(Location((0, 0, -0.22))), lin=0.006, ang=0.1)
pl = Pos(0, 0, 2.6) * Cylinder(1.75, 2.4, align=MIN)
pl = fillet(pl.edges().group_by(Axis.Z)[-1], 0.25)
pl += Pos(0, 0, 2.6) * Cylinder(1.85, 0.6, align=MIN)
add('plunger', pl, lin=0.005, ang=0.06)
# legs: 0.7 wide, 0.3 thick, out of the side at z 0.6, down with the snap-in kink, tips at z -3.5
def leg(sx, y):
    pts = [(2.6, 0.9), (3.4, 0.9), (3.4, -0.9), (3.6, -1.5), (3.4, -2.1), (3.4, -3.2), (3.3, -3.5), (3.2, -3.5), (3.1, -3.2), (3.1, -2.1),
           (3.3, -1.5), (3.1, -0.9), (3.1, 0.6), (2.6, 0.6)]
    with BuildPart() as p:
        with BuildSketch(Plane.XZ.offset(-y - 0.35)):
            with BuildLine(): Polyline(*[(sx * a, b) for a, b in pts], close=True)
            make_face()
        extrude(amount=0.7)
    q = p.part
    try: q = fillet([e for e in q.edges().filter_by(Axis.Y) if e.center().Z > 0.5 and abs(e.center().X) > 3.0], 0.25)
    except Exception as ex: print('no leg fillet', ex)
    return q
pins = {'1': (-1, 2.25), '2': (1, 2.25), '3': (-1, -2.25), '4': (1, -2.25)}
for k, (sx, y) in pins.items(): add('tinned', leg(sx, y), lin=0.008, ang=0.12)
mats = {'body': {'color': '#141414', 'rough': 0.42}, 'plunger': {'color': '#101010', 'rough': 0.3},
        'steel': {'color': '#c4c4c0', 'metal': 1.0, 'rough': 0.3},
        'tinned': {'color': '#c2c2bd', 'metal': 1.0, 'rough': 0.24}}
anchors = {k: [sx * 3.25, y, -3.5] for k, (sx, y) in pins.items()}
S.finish('tactile-button', prims, mats, anchors, {
    'name': '6 x 6 mm tactile push button (through-hole, 5 mm)', 'aliases': ['button', 'push-button', 'tact-switch'], 'category': 'component',
    'source_url': 'build123d model library/src/build_tactile_button.py to the Omron B3F-1000 / generic TS-1109 6 x 6 mm tact switch datasheet outline (6.0 x 6.0 x 3.4 mm body, 3.5 mm round plunger to 5.0 mm, legs on 6.5 x 4.5 mm, 3.5 mm long)',
    'license': 'original model, same license as this repo',
    'frame_note': 'GLB metres, Y up, origin bottom-centre (leg tips at y=0, seating plane at y=0.0035); standing on its four legs, plunger up (+Y); legs leave the +-X sides',
    'approx_note': 'cover emboss, side tabs and stake heads are typical of the part family, not one maker\'s drawing',
    'anchors_note': '1..4 = leg tips. B3F numbering seen from above: 1 (-X,-Z) and 2 (+X,-Z) are one contact, 3 (-X,+Z) and 4 (+X,+Z) the other; pressing joins 1/2 to 3/4'},
    shots=[('thumb', '&az=32&el=30&fit=1.25'), ('macro', '&az=-40&el=50&fit=1.0')])
