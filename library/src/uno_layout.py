"""Arduino UNO R3 layout in the board frame (mm, origin lower-left board corner, USB on the -X edge, board top z = 0).
Positions follow the UNO R3 reference design (headers, holes, outline) and photos of the board (component spots).
PLACE: (model key, x, y, z, rot_deg about Z). Model keys are KiCad 3D models (step_cache prefixes) or custom parts."""
import math

DIP_PIN1 = (62.23, 20.32)      # DIP-28 pin 1 (notch toward +X), rows at y 20.32 / 12.70
PLACE = [
    ('dip28sock', DIP_PIN1[0], DIP_PIN1[1], 0.0, -90),
    ('dip28chip', DIP_PIN1[0], DIP_PIN1[1], 3.6, -90),
    ('icsp', 20.84, 45.67, 0.0, -90),          # ICSP1 (ATmega16U2)
    ('icsp', 63.50, 30.48, 0.0, 0),            # ICSP (ATmega328P)
    ('barrel', 11.7, 8.4, 0.0, 0),
    ('xtal', 14.56, 25.2, 0.0, 0),
    ('tqfp32', 20.3, 34.6, 0.0, 45),           # ATmega16U2
    ('cape', 15.6, 17.6, 0.0, -90), ('cape', 22.4, 17.6, 0.0, -90),
    ('sot223', 21.2, 7.4, 0.0, 0),             # NCP1117 5 V
    ('sot235', 5.6, 21.2, 0.0, 90),            # LP2985 3.3 V
    ('sot23', 36.6, 27.4, 0.0, 0),             # FDN340P
    ('msop8', 32.4, 31.6, 0.0, 0),             # LMV358
    ('dsma', 5.6, 16.4, 0.0, 0),               # M7 reverse-polarity diode
    ('fuse', 6.6, 27.8, 0.0, 0),               # 500 mA polyfuse
    ('l0805', 11.6, 29.6, 0.0, 90),
    ('btn', 6.4, 48.4, 0.0, 0),                # RESET
    ('led0805', 27.6, 43.4, 0.0, 0), ('led0805', 27.6, 40.6, 0.0, 0), ('led0805', 27.6, 37.8, 0.0, 0),  # L TX RX
    ('led0805', 58.6, 33.6, 0.0, 0),           # ON
    ('rn4', 31.0, 41.0, 0.0, 0), ('rn4', 33.2, 41.0, 0.0, 0),
    ('r0603', 58.6, 31.4, 0.0, 0), ('r0603', 11.4, 49.6, 0.0, 0), ('r0603', 13.2, 33.4, 0.0, 90),
    ('r0603', 26.4, 25.0, 0.0, 90), ('r0603', 40.0, 27.4, 0.0, 90), ('r0603', 2.6, 28.0, 0.0, 90),
    ('c0603', 11.4, 46.6, 0.0, 0), ('c0603', 13.2, 37.0, 0.0, 90), ('c0603', 27.0, 31.0, 0.0, 45),
    ('c0603', 30.4, 23.6, 0.0, 0), ('c0603', 60.4, 23.6, 0.0, 0), ('c0603', 9.0, 21.2, 0.0, 90),
    ('c0603', 35.4, 31.6, 0.0, 90), ('c0603', 24.4, 28.8, 0.0, 45),
    ('c0805', 2.6, 23.0, 0.0, 90), ('c0805', 26.4, 11.8, 0.0, 90), ('c0805', 9.2, 17.0, 0.0, 90),
    ('r0805', 26.4, 8.0, 0.0, 90),
]
USB_Y = 37.85
LED_NAMES = ['L', 'TX', 'RX', 'ON']

def xf(x, y, tx, ty, rot):
    c, s = math.cos(math.radians(rot)), math.sin(math.radians(rot))
    return (x * c - y * s + tx, x * s + y * c + ty)

def tht_pins():
    out = []
    for k, tx, ty, tz, rot in PLACE:
        if k == 'dip28sock':
            out += [xf(cx, -2.54 * i, tx, ty, rot) for cx in (0, 7.62) for i in range(14)]
        elif k == 'icsp':
            out += [xf(cx, -2.54 * i, tx, ty, rot) for cx in (0, 2.54) for i in range(3)]
        elif k == 'xtal':
            out += [xf(cx, 0, tx, ty, rot) for cx in (0, 4.88)]
        elif k == 'barrel':
            out += [xf(cx, cy, tx, ty, rot) for cx, cy in ((0, 0), (-6, 0), (-3, -4.7))]
    out += [(9.0, USB_Y + d) for d in (-3.5, -1.0, 1.0, 3.5)] + [(2.9, USB_Y - 6.0), (2.9, USB_Y + 6.0)]
    return out
