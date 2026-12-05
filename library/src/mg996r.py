"""TowerPro MG996R standard servo, modelled from the datasheet envelope: body 40.7 x 19.7 mm, 42.9 mm to the
spline top, mounting ears 54.0 mm overall with 49.5 x 10.0 mm hole pattern, 25T output spline (5.9 mm).
STEP frame: Z up, origin at the bottom-centre of the case, +X towards the output shaft end. Units mm.
Labels carry the material class (case, spline, grommet, eyelet, screw, wire_brown, wire_red, wire_orange, plug).
Run: ~/.venvs/cad/bin/python mg996r.py out.step"""
import sys, math
from build123d import *

L, W = 40.7, 19.7
Z_BOT, Z_MID, Z_TOP = 7.2, 35.4, 37.9          # bottom cover top, middle case top, top cover top
EAR_Z0, EAR_T, EAR_L = 26.6, 2.6, 54.0          # ear underside, thickness, overall length
HOLE_X, HOLE_Y, HOLE_D = 49.5 / 2, 5.0, 4.4
SHAFT_X = L / 2 - 10.0                          # output axis 10 mm from the +X end
TOWER_D, TOWER_Z = 13.6, 39.9
SPL_D, SPL_Z = 5.9, 42.9

def rbox(l, w, h, z0, r=1.2, x=0.0, ch=0.35):
    with BuildPart() as p:
        with Locations((x, 0, z0 + h / 2)): Box(l, w, h)
        fillet(p.edges().filter_by(Axis.Z), r)
        chamfer(p.edges().group_by(Axis.Z)[-1] + p.edges().group_by(Axis.Z)[0], ch)
    return p.part

# --- case: bottom cover, middle case with ears, top cover with gear tower
bottom = rbox(L, W, Z_BOT, 0.0, 1.4, ch=0.5)
# four long case screws enter from the bottom: counterbores
for sx in (-1, 1):
    for sy in (-1, 1):
        bottom -= Pos(sx * (L / 2 - 2.6), sy * (W / 2 - 2.6), 0) * Cylinder(1.45, 2.2, align=(Align.CENTER, Align.CENTER, Align.MIN))
mid = rbox(L, W, Z_MID - Z_BOT - 0.25, Z_BOT + 0.25, 1.4, ch=0.25)
# parting groove lines and a recessed label panel on both long sides
for sy in (-1, 1):
    mid -= Pos(-1.0, sy * (W / 2), 16.5) * Box(30.0, 0.5, 14.0)
# ears: one plate through the case, rounded ends, holes + slots to the end edge
with BuildPart() as ear:
    with BuildSketch(Plane.XY.offset(EAR_Z0)):
        RectangleRounded(EAR_L, W - 1.2, 2.2)
    extrude(amount=EAR_T)
    fillet(ear.edges().group_by(Axis.Z)[-1], 0.4)
    with Locations(*[(sx * HOLE_X, sy * HOLE_Y, EAR_Z0) for sx in (-1, 1) for sy in (-1, 1)]):
        Cylinder(HOLE_D / 2, EAR_T, align=(Align.CENTER, Align.CENTER, Align.MIN), mode=Mode.SUBTRACT)
    for sx in (-1, 1):
        for sy in (-1, 1):
            with Locations((sx * (HOLE_X + 2.0), sy * HOLE_Y, EAR_Z0 + EAR_T / 2)):
                Box(4.0, 1.5, EAR_T, mode=Mode.SUBTRACT)
# gussets under the ears (the moulded ribs that carry the ears)
gus = []
for sx in (-1, 1):
    for sy in (-0.55, 0.55):
        with BuildPart() as g:
            with BuildSketch(Plane.XZ.offset(-sy * W / 2)):
                with Locations((sx * (L / 2 + 1.6), EAR_Z0 - 2.0)):
                    Triangle(a=3.2, b=4.0, C=90, rotation=180 if sx > 0 else 90)
            extrude(amount=1.0, both=True)
        gus.append(g.part)
mid = mid + ear.part
for g in gus:
    try: mid = mid + g
    except Exception: pass
