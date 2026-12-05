"""USB 2.0 Type-B through-hole receptacle (Arduino UNO style), from the common datasheet envelope:
12.0 W x 16.3 D x 10.9 H, the shell front 6.3 mm past the board edge. Nickel shell with the B-profile opening
(8.45 x 7.78, top corners chamfered), white insert with the tongue and 4 gold contacts.
Board frame: X along the board, the shell front at x = -6.3, board top z = 0. Units mm.
usage: ~/.venvs/cad/bin/python usb_b_receptacle.py out.step [y_centre]"""
import sys
from build123d import *

YC = float(sys.argv[2]) if len(sys.argv) > 2 else 0.0
X0, D, Wd, H = -6.3, 16.3, 12.0, 10.9
OW, OH, CH = 8.45, 7.78, 1.25        # opening and its top-corner chamfer
ZC = H / 2                            # opening centre height
DEPTH = 11.2                          # cavity depth from the front

def b_profile(w, h, c, plane):
    pts = [(-w / 2, -h / 2), (w / 2, -h / 2), (w / 2, h / 2 - c), (w / 2 - c, h / 2), (-w / 2 + c, h / 2), (-w / 2, h / 2 - c)]
    return Face(Wire.make_polygon([plane.from_local_coords(p) for p in pts], close=True))

pl = Plane(origin=(X0 - 0.05, YC, ZC), x_dir=(0, 1, 0), z_dir=(1, 0, 0))
shell = Box(D, Wd, H).translate((X0 + D / 2, YC, H / 2))
shell = fillet(shell.edges().filter_by(Axis.X), 0.45)
shell = fillet(shell.edges().group_by(Axis.X)[0], 0.25)
shell = shell - extrude(b_profile(OW, OH, CH, pl), amount=DEPTH)
# formed retention springs on the top (U-slits) and the folded seam on the top centre line
for sy in (-2.6, 2.6):
    for x0, x1, yy in ((-4.6, -1.4, sy - 0.9), (-4.6, -1.4, sy + 0.9)):
        shell = shell - Box(x1 - x0, 0.16, 0.5).translate(((x0 + x1) / 2, YC + yy, H))
    shell = shell - Box(0.16, 1.96, 0.5).translate((-1.4, YC + sy, H))
    shell = shell - Box(1.2, 1.0, 0.24).translate((-3.6, YC + sy, H + 0.02))      # the spring tab pressed in
shell = shell - Box(9.0, 0.12, 0.3).translate((5.0, YC, H))
for xx in (1.0, 5.0, 9.0):   # dovetail locks along the seam
    shell = shell - Cylinder(0.45, 0.3).translate((xx, YC, H))
# side springs
for sy in (-1, 1):
    shell = shell - Box(3.0, 0.5, 0.16).translate((-3.0, YC + sy * Wd / 2, 7.4))
    shell = shell - Box(3.0, 0.5, 0.16).translate((-3.0, YC + sy * Wd / 2, 3.6))

# white insert: back wall of the cavity + the tongue
xb = X0 + DEPTH
insert = Box(0.6, OW + 0.1, OH + 0.1).translate((xb - 0.25, YC, ZC))
TW, TH, TX0 = 4.9, 3.3, X0 + 1.7
tongue = Box(xb - TX0, TW, TH).translate(((xb + TX0) / 2, YC, ZC))
tongue = chamfer(tongue.edges().group_by(Axis.X)[0], 0.3)
insert = insert + tongue
contacts = []
for sz in (-1, 1):
    for sy in (-1.2, 1.2):
        c = Box(xb - TX0 - 1.0, 0.7, 0.14).translate(((xb + TX0 + 1.0) / 2, YC + sy, ZC + sz * (TH / 2 + 0.02)))
        insert = insert - Box(xb - TX0 - 0.6, 0.9, 0.2).translate(((xb + TX0 + 0.6) / 2, YC + sy, ZC + sz * TH / 2))
        contacts.append(c)
shell.label = 'usb_shell'; insert.label = 'usb_insert'
cont = Compound(contacts); cont.label = 'usb_contacts'
export_step(Compound(children=[shell, insert, cont], label='usb_b'), sys.argv[1])
print('usb', shell.bounding_box())
