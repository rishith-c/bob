"""Yellow TT DC gear motor (1:48, plastic gears, double output shaft), modelled to the Adafruit 3777 CAD envelope
(Adafruit_CAD_Parts, MIT) and common TT datasheet numbers: gearbox 22.5 x 18.8 mm, ~70 mm long with the end tab,
output shaft 5.4 mm with 3.7 mm double flats, M3 through-holes 17.6 mm apart, 130-size flat-can motor held by a
white plastic strap, solder tabs at the end cap.
STEP frame: mm, Z up. Output shaft axis = Y through the origin, motor axis = X (motor towards -X), gearbox width = Z.
Labels carry the material class. Leads are generated as tubes by build_tt_motor.py (path in <out>_lead.json).
Run: ~/.venvs/cad/bin/python tt_motor.py out.step"""
import sys, json, os, math
from build123d import *

HW, HT = 11.25, 9.4            # gearbox half width (Z), half thickness (Y)
X_SH, X_BLK0, X_CR0 = 11.25, -25.8, -36.8   # shaft-end face, block/cradle step, cradle end
R_CR, CR_T = 11.25, 8.6        # cradle radius about the motor axis, cradle half thickness
X_CAN1, X_CAP1 = -45.4, -49.5  # can end / end-cap rear face
CAN_R, CAN_F = 10.0, 7.5       # 130 can radius / half across-flats
SH_R, SH_F, SH_L = 2.7, 1.85, 18.3
MH_X, MH_Z, MH_R = -20.6, 8.8, 1.6

def yslab(face_sk, y0, y1):
    return extrude(Plane.XZ.offset(-y0) * face_sk, amount=y1 - y0, dir=(0, 1, 0))

# ---------------- gearbox (two halves split at y = 0)
blk_sk = Pos((X_SH + X_BLK0) / 2, 0) * Rectangle(X_SH - X_BLK0, 2 * HW)
blk_sk = fillet(blk_sk.vertices().filter_by_position(Axis.X, X_SH - 0.1, X_SH + 0.1), 4.0)
def half(sgn):
    y0, y1 = (0.0, HT) if sgn > 0 else (-HT, 0.0)
    with BuildPart() as p:
        with BuildSketch(Plane.XZ.offset(-y0)):
            add(blk_sk)
        extrude(amount=y1 - y0, dir=(0, 1, 0))
        outer = p.faces().filter_by(Axis.Y).sort_by(Axis.Y)[-1 if sgn > 0 else 0]
        try: fillet(outer.edges(), 0.7)
        except Exception as e: print('fillet blk', e)
        # cradle: cylinder about the motor axis, flats at +-CR_T
        with Locations(Location((X_CR0, 0, 0), (0, 90, 0))):
            Cylinder(R_CR, X_BLK0 - X_CR0 + 0.5, align=(Align.CENTER, Align.CENTER, Align.MIN))
        with Locations(((X_CR0 + X_BLK0) / 2, -30 + (CR_T if sgn > 0 else -CR_T) + (30 if sgn < 0 else 0) - (0 if sgn > 0 else 30) + (30 if sgn < 0 else 0), 0)):
            pass
    g = p.part
    # trim the cradle to its own half + flats
    keep = Pos((X_CR0 + X_BLK0) / 2 - 0.25, (CR_T / 2) * sgn, 0) * Box(X_BLK0 - X_CR0 + 0.5, CR_T, 2 * R_CR + 2)
    cut_zone = Pos((X_CR0 + X_BLK0) / 2 - 0.25 - 0.01, 0, 0) * Box(X_BLK0 - X_CR0 + 0.48, 40, 40)
    cr = (g & cut_zone) & keep
    g = (g - cut_zone) + cr
    try: g = g.fillet(0.5, g.edges().filter_by(Axis.X).filter_by_position(Axis.X, X_CR0 - 0.1, X_BLK0 + 0.6, inclusive=(True, True)).filter_by_position(Axis.Y, sgn * CR_T - 0.05 if sgn > 0 else -CR_T - 0.05, sgn * CR_T + 0.05 if sgn > 0 else -CR_T + 0.05))
    except Exception as e: print('fillet cradle', e)
    # motor bore (can sits inside the cradle)
    g -= Location((X_CR0 - 0.1, 0, 0), (0, 90, 0)) * extrude(Circle(CAN_R + 0.1) & Rectangle(2 * CAN_R + 2, 2 * CAN_F + 0.2), amount=8.0)
    # split-line groove, 0.25 mm each side of the joint
    edge_y = 0.12 * sgn
    core = (Pos((X_SH + X_BLK0) / 2, edge_y, 0) * Box(X_SH - X_BLK0 - 0.5, 0.24, 2 * HW - 0.5)) + \
           (Location((X_CR0 - 1, edge_y, 0), (0, 90, 0)) * Cylinder(R_CR - 0.25, X_BLK0 - X_CR0 + 1.2, align=(Align.CENTER, Align.CENTER, Align.MIN)))
    g -= (Pos(-10, edge_y, 0) * Box(70, 0.24, 30)) - core
    # shaft bore, mounting holes (chamfered), end-tab hole
    g -= Pos(0, 0, 0) * Rot(90, 0, 0) * Cylinder(SH_R + 0.15, 30)
    for z in (-MH_Z, MH_Z):
        g -= Pos(MH_X, 0, z) * Rot(90, 0, 0) * Cylinder(MH_R, 30)
        g -= Pos(MH_X, sgn * HT, z) * Rot(-90 * sgn, 0, 0) * Cone(MH_R, MH_R + 0.5, 1.0, align=(Align.CENTER, Align.CENTER, Align.MAX))
    # shaft boss ring on the outer face
    ring = Cylinder(4.3, 0.7, align=(Align.CENTER, Align.CENTER, Align.MIN)) - Cylinder(SH_R + 0.4, 0.7, align=(Align.CENTER, Align.CENTER, Align.MIN))
    ring = ring.fillet(0.25, ring.edges().filter_by(GeomType.CIRCLE).group_by(Axis.Z)[-1])
    g += (Pos(0, HT, 0) * Rot(-90, 0, 0) * ring) if sgn > 0 else (Pos(0, -HT, 0) * Rot(90, 0, 0) * ring)
    # ejector-pin marks (shallow), one gate mark
    for (x, z) in ((-6.0, 6.5), (-6.0, -6.5), (5.5, 6.8), (5.5, -6.8), (-16.0, 0.0)):
        g -= Pos(x, sgn * HT, z) * Rot(90, 0, 0) * Cylinder(1.1, 0.16)
    # motor-strap lugs on the cradle flat (ramped hooks)
    lug = Pos(-33.0, sgn * (CR_T + 0.35), 0) * Box(2.2, 1.2, 3.0)
    lug = lug.chamfer(0.7, None, lug.edges().filter_by(Axis.Z).filter_by_position(Axis.X, -34.2, -34.0).filter_by_position(Axis.Y, *sorted((sgn * (CR_T + 0.9), sgn * (CR_T + 1.0)))))
    g += lug
    return g

