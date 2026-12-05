"""65 mm robot wheel for TT gear motors: black rubber tyre (65 OD x 26 wide, moulded chevron tread) on a yellow
6-spoke plastic hub with the double-flat D bore (5.4 mm / 3.7 mm flats) and the centre screw hole (M2 self-tapper,
counterbored on the outer face). STEP frame: mm, Z up after export (wheel standing, axis = Y, inner face (bore
opening) towards +Y). Labels: tyre, hub. Run: ~/.venvs/cad/bin/python wheel_65mm.py out.step"""
import sys, math
from build123d import *

R_O, W_T = 32.5, 26.0            # tyre outer radius, width
R_RIM, R_RIN, Z_RIM = 24.0, 22.0, 11.0
N_CH = 24                        # chevron pitches

# ---------------- tyre (revolved section, axis Z; +Z = inner face)
with BuildSketch(Plane.XZ) as ts:
    with BuildLine():
        Polyline((R_RIM, -Z_RIM), (R_RIM, Z_RIM), (22.6, Z_RIM), (22.6, 12.2), (24.6, 13.0), (29.3, 13.0), (R_O, 10.2),
                 (R_O, -10.2), (29.3, -13.0), (24.6, -13.0), (22.6, -12.2), (22.6, -Z_RIM), close=True)
    make_face()
    fillet(ts.vertices().filter_by_position(Axis.X, 29.0, 33.0), 2.0)
    fillet(ts.vertices().filter_by_position(Axis.X, 22.5, 24.7).filter_by_position(Axis.Z, -12.5, 12.5, inclusive=(True, True)).filter_by(lambda v: abs(v.Z) > 11.5), 0.5)
tyre = revolve(ts.sketch, Axis.Z)
# sidewall bead ring (moulded) both sides
for s in (-1, 1):
    ring = Cylinder(28.6, 0.35, align=(Align.CENTER, Align.CENTER, Align.MIN)) - Cylinder(27.6, 0.35, align=(Align.CENTER, Align.CENTER, Align.MIN))
    tyre += Pos(0, 0, s * 12.99 - (0.35 if s < 0 else 0)) * ring
# chevron tread: two slanted grooves per pitch meeting on the centre line, open at the shoulders
cuts = []
alpha = math.radians(38)
for k in range(N_CH):
    phi = 2 * math.pi * k / N_CH
    for s in (-1, 1):
        L = 15.0
        # groove centre: start on the centre line, run out along (axial s, tangential +)
        d_ax, d_tg = s * math.cos(alpha), math.sin(alpha)
        cz = d_ax * L / 2; ctg = d_tg * L / 2
        ang = phi + ctg / R_O
        b = Box(2.4, L, 1.7)          # local: x radial depth, y along groove, z width
        # orient: local y -> groove direction in (tangent, axial) plane
        loc = Location((R_O * math.cos(ang), R_O * math.sin(ang), cz), (0, 0, math.degrees(ang)))
        tilt = Rot(math.degrees(math.atan2(d_ax, d_tg)), 0, 0)   # rotate about local x (radial) so y heads along the groove
        cuts.append(loc * tilt * b)
tread = Compound(children=cuts)
tyre = tyre - tread
# centre-line sipe ring: shallow circumferential groove
tyre -= (Cylinder(R_O + 1, 0.8) - Cylinder(R_O - 0.5, 0.8))

# ---------------- hub (yellow), axis Z; outer face at -Z
hub = Cylinder(R_RIM, 2 * Z_RIM) - Cylinder(R_RIN, 2 * Z_RIM)
hub = hub.chamfer(0.3, None, hub.edges().filter_by(GeomType.CIRCLE))
web = Pos(0, 0, -8.0) * Cylinder(R_RIN + 0.2, 2.0)
with BuildSketch(Plane.XY.offset(-10)) as wn:      # six spoke windows (annular sectors, rounded)
    for k in range(6):
        a0 = math.radians(60 * k + 9); a1 = math.radians(60 * k + 51)
        r0, r1 = 8.2, 19.6
        pts = [(r0 * math.cos(a0 + 0.12), r0 * math.sin(a0 + 0.12))]
        pts += [(r1 * math.cos(a0 + (a1 - a0) * t / 12), r1 * math.sin(a0 + (a1 - a0) * t / 12)) for t in range(13)]
        pts += [(r0 * math.cos(a1 - 0.12), r0 * math.sin(a1 - 0.12))]
        with BuildLine():
            Polyline(*pts, close=True)
        make_face()
win = extrude(wn.sketch, amount=4.0)
try: win = win.fillet(1.0, win.edges().filter_by(Axis.Z))
except Exception as e: print('win fillet', e)
web -= win
hub += web
# spoke ribs on the inner side of each spoke
for k in range(6):
    a = 60 * k + 0.0
    rib = Pos((5.5 + R_RIN) / 2, 0, -7.0 + 1.3) * Box(R_RIN - 5.5 + 0.4, 1.6, 2.6)
    rib = rib.fillet(0.4, rib.edges().group_by(Axis.Z)[-1])
    hub += Rot(0, 0, a) * rib
# centre boss: outer face slightly proud, long inner boss towards the motor
boss = Pos(0, 0, -10.0) * Cylinder(5.6, 15.0, align=(Align.CENTER, Align.CENTER, Align.MIN))
boss = boss.fillet(0.5, boss.edges().group_by(Axis.Z)[-1]).chamfer(0.4, None, boss.edges().group_by(Axis.Z)[0])
hub += boss
# D bore (double flat, open on the inner face), screw hole, outer counterbore
dprof = Circle(2.75) & Rectangle(3.8, 6)
hub -= Pos(0, 0, 5.0) * extrude(dprof, amount=-11.0)
hub -= Cylinder(1.1, 30)
hub -= Pos(0, 0, -10.0) * Cylinder(2.4, 2.0, align=(Align.CENTER, Align.CENTER, Align.MIN))
hub = hub.clean()

R = Rot(-90, 0, 0)     # axis Z -> Y, inner face +Y
tyre = R * tyre; hub = R * hub
tyre.label = 'tyre'; hub.label = 'hub'
asm = Compound(children=[tyre, hub], label='wheel_65mm')
export_step(asm, sys.argv[1])
bb = asm.bounding_box(); print('bbox', bb.min, bb.max, bb.size)
for p in (tyre, hub): print(p.label, round(p.volume, 1), p.is_valid, len(p.solids()))
