"""1-channel 5 V relay module (common blue 50 x 26 mm opto-isolated board, Songle SRD-05VDC-SL-C): placement shared
by the geometry, texture and GLB builders. Board frame: mm, origin at the front-left corner of the board top,
x along the long edge (screw terminal at -x, signal header at +x), y towards the back edge, z up; board top z=0."""
import math
BW, BH, T = 50.0, 26.0, 1.6
HOLES = [(2.8, 2.8), (47.2, 2.8), (2.8, 23.2), (47.2, 23.2)]      # 3.0 mm mounting holes

def xf(x, y, tx, ty, rot):
    c, s = math.cos(math.radians(rot)), math.sin(math.radians(rot))
    return (tx + x * c - y * s, ty + x * s + y * c)

# KF301-style 5.0 mm 3-way screw terminal, wire entries out of the -x board end
TERM = ((4.5, 18.0), -90, ('NC', 'COM', 'NO'))
TB_Y0, TB_Y1, TB_H, TB_ENTRY_Z = -3.8, 3.7, 10.0, 3.6
def term_poles():
    """name -> (pin x, y, wire-entry x, y)"""
    (tx, ty), rot, labels = TERM
    return {nm: xf(5.0 * k, 0, tx, ty, rot) + xf(5.0 * k, TB_Y0, tx, ty, rot) for k, nm in enumerate(labels)}

# Songle SRD relay: 19 x 15.5 x 15.3 mm, coil/COM end towards the electronics
RX, RY, RL, RW, RH, RZ0 = 21.0, 13.0, 19.0, 15.5, 15.3, 0.35
RELAY_PINS = {'COM': (29.2, 13.0), 'COIL1': (27.2, 7.0), 'COIL2': (27.2, 19.0), 'NO': (15.0, 7.0), 'NC': (15.0, 19.0)}

# 3-pin signal header (2.54 mm, vertical)
HDR_X = 46.5
HDR = {'VCC': 15.54, 'GND': 13.0, 'IN': 10.46}
PIN_TIP = 8.54

# PC817 optocoupler, DIP-4: rows along y at x = OX -/+ 3.81
OX, OY = 36.5, 6.2
OPTO_BODY = (6.5, 4.6, 0.5, 4.0)                 # size x, size y, z0, z1
def opto_pins(): return [(OX + sx * 3.81, OY + sy * 1.27) for sx in (-1, 1) for sy in (-1, 1)]

Q1 = (33.4, 13.6)                                 # S8050 SOT-23 (J3Y)
R1, LED1 = (36.7, 12.0), (39.6, 12.0)             # power LED (red)
R2, LED2 = (36.7, 15.4), (39.6, 15.4)             # relay-on LED (green)
R3 = (33.0, 18.6)
D1 = (37.6, 20.6)                                 # flyback diode, SMA, cathode band at -x

PLACE = ([('ph1', HDR_X, y, 0, 0) for y in HDR.values()]
         + [('sot23', Q1[0], Q1[1], 0, 0), ('r0805', R1[0], R1[1], 0, 0), ('r0805', R2[0], R2[1], 0, 0),
            ('r0805', R3[0], R3[1], 0, 0), ('led_r', LED1[0], LED1[1], 0, 0), ('led_g', LED2[0], LED2[1], 0, 0),
            ('dsma', D1[0], D1[1], 0, 0)])

def tht_pins():
    """(x, y, pad diameter) of every through-hole joint"""
    return ([v[:2] + (2.6,) for v in term_poles().values()] + [p + (2.4,) for p in RELAY_PINS.values()]
            + [(HDR_X, y, 1.75) for y in HDR.values()] + [p + (1.5,) for p in opto_pins()])