hA = half(+1); hB = half(-1)
for h in (hA, hB):
    for so in h.solids(): print('half solid', round(so.volume, 1), so.bounding_box().min, so.bounding_box().max)
# locating peg on the -Y face, below the shaft (towards the motor)
peg = Cylinder(2.0, 1.5, align=(Align.CENTER, Align.CENTER, Align.MIN))
peg = chamfer(peg.edges().group_by(Axis.Z)[-1], 0.35)
hB += Pos(-11.25, -HT, 0) * Rot(90, 0, 0) * peg
# end tab with a hole (single, centred on the split, part of half A)
with BuildPart() as tab:
    with BuildSketch(Plane.XZ.offset(-1.4)):
        with Locations((13.6, 0)): Circle(2.6)
        with Locations((10.8, 0)): Rectangle(5.6, 5.2)
        with Locations((13.6, 0)): Circle(1.5, mode=Mode.SUBTRACT)
    extrude(amount=2.8, dir=(0, 1, 0))
    try: fillet(tab.edges().filter_by(Axis.Y).filter_by_position(Axis.X, 11.3, 20), 0.3)
    except Exception: pass
hA += tab.part

# ---------------- output shaft (white POM), double flats both ends, centre screw holes
J0 = HT + 1.1   # round journal out to here, double flats beyond
dprof = Circle(SH_R) & Rectangle(2 * SH_F, 2 * SH_R + 1)
shaft = Rot(90, 0, 0) * Cylinder(SH_R, 2 * J0)
for s in (-1, 1):
    end = Plane.XZ.offset(-s * (J0 - 0.01)) * dprof
    e = extrude(end, amount=SH_L - J0 + 0.01, dir=(0, s, 0))
    e = e.chamfer(0.3, None, e.edges().filter_by_position(Axis.Y, *sorted((s * SH_L - 0.01, s * SH_L + 0.01))))
    e -= Pos(0, s * SH_L, 0) * Rot(90, 0, 0) * Cylinder(0.95, 15.6)
    shaft = shaft.fuse(e)
shaft = shaft.clean()

# ---------------- motor: steel can, end cap, bushing, terminals
prof = Circle(CAN_R) & Rectangle(2 * CAN_R + 2, 2 * CAN_F)
can = Location((X_CAN1, 0, 0), (0, 90, 0)) * extrude(prof, amount=X_CR0 + 6.0 - X_CAN1)
can = can.fillet(0.45, can.edges().group_by(Axis.X)[0])
# crimp tabs on the flats and two punched dimples on the round
for s in (-1, 1):
    can += Pos(X_CAN1 - 0.35, s * (CAN_F + 0.05), 0) * Box(1.6, 0.25, 2.6)
