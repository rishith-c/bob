"""10k rotary potentiometer, 9 mm vertical PCB type with a knurled slotted shaft (Bourns PTV09A-4 / Alpha RV09
class), standing on its three pins and two frame lugs -> library/parts/potentiometer.glb.
Outline from the PTV09A-4 datasheet: body 9.7 x 11.0 x 6.8 mm incl. the steel frame and collar, 6.0 mm shaft 20 mm
above the seating plane with an 18-tooth knurl 7 mm long and a 1 mm slot, pins on 2.5 mm pitch, lugs 3.5 mm long.
usage: build_potentiometer.py"""
import math, numpy as np
from build123d import *
import small_common as S
prims = []
def add(mat, shape, **k): P, N, F = S.tess(shape, **k); prims.append((mat, P, N, F, None))
MIN = (Align.CENTER, Align.CENTER, Align.MIN)
# moulded housing 9.7 x 11.0 x 4.9, the pin side (-Y) stepped back under the terminal block
body = Pos(0, 0, 0) * Box(9.7, 11.0, 4.9, align=MIN)
body = chamfer(body.edges().filter_by(Axis.Z), 0.5)
body = chamfer(body.edges().group_by(Axis.Z)[0], 0.15)
body -= Pos(0, -5.5, 2.6) * Box(8.2, 1.6, 2.4, align=MIN)
for sx in (-1, 1): body -= Pos(sx * 4.85, 0.6, 0) * Box(0.8, 2.3, 4.9, align=MIN)     # channels the frame lugs sit in
add('body', body, lin=0.01, ang=0.12)
# stamped steel frame: top plate, pressed collar, two lugs down the sides, through the board
with BuildPart() as fr:
    with BuildSketch(Plane.XY.offset(4.9)):
        Rectangle(9.7, 9.4); chamfer(vertices(), 0.6); Circle(3.05, mode=Mode.SUBTRACT)
    extrude(amount=0.4)
    with BuildSketch(Plane.XY.offset(5.3)):
        Circle(3.6); Circle(3.05, mode=Mode.SUBTRACT)
    extrude(amount=1.5)
frame = fr.part
try: frame = fillet(frame.edges().filter_by(GeomType.CIRCLE).group_by(Axis.Z)[-1], 0.12)
except Exception as ex: print('no collar fillet', ex)
for sx in (-1, 1):
    with BuildPart() as lg:
        with BuildSketch(Plane.YZ.offset(sx * 4.65 - 0.2)):
            with BuildLine(): Polyline((-0.4, 5.3), (1.6, 5.3), (1.6, -2.7), (1.1, -3.5), (0.1, -3.5), (-0.4, -2.7), close=True)
            make_face()
        extrude(amount=0.4)
    frame += lg.part
add('steel', frame, lin=0.006, ang=0.08)
# the aluminium shaft: plain 6.0 mm, 18-tooth knurl on the top 7 mm, slot
shaft = Pos(0, 0, 5.0) * Cylinder(3.0, 15.0, align=MIN)
shaft = chamfer(shaft.edges().group_by(Axis.Z)[-1], 0.35)
with BuildPart() as kn:
    with BuildSketch(Plane.XY.offset(13.0)):
        with PolarLocations(3.06, 18): Rectangle(0.56, 0.56, rotation=45)
    extrude(amount=7.2)
shaft -= kn.part
shaft -= Pos(0, 0, 14.5) * Box(1.0, 7, 6, align=MIN)
shaft -= Pos(0, 0, 12.4) * (Cylinder(3.2, 0.6, align=MIN) - Cylinder(2.65, 0.6, align=MIN))   # relief groove under the knurl
add('alu', shaft, lin=0.005, ang=0.07)
# three terminals out of the -Y face, down to 3.5 mm below the seating plane
def pin(x):
    pts = [(-5.0, 3.6), (-6.3, 3.6), (-6.3, -2.9), (-6.15, -3.5), (-6.05, -3.5), (-5.95, -2.9), (-5.95, 3.25), (-5.0, 3.25)]
    with BuildPart() as p:
        with BuildSketch(Plane.YZ.offset(x - 0.45)):
            with BuildLine(): Polyline(*pts, close=True)
            make_face()
        extrude(amount=0.9)
    return p.part
pins = {'1': -2.5, 'wiper': 0.0, '3': 2.5}
for k, x in pins.items(): add('tinned', pin(x), lin=0.01, ang=0.12)
mats = {'body': {'color': '#17191a', 'rough': 0.45}, 
        'steel': {'color': '#c9c9c5', 'metal': 1.0, 'rough': 0.27},
        'alu': {'color': '#d5d6d6', 'metal': 1.0, 'rough': 0.34},
        'tinned': {'color': '#c2c2bd', 'metal': 1.0, 'rough': 0.24}}
anchors = {k: [x, -6.1, -3.5] for k, x in pins.items()}
S.finish('potentiometer', prims, mats, anchors, {
    'name': '10k rotary potentiometer (9 mm, knurled shaft)', 'aliases': ['pot', 'potentiometer-10k'], 'category': 'component',
    'source_url': 'build123d model library/src/build_potentiometer.py to the Bourns PTV09A-4 (vertical, knurled shaft) datasheet outline: 9.7 x 11.0 mm body, 6.8 mm to the top of the collar, 6.0 mm shaft 20 mm above the seating plane, 18-tooth knurl with slot, pins on 2.5 mm, frame lugs 3.5 mm long',
    'license': 'original model, same license as this repo',
    'frame_note': 'GLB metres, Y up, origin bottom-centre (pin and lug tips at y=0, seating plane at y=0.0035); standing upright on its pins, shaft up (+Y); the three pins are in a row on the +Z side',
    'approx_note': 'housing detail, lug shape and knurl tooth form are typical of 9 mm pots, not one maker\'s drawing; no resistance marking drawn',
    'anchors_note': '1 / wiper / 3 = pin tips, left to right seen from the pin side (-X to +X); wiper is the centre pin (pin 2)'},
    shots=[('thumb', '&az=35&el=22&fit=1.15'), ('macro', '&az=-150&el=35&fit=1.0')])
