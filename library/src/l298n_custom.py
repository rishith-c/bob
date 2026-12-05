"""L298N module custom geometry (build123d): PCB with M3 holes, ST Multiwatt15 vertical package (epoxy body,
copper tab with mounting hole and side notches, 15 staggered formed leads), black finned extruded heat sink,
M3 pan-head screw + hex nut, KF301-style blue 5.0 mm screw terminals (rising-clamp cage, combi screw, pins),
jumper caps (ribbed grip), solder fillets under the board. Frame: see l298n_layout.py.
usage: ~/.venvs/cad/bin/python l298n_custom.py out.step"""
import sys, os, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from build123d import *
import l298n_layout as L

def lab(shapes, name):
    c = Compound(shapes if isinstance(shapes, list) else [shapes]); c.label = name; return c

# ---------------- PCB
with BuildPart() as pcb:
    with Locations((L.BW / 2, L.BH / 2, -L.T / 2)):
        Box(L.BW, L.BH, L.T)
    fillet(pcb.edges().filter_by(Axis.Z), 0.8)
    with Locations(*[(x, y, -L.T / 2) for x, y in L.HOLES]):
        Cylinder(1.6, L.T, mode=Mode.SUBTRACT)
    chamfer(pcb.edges().filter_by(GeomType.CIRCLE), 0.12)

# ---------------- Multiwatt15
CX = L.CX
with BuildPart() as body:
    with Locations((CX, (L.CHIP_Y0 + L.TAB_Y0) / 2, (L.CHIP_Z0 + L.CHIP_Z1) / 2)):
        Box(19.6, L.TAB_Y0 - L.CHIP_Y0, L.CHIP_Z1 - L.CHIP_Z0)
    chamfer(body.edges().filter_by(Axis.X).group_by(Axis.Y)[0], 0.45)
    fillet(body.edges().filter_by(Axis.Z).group_by(Axis.Y)[0], 0.35)
    # two ejector-pin dimples on the front face
    for dx in (-6.2, 6.2):
        with Locations(Plane.XZ.offset(-L.CHIP_Y0).shift_origin((CX + dx, L.CHIP_Y0, L.CHIP_Z0 + 2.3))):
            Cylinder(0.75, 0.16, align=(Align.CENTER, Align.CENTER, Align.MIN), mode=Mode.SUBTRACT)
with BuildPart() as tab:
    with BuildSketch(Plane.XZ.offset(-L.TAB_Y1)):
        with Locations((CX, (L.CHIP_Z0 + L.TAB_Z1) / 2)):
            Rectangle(20.2, L.TAB_Z1 - L.CHIP_Z0)
    extrude(amount=L.TAB_Y1 - L.TAB_Y0)
    fillet(tab.edges().filter_by(Axis.Y).group_by(Axis.Z)[-1], 1.8)
    for sx in (-1, 1):   # the side notches of the tab
        with Locations((CX + sx * 10.1, (L.TAB_Y0 + L.TAB_Y1) / 2, 16.6)):
            Cylinder(0.85, 3, rotation=(90, 0, 0), mode=Mode.SUBTRACT)
    with Locations((CX, (L.TAB_Y0 + L.TAB_Y1) / 2, L.HOLE_Z)):
        Cylinder(1.88, 3, rotation=(90, 0, 0), mode=Mode.SUBTRACT)
    chamfer(tab.edges().group_by(Axis.Y)[0].filter_by(GeomType.CIRCLE), 0.15)
tabp = tab.part - body.part

def lead(x, yrow):
    dy = yrow - L.EXIT_Y
    a = Box(1.0, 0.5, 1.3).translate((x, L.EXIT_Y, L.CHIP_Z0 - 0.65))
    seg = math.hypot(dy, 1.0)
    ang = math.degrees(math.atan2(dy, 1.0))
    b = Box(0.66, 0.5, seg + 0.4).rotate(Axis.X, ang).translate((x, L.EXIT_Y + dy / 2, L.CHIP_Z0 - 1.3 - 0.5))
    c = Box(0.66, 0.5, 2.3 - 0.3 + L.T + 1.4).translate((x, yrow, (2.3 - 0.25 - L.T - 1.4) / 2))
    lt = Solid.make_loft([Wire.make_rect(0.66, 0.5, Plane.XY.offset(-L.T - 1.4).move(Location((x, yrow, 0)))),
                          Wire.make_rect(0.3, 0.3, Plane.XY.offset(-L.T - 1.75).move(Location((x, yrow, 0))))])
    return a.fuse(b, c, lt).clean()
