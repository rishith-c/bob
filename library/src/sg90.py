"""TowerPro SG90 9 g micro servo. Envelope taken from the step.parts SG90 model (sg90_micro_servo.step, measured:
case 22.5 x 11.8 mm, case top 22.7 mm, ears 32.4 mm overall at z 15.9-18.4 with 2 mm holes 26.9 mm apart, raised gear
cover to 26.7 mm from y 7.8 with a round end about the output, 4.6 mm spline to 29.9 mm, output 5.9 mm from the end;
bottom cover parting line at 4.5 mm). Detail added here: parting lines, screws, ear slots, wire-exit boss, 21T
spline with screw hole, second-gear bump, label panels, ~250 mm brown/red/orange lead into a 3-pin female plug.
Frame: Z up, mm, origin at the case bottom; case from y=0 (wire end) to y=22.5 (output end), x = +/-5.9.
Labels: case_*, spline, screw, plug, contact, label_pos, label_neg. Writes <out>_lead.json (lead centreline) and
<out>_plug.json (socket openings) for the build script.
usage: ~/.venvs/cad/bin/python sg90.py out.step"""
import sys, os, json, math
from build123d import *
W, L = 11.8, 22.5
Z_BOT, Z_TOP, Z_COV = 4.5, 22.7, 26.7
EAR_Z0, EAR_T, EAR_Y0, EAR_Y1 = 15.9, 2.5, -4.7, 27.7
SY = 16.6                      # output axis (y)
HOLE_Y = (-2.2, 24.7)

def rbox(w, l, z0, h, r=0.8, ch=0.3):
    with BuildPart() as p:
        with Locations((0, L / 2, z0 + h / 2)): Box(w, l, h)
        fillet(p.edges().filter_by(Axis.Z), r)
        chamfer(p.edges().group_by(Axis.Z)[-1] + p.edges().group_by(Axis.Z)[0], ch)
    return p.part

bottom = rbox(W, L, 0.0, Z_BOT, 0.9, 0.35)
for (sx, sy) in ((-1, 2.4), (1, L - 2.4)):          # two long case screws enter from the bottom
    bottom -= Pos(sx * (W / 2 - 1.9), sy, 0) * Cylinder(1.2, 1.6, align=(Align.CENTER, Align.CENTER, Align.MIN))
mid = rbox(W, L, Z_BOT + 0.15, Z_TOP - Z_BOT - 0.3, 0.9, 0.2)
for sx in (-1, 1):                                    # recessed label panels on both long sides
    mid -= Pos(sx * W / 2, 9.0, 10.4) * Box(0.5, 13.0, 8.4)
with BuildPart() as ear:
    with BuildSketch(Plane.XY.offset(EAR_Z0)):
        with Locations((0, (EAR_Y0 + EAR_Y1) / 2)):
            RectangleRounded(W - 0.4, EAR_Y1 - EAR_Y0, 1.6)
    extrude(amount=EAR_T)
    fillet(ear.edges().group_by(Axis.Z)[-1], 0.35)
    with Locations(*[(0, y, EAR_Z0) for y in HOLE_Y]):
        Cylinder(1.0, EAR_T, align=(Align.CENTER, Align.CENTER, Align.MIN), mode=Mode.SUBTRACT)
    for y, s in ((HOLE_Y[0], -1), (HOLE_Y[1], 1)):     # slit from each hole out to the ear tip
        with Locations((0, y + s * 1.6, EAR_Z0 + EAR_T / 2)):
            Box(0.7, 3.2, EAR_T, mode=Mode.SUBTRACT)
mid = mid + ear.part
for y in (-0.6, L + 0.6):                             # small ribs under each ear
    for sx in (-1, 1):
        mid += Pos(sx * (W / 2 - 1.4), y, EAR_Z0 - 1.0) * Box(0.9, 1.4, 2.0)
# wire exit boss on the y=0 end at the bottom-cover joint
mid += Pos(0, -0.7, Z_BOT + 1.3) * Box(4.2, 1.6, 2.6)

top = rbox(W, L, Z_TOP - 0.15, 0.6, 0.9, 0.2)
with BuildPart() as cov:                              # raised gear cover with the round end about the output
    with BuildSketch(Plane.XY.offset(Z_TOP + 0.3)):
        with Locations((0, (7.8 + SY) / 2)): Rectangle(W, SY - 7.8)
        with Locations((0, SY)): Circle(W / 2)
    extrude(amount=Z_COV - Z_TOP - 0.3)
    fillet(cov.edges().group_by(Axis.Z)[-1], 0.6)
    with Locations((0, 10.5, Z_COV)):                 # second-gear bump
        Cylinder(2.6, 0.6, align=(Align.CENTER, Align.CENTER, Align.MIN))
top += cov.part
top += Pos(0, SY, Z_COV) * Cylinder(3.1, 0.5, align=(Align.CENTER, Align.CENTER, Align.MIN))   # bushing collar

