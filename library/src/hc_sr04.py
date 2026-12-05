"""HC-SR04 ultrasonic ranging module, board-frame CAD (the build script turns it upright).
Datasheet envelope (ElecFreaks / AccuDIY HC-SR04 manual): 45 x 20 x 15 mm. PCB 1.6 mm FR4. Transducers: 40 kHz open
type, 16 mm diameter x 12 mm can (TCT40-16 class), centres 26 mm apart (derived from the envelope: 45 mm board,
16 mm cans, ~1.5 mm edge margin), crimped rim, recessed woven mesh, felt behind. Mounting holes: 4 x 2.2 mm on a
42 x 17 mm pattern (measured figure, SparkFun forum). Header, crystal and back-side chips come from KiCad models in the
build script.
Board frame: X along the board (45), Y up the board (20), Z out of the front face; PCB z = 0..1.6. Units mm.
Labels: pcb, can, mesh, felt.
usage: ~/.venvs/cad/bin/python hc_sr04.py out.step"""
import sys
from build123d import *
L, W, T = 45.0, 20.0, 1.6
CX, CY = 13.0, 0.6            # transducer centres at x = +/-13, slightly above the board centre
R, H, STAND = 8.0, 12.0, 0.4
TPINS = [(sx * (CX + 5.3), CY + sy * 2.5) for sx in (-1, 1) for sy in (-1, 1)]

with BuildPart() as pcb:
    Box(L, W, T, align=(Align.CENTER, Align.CENTER, Align.MIN))
    fillet(pcb.edges().filter_by(Axis.Z), 0.6)
    with Locations(*[(sx * 21.0, sy * 8.5) for sx in (-1, 1) for sy in (-1, 1)]):
        Hole(1.1)
    with Locations(*TPINS):                   # transducer leads (outboard of the back-side chips)
        Hole(0.5)

def transducer(x):
    # aluminium can: straight wall, rolled-in rim at the top, all one revolved profile (z from the board face)
    z0 = T + STAND
    with BuildPart() as can:
        with BuildSketch(Plane.XZ) as s:
            with BuildLine():
                Polyline((0.0, z0), (R, z0), (R, z0 + H - 0.6), (R - 0.35, z0 + H), (R - 1.05, z0 + H),
                         (R - 1.25, z0 + H - 0.35), (R - 1.25, z0 + H - 1.2), (0.0, z0 + H - 1.2), close=True)
            make_face()
        revolve(axis=Axis.Z)
        fillet(can.edges().filter_by(GeomType.CIRCLE).group_by(SortBy.RADIUS)[-1].group_by(Axis.Z)[0], 0.25)
    # recessed mesh disc (sits 0.9 below the rim top) and the dark felt just behind it
    mesh = Pos(0, 0, z0 + H - 0.95) * Cylinder(R - 1.25, 0.08, align=(Align.CENTER, Align.CENTER, Align.MIN))
    felt = Pos(0, 0, z0 + H - 1.2) * Cylinder(R - 1.25, 0.2, align=(Align.CENTER, Align.CENTER, Align.MIN))
    return [Pos(x, CY, 0) * s_ for s_ in (can.part, mesh, felt)]

parts = [pcb.part]; pcb.part.label = 'pcb'
for x in (-CX, CX):
    c, m, f = transducer(x)
    c.label, m.label, f.label = 'can', 'mesh', 'felt'
    parts += [c, m, f]
for x, y in TPINS:   # lead tails with solder fillets on the back
    with BuildPart() as sj:
        with BuildSketch(Plane.XZ) as sk:
            with BuildLine():
                Polyline((0, -1.3), (0.3, -1.3), (0.3, -0.55), (0.85, -0.02), (0.85, 0.0), (0, 0.0), close=True)
            make_face()
        revolve(axis=Axis.Z)
    j = Pos(x, y, 0) * sj.part; j.label = 'solder'; parts.append(j)
export_step(Compound(children=parts, label='hc_sr04'), sys.argv[1])
print('bbox', Compound(parts).bounding_box().size)