cap_prof = Circle(CAN_R - 0.25) & Rectangle(2 * CAN_R, 2 * CAN_F - 0.5)
cap = Location((X_CAP1, 0, 0), (0, 90, 0)) * extrude(cap_prof, amount=X_CAN1 - X_CAP1)
try: cap = cap.fillet(0.6, cap.edges().group_by(Axis.X)[0])
except Exception as e: print('cap fillet', e)
cap += Location((X_CAP1, 0, 0), (0, -90, 0)) * Cylinder(2.6, 1.3, align=(Align.CENTER, Align.CENTER, Align.MIN))
for s in (-1, 1):   # vent slots and terminal insulator blocks
    cap -= Pos(X_CAP1, s * 3.6, 0) * Box(0.6, 1.4, 5.0)
    cap += Pos(X_CAP1 - 0.5, 0, s * 6.3) * Box(1.0, 3.4, 3.2)
cap = cap.clean()
bush = Location((X_CAP1 - 1.3, 0, 0), (0, -90, 0)) * Cylinder(1.05, 0.8, align=(Align.CENTER, Align.CENTER, Align.MIN))
bush = bush.fillet(0.25, bush.edges().group_by(Axis.X)[0])
terms = []
for s in (-1, 1):
    with BuildPart() as t:
        with BuildSketch(Plane.XZ):
            with Locations((X_CAP1 - 2.0, s * 6.3)):
                RectangleRounded(4.0, 2.2, 0.6)
            with Locations((X_CAP1 - 2.6, s * 6.3)):
                Circle(0.55, mode=Mode.SUBTRACT)
        extrude(amount=0.3, both=True)
    terms.append(t.part)
# solder joints: a flattened blob wetting each tab around the hole
blobs = []
for s in (-1, 1):
    blobs.append(Pos(X_CAP1 - 2.55, 0, s * 6.3) * scale(Sphere(1.0), by=(1.15, 0.62, 0.95)))

# ---------------- white motor strap (U clip over the end cap, hooked on the cradle lugs)
with BuildPart() as st:
    with BuildSketch(Plane.XY.offset(-3.5)):
        with Locations(((-50.3 - 30.6) / 2, 0)): Rectangle(50.3 - 30.6, 2 * (CR_T + 0.7))
        with Locations(((-49.6 - 30.0) / 2, 0)): Rectangle(49.6 - 30.0, 2 * CR_T, mode=Mode.SUBTRACT)
    extrude(amount=7.0)
    try: fillet(st.edges().filter_by(Axis.Z).filter_by_position(Axis.X, -50.4, -50.2), 0.6)
    except Exception as e: print('strap fillet', e)
    with Locations(Location((-49.0, 0, 0), (0, 90, 0))):
        Cylinder(2.8, 3.0, mode=Mode.SUBTRACT)
    for s in (-1, 1):
        with Locations((-33.0, s * (CR_T + 0.35), 0)):
            Box(2.6, 2.0, 3.4, mode=Mode.SUBTRACT)
    try: fillet(st.edges().filter_by(Axis.Z).filter_by_position(Axis.X, -31.0, -30.5), 0.3)
    except Exception: pass
strap = st.part

def lab(s, l):
    s.label = l; return s
parts = [lab(hA, 'gear_a'), lab(hB, 'gear_b'), lab(shaft, 'shaft'), lab(can, 'can'), lab(cap, 'endcap'), lab(bush, 'bushing'),
         lab(strap, 'strap')] + [lab(t, 'terminal') for t in terms] + [lab(b, 'solder') for b in blobs]
asm = Compound(children=parts, label='tt_motor')
export_step(asm, sys.argv[1])
bb = asm.bounding_box(); print('bbox', bb.min, bb.max, 'size', bb.size)
for p in parts: print(p.label, round(p.volume, 1), p.is_valid, len(p.solids()))

# lead centrelines: out of each tab, down to the desk, then side by side away from the motor
Z0 = -HW + 0.62
lead = {}
for cls, s, yo in (('wire_red', 1, 1.0), ('wire_black', -1, -1.0)):
    zt = s * 6.3; x0 = X_CAP1 - 2.55
    pts = [(x0, 0.0, zt), (x0 - 2.0, 0.0, zt), (x0 - 4.6, yo * 0.8, zt - 0.5 * s),
           (x0 - 6.4, yo * 1.6, zt * 0.45 - 2.5), (x0 - 7.4, yo * 1.9, Z0 + 2.4), (x0 - 10.0, yo * 1.9, Z0 + 0.3), (x0 - 13.5, yo * 1.7, Z0)]
    pts += [(x0 - 13.5 - 6.0 * k, yo * (1.6 - 0.25 * math.sin(k * 1.1)), Z0) for k in range(1, 5)]
    lead[cls] = pts
json.dump({'lead': lead, 'wd': 1.25, 'strip': 4.0}, open(os.path.splitext(sys.argv[1])[0] + '_lead.json', 'w'))