# 21T output spline (4.6 mm) with the horn-screw hole
n, ro, ri = 21, 2.3, 2.05
pts = [((ro if i % 2 == 0 else ri) * math.cos(math.pi * i / n), SY + (ro if i % 2 == 0 else ri) * math.sin(math.pi * i / n)) for i in range(2 * n)]
with BuildPart() as spl:
    with BuildSketch(Plane.XY.offset(Z_COV + 0.5)):
        Polygon(*pts, align=None)
    extrude(amount=29.9 - Z_COV - 0.5)
    chamfer(spl.edges().group_by(Axis.Z)[-1], 0.15)
    with Locations((0, SY, 29.9)):
        Cylinder(0.6, 2.6, align=(Align.CENTER, Align.CENTER, Align.MAX), mode=Mode.SUBTRACT)

screws = []
for (sx, sy) in ((-1, 2.4), (1, L - 2.4)):
    with BuildPart() as sc:
        with Locations((sx * (W / 2 - 1.9), sy, 0.5)):
            Cylinder(1.05, 1.0, align=(Align.CENTER, Align.CENTER, Align.MIN))
        fillet(sc.edges().group_by(Axis.Z)[0], 0.35)
        with Locations((sx * (W / 2 - 1.9), sy, 0.5)):
            Box(1.3, 0.3, 0.7, mode=Mode.SUBTRACT); Box(0.3, 1.3, 0.7, mode=Mode.SUBTRACT)
    screws.append(sc.part)

labels = []
for sx in (-1, 1):
    lb = Pos(sx * (W / 2 - 0.25 + 0.1), 9.0, 10.4) * Box(0.2, 12.6, 8.0)
    labels.append(lb.fillet(0.06, lb.edges().filter_by(Axis.X)))

# ---- lead: out of the boss, down to the desk, a loose flat loop beside the servo, ~250 mm, into the plug
WD, PITCH = 0.9, 0.95
path = [(0, -1.4, Z_BOT + 1.2), (0, -4.0, Z_BOT + 0.2), (0, -8.0, 0.6)]
C = (-19.0, -13.0)
for i in range(0, 101):                # 2.5-turn inward spiral, 3.2 mm between turns (the ribbon is 2.85 mm wide)
    t = i / 100.0; a = -2 * math.pi * 2.5 * t; r = 19.0 - 8.0 * t
    path.append((C[0] + r * math.cos(a), C[1] + r * math.sin(a), 0.48))
E = path[-1]
for dx, dy in ((1.2, 2.6), (3.0, 3.6), (5.0, 3.8)):   # turn in across the middle of the loop
    path.append((E[0] + dx, E[1] + dy, 0.48))
tx, ty = 1.0, 0.0
end = path[-1]
seglen = sum(math.dist(a, b) for a, b in zip(path, path[1:]))
PL, PW, PH = 14.2, 7.7, 2.7
pl = Plane(origin=(end[0] - tx * 0.6, end[1] - ty * 0.6, PH / 2), x_dir=(tx, ty, 0), z_dir=(0, 0, 1))
with BuildPart() as plug:
    with Locations(Location((PL / 2, 0, 0))):
        Box(PL, PW, PH)
    fillet(plug.edges().filter_by(Axis.X), 0.35)
    for k in range(3):
        with Locations(Location((PL - 2.0, (1 - k) * 2.54, 0))):
            Box(4.2, 1.2, 1.2, mode=Mode.SUBTRACT)
    with Locations(Location((PL - 0.4, 0, PH / 2))):          # polarising chamfer edge
        Box(0.8, PW + 1, 0.4, mode=Mode.SUBTRACT)
    with Locations(Location((4.5, 0, PH / 2))):               # latch ridge
        Box(1.0, PW - 1.6, 0.5)
contacts = []
for k in range(3):
    with BuildPart() as c:
        with Locations(Location((PL - 3.0, (1 - k) * 2.54, 0))):
            Box(2.4, 0.9, 0.9)
            Box(2.6, 0.35, 0.35, mode=Mode.SUBTRACT)
    contacts.append(c.part)
plug_part = pl.location * plug.part
contacts = [pl.location * c for c in contacts]
openings = {nm: tuple(pl.origin + pl.x_dir * PL + pl.y_dir * ((1 - k) * 2.54)) for k, nm in enumerate(('GND', '5V', 'SIG'))}
inward = (-tx, -ty, 0.0)

def lab(s, l): s.label = l; return s
parts = [lab(bottom, 'case_bottom'), lab(mid, 'case_mid'), lab(top, 'case_top'), lab(spl.part, 'spline'), lab(plug_part, 'plug')]
parts += [lab(s, 'screw') for s in screws] + [lab(c, 'contact') for c in contacts]
parts += [lab(labels[0], 'label_neg'), lab(labels[1], 'label_pos')]
export_step(Compound(children=parts, label='sg90'), sys.argv[1])
base = os.path.splitext(sys.argv[1])[0]
json.dump({'path': path, 'wd': WD, 'pitch': PITCH}, open(base + '_lead.json', 'w'))
json.dump({'openings': {k: list(v) for k, v in openings.items()}, 'inward': inward, 'horn': [0, SY, 29.9]}, open(base + '_plug.json', 'w'))
print('lead length', round(seglen, 1), 'bbox', Compound(parts).bounding_box().size)
