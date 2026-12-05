"""L298N dual H-bridge module (common red 43 x 43 mm board): placement shared by the geometry, texture and GLB
builders. Board frame: mm, origin at the front-left corner of the board top, x right, y towards the back edge
(heat sink side), z up; board top z=0, 1.6 mm thick."""
import math
BW = BH = 43.0
T = 1.6
HOLES = [(3.0, 3.0), (40.0, 3.0), (3.0, 40.0), (40.0, 40.0)]   # M3 mounting holes, 3.2 mm
# Multiwatt15 (vertical), tab bolted to the heat sink behind it
CX = 21.5
CHIP_Y0, TAB_Y0, TAB_Y1 = 25.0, 28.4, 30.0       # epoxy front face, tab front face, tab back face
CHIP_Z0, CHIP_Z1, TAB_Z1, HOLE_Z = 4.0, 14.6, 21.9, 18.6
EXIT_Y, ROWS = 27.35, (26.08, 28.62)
HS_X0, HS_X1, HS_Y1, HS_Z0, HS_Z1 = 10.0, 33.0, 41.5, 0.4, 25.0

def chip_leads():
    return [(CX + (i - 7) * 1.27, ROWS[i % 2]) for i in range(15)]

def xf(x, y, tx, ty, rot):
    c, s = math.cos(math.radians(rot)), math.sin(math.radians(rot))
    return (tx + x * c - y * s, ty + x * s + y * c)

# KF301-style 5.0 mm screw terminals: (name, poles, pole-0 pin, rotation, pole labels); wire entry on local -y
TERMS = [('pwr', 3, (8.5, 3.9), 0, ('12V', 'GND', '5V')),
         ('out12', 2, (3.9, 27.5), -90, ('OUT1', 'OUT2')),
         ('out34', 2, (39.1, 22.5), 90, ('OUT3', 'OUT4'))]
TB_Y0, TB_Y1, TB_H, TB_ENTRY_Z = -3.8, 3.7, 10.0, 3.6

def term_poles():
    """name -> (pin x, y, wire-entry x, y, rot)"""
    out = {}
    for _, n, (tx, ty), rot, labels in TERMS:
        for k in range(n):
            px, py = xf(5.0 * k, 0, tx, ty, rot); ex, ey = xf(5.0 * k, TB_Y0, tx, ty, rot)
            out[labels[k]] = (px, py, ex, ey, rot)
    return out

# headers: IN row y=4.0 from ENA (x=23.6) to ENB; 5 V pins behind ENA/ENB take the jumper caps; 5V-EN pair
HDR_X0, HDR_Y = 23.6, 4.0
HDR_NAMES = ['ENA', 'IN1', 'IN2', 'IN3', 'IN4', 'ENB']
PIN_TIP = 8.54
EN5_X0, EN5_Y = 21.9, 14.5
JUMPERS = [(HDR_X0, HDR_Y + 1.27, 90), (HDR_X0 + 12.7, HDR_Y + 1.27, 90), (EN5_X0 + 1.27, EN5_Y, 0)]   # centre, long axis rot

DIODE_Y = 21.5
DIODES = [(CX + (i - 3.5) * 2.8, DIODE_Y) for i in range(8)]
CAPS = [(5.5, 13.9, 180), (37.5, 13.9, 0)]       # 8 x 12 mm electrolytics: body centre, rotation (stripe side)
REG = (16.0, 14.5)                                # 78M05 DPAK centre (leads to -x)
LED, RLED, CREG = (28.8, 16.4), (28.8, 13.0), (21.2, 10.6)

# KiCad models (key, tx, ty, tz, rot): local origin of each model
PLACE = ([('cap8', cx + 1.75, cy, 0, rot) if rot == 180 else ('cap8', cx - 1.75, cy, 0, rot) for cx, cy, rot in CAPS]
         + [('dsma', x, y, 0, 90) for x, y in DIODES]
         + [('dpak', REG[0], REG[1], 0, 0), ('led0805', LED[0], LED[1], 0, 0), ('r0805', RLED[0], RLED[1], 0, 0),
            ('c0805', CREG[0], CREG[1], 0, 90),
            ('ph6', HDR_X0, HDR_Y, 0, 90), ('ph1', HDR_X0, HDR_Y + 2.54, 0, 0), ('ph1', HDR_X0 + 12.7, HDR_Y + 2.54, 0, 0),
            ('ph2', EN5_X0, EN5_Y, 0, 90)])

def header_pins():
    p = [(HDR_X0 + 2.54 * i, HDR_Y) for i in range(6)] + [(HDR_X0, HDR_Y + 2.54), (HDR_X0 + 12.7, HDR_Y + 2.54)]
    return p + [(EN5_X0, EN5_Y), (EN5_X0 + 2.54, EN5_Y)]

def cap_pins():
    out = []
    for cx, cy, rot in CAPS:
        out += [(cx - 1.75, cy), (cx + 1.75, cy)]
    return out

def tht_pins():
    """(x, y, pad diameter) of every through-hole joint"""
    return ([(x, y, 2.4) for x, y, *_ in term_poles().values()] + [(x, y, 1.5) for x, y in chip_leads()]
            + [(x, y, 1.7) for x, y in header_pins()] + [(x, y, 1.8) for x, y in cap_pins()])
