"""Arduino UNO R3 parts that the KiCad library has no good model for, in the board frame
(mm, X along the 68.58 board edge, board top z = 0, origin at the lower-left board corner, USB on the -X edge):
PCB (UNO outline, mounting + header holes), black female headers with open entries and forked contacts,
solder fillets on the underside. usage: ~/.venvs/cad/bin/python uno_custom.py out.step"""
import sys, json
from build123d import *

T = 1.6
OUT = [(0, 0), (66.04, 0), (66.04, 2.54), (68.58, 5.08), (68.58, 37.846), (66.04, 40.386), (66.04, 51.816), (64.516, 53.34), (0, 53.34)]
MOUNT = [(13.97, 2.54), (15.24, 50.8), (66.04, 7.62), (66.04, 35.56)]
HEADERS = {   # name: (x of first pin, y, count)   -- UNO R3 standard positions
    'digital_hi': (18.796, 50.8, 10), 'digital_lo': (45.72, 50.8, 8),
    'power': (27.94, 2.54, 8), 'analog': (50.8, 2.54, 6)}
HDR_H = 8.5

def pins():
    return [(x0 + 2.54 * i, y) for x0, y, n in HEADERS.values() for i in range(n)]

with BuildPart() as pcb:
    with BuildSketch(Plane.XY.offset(-T)):
        Polygon(*OUT, align=None)
        fillet(pcb.vertices().filter_by_position(Axis.Z, -T - 0.01, -T + 0.01).filter_by(lambda v: (abs(v.X) < 0.01 or abs(v.X - 66.04) < 0.01) and abs(v.Y) < 0.01 or (abs(v.X) < 0.01 and abs(v.Y - 53.34) < 0.01)), 1.0)
    extrude(amount=T)
    with Locations(*[(x, y, 0) for x, y in MOUNT]):
        Hole(1.6, T)
    with Locations(*[(x, y, 0) for x, y in pins()]):
        Hole(0.5, T)

def female(x0, y, n):
    L = n * 2.54
    b = Box(L, 2.54, HDR_H).translate((x0 - 1.27 + L / 2, y, HDR_H / 2))
    b = fillet(b.edges().filter_by(Axis.Z), 0.12)
    b = fillet(b.edges().group_by(Axis.Z)[-1], 0.08)
    cuts = []
    for i in range(n):
        x = x0 + 2.54 * i
        cuts.append(Box(1.02, 1.02, HDR_H + 0.4).translate((x, y, HDR_H / 2)))
        cuts.append(Solid.make_loft([Wire.make_rect(1.02, 1.02, Plane.XY.offset(HDR_H - 0.55).move(Location((x, y, 0)))),
                                     Wire.make_rect(1.62, 1.62, Plane.XY.offset(HDR_H + 0.01).move(Location((x, y, 0))))]))
        if i:   # break-away grooves between positions, both long faces + top
            xm = x - 1.27
            for sy in (-1, 1):
                cuts.append(Box(0.14, 0.16, HDR_H + 0.2).translate((xm, y + sy * 1.27, HDR_H / 2)))
            cuts.append(Box(0.14, 2.8, 0.12).translate((xm, y, HDR_H)))
        # stand-off notches at the foot (moulding relief)
        cuts.append(Box(1.6, 2.8, 0.3).translate((x, y, 0.0)))
    return b - Compound(cuts)

def contacts(x0, y, n):
    out = []
    for i in range(n):
        x = x0 + 2.54 * i
        for sx in (-1, 1):   # forked leaf spring, bent in at the top
            out.append(Box(0.12, 0.78, 6.0).translate((x + sx * 0.4, y, 1.0 + 3.0)))
            out.append(Box(0.28, 0.78, 0.12).translate((x + sx * 0.31, y, 7.0)))
        out.append(Box(0.5, 0.3, 3.6).translate((x, y, -3.1 + 1.8)))   # tail through the board
        out.append(Box(0.9, 0.3, 0.5).translate((x, y, 0.75)))          # bridge to the leaves
    return out

bodies, conts = [], []
for x0, y, n in HEADERS.values():
    bodies.append(female(x0, y, n)); conts += contacts(x0, y, n)

# solder fillets on the underside for every through-hole joint (headers, ICSP, DIP socket, crystal, jack, USB)
tht = [(x, y, 0.32) for x, y in pins()]
sys.path.insert(0, __import__('os').path.dirname(__file__))
import uno_layout
tht += [(x, y, 0.36) for x, y in uno_layout.tht_pins()]
sol = [Solid.make_cone(r + 0.55, r + 0.05, 0.55, Plane.XY.offset(-T).rotated((180, 0, 0))).translate((x, y, 0)) for x, y, r in tht]

p = pcb.part; p.label = 'pcb'
hb = Compound(bodies); hb.label = 'hdr_body'
hc = Compound(conts); hc.label = 'hdr_contact'
so = Compound(sol); so.label = 'solder'
export_step(Compound(children=[p, hb, hc, so], label='uno_custom'), sys.argv[1])
print('pcb', p.bounding_box(), 'pins', len(pins()), 'fillets', len(sol))
