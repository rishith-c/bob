"""Male Dupont jumper END (2.54 mm, 1-pin): black housing 2.54 x 2.54 x 14.0 mm with the latch window, gold
0.64 mm square pin 6.0 mm exposed with a pyramidal taper, the crimp terminal (box, lance, wire + insulation crimps)
inside, and ~40 mm of 26 AWG red PVC wire (OD 1.1 mm) leaving the back with a gentle bend, cut end showing copper.
Geometry follows the common Dupont/"jumper wire" datasheet dimensions (housing developed from dupont_male.py).
Frame: Z is the pin axis, pin tip at z=0 pointing -Z, housing above; the wire bends toward +X. Units mm.
usage: ~/.venvs/cad/bin/python jumper_mm.py out.step"""
import sys
from build123d import *

H_W, H_L = 2.54, 14.0
P_W, P_OUT, TIP = 0.64, 6.0, 0.55
WIN_W, WIN_L, WIN_Z = 1.30, 3.0, 1.5
Z0, Z1 = P_OUT, P_OUT + H_L
WIRE_R = 0.55

# housing: square tube, softened edges, front chamfer, terminal cavity, latch window, wire entry
h = Box(H_W, H_W, H_L).translate((0, 0, Z0 + H_L / 2))
h = fillet(h.edges().filter_by(Axis.Z), 0.15)
h = chamfer(h.edges().group_by(Axis.Z)[0], 0.2)
h = chamfer(h.edges().group_by(Axis.Z)[-1], 0.15)
h = h - Box(1.78, 1.78, H_L - 1.0).translate((0, 0, Z0 + 0.7 + (H_L - 1.0) / 2))       # cavity
h = h - Cylinder(0.78, 2.0).translate((0, 0, Z1 - 0.6))                                 # wire entry
h = h - Box(0.74, 0.74, 1.2).translate((0, 0, Z0 + 0.3))                                 # pin exit
h = h - Box(WIN_W, 1.0, WIN_L).translate((0, H_W / 2 - 0.2, Z0 + WIN_Z + WIN_L / 2))   # latch window (+Y face)
h = h - Box(1.5, 0.12, 0.22).translate((0, -H_W / 2, Z1 - 2.2))                         # moulded polarity rib groove
h = h - Box(0.12, 2.8, 0.14).translate((0, 0, Z0 + 9.0)).rotate(Axis.Z, 0)              # parting line ring (cosmetic)

# pin: square bar with pyramidal tip, 3 mm inside the housing joins the terminal box
pin = Box(P_W, P_W, P_OUT - TIP + 3.2).translate((0, 0, TIP + (P_OUT - TIP + 3.2) / 2))
pin = pin + Solid.make_loft([Wire.make_rect(0.24, 0.24, Plane.XY), Wire.make_rect(P_W, P_W, Plane.XY.offset(TIP))])
pin = fillet(pin.edges().filter_by(Axis.Z), 0.05)

# crimp terminal: box contact with a sprung lance in the window, wire crimp + insulation crimp wings
t0 = Z0 + 0.9
term = Box(1.5, 1.5, 4.8).translate((0, 0, t0 + 2.4))
term = term - Box(1.2, 1.2, 4.9).translate((0, 0, t0 + 2.4))
term = term + Box(1.5, 1.5, 0.3).translate((0, 0, t0 + 0.15))
lance = Box(0.9, 0.12, 2.2).translate((0, 0, 0)).rotate(Axis.X, -14).translate((0, 0.86, Z0 + WIN_Z + WIN_L / 2 + 0.1))
term = term + lance
cz = t0 + 4.8
crimp = Cylinder(0.5, 2.6).translate((0, 0, cz + 1.3)) - Cylinder(0.3, 2.8).translate((0, 0, cz + 1.3))
term = term + crimp + Box(1.0, 0.3, 0.9).translate((0, -0.45, cz + 0.4))
ins = Cylinder(0.78, 2.4).translate((0, 0, cz + 2.6 + 1.3)) - Cylinder(WIRE_R, 2.6).translate((0, 0, cz + 2.6 + 1.3))
ins = ins - Box(0.5, 2.0, 2.6).translate((0, -0.9, cz + 2.6 + 1.3))                    # rolled-over wing gap
term = term + ins
metal = pin + term

# wire: from inside the insulation crimp, out of the back, gentle bend toward +X, ~40 mm out of the housing
zs = cz + 2.6
path = Spline((0, 0, zs), (0, 0, Z1 + 4.0), (2.2, 0, Z1 + 16.0), (9.0, 0, Z1 + 28.0), (18.0, 0, Z1 + 36.0),
              tangents=((0, 0, 1), (0.85, 0, 0.53)))
prof = Circle(WIRE_R).located(Location(path.location_at(0)))
wire = sweep(prof.faces()[0] if hasattr(prof, 'faces') else prof, path)
end = path.location_at(1)
core = Solid.make_cylinder(0.2, 0.06, Plane(end.position, z_dir=path.tangent_at(1)))
h.label = 'housing'; metal.label = 'pin'; wire.label = 'wire'; core.label = 'copper'
export_step(Compound(children=[h, metal, wire, core], label='jumper_mm'), sys.argv[1])
print('wire length out of housing', round(path.length - (Z1 - zs), 2), 'bbox', Compound([h, metal, wire]).bounding_box())
