"""HC-SR501 PIR motion sensor, board-frame CAD (custom parts; the Fresnel dome facets, KiCad header pins, SOIC-16,
0805 passives and electrolytic cans are added by build_hc_sr501.py).
Board frame: X along the 32 mm side, Y along the 24 mm side, PCB z = 0..1.6, lens on +Z, components on the back (-Z).
Common HC-SR501 figures: PCB 32 x 24 mm, 2 mm mounting holes 28 mm apart, 23 mm lens, ~14.5 mm lens height.
Labels: pcb, lens, pot_body, pot_rotor, tin, reg, diode_glass, diode_band, jumper_yellow, solder.
usage: ~/.venvs/cad/bin/python hc_sr501.py out.step"""
import sys
from build123d import *
L, W, T = 32.0, 24.0, 1.6
PEG = [(sx * 10.2, sy * 10.2) for sx in (-1, 1) for sy in (-1, 1)]
POTS = [(4.2, 7.2), (-4.2, 7.2)]
JUMP = [(13.0, -9.4), (13.0, -6.86), (13.0, -4.32)]
HDR = [(2.54, -9.6), (0.0, -9.6), (-2.54, -9.6)]
REG = (10.8, 6.0); DIODE = (9.8, 1.2)
CAPS = [(-11.8, -5.6, 3.5 * 0.78), (-11.6, 5.6, 3.5 * 0.62)]   # pin 1 offset handled in the build script
MIN = (Align.CENTER, Align.CENTER, Align.MIN)
back = lambda s, x, y: Pos(x, y, 0) * Rot(180, 0, 0) * s      # built z-up on the back face, then turned over

with BuildPart() as pcb:
    Box(L, W, T, align=MIN)
    fillet(pcb.edges().filter_by(Axis.Z), 1.0)
    with Locations(*[(sx * 14.0, 0) for sx in (-1, 1)]): Hole(1.0)
    with Locations(*PEG): Hole(0.85)
    with Locations(*JUMP, *HDR): Hole(0.5)
parts = []
def put(s, lab): s.label = lab; parts.append(s)
put(pcb.part, 'pcb')

# lens base: square flange with rounded corners, short cylindrical skirt (the faceted dome sits on it), 4 split clip pegs
with BuildPart() as base:
    with Locations((0, 0, T)): Box(23.4, 23.4, 1.6, align=MIN)
    fillet(base.edges().filter_by(Axis.Z), 1.6)
    fillet(base.edges().group_by(Axis.Z)[-1], 0.35)
    with Locations((0, 0, T + 1.6)): Cylinder(11.5, 1.4, align=MIN)
put(base.part, 'lens')
for x, y in PEG:
    with BuildPart() as peg:
        with BuildSketch(Plane.XZ):
            with BuildLine():
                Polyline((0, T), (0.75, T), (0.75, -0.25), (1.05, -0.25), (0.5, -1.15), (0, -1.15), close=True)
            make_face()
        revolve(axis=Axis.Z)
        with Locations((0, 0, -0.6)): Box(0.4, 2.4, 1.3, mode=Mode.SUBTRACT)
    put(Pos(x, y, 0) * peg.part, 'lens')

# trimmer pots (RM-065 style): orange body on a square foot, rotor disc with a cross slot and pointer notch, 3 legs
for x, y in POTS:
    with BuildPart() as body:
        Box(6.8, 6.8, 1.3, align=MIN)
        fillet(body.edges().filter_by(Axis.Z), 0.5)
        Cylinder(3.3, 4.4, align=MIN)
        fillet(body.edges().filter_by(GeomType.CIRCLE).group_by(Axis.Z)[-1], 0.3)
        with Locations((0, 0, 4.4)): Cylinder(2.55, 0.7, align=(Align.CENTER, Align.CENTER, Align.MAX), mode=Mode.SUBTRACT)
    with BuildPart() as rotor:
        with Locations((0, 0, 3.7)): Cylinder(2.45, 0.85, align=MIN)
        fillet(rotor.edges().group_by(Axis.Z)[-1], 0.15)
        with Locations((0, 0, 4.55)):
            Box(4.3, 0.7, 1.2, mode=Mode.SUBTRACT); Box(0.7, 4.3, 1.2, mode=Mode.SUBTRACT)
        with Locations((1.9, 1.9, 4.55)): Cylinder(0.3, 0.5, mode=Mode.SUBTRACT)
    put(back(body.part, x, y), 'pot_body'); put(back(rotor.part, x, y), 'pot_rotor')
    for lx, ly in ((-2.5, -3.55), (2.5, -3.55), (0, 3.55)):
        put(back(Pos(lx, ly, 0) * Box(1.0, 0.3, 1.3, align=MIN), x, y), 'tin')

# HT7133 regulator, SOT-89
with BuildPart() as reg:
    Box(4.5, 2.5, 1.5, align=MIN)
    chamfer(reg.edges().group_by(Axis.Z)[-1], 0.12)
put(back(reg.part, *REG), 'reg')
for lx in (-1.5, 0, 1.5):
    put(back(Pos(lx, -1.7, 0) * Box(0.48 if lx else 0.56, 1.1, 0.4, align=MIN), *REG), 'tin')
put(back(Pos(0, 1.65, 0) * Box(1.75, 1.0, 0.4, align=MIN), *REG), 'tin')

# LL4148 glass MELF diode
ax = Plane.YZ
def cyl(r, l, x0): return Pos(x0, 0, 0.8) * Cylinder(r, l, rotation=(0, 90, 0), align=MIN)
put(back(cyl(0.72, 2.5, -1.25), *DIODE), 'diode_glass')
put(back(cyl(0.735, 0.4, 0.55), *DIODE), 'diode_band')
for x0 in (-1.75, 1.25):
    c = cyl(0.8, 0.5, x0); c = fillet(c.edges().filter_by(GeomType.CIRCLE), 0.1)
    put(back(c, *DIODE), 'tin')

# jumper cap on the H pair (pins 2 and 3), gripping ridge, two test windows on top
with BuildPart() as cap:
    with Locations((0, 0, 2.6)): Box(2.44, 5.0, 5.9, align=MIN)
    chamfer(cap.edges().filter_by(Axis.Z), 0.25)
    chamfer(cap.edges().group_by(Axis.Z)[-1], 0.2)
    with Locations((0, -1.27, 8.5), (0, 1.27, 8.5)): Box(0.9, 0.9, 2.4, mode=Mode.SUBTRACT)
    with Locations((1.22, 0, 7.6), (-1.22, 0, 7.6)): Box(0.5, 5.2, 0.5, mode=Mode.SUBTRACT)
jc = ((JUMP[1][0] + JUMP[2][0]) / 2, (JUMP[1][1] + JUMP[2][1]) / 2)
put(back(cap.part, *jc), 'jumper_yellow')

# solder fillets on the lens side where the jumper pins come through (outside the lens base)
for x, y in JUMP:
    with BuildPart() as sj:
        with BuildSketch(Plane.XZ):
            with BuildLine():
                Polyline((0, T), (0.9, T), (0.9, T + 0.03), (0.36, T + 0.75), (0, T + 0.75), close=True)
            make_face()
        revolve(axis=Axis.Z)
    put(Pos(x, y, 0) * sj.part, 'solder')
export_step(Compound(children=parts, label='hc_sr501'), sys.argv[1])
print('bbox', Compound(parts).bounding_box())
