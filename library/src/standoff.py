"""M2.5 x 11 mm brass hex standoff, male-female (+6 mm male thread), the common Raspberry Pi mounting standoff.
5.0 mm across flats, 0.3 mm end chamfers, M2.5 x 0.45 female thread 6 mm deep with a lead-in countersink, M2.5 x 0.45
male thread with a chamfered tip. Threads are modelled as revolved 60 deg V-profiles at 0.45 mm pitch (reads as thread
at macro distance). STEP frame mm, Z up, origin at the shoulder (seating face) centre; male thread points -Z.
usage: standoff.py out.step"""
import sys, math
from build123d import *
AF, L, LT, P = 5.0, 11.0, 6.0, 0.45
D_MAJ, D_MIN = 2.5, 2.5 - 1.0825 * P * 0.9

def vprofile(z0, z1, r_lo, r_hi, inner_r=None):
    pts = []; z = z0; k = 0
    while z < z1 - 1e-6:
        pts.append((r_hi if k % 2 == 0 else r_lo, z)); z = min(z + P / 2, z1); k += 1
    pts.append((r_hi if k % 2 == 0 else r_lo, z1))
    ri = inner_r if inner_r is not None else 0.0
    return [(ri, z0)] + pts + [(ri, z1)]

def revolve_pts(pts):
    with BuildPart() as p:
        with BuildSketch(Plane.XZ):
            with BuildLine():
                Polyline(*pts, close=True)
            make_face()
        revolve(axis=Axis.Z)
    return p.part

with BuildPart() as hx:
    with BuildSketch():
        RegularPolygon(AF / 2 / math.cos(math.pi / 6), 6)
    extrude(amount=L)
    chamfer(hx.edges().group_by(Axis.Z)[-1] + hx.edges().group_by(Axis.Z)[0], 0.3)
body = hx.part
# female thread: bore + V rings + countersink
bore = revolve_pts(vprofile(L - LT, L + 0.1, D_MIN / 2, D_MAJ / 2))
body = body - bore
body = body - Pos(0, 0, L) * Cone(D_MAJ / 2 + 0.25, D_MIN / 2, 0.5, align=(Align.CENTER, Align.CENTER, Align.MAX))
body = body - Pos(0, 0, L - LT - 0.6) * Cone(0.0, D_MIN / 2, 0.6, align=(Align.CENTER, Align.CENTER, Align.MIN))
# male thread below the shoulder: short undercut, threads, chamfered tip
male = revolve_pts([(0, -LT + 0.35)] + [(r, z) for r, z in vprofile(-LT + 0.35, -0.4, D_MIN / 2, D_MAJ / 2)[1:-1]] + [(D_MIN / 2, -0.4), (D_MIN / 2 - 0.05, 0.05), (0, 0.05)])
tip = Pos(0, 0, -LT) * Cone(D_MIN / 2 - 0.25, D_MIN / 2, 0.35, align=(Align.CENTER, Align.CENTER, Align.MIN))
part = body + male + tip
part.label = 'brass'
export_step(Compound(children=[part], label='m2.5-standoff'), sys.argv[1])
bb = part.bounding_box(); print('bbox', bb.size, 'vol', round(part.volume, 2))
