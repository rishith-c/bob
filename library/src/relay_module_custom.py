"""1-channel relay module custom geometry (build123d): PCB with 3 mm holes, Songle SRD relay cube (rounded shell,
vent nib, gate mark, stand-off feet, 5 tinned blades), KF301-style blue 5.0 mm 3-way screw terminal (rising-clamp
cage, combi screw, open wire entry, pin), PC817 DIP-4 body with formed leads, solder fillets under the board.
Frame: see relay_module_layout.py. usage: ~/.venvs/cad/bin/python relay_module_custom.py out.step"""
import sys, os, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from build123d import *
import relay_module_layout as L

def lab(shapes, name):
    c = Compound(shapes if isinstance(shapes, list) else [shapes]); c.label = name; return c

# ---------------- PCB
with BuildPart() as pcb:
    with Locations((L.BW / 2, L.BH / 2, -L.T / 2)):
        Box(L.BW, L.BH, L.T)
    fillet(pcb.edges().filter_by(Axis.Z), 1.0)
    with Locations(*[(x, y, -L.T / 2) for x, y in L.HOLES]):
        Cylinder(1.5, L.T, mode=Mode.SUBTRACT)
    chamfer(pcb.edges().filter_by(GeomType.CIRCLE), 0.1)

# ---------------- relay
with BuildPart() as rel:
    with Locations((L.RX, L.RY, L.RZ0 + L.RH / 2)):
        Box(L.RL, L.RW, L.RH)
    fillet(rel.edges().filter_by(Axis.Z), 0.9)
    fillet(rel.edges().group_by(Axis.Z)[-1], 0.7)
    chamfer(rel.edges().group_by(Axis.Z)[0], 0.25)
    # vent nib (snapped off after sealing) on the top, near a corner
    with Locations((L.RX - L.RL / 2 + 2.6, L.RY + L.RW / 2 - 2.4, L.RZ0 + L.RH)):
        Cylinder(0.95, 0.45, align=(Align.CENTER, Align.CENTER, Align.MIN))
        Cylinder(0.4, 0.75, align=(Align.CENTER, Align.CENTER, Align.MIN))
    # moulding gate mark on the back long side, ejector mark on the front
    with Locations((L.RX + 4.0, L.RY + L.RW / 2, L.RZ0 + 5.0)):
        Cylinder(1.3, 0.24, rotation=(90, 0, 0), mode=Mode.SUBTRACT)
    with Locations((L.RX - 4.0, L.RY - L.RW / 2, L.RZ0 + 10.0)):
        Cylinder(1.6, 0.2, rotation=(90, 0, 0), mode=Mode.SUBTRACT)
    # stand-off feet
    with Locations(*[(L.RX + sx * (L.RL / 2 - 1.6), L.RY + sy * (L.RW / 2 - 1.6), L.RZ0 / 2) for sx in (-1, 1) for sy in (-1, 1)]):
        Box(1.4, 1.4, L.RZ0 + 0.02)
rel_base = Box(L.RL - 1.6, L.RW - 1.6, 0.3).translate((L.RX, L.RY, L.RZ0 + 0.05))      # epoxy-sealed base, seen in the gap
def blade(x, y, along_x):
    w, t = (1.1, 0.5) if along_x else (0.5, 1.1)
    b = Box(w, t, L.RZ0 + L.T + 1.9).translate((x, y, (L.RZ0 - L.T - 1.9) / 2))
    tip = Solid.make_loft([Wire.make_rect(w, t, Plane.XY.offset(-L.T - 1.9).move(Location((x, y, 0)))),
                           Wire.make_rect(w * 0.55, t * 0.55, Plane.XY.offset(-L.T - 2.3).move(Location((x, y, 0))))])
    return b.fuse(tip).clean()
blades = [blade(x, y, nm in ('COM',)) for nm, (x, y) in L.RELAY_PINS.items()]

# ---------------- KF301-style screw terminal pole (local: pin at origin, wire entry towards -y)
Y0, Y1, H, EZ = L.TB_Y0, L.TB_Y1, L.TB_H, L.TB_ENTRY_Z
SY = -0.5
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
        Box(3.9, 0.6, 4.0, mode=Mode.SUBTRACT)
    with Locations((2.47, 1.0, 3.0)):
        Box(0.3, 1.2, 6.0, mode=Mode.SUBTRACT)
    with Locations((0, Y1 - 0.6, 0.15)):
        Box(4.94, 1.2, 0.3, mode=Mode.SUBTRACT)
with BuildPart() as cage:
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
(tx, ty), rot, names = L.TERM
for k in range(len(names)):
    loc = Location((tx, ty, 0), (0, 0, 1), rot) * Location((5.0 * k, 0, 0))
    tb_body.append(loc * pole.part); tb_screw.append(loc * tscrew.part)
    tb_metal.append(loc * cage.part); tb_pin.append(loc * tpin.part)

# ---------------- PC817 DIP-4
sx_, sy_, z0, z1 = L.OPTO_BODY
with BuildPart() as opto:
    with Locations((L.OX, L.OY, (z0 + z1) / 2)):
        Box(sx_, sy_, z1 - z0)
    chamfer(opto.edges().group_by(Axis.Z)[-1], 0.35)
    chamfer(opto.edges().group_by(Axis.Z)[0], 0.25)
ZL = 2.3
def olead(x, y):
    s = 1 if x > L.OX else -1
    a = Box(0.75, 1.2, 0.25).translate((x - s * 0.25, y, ZL))                     # out of the body side
    b = Box(0.25, 1.2, ZL - 0.7).translate((x, y, (ZL + 0.7) / 2))                 # shoulder, bent down
    c = Box(0.25, 0.5, 0.7 + L.T + 1.3).translate((x, y, (0.7 - L.T - 1.3) / 2))    # narrow tail through the board
    return a.fuse(b, c).clean()
oleads = [olead(x, y) for x, y in L.opto_pins()]

# ---------------- solder fillets under the board
sol = [Solid.make_cone(d / 2 * 0.85, 0.42, 0.7, Plane.XY.offset(-L.T).rotated((180, 0, 0))).translate((x, y, 0))
       for x, y, d in L.tht_pins()]

out = [lab(pcb.part, 'pcb'), lab(rel.part, 'relay_body'), lab(rel_base, 'relay_base'), lab(blades, 'relay_pin'),
       lab(tb_body, 'tb_body'), lab(tb_screw, 'tb_screw'), lab(tb_metal, 'tb_cage'), lab(tb_pin, 'tb_pin'),
       lab(opto.part, 'opto_body'), lab(oleads, 'opto_lead'), lab(sol, 'solder')]
export_step(Compound(children=out, label='relay_module_custom'), sys.argv[1])
for o in out: print(o.label, round(o.volume, 1), o.bounding_box().min, o.bounding_box().max)