# wire exit boss on the -X end, at the bottom of the middle case
mid += Pos(-L / 2 - 1.2, 0, Z_BOT + 2.6) * Box(2.6, 7.4, 4.6)
mid -= Pos(-L / 2 - 1.2, 0, Z_BOT + 2.4) * Box(3.0, 4.6, 1.6)

top = rbox(L, W, Z_TOP - Z_MID - 0.2, Z_MID + 0.2, 1.4, ch=0.6)
with BuildPart() as tw:
    with Locations((SHAFT_X, 0, Z_TOP - 0.2)):
        Cylinder(TOWER_D / 2, TOWER_Z - Z_TOP + 0.2, align=(Align.CENTER, Align.CENTER, Align.MIN))
    fillet(tw.edges().group_by(Axis.Z)[-1], 0.8)
    # the smaller second gear bump beside the tower
    with Locations((SHAFT_X - 9.0, 0, Z_TOP - 0.2)):
        Cylinder(4.6, 1.2, align=(Align.CENTER, Align.CENTER, Align.MIN))
top += tw.part
# bushing collar
top += Pos(SHAFT_X, 0, TOWER_Z) * Cylinder(4.1, 0.6, align=(Align.CENTER, Align.CENTER, Align.MIN))

# --- 25T metal output spline with the M3 horn screw hole
n, ro, ri = 25, SPL_D / 2, SPL_D / 2 - 0.32
pts = []
for i in range(n * 2):
    a = 2 * math.pi * i / (n * 2)
    r_ = ro if i % 2 == 0 else ri
    pts.append((SHAFT_X + r_ * math.cos(a), r_ * math.sin(a)))
with BuildPart() as spl:
    with BuildSketch(Plane.XY.offset(TOWER_Z + 0.6)):
        Polygon(*pts, align=None)
    extrude(amount=SPL_Z - TOWER_Z - 0.6)
    chamfer(spl.edges().group_by(Axis.Z)[-1], 0.18)
    with Locations((SHAFT_X, 0, SPL_Z)):
        Cylinder(1.25, 3.0, align=(Align.CENTER, Align.CENTER, Align.MAX), mode=Mode.SUBTRACT)

# --- rubber grommets (in the ear holes) and brass eyelets
grommets, eyelets = [], []
for sx in (-1, 1):
    for sy in (-1, 1):
        c = (sx * HOLE_X, sy * HOLE_Y)
        with BuildPart() as gr:
            with BuildSketch(Plane.XZ) as prof:
                with BuildLine():
                    Polyline((1.6, EAR_Z0 - 1.4), (3.25, EAR_Z0 - 1.4), (3.25, EAR_Z0 - 0.05), (HOLE_D / 2, EAR_Z0 - 0.05),
                             (HOLE_D / 2, EAR_Z0 + EAR_T + 0.05), (3.25, EAR_Z0 + EAR_T + 0.05), (3.25, EAR_Z0 + EAR_T + 1.4),
                             (1.6, EAR_Z0 + EAR_T + 1.4), close=True)
                make_face()
            revolve(axis=Axis.Z)
            fillet(gr.edges().filter_by(GeomType.CIRCLE).group_by(SortBy.RADIUS)[-1], 0.35)
        grommets.append(Pos(c[0], c[1], 0) * gr.part)
        with BuildPart() as ey:
            with BuildSketch(Plane.XZ):
                with BuildLine():
                    Polyline((1.1, EAR_Z0 - 1.5), (1.6, EAR_Z0 - 1.5), (1.6, EAR_Z0 + EAR_T + 1.4), (2.3, EAR_Z0 + EAR_T + 1.4),
                             (2.3, EAR_Z0 + EAR_T + 1.75), (1.1, EAR_Z0 + EAR_T + 1.75), close=True)
                make_face()
            revolve(axis=Axis.Z)
        eyelets.append(Pos(c[0], c[1], 0) * ey.part)