leads = [lead(x, y) for x, y in L.chip_leads()]

# ---------------- heat sink (extrusion: plate against the tab, 3 + 3 fins, a wide centre channel for the nut)
fins = [11.0, 14.3, 17.6, 25.4, 28.7, 32.0]
with BuildPart() as hs:
    with BuildSketch(Plane.XY.offset(L.HS_Z0)):
        with Locations((CX, (L.TAB_Y1 + L.TAB_Y1 + 2.5) / 2)):
            Rectangle(L.HS_X1 - L.HS_X0, 2.5)
        with Locations(*[(fx, (L.TAB_Y1 + 2.3 + L.HS_Y1) / 2) for fx in fins]):
            Rectangle(1.5, L.HS_Y1 - L.TAB_Y1 - 2.3)
    extrude(amount=L.HS_Z1 - L.HS_Z0)
    try: fillet(hs.edges().filter_by(Axis.Z).group_by(Axis.Y)[-1], 0.6)       # rounded fin tips
    except Exception as e: print('fin tip fillet', e)
    try: fillet(hs.edges().filter_by(Axis.Z).filter_by_position(Axis.Y, L.TAB_Y1 + 2.4, L.TAB_Y1 + 2.6), 0.3)  # fin roots
    except Exception as e: print('root fillet', e)
    try: fillet(hs.edges().filter_by(Axis.Z).group_by(Axis.Y)[0], 0.5)
    except Exception as e: print('plate fillet', e)
    try: chamfer(hs.edges().group_by(Axis.Z)[-1], 0.25)
    except Exception as e: print('top chamfer', e)
    with Locations((CX, L.TAB_Y1 + 1.25, L.HOLE_Z)):
        Cylinder(1.65, 3, rotation=(90, 0, 0), mode=Mode.SUBTRACT)

# ---------------- M3 pan-head cross screw from the chip side, nut in the heat sink channel
def along_y(s, y):   # built along +Z from z=0 -> axis along +Y starting at y
    return s.rotate(Axis.X, -90).translate((CX, y, L.HOLE_Z))
with BuildPart() as scr:
    Cylinder(2.8, 1.75, align=(Align.CENTER, Align.CENTER, Align.MIN))
    fillet(scr.edges().group_by(Axis.Z)[-1], 0.9)
    with Locations((0, 0, 1.75)):
        Box(0.7, 3.0, 2.2, mode=Mode.SUBTRACT); Box(3.0, 0.7, 2.2, mode=Mode.SUBTRACT)
    Cylinder(1.45, 7.4, align=(Align.CENTER, Align.CENTER, Align.MAX))
    chamfer(scr.edges().group_by(Axis.Z)[0], 0.3)
screw = along_y(scr.part.mirror(Plane.XY), 0).translate((0, L.TAB_Y0, 0))
with BuildPart() as nut:
    with BuildSketch():
        RegularPolygon(5.5 / math.sqrt(3), 6)
    extrude(amount=2.4)
    with BuildPart(mode=Mode.INTERSECT):
        Cone(3.6, 2.4, 2.4, align=(Align.CENTER, Align.CENTER, Align.MIN))
    Cylinder(1.5, 3, mode=Mode.SUBTRACT)
nutp = along_y(nut.part, 0).translate((0, L.TAB_Y1 + 2.5, 0))

# ---------------- KF301-style screw terminal pole (local: pin at origin, wire entry towards -y)
Y0, Y1, H, EZ = L.TB_Y0, L.TB_Y1, L.TB_H, L.TB_ENTRY_Z
SY = -0.5   # screw axis
with BuildPart() as pole:
    with BuildSketch(Plane.YZ):
        Polygon((Y0, 0), (Y1, 0), (Y1, 6.4), (2.0, H), (Y0 + 0.6, H), (Y0, H - 0.6), align=None)
    extrude(amount=2.47, both=True)
    try: fillet(pole.edges().filter_by(Axis.X), 0.25)
    except Exception as e: print('pole fillet', e)
    try: fillet(pole.edges().filter_by(Axis.X, reverse=True).group_by(Axis.X)[0] + pole.edges().filter_by(Axis.X, reverse=True).group_by(Axis.X)[-1], 0.12)
    except Exception as e: print('pole side fillet', e)
    with Locations((0, SY, H)):
        Cylinder(2.05, H - 6.9, align=(Align.CENTER, Align.CENTER, Align.MAX), mode=Mode.SUBTRACT)
    with Locations((0, Y0 + 3.2, EZ)):
        Box(3.3, 6.4, 3.4, mode=Mode.SUBTRACT)
    with Locations((0, Y0, EZ)):
        Box(3.9, 0.6, 4.0, mode=Mode.SUBTRACT)          # lead-in chamfer step around the entry
    # the interlock rib/groove on each side face and a stand-off foot
    with Locations((2.47, 1.0, 3.0)):
        Box(0.3, 1.2, 6.0, mode=Mode.SUBTRACT)
    with Locations((0, Y1 - 0.6, 0.15)):
        Box(4.94, 1.2, 0.3, mode=Mode.SUBTRACT)
