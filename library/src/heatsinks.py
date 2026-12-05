"""Stick-on finned aluminium heat sinks for the Pi 4 kit (CPU, RAM, wireless can), as seen on Rishith's board.
Each: anodised-free milled aluminium base + straight fins running along X, chamfered tops; plus a grey thermal pad.
Output STEP labels: hs_<name> (aluminium), pad_<name> (thermal tape). Frame = board mm, Z up, board top z=0.
usage: heatsinks.py out.step"""
import sys
from build123d import *
# (name, centre x, centre y, size x, size y, z of the chip top, fin count, height)
SINKS = [('cpu', 29.2, 32.6, 13.0, 13.0, 2.30, 7, 5.0),
         ('ram', 44.85, 32.45, 8.6, 12.6, 0.80, 5, 4.6),
         ('wifi', 12.0, 42.6, 9.0, 10.4, 1.60, 5, 4.2)]
parts = []
for name, cx, cy, sx, sy, z0, nf, h in SINKS:
    pad_t, base = 0.25, 1.3
    pad = Pos(cx, cy, z0 + pad_t / 2) * Box(sx - 0.2, sy - 0.2, pad_t)
    pad.label = 'pad_' + name
    with BuildPart() as hs:
        with Locations((cx, cy, z0 + pad_t + base / 2)):
            Box(sx, sy, base)
        fillet(hs.edges().filter_by(Axis.Z), 0.4)
        pitch = sx / nf; fw = pitch * 0.48
        with Locations(*[(cx - sx / 2 + pitch * (i + 0.5), cy, z0 + pad_t + base + (h - base) / 2) for i in range(nf)]):
            Box(fw, sy, h - base)
        chamfer(hs.edges().filter_by(Axis.Y).group_by(Axis.Z)[-1], fw * 0.18)
        # the machined cross-cut groove of cheap Pi heat sinks
        with Locations((cx, cy, z0 + pad_t + base + (h - base) * 0.75)):
            Box(sx + 1, 0.9, (h - base) * 0.5 + 0.1, mode=Mode.SUBTRACT)
    s = hs.part; s.label = 'hs_' + name
    parts += [s, pad]
export_step(Compound(children=parts), sys.argv[1])
for p in parts: print(p.label, round(p.volume, 2))