# --- bottom case screws (pan heads, cross recess)
screws = []
for sx in (-1, 1):
    for sy in (-1, 1):
        with BuildPart() as sc:
            with Locations((sx * (L / 2 - 2.6), sy * (W / 2 - 2.6), 0.35)):
                Cylinder(1.3, 1.1, align=(Align.CENTER, Align.CENTER, Align.MIN))
            fillet(sc.edges().group_by(Axis.Z)[0], 0.45)
            with Locations((sx * (L / 2 - 2.6), sy * (W / 2 - 2.6), 0.35)):
                Box(1.6, 0.35, 0.8, mode=Mode.SUBTRACT); Box(0.35, 1.6, 0.8, mode=Mode.SUBTRACT)
        screws.append(sc.part)

# --- 3-wire lead (brown GND, red V+, orange signal), out of the -X end, bending down and away, into a 3-pin plug
WD, PITCH = 1.05, 1.05
# lead lies on the desk and runs back along the -Y side (as a servo sits on a bench), keeping the part compact
# ~300 mm lead: out of the strain-relief notch, down to the desk, then a loose flat spiral (as it ships, bundled)
CX, CY = -L / 2 - 34.0, 0.0
path_pts = [(-L / 2 - 2.4, 0, Z_BOT + 2.4), (-L / 2 - 5.0, 0, Z_BOT + 1.6)]
for i in range(0, 37):
    a = -2 * math.pi * 1.8 * i / 36.0                     # 1.8 turns starting on the servo side, spiralling inward
    r_ = 24.0 - 9.0 * i / 36.0
    path_pts.append((CX + r_ * math.cos(a), CY + r_ * math.sin(a), 0.56 + max(0.0, 5.2 * (1 - i / 5.0)) ** 1.3))
import json, os
json.dump({'path': path_pts, 'wd': 1.05, 'pitch': 1.05}, open(os.path.splitext(sys.argv[1])[0] + '_lead.json', 'w'))
wires = []
for k, (cls, dy) in enumerate((('wire_brown', -PITCH), ('wire_red', 0.0), ('wire_orange', PITCH))):
    pp = [(x, y + dy, z) for x, y, z in path_pts]
    sp = Spline(*pp)
    prof = Plane(origin=sp @ 0, z_dir=sp % 0) * Circle(WD / 2)
    w = sweep(prof, path=sp)
    w.label = cls
    wires.append(w)
end = Spline(*path_pts)
tan = end % 1; p1 = end @ 1
ang = math.degrees(math.atan2(tan.Y, tan.X))
with BuildPart() as plug:
    with Locations((0, 0, 0)):
        Box(14.0, 7.6, 2.6, align=(Align.MIN, Align.CENTER, Align.CENTER))
    fillet(plug.edges().filter_by(Axis.X), 0.3)
    for k in range(3):
        with Locations((14.0, (k - 1) * 2.54, 0)):
            Box(1.2, 1.1, 1.1, mode=Mode.SUBTRACT)
    with Locations((5.0, 0, 1.3)):
        Box(3.0, 5.4, 0.3, mode=Mode.SUBTRACT)
plug_part = Pos(p1.X, p1.Y, 1.3) * Rot(0, 0, ang) * plug.part

# printed label stickers seated in the side recesses (0.2 mm proud of the recess floor)
labels = []
for sy in (-1, 1):
    lb = Pos(-1.0, sy * (W / 2 - 0.25 + 0.1), 16.5) * Box(29.4, 0.2, 13.4)
    labels.append(lb.fillet(0.08, lb.edges().filter_by(Axis.Y)))

def lab(s, l):
    s.label = l; return s
parts = [lab(bottom, 'case_bottom'), lab(mid, 'case_mid'), lab(top, 'case_top'), lab(spl.part, 'spline'), lab(plug_part, 'plug')]
parts += [lab(g, 'grommet') for g in grommets] + [lab(e, 'eyelet') for e in eyelets] + [lab(s, 'screw') for s in screws] + wires + [lab(labels[0], 'label_neg'), lab(labels[1], 'label_pos')]
asm = Compound(children=parts, label='mg996r')
export_step(asm, sys.argv[1])
bb = asm.bounding_box()
print('bbox', bb.min, bb.max, 'size', bb.size)
for p in parts: print(p.label, round(p.volume, 1))
