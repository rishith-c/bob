"""2WD robot chassis plate: 3 mm laser-cut black acrylic, 200 x 140 mm, wheel notches for 65 mm wheels, TT-motor
bracket slots, Raspberry Pi (58 x 49, M2.5) and L298N (37 x 37, M3) hole patterns, ball-caster holes, rocker switch
cut-out, wire pass-throughs and an M3 perimeter row; 0.25 mm edge break on every top/bottom edge.
STEP frame mm, Z up, +X forward, origin plate centre, plate z 0..3. usage: chassis_plate.py out.step anchors.json"""
import sys, json
from build123d import *
LEN, WID, T = 200.0, 140.0, 3.0
AXLE_X, NOTCH_L, NOTCH_D = -35.0, 72.0, 28.0
PI_C, L298_C, CASTER_C = (15.0, 0.0), (-72.0, 0.0), (80.0, 0.0)
holes = []   # (x, y, d)
holes += [(PI_C[0] + sx * 29.0, sy * 24.5, 2.75) for sx in (-1, 1) for sy in (-1, 1)]
holes += [(L298_C[0] + sx * 18.5, sy * 18.5, 3.2) for sx in (-1, 1) for sy in (-1, 1)]
holes += [(CASTER_C[0] + sx * 12.0, sy * 12.0, 3.2) for sx in (-1, 1) for sy in (-1, 1)]
holes += [(92.0, y, 3.2) for y in (-50, -30, 30, 50)]
holes += [(x, sy * 62.0, 3.2) for x in (12, 32, 52, 72) for sy in (-1, 1)]
holes += [(-92.0, y, 3.2) for y in (-55, -10, 10)]
with BuildPart() as pl:
    with BuildSketch() as sk:
        Rectangle(LEN, WID)
        fillet(sk.vertices().filter_by_position(Axis.X, 0, LEN), 22.0)
        fillet(sk.vertices().filter_by_position(Axis.X, -LEN, 0), 8.0)
        for sy in (-1, 1):
            with Locations((AXLE_X, sy * WID / 2)):
                RectangleRounded(NOTCH_L, 2 * NOTCH_D, 3.0, mode=Mode.SUBTRACT)
        with Locations(*[(x, y) for x, y, d in holes if d < 3.0]):
            Circle(2.75 / 2, mode=Mode.SUBTRACT)
        with Locations(*[(x, y) for x, y, d in holes if d >= 3.0]):
            Circle(3.2 / 2, mode=Mode.SUBTRACT)
        for sy in (-1, 1):                                   # TT motor bracket slots (3.2 x 9)
            for dx in (-10.0, 10.0):
                with Locations((AXLE_X + dx, sy * 36.0)):
                    SlotOverall(9.0, 3.2, mode=Mode.SUBTRACT)
            with Locations((60.0, sy * 40.0)):               # wire pass-throughs
                SlotOverall(16.0, 6.0, mode=Mode.SUBTRACT)
            with Locations((-12.0, sy * 34.0)):              # cable-tie slots for the battery pack below
                SlotOverall(12.0, 3.2, rotation=90, mode=Mode.SUBTRACT)
        with Locations((-45.0, 0.0)):
            SlotOverall(16.0, 6.0, rotation=90, mode=Mode.SUBTRACT)
        with Locations((-90.0, 45.0)):                       # rocker switch
            RectangleRounded(9.0, 13.0, 1.0, mode=Mode.SUBTRACT)
    extrude(amount=T)
    try:
        fillet(pl.edges().group_by(Axis.Z)[-1] + pl.edges().group_by(Axis.Z)[0], 0.25)
    except Exception as e:
        print('edge break skipped', e)
part = pl.part; part.label = 'acrylic'
export_step(Compound(children=[part], label='chassis-plate'), sys.argv[1])
an = {}
for i, (x, y, d) in enumerate(holes[:4]): an['pi_%d' % (i + 1)] = (x, y, T)
for i, (x, y, d) in enumerate(holes[4:8]): an['l298n_%d' % (i + 1)] = (x, y, T)
an['caster'] = (CASTER_C[0], 0.0, 0.0)
an['motor_l'] = (AXLE_X, 36.0, 0.0); an['motor_r'] = (AXLE_X, -36.0, 0.0)
an['wheel_l'] = (AXLE_X, WID / 2 - NOTCH_D / 2, 0.0); an['wheel_r'] = (AXLE_X, -(WID / 2 - NOTCH_D / 2), 0.0)
an['switch'] = (-90.0, 45.0, T); an['top_center'] = (0.0, 0.0, T)
json.dump(an, open(sys.argv[2], 'w'))
bb = part.bounding_box(); print('bbox', bb.size, 'vol', round(part.volume, 1))
