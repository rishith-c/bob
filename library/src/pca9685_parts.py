"""Coloured 3-row servo header housings for the PCA9685 clone (PWM row yellow, V+ red, GND black), one moulded
2.54 mm cell per pin with the chamfers that make the grooves between pins. Frame = Adafruit 815 STEP (mm, board top
z = 1.57). Header centres and rows from the Adafruit EagleCAD board (JP1/JP2/JP5/JP6 at y = -2.54, R180).
usage: pca9685_parts.py out.step"""
import sys
from build123d import *
ZB, HH, P = 1.57, 2.54, 2.54
cells = {'hdr_yellow': 0.0, 'hdr_red': -2.54, 'hdr_black': -5.08}
out = []
for lab, y in cells.items():
    sol = []
    for jx in (8.89, 21.59, 36.83, 49.53):
        for k in (-1.5, -0.5, 0.5, 1.5):
            b = Box(P - 0.02, P - 0.02, HH).translate((jx + k * P, y, ZB + HH / 2))
            b = chamfer(b.edges().filter_by(Axis.Z), 0.28)
            b = chamfer(b.edges().group_by(Axis.Z)[-1], 0.18)
            sol.append(b)
    c = Compound(sol); c.label = lab; out.append(c)
export_step(Compound(children=out), sys.argv[1])
print('cells', sum(len(c.solids()) for c in out))
