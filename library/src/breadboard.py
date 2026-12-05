"""Half-size solderless breadboard, 400 tie points (Adafruit #64 / BB400 class), modelled from the datasheet envelope:
82.6 x 55.0 mm, 9.3 mm thick including the foam tape (Adafruit product page), 2.54 mm grid, 0.3 in (7.62 mm) DIP
channel between rows e and f, 30 columns x rows a-j (300) + 4 power rails x 25 (5 groups of 5) = 400.
Frame: Z up, mm, origin at the board centre on the foam underside (z=0); row a toward +Y, column 1 toward -X.
Labels: body (white ABS, holes cut), clip (nickel spring contacts seen at the bottom of each hole), foam (tape + liner).
Writes <out>.step and <out>_layout.json (hole centres, used by the texture and the anchors).
usage: ~/.venvs/cad/bin/python breadboard.py out.step"""
import sys, os, json
from build123d import *

L, W = 82.6, 55.0
FOAM = 0.8
H = 9.3 - FOAM                    # ABS body height; top surface at z = 9.3
ZT = FOAM + H
P = 2.54
COLS = [(i - 15.5) * P for i in range(1, 31)]                        # column 1..30 centres (x)
ROWS = {r: (4 - k) * P + 3.81 for k, r in enumerate('abcde')}         # a = +13.97 ... e = +3.81
ROWS.update({r: -(k * P + 3.81) for k, r in enumerate('fghij')})      # f = -3.81 ... j = -13.97
RAIL_IN, RAIL_OUT = 13.97 + 7.62, 13.97 + 7.62 + P                    # 21.59, 24.13
RAIL_X = [(j - 14) * P for j in range(29) if j not in (5, 11, 17, 23)]  # 25 holes, 5 groups of 5
RAILS = {'+t': RAIL_IN, '-t': RAIL_OUT, '+b': -RAIL_IN, '-b': -RAIL_OUT}
FUN_T, FUN_B, FUN_D = 1.4, 0.95, 0.55  # hole funnel: top square, bottom square, depth
SHAFT_D = 3.4                            # depth to the bottom of the hole shaft
CLIP_D = 3.15                            # depth of the spring-contact top (visible down each hole)

# ---- body: rounded block
with BuildPart() as bp:
    with Locations((0, 0, FOAM + H / 2)):
        Box(L, W, H)
    fillet(bp.edges().filter_by(Axis.Z), 1.2)
    fillet(bp.edges().group_by(Axis.Z)[-1], 0.5)
    chamfer(bp.edges().group_by(Axis.Z)[0], 0.3)
    # DIP channel between rows e and f
    with Locations((0, 0, ZT - 2.6)):
        Box(L - 4.6, 2.9, 5.2, mode=Mode.SUBTRACT)
    # seams where the removable rail strips meet the terminal block
    for sy in (-1, 1):
        with Locations((0, sy * 18.1, ZT - 0.5)):
            Box(L + 1, 0.35, 1.0, mode=Mode.SUBTRACT)
    # end dovetails: tongues on -X, slots on +X (snap boards together), and the side keys on the rail strips
    for yy in (-12.0, 12.0):
        with BuildSketch(Plane.XY.offset(FOAM + 0.6)) as sk:
            with Locations((L / 2 - 0.8, yy)):
                Trapezoid(3.2, 1.6, 70, rotation=90)
        extrude(amount=H - 1.2, mode=Mode.SUBTRACT)
body = bp.part
with BuildPart() as tg:
    for yy in (-12.0, 12.0):
        with BuildSketch(Plane.XY.offset(FOAM + 0.8)):
            with Locations((-L / 2 - 0.7, yy)):
                Trapezoid(2.9, 1.4, 70, rotation=90)
        extrude(amount=H - 1.6)
    fillet(tg.edges().filter_by(Axis.Z), 0.15)
body = body + tg.part

# ---- tie-point holes: one funnel+shaft tool, placed at every hole, one boolean
fun = Solid.make_loft([Wire.make_rect(FUN_T, FUN_T, Plane.XY.offset(ZT + 0.01)),
                       Wire.make_rect(FUN_B, FUN_B, Plane.XY.offset(ZT - FUN_D))])
tool = fun + Box(FUN_B, FUN_B, SHAFT_D - FUN_D + 0.01, align=(Align.CENTER, Align.CENTER, Align.MAX)).translate((0, 0, ZT - FUN_D + 0.005))
holes = {}
for ci, x in enumerate(COLS):
    for r, y in ROWS.items():
        holes[f'{r}{ci + 1}'] = (x, y)
for nm, y in RAILS.items():
    for k, x in enumerate(RAIL_X):
        holes[f'{nm}{k + 1}'] = (x, y)
tools = [tool.moved(Location((x, y, 0))) for x, y in holes.values()]
body = body - Compound(tools)

# ---- spring contacts: two leaves per 5-hole strip, tops CLIP_D below the surface (fill the shaft bottoms)
clips = []
def leaves(x0, x1, y, along_x):
    out = []
    for s in (-1, 1):
        if along_x:
            b = Box(x1 - x0 + 1.4, 0.42, 1.6, align=(Align.CENTER, Align.CENTER, Align.MAX)).translate(((x0 + x1) / 2, y + s * 0.24, ZT - CLIP_D))
        else:
            b = Box(0.42, x1 - x0 + 1.4, 1.6, align=(Align.CENTER, Align.CENTER, Align.MAX)).translate((y + s * 0.24, (x0 + x1) / 2, ZT - CLIP_D))
        out.append(chamfer(b.edges().group_by(Axis.Z)[-1].filter_by(Axis.X if along_x else Axis.Y), 0.12))
    return out
for x in COLS:                                    # terminal strips run across the rows (along Y)
    clips += leaves(ROWS['e'], ROWS['a'], x, False)
    clips += leaves(ROWS['j'], ROWS['f'], x, False)
for y in RAILS.values():                          # rail strips run along X, one per 5-hole group
    for g in range(5):
        xs = RAIL_X[g * 5:(g + 1) * 5]
        clips += leaves(xs[0], xs[-1], y, True)
clip = Compound(clips)

# ---- foam tape with paper liner (slightly inset, soft edge)
with BuildPart() as fp:
    with Locations((0, 0, FOAM / 2)):
        Box(L - 0.8, W - 0.8, FOAM)
    fillet(fp.edges().filter_by(Axis.Z), 1.0)
    fillet(fp.edges().group_by(Axis.Z)[0], 0.25)
foam = fp.part

body.label, clip.label, foam.label = 'body', 'clip', 'foam'
export_step(Compound(children=[body, clip, foam], label='breadboard'), sys.argv[1])
json.dump({'L': L, 'W': W, 'ZT': ZT, 'holes': holes, 'cols': COLS, 'rows': ROWS, 'rails': RAILS, 'rail_x': RAIL_X,
           'clip_d': CLIP_D, 'seam_y': 18.1, 'channel_w': 2.9},
          open(os.path.splitext(sys.argv[1])[0] + '_layout.json', 'w'))
bb = Compound([body, clip, foam]).bounding_box()
print('holes', len(holes), 'bbox', bb.size, 'body vol', round(body.volume, 1))