with BuildPart() as cage:      # rising clamp: a hollow box the wire enters, the screw pulls it up
    with Locations((0, SY - 0.2, EZ)):
        Box(3.0, 3.8, 3.1)
        Box(2.4, 4.0, 2.4, mode=Mode.SUBTRACT)
    with Locations((0, SY, EZ + 1.55)):
        Cylinder(1.35, 0.6, mode=Mode.SUBTRACT)
with BuildPart() as tscrew:
    with Locations((0, SY, EZ + 1.2)):
        Cylinder(1.25, 7.5 - EZ - 1.2, align=(Align.CENTER, Align.CENTER, Align.MIN))
    with Locations((0, SY, 7.5)):
        Cylinder(1.95, 1.2, align=(Align.CENTER, Align.CENTER, Align.MIN))
    fillet(tscrew.edges().group_by(Axis.Z)[-1], 0.3)
    with Locations((0, SY, 8.7)):
        Box(4.2, 0.55, 1.2, mode=Mode.SUBTRACT)
        Box(0.55, 2.4, 1.2, mode=Mode.SUBTRACT)
with BuildPart() as tpin:
    with Locations((0, 0, 0.6)):
        Cylinder(0.5, L.T + 1.8 + 0.6, align=(Align.CENTER, Align.CENTER, Align.MAX))
    chamfer(tpin.edges().group_by(Axis.Z)[0], 0.25)

tb_body, tb_screw, tb_metal, tb_pin = [], [], [], []
for _, n, (tx, ty), rot, _l in L.TERMS:
    for k in range(n):
        loc = Location((tx, ty, 0), (0, 0, 1), rot) * Location((5.0 * k, 0, 0))
        tb_body.append(loc * pole.part); tb_screw.append(loc * tscrew.part)
        tb_metal.append(loc * cage.part); tb_pin.append(loc * tpin.part)

# ---------------- jumper caps (2.54 shunt, grip ribs on the long faces)
with BuildPart() as jc:
    with Locations((0, 0, 2.62 + 3.1)):
        Box(5.0, 2.5, 6.2)
    fillet(jc.edges().filter_by(Axis.Z), 0.3)
    chamfer(jc.edges().group_by(Axis.Z)[-1], 0.2)
    for sx in (-1.27, 1.27):
        with Locations((sx, 0, 2.62)):
            Box(1.05, 1.05, 2 * 5.0, mode=Mode.SUBTRACT)
    for sy in (-1, 1):
        for z in (4.1, 5.0, 5.9):
            with Locations((0, sy * 1.25, z)):
                Box(3.6, 0.16, 0.22, mode=Mode.SUBTRACT)
jumpers = []
for x, y, rot in L.JUMPERS:
    loc = Location((x, y, 0), (0, 0, 1), rot)
    jumpers.append(loc * jc.part)

# ---------------- solder fillets under the board
sol = [Solid.make_cone(d / 2 * 0.85, 0.42, 0.7, Plane.XY.offset(-L.T).rotated((180, 0, 0))).translate((x, y, 0))
       for x, y, d in L.tht_pins()]

out = [lab(pcb.part, 'pcb'), lab(body.part, 'chip_body'), lab(tabp, 'chip_tab'), lab(leads, 'chip_lead'),
       lab(hs.part, 'heatsink'), lab(screw, 'screw'), lab(nutp, 'nut'), lab(tb_body, 'tb_body'),
       lab(tb_screw, 'tb_screw'), lab(tb_metal, 'tb_cage'), lab(tb_pin, 'tb_pin'), lab(jumpers, 'jumper'),
       lab(sol, 'solder')]
export_step(Compound(children=out, label='l298n_custom'), sys.argv[1])
for o in out: print(o.label, round(o.volume, 1), o.bounding_box().min, o.bounding_box().max)
