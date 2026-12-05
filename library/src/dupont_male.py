"""Dupont 2.54 mm male jumper end (1-pin crimp housing + square pin), modelled to the common
datasheet dimensions: housing 2.54 x 2.54 x 14.0 mm, pin 0.64 mm square, 6.0 mm exposed, 0.6 mm taper.
Frame: Z is the pin axis, pin tip at z=0 pointing -Z (down), housing above. Units mm.
Run with ~/.venvs/cad/bin/python dupont_male.py out.step"""
import sys
from build123d import *

H_W, H_L = 2.54, 14.0          # housing section and length
P_W, P_OUT, TIP = 0.64, 6.0, 0.6
WIN_W, WIN_L, WIN_Z = 1.30, 3.2, 1.6   # latch window (one face), from the housing front

with BuildPart() as housing:
    with Locations((0, 0, P_OUT + H_L / 2)):
        Box(H_W, H_W, H_L)
    chamfer(housing.edges().group_by(Axis.Z)[0] + housing.edges().group_by(Axis.Z)[-1], 0.18)
    fillet(housing.edges().filter_by(Axis.Z), 0.12)
    # terminal cavity (the crimp terminal sits in it, visible through the latch window) and the wire entry
    with Locations((0, 0, P_OUT + 0.7 + 6.0)):
        Box(1.76, 1.76, 12.0, mode=Mode.SUBTRACT)
    with Locations(Plane.XY.offset(P_OUT + H_L)):
        Hole(0.8, 1.5)
    with Locations(Plane.XY.offset(P_OUT).rotated((180, 0, 0))):
        Hole(0.55, 2.0)
    # latch window on the +Y face
    with Locations((0, H_W / 2, P_OUT + WIN_Z + WIN_L / 2)):
        Box(WIN_W, 0.9, WIN_L, mode=Mode.SUBTRACT)
    # polarity ridge marking groove on the -Y face
    with Locations((0, -H_W / 2, P_OUT + H_L - 2.0)):
        Box(1.6, 0.16, 0.25, mode=Mode.SUBTRACT)

with BuildPart() as pin:
    with BuildSketch(Plane.XY.offset(TIP)):
        Rectangle(P_W, P_W)
    extrude(amount=P_OUT - TIP + 3.0)          # 3 mm of the pin sits inside the housing

# crimp terminal: box body with a latch lance (visible in the window), crimp barrel and insulation wings
with BuildPart() as term:
    with Locations((0, 0, P_OUT + 0.7 + 2.6)):
        Box(1.5, 1.5, 5.2)
    with Locations((0, 0, P_OUT + 0.7 + 5.2 + 1.6)):
        Cylinder(0.62, 3.2)
    with Locations((0, 0, P_OUT + 0.7 + 5.2 + 3.2 + 1.4)):
        Cylinder(0.78, 2.8)
    with Locations((0, 0.75, P_OUT + WIN_Z + WIN_L / 2)):
        Box(0.9, 0.5, 2.0, rotation=(12, 0, 0))

tip = Solid.make_loft([Wire.make_rect(P_W, P_W, Plane.XY.offset(TIP)), Wire.make_rect(0.26, 0.26, Plane.XY)])
pin_solid = pin.part.fuse(tip).clean()
export_step(Compound([housing.part, pin_solid.fuse(term.part).clean()]), sys.argv[1])
print('housing', housing.part.bounding_box(), 'pin', pin_solid.bounding_box())
