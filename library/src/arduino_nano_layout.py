"""Arduino Nano V3 (ATmega328P, clone with CH340G underneath) layout in the board frame: mm, origin at the lower-left
board corner, X along the 43.18 mm length, mini-USB on the -X end, board top z = 0, board 1.6 mm thick.
Header rows, hole pattern and outline follow the Nano reference design (1.7 x 0.7 in, rows 0.6 in apart, 15 pins at
0.1 in); small parts are placed from photos of the board. PLACE: (model key, x, y, rot_deg, side)."""
import math
BW, BH, T = 43.18, 17.78, 1.6
ROW_LO, ROW_HI = 1.27, 16.51
PIN_X = [3.81 + 2.54 * i for i in range(15)]
NAMES_LO = ['D13', '3V3', 'REF', 'A0', 'A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7', '5V', 'RST', 'GND', 'VIN']
NAMES_HI = ['D12', 'D11', 'D10', 'D9', 'D8', 'D7', 'D6', 'D5', 'D4', 'D3', 'D2', 'GND', 'RST', 'RX0', 'TX1']
MOUNT = [(1.27, 1.27), (1.27, 16.51), (41.91, 1.27), (41.91, 16.51)]
PIN_UP = 1.4            # header pin stub above the board top
ICSP1 = (38.1, 11.43)   # pin 1 (MISO); KiCad 2x3: pins run -Y, second column +X
ICSP_NAMES = ['MISO', '5V', 'SCK', 'MOSI', 'RST', 'GND']
def icsp_pins(): return [(ICSP1[0] + 2.54 * (i % 2), ICSP1[1] - 2.54 * (i // 2)) for i in range(6)]
def header_pins(): return [(x, ROW_LO) for x in PIN_X] + [(x, ROW_HI) for x in PIN_X]
CHIP = (17.78, 8.89, 45.0)
USB_X0, USB_Y = -1.6, 8.89     # shell front face, centre line
BTN = (30.0, 8.89)
RES = (25.4, 6.2)
LEDS = [(34.7, 12.6, 'TX'), (34.7, 11.0, 'RX'), (34.7, 6.8, 'PWR'), (34.7, 5.2, 'L')]
PLACE = [
    ('tqfp32', CHIP[0], CHIP[1], CHIP[2], 'top'),
    ('icsp', ICSP1[0], ICSP1[1], 0, 'top'),
    ('c0603', 9.6, 6.0, 90, 'top'), ('c0603', 9.6, 11.8, 90, 'top'),
    ('rn4', 24.5, 10.9, 0, 'top'), ('rn4', 26.7, 10.9, 0, 'top'),
    ('r0603', 30.4, 5.2, 0, 'top'), ('c0603', 30.4, 12.4, 0, 'top'),
    ('c0603', 11.6, 4.9, 0, 'top'), ('c0603', 11.6, 12.9, 0, 'top'),
] + [('led', x, y, 0, 'top') for x, y, _ in LEDS] + [
    ('sot223', 33.2, 8.89, 90, 'bot'),        # AMS1117-5.0
    ('dsma', 8.6, 8.89, 90, 'bot'),           # SS1 schottky
    ('c0805', 27.0, 6.0, 0, 'bot'), ('c0805', 27.0, 11.8, 0, 'bot'),
    ('c0603', 12.6, 5.6, 90, 'bot'), ('c0603', 12.6, 12.2, 90, 'bot'), ('r0603', 38.6, 5.2, 0, 'bot'), ('r0603', 38.6, 12.6, 0, 'bot'),
]
SOIC = (19.6, 8.89)     # CH340G SOIC-16 on the bottom, long axis along X
def rot(x, y, deg):
    c, s = math.cos(math.radians(deg)), math.sin(math.radians(deg)); return (x * c - y * s, x * s + y * c)
def chip_leads():
    """32 lead tips (x, y, outward unit normal) of the TQFP-32 in board coords"""
    out = []
    for side in range(4):
        for k in range(8):
            o = (k - 3.5) * 0.8
            lx, ly, nx, ny = [(-4.5, -o, -1, 0), (o, -4.5, 0, -1), (4.5, o, 1, 0), (-o, 4.5, 0, 1)][side]
            x, y = rot(lx, ly, CHIP[2]); n = rot(nx, ny, CHIP[2])
            out.append((CHIP[0] + x, CHIP[1] + y, n[0], n[1], lx, ly))
    return out
# SMD land patterns in part-local coords: (x, y, w, h)
PADS = {
    'c0603': [(-0.8, 0, 0.9, 0.95), (0.8, 0, 0.9, 0.95)], 'r0603': [(-0.8, 0, 0.9, 0.95), (0.8, 0, 0.9, 0.95)],
    'led': [(-0.8, 0, 0.9, 1.0), (0.8, 0, 0.9, 1.0)],
    'rn4': [(sx * 0.85, y, 0.8, 0.45) for sx in (-1, 1) for y in (-1.2, -0.4, 0.4, 1.2)],
    'tqfp32': [(-4.2, (k - 3.5) * 0.8, 1.5, 0.45) for k in range(8)] + [(4.2, (k - 3.5) * 0.8, 1.5, 0.45) for k in range(8)]
            + [((k - 3.5) * 0.8, -4.2, 0.45, 1.5) for k in range(8)] + [((k - 3.5) * 0.8, 4.2, 0.45, 1.5) for k in range(8)],
}
