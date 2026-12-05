"""Arduino UNO R3 top-side PCB maps (PIL + numpy): baseColor 4096 px wide (solder mask teal, copper under the
mask, ENIG gold pads and vias, white silkscreen with the real labels), normal and ORM (rough mask 0.35 / gold 0.2 /
silk 0.6, gold metallic) at 2048. Also the laser-marked tops of the DIP and TQFP chips and the electrolytic cap top.
usage: python uno_pcb_texture.py outdir"""
import sys, os, math
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import uno_layout as L

OUTD = sys.argv[1]
BW, BH = 68.58, 53.34
PX = 4096 / BW
IW, IH = 4096, int(round(BH * PX))
rng = np.random.default_rng(3)
FB = '/System/Library/Fonts/Supplemental/Arial Bold.ttf'
FU = '/System/Library/Fonts/Supplemental/Arial Unicode.ttf'
FR = '/System/Library/Fonts/Supplemental/Arial Rounded Bold.ttf'

def P(x, y): return (x * PX, (BH - y) * PX)
def mm(v): return v * PX

cu = Image.new('L', (IW, IH), 0)      # copper (traces + pours), under the mask
gold = Image.new('L', (IW, IH), 0)    # exposed ENIG
silk = Image.new('L', (IW, IH), 0)
hole = Image.new('L', (IW, IH), 0)    # via drills / dark
dc, dg, ds, dh = (ImageDraw.Draw(i) for i in (cu, gold, silk, hole))

# ---------- pads of every SMD/THT part (local footprint pads, mm) ----------
def pads_for(k):
    if k in ('r0603', 'c0603'): return [(sx * 0.78, 0, 0.85, 0.95) for sx in (-1, 1)]
    if k in ('r0805', 'c0805', 'l0805', 'led0805'): return [(sx * 0.95, 0, 1.0, 1.35) for sx in (-1, 1)]
    if k == 'fuse': return [(sx * 1.5, 0, 1.15, 1.8) for sx in (-1, 1)]
    if k == 'rn4': return [(sx * 0.85, y, 0.55, 0.5) for sx in (-1, 1) for y in (-1.2, -0.4, 0.4, 1.2)]
    if k == 'sot23': return [(-1.1, -0.95, 0.9, 0.8), (-1.1, 0.95, 0.9, 0.8), (1.1, 0, 0.9, 0.8)]
    if k == 'sot235': return [(-1.2, y, 1.0, 0.6) for y in (-0.95, 0, 0.95)] + [(1.2, y, 1.0, 0.6) for y in (-0.95, 0.95)]
    if k == 'sot223': return [(-3.15, y, 2.0, 1.5) for y in (-2.3, 0, 2.3)] + [(3.15, 0, 2.0, 3.8)]
    if k == 'msop8': return [(sx * 2.2, y, 1.0, 0.42) for sx in (-1, 1) for y in (-0.975, -0.325, 0.325, 0.975)]
    if k == 'tqfp32':
        o = []
        for i in range(8):
            t = -2.8 + 0.8 * i
            o += [(-4.25, t, 1.3, 0.5), (4.25, t, 1.3, 0.5), (t, -4.25, 0.5, 1.3), (t, 4.25, 0.5, 1.3)]
        return o
    if k == 'dsma': return [(sx * 2.0, 0, 2.5, 1.7) for sx in (-1, 1)]
    if k == 'cape': return [(sx * 2.7, 0, 3.5, 1.6) for sx in (-1, 1)]
    if k == 'btn': return [(sx * 3.95, sy * 2.25, 1.6, 1.4) for sx in (-1, 1) for sy in (-1, 1)]
    return []

def quad(cx, cy, w, h, tx, ty, rot, grow=0.0):
    w += 2 * grow; h += 2 * grow
    return [P(*L.xf(cx + a * w / 2, cy + b * h / 2, tx, ty, rot)) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))]

padlist = []
for k, tx, ty, tz, rot in L.PLACE:
    for cx, cy, w, h in pads_for(k): padlist.append((cx, cy, w, h, tx, ty, rot))
thts = L.tht_pins()

# ---------- copper: pours + routed traces ----------
def ch(pts, d=0.9):
    """45-degree chamfer at every interior corner"""
    out = [pts[0]]
    for i in range(1, len(pts) - 1):
        (ax, ay), (bx, by), (cx, cy) = pts[i - 1], pts[i], pts[i + 1]
        l1 = math.hypot(bx - ax, by - ay); l2 = math.hypot(cx - bx, cy - by)
        e = min(d, l1 / 2, l2 / 2)
        out += [(bx - (bx - ax) / max(l1, 1e-9) * e, by - (by - ay) / max(l1, 1e-9) * e), (bx + (cx - bx) / max(l2, 1e-9) * e, by + (cy - by) / max(l2, 1e-9) * e)]
    return out + [pts[-1]]

traces = []   # (points mm, width mm)
def T(pts, w=0.25, c=True): traces.append((ch(pts) if c else pts, w))
def dip(n):
    x1, y1 = L.DIP_PIN1
    return (x1 - 2.54 * (n - 1), y1) if n <= 14 else (x1 - 2.54 * (28 - n), y1 - 7.62)
HX = {('D', i): (63.5 - 2.54 * i if i < 8 else 41.656 - 2.54 * (i - 8)) for i in range(14)}
# D0..D4 (pins 2-6): diagonal first, then straight up to the header
for i, pin in enumerate((2, 3, 4, 5, 6)):
    x, y = dip(pin); hx = HX[('D', i)]
    T([(x, y), (x, y + 1.6), (hx, y + 1.6 + (hx - x)), (hx, 50.8)])
# D5..D8 (pins 11-14)
for i, pin in zip((5, 6, 7, 8), (11, 12, 13, 14)):
    x, y = dip(pin); hx = HX[('D', i)]
    T([(x, y), (x, y + 1.2), (hx, y + 1.2 + (hx - x)), (hx, 50.8)])
# D9..D13 (pins 15-19, lower row): around the left end of the chip
for j, (i, pin) in enumerate(zip((9, 10, 11, 12, 13), (15, 16, 17, 18, 19))):
    x, y = dip(pin); hx = HX[('D', i)]; yc = 9.9 - 0.62 * j; xc = 27.0 - 0.62 * j; yt = 23.0 + 0.62 * (4 - j) + 0.62 * j * 0
    T([(x, y), (x, yc), (xc, yc), (xc, yt + 0.62 * j), (hx, yt + 0.62 * j + (hx - xc) * 0.0), (hx, 50.8)])
# A0..A5 (pins 23-28) down to the analog header
for i, pin in enumerate(range(23, 29)):
    x, y = dip(pin); hx = 50.8 + 2.54 * i
    T([(x, y), (x, y - 2.2), (hx, y - 2.2 - abs(hx - x)), (hx, 2.54)])
# AREF (21), power header 5V/GND/3V3 feeds (wide)
x, y = dip(21); T([(x, y), (x, y - 1.6), (x - 2.0, y - 3.6), (24.2, y - 3.6), (24.2, 44.0), (23.876, 46.0), (23.876, 50.8)])
T([(38.1, 2.54), (38.1, 6.2), (30.6, 6.2), (26.4, 6.2), (24.6, 8.0)], 0.6)      # 5V
T([(40.64, 2.54), (40.64, 5.0), (43.18, 5.0), (43.18, 2.54)], 0.6)              # GND-GND
T([(35.56, 2.54), (35.56, 4.6), (33.8, 6.0)], 0.4)                              # 3V3
T([(45.72, 2.54), (45.72, 7.6), (25.0, 7.6)], 0.6, False)                       # VIN
T([(11.7, 8.4), (11.7, 11.6), (8.6, 14.0), (8.6, 16.4)], 0.9)                   # jack -> diode
T([(3.0, 16.4), (3.0, 12.6), (17.8, 12.6), (18.0, 7.4)], 0.8)                   # diode -> regulator in
T([(24.4, 7.4), (24.4, 13.4), (22.4, 15.0)], 0.8)                               # regulator out -> caps
T([(15.6, 20.4), (15.6, 22.0), (8.2, 22.0), (6.8, 21.2)], 0.5)
# 16U2 neighbourhood: USB data pair, crystal, ICSP1, LEDs, RX/TX to the 328P
c16 = (20.3, 34.6)
def tq(n):   # TQFP pin n (1..32) in board coords
    side, i = divmod(n - 1, 8); t = -2.8 + 0.8 * i
    loc = [(-4.25, 2.8 - 0.8 * i), (-2.8 + 0.8 * i, -4.25), (4.25, -2.8 + 0.8 * i), (2.8 - 0.8 * i, 4.25)][side]
    return L.xf(loc[0], loc[1], c16[0], c16[1], 45)
for n, tgt in ((29, (9.0, 36.85)), (30, (9.0, 38.85))):
    a = tq(n); T([a, (a[0] - 1.2, a[1] + 0.6), (11.6, tgt[1]), (9.6, tgt[1])], 0.3)
for n, tgt in ((1, (14.56, 25.2)), (2, (19.44, 25.2))):
    a = tq(n); T([a, (a[0] - 1.0, a[1] - 1.0), (tgt[0], a[1] - 1.0 - abs(a[0] - 1.0 - tgt[0])), tgt])
for n, tgt in ((14, (20.84, 43.13)), (15, (18.3, 43.13)), (16, (15.76, 43.13))):
    a = tq(n); T([a, (a[0], a[1] + 1.0), (tgt[0], tgt[1] - 1.4), tgt])
for n, (lx, ly) in ((21, (26.65, 40.6)), (22, (26.65, 37.8))):
    a = tq(n); T([a, (a[0] + 0.8, a[1] + 0.8), (24.6, ly), (lx, ly)])
x, y = dip(2); T([(x, y), (x - 0.8, y + 0.8), (x - 0.8, 22.6), (28.4, 22.6), (26.0, 25.0), (25.0, 29.8), tq(19)])
x, y = dip(3); T([(x, y), (x + 0.6, y + 2.6), (x + 0.6, 23.2), (28.9, 23.2), (26.6, 25.5), (25.7, 30.3), tq(18)])
x, y = dip(1); T([(x, y), (x, 21.6), (64.0, 22.6), (64.0, 25.4)])            # RESET -> ICSP
for n in (17, 18, 19):
    x, y = dip(n); T([(x, y), (x, 10.6 - 0.62 * (n - 17)), (64.6 - 0.62 * (n - 17), 10.6 - 0.62 * (n - 17)), (64.6 - 0.62 * (n - 17), 25.4 + 2.54 * (n - 17)), (66.04 if n != 18 else 63.5, 25.4 + 2.54 * (n - 17))])
for (x0, y0), (x1, y1) in (((27.6, 43.4), (31.0, 43.4)), ((31.0, 39.4), (31.0, 36.6)), ((33.2, 39.4), (33.2, 34.0)), ((58.6, 31.4), (58.6, 33.6)),
                           ((11.4, 49.6), (6.4 + 3.95, 50.65)), ((11.4, 46.6), (11.4, 49.6)), ((13.2, 33.4), (13.2, 37.0)), ((30.4, 23.6), (34.0, 23.6)),
                           ((60.4, 23.6), (62.0, 23.6)), ((26.4, 25.0), (26.4, 26.9)), ((40.0, 27.4), (37.7, 27.4)), ((2.6, 28.0), (5.1, 27.8)),
                           ((35.4, 31.6), (33.4, 31.6)), ((2.6, 23.0), (4.4, 21.2)), ((26.4, 11.8), (26.4, 8.0)), ((9.2, 17.0), (9.0, 21.2))):
    T([(x0, y0), (x1, y1)], 0.3, False)
# copper pours (GND) with 45-degree corners; traces and pads are cleared through them
POURS = [[(0.8, 0.8), (25.6, 0.8), (25.6, 9.3), (27.0, 10.7), (27.0, 22.2), (25.0, 24.2), (11.6, 24.2), (11.6, 30.6), (0.8, 30.6)],
         [(40.6, 23.0), (61.4, 23.0), (61.4, 33.2), (63.0, 34.0), (63.0, 47.6), (44.2, 47.6), (40.6, 44.0)],
         [(0.8, 44.6), (10.4, 44.6), (12.2, 46.4), (12.2, 52.5), (0.8, 52.5)],
         [(28.6, 0.8), (65.2, 0.8), (65.2, 4.0), (47.4, 4.0), (47.4, 8.4), (28.6, 8.4)]]
for poly in POURS: dc.polygon([P(*p) for p in poly], fill=150)
CLR = 0.3
for pts, w in traces: dc.line([P(*p) for p in pts], fill=0, width=int(mm(w + 2 * CLR)), joint='curve')
for cx, cy, w, h, tx, ty, rot in padlist: dc.polygon(quad(cx, cy, w, h, tx, ty, rot, CLR), fill=0)
for x, y in thts: dc.ellipse([P(x - 1.15, y + 1.15), P(x + 1.15, y - 1.15)], fill=0)
for x, y in [(13.97, 2.54), (15.24, 50.8), (66.04, 7.62), (66.04, 35.56)]: dc.ellipse([P(x - 2.9, y + 2.9), P(x + 2.9, y - 2.9)], fill=0)
# thermal spokes of the THT joints that sit in a pour
for x, y in thts:
    for a in (0, 90):
        dx, dy = (1.2, 0) if a == 0 else (0, 1.2)
        dc.line([P(x - dx, y - dy), P(x + dx, y + dy)], fill=150, width=int(mm(0.35)))
for pts, w in traces: dc.line([P(*p) for p in pts], fill=255, width=int(mm(w)), joint='curve')

# ---------- exposed gold: pads, THT rings, vias ----------
for cx, cy, w, h, tx, ty, rot in padlist: dg.polygon(quad(cx, cy, w, h, tx, ty, rot), fill=255)
for x, y in thts + [(x0 + 2.54 * i, y) for x0, y, n in [(18.796, 50.8, 10), (45.72, 50.8, 8), (27.94, 2.54, 8), (50.8, 2.54, 6)] for i in range(n)]:
    dg.ellipse([P(x - 0.85, y + 0.85), P(x + 0.85, y - 0.85)], fill=255)
for x, y in [(13.97, 2.54), (15.24, 50.8), (66.04, 7.62), (66.04, 35.56)]:
    dh.ellipse([P(x - 1.6, y + 1.6), P(x + 1.6, y - 1.6)], fill=255)
for x, y in thts:
    dh.ellipse([P(x - 0.45, y + 0.45), P(x + 0.45, y - 0.45)], fill=255)

# ---------- silkscreen ----------
_fc = {}
def font(path, cap_mm):
    k = (path, cap_mm)
    if k not in _fc: _fc[k] = ImageFont.truetype(path, int(round(mm(cap_mm) / 0.716)))
    return _fc[k]
def text(s, x, y, cap=1.0, anchor='mm', rot=0, path=FB):
    """x, y = anchor point in mm. rot=90: reads bottom-to-top."""
    f = font(path, cap)
    if rot == 0:
        ds.text(P(x, y), s, font=f, fill=255, anchor=anchor); return
    l, t, r, b = ds.textbbox((0, 0), s, font=f, anchor='ls')
    im = Image.new('L', (r - l + 8, b - t + 8), 0)
    ImageDraw.Draw(im).text((4 - l, 4 - t), s, font=f, fill=255, anchor='ls')
    im = im.rotate(rot, expand=True)
    px, py = P(x, y)
    if anchor == 'top':      # text end (reading end) at y, centred on x
        ox, oy = px - im.width / 2, py
    elif anchor == 'bottom': # text start at y
        ox, oy = px - im.width / 2, py - im.height
    else:
        ox, oy = px - im.width / 2, py - im.height / 2
    silk.paste(255, (int(ox), int(oy)), im)

LW = int(mm(0.16))
def box(x0, y0, x1, y1): ds.rectangle([P(x0, y1), P(x1, y0)], outline=255, width=LW)
dig = ['8', '~9', '~10', '~11', '12', '13', 'GND', 'AREF']
for i, s in enumerate(['RX←0', 'TX→1', '2', '~3', '4', '~5', '~6', '7']):
    text(s, 63.5 - 2.54 * i, 48.65, 1.05, 'top', 90, FU if '←' in s or '→' in s else FB)
for i, s in enumerate(['8', '~9', '~10', '~11', '12', '13', 'GND', 'AREF']):
    text(s, 41.656 - 2.54 * i, 48.65, 1.05, 'top', 90)
text('DIGITAL (PWM~)', 47.0, 43.6, 1.15)
for i, s in enumerate(['IOREF', 'RESET', '3.3V', '5V', 'GND', 'GND', 'Vin']):
    text(s, 30.48 + 2.54 * i, 4.5, 1.05, 'bottom', 90)
for i in range(6): text(f'A{i}', 50.8 + 2.54 * i, 4.5, 1.05, 'bottom', 90)
text('POWER', 38.1, 9.95, 1.15); text('ANALOG IN', 57.15, 9.95, 1.15)
text('ARDUINO', 49.0, 31.6, 2.1)
text('UNO', 48.6, 26.2, 4.8, path=FR)
text('RESET', 5.6, 44.75, 0.95)
text('ICSP', 18.3, 47.95, 0.95)
text('ICSP', 61.5, 27.94, 0.95, 'mm', 90)
text('ON', 56.4, 33.6, 1.0)
for s, y in zip(('L', 'TX', 'RX'), (43.4, 40.6, 37.8)): text(s, 25.2, y, 1.0)
text('1', 64.4, 31.6, 0.8); text('1', 22.4, 47.3, 0.8)
text('16.000', 17.0, 22.5, 0.7)
text('+', 15.6 - 2.9, 21.4, 1.1); text('+', 22.4 - 2.9, 21.4, 1.1)
# outlines
box(14.2, 41.9, 22.4, 46.9); box(62.2, 24.1, 67.3, 31.75)
ds.rounded_rectangle([P(11.0, 27.6), P(23.0, 22.8)], radius=mm(2.3), outline=255, width=LW)
for cx in (15.6, 22.4):
    ds.line([P(cx - 3.4, 14.3), P(cx - 3.4, 20.9), P(cx + 2.4, 20.9), P(cx + 3.4, 19.9), P(cx + 3.4, 15.3), P(cx + 2.4, 14.3), P(cx - 3.4, 14.3)], fill=255, width=LW)
ds.rectangle([P(2.9, 51.6), P(9.9, 45.2)], outline=255, width=LW)
ds.ellipse([P(28.0, 45.7), P(28.5, 45.2)], fill=255)
for (x, y) in ((27.6, 43.4), (27.6, 40.6), (27.6, 37.8), (58.6, 33.6)):
    ds.rectangle([P(x - 1.5, y + 0.95), P(x + 1.5, y - 0.95)], outline=255, width=int(mm(0.12)))
x1, y1 = L.DIP_PIN1
c = L.xf(-5.4, 5.4, 20.3, 34.6, 45); ds.ellipse([P(c[0] - 0.35, c[1] + 0.35), P(c[0] + 0.35, c[1] - 0.35)], fill=255)
sa = np.asarray(silk) > 0; ga = np.asarray(gold) > 0
vias = []
for pts, w in traces:
    for i in range(1, len(pts) - 1):
        if rng.random() < 0.14: vias.append(pts[i])
vias += [tuple(v) for v in rng.uniform((2, 2), (66, 52), (90, 2))]
def free(x, y):
    for k, tx, ty, tz, rot in L.PLACE:
        if math.hypot(x - tx, y - ty) < 2.0: return False
    if 27.5 < x < 63.8 and 10.8 < y < 22.2: return False
    return 0.8 < x < 65.5 and 0.8 < y < 52.5 and not (y > 47.5 or y < 5.5) and not (x < 11 and 31 < y < 44.5)
for x, y in vias:
    if not free(x, y): continue
    i0, j0 = P(x, y)
    if sa[int(j0) - 50:int(j0) + 50, int(i0) - 50:int(i0) + 50].any() or ga[int(j0) - 45:int(j0) + 45, int(i0) - 45:int(i0) + 45].any(): continue
    dg.ellipse([P(x - 0.42, y + 0.42), P(x + 0.42, y - 0.42)], fill=255)
    dh.ellipse([P(x - 0.2, y + 0.2), P(x + 0.2, y - 0.2)], fill=255)
    dc.ellipse([P(x - 0.42, y + 0.42), P(x + 0.42, y - 0.42)], fill=255)
# silk never prints on pads
silk = Image.fromarray((np.asarray(silk) * (np.asarray(gold) < 128)).astype(np.uint8))

# ---------- compose ----------
A = lambda im: np.asarray(im, np.float32) / 255
cuA, gA, sA, hA = A(cu), A(gold), A(silk), A(hole)
cuA = np.asarray(Image.fromarray((cuA * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.2)), np.float32) / 255
low = np.asarray(Image.fromarray((rng.random((64, 82)) * 255).astype(np.uint8)).resize((IW, IH), Image.BICUBIC), np.float32) / 255
bare = np.array([10, 116, 126], np.float32); over = np.array([30, 150, 160], np.float32)
col = bare[None, None] + (over - bare)[None, None] * cuA[..., None]
col *= (0.97 + 0.06 * low)[..., None]
gc = np.array([226, 186, 104], np.float32)
col = col * (1 - gA[..., None]) + gc * gA[..., None]
col = col * (1 - sA[..., None]) + np.array([236, 238, 233], np.float32) * sA[..., None]
col = col * (1 - hA[..., None]) + np.array([28, 26, 22], np.float32) * hA[..., None]
Image.fromarray(np.clip(col, 0, 255).astype(np.uint8)).save(os.path.join(OUTD, 'uno_base.jpg'), quality=90)

# normal + ORM at 2048
N2 = (2048, int(round(2048 * IH / IW)))
def half(a): return np.asarray(Image.fromarray((np.clip(a, 0, 1) * 255).astype(np.uint8)).resize(N2, Image.LANCZOS), np.float32) / 255
c2, g2, s2, h2 = half(cuA), half(gA), half(sA), half(hA)
peel = rng.standard_normal((N2[1], N2[0])).astype(np.float32)
peel = np.asarray(Image.fromarray(((peel * 0.15 + 0.5) * 255).clip(0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.5)), np.float32) / 255 - 0.5
hgt = 0.55 * c2 + 0.9 * s2 - 0.7 * g2 - 1.2 * h2 + 0.22 * peel
hgt = np.asarray(Image.fromarray(((hgt + 2) / 4 * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.8)), np.float32) / 255 * 4
dx = (np.roll(hgt, -1, 1) - np.roll(hgt, 1, 1)) * 1.6; dy = (np.roll(hgt, -1, 0) - np.roll(hgt, 1, 0)) * 1.6
n = np.stack([-dx, dy, np.ones_like(hgt)], -1); n /= np.linalg.norm(n, axis=-1, keepdims=True)
Image.fromarray(((n * 0.5 + 0.5) * 255).astype(np.uint8)).save(os.path.join(OUTD, 'uno_normal.png'))
rough = 0.35 + 0.04 * peel * 4
rough = rough * (1 - g2) + 0.2 * g2
rough = rough * (1 - s2) + 0.6 * s2
rough = rough * (1 - h2) + 0.8 * h2
ao = 1 - 0.5 * h2
orm = np.stack([ao, np.clip(rough, 0, 1), g2 * (1 - h2)], -1)
Image.fromarray((orm * 255).astype(np.uint8)).save(os.path.join(OUTD, 'uno_orm.png'))

# ---------- chip tops ----------
def chip(w_mm, h_mm, lines, pin1, scale=60, name='x'):
    W_, H_ = int(w_mm * scale), int(h_mm * scale)
    base = np.full((H_, W_, 3), 20, np.float32) + rng.normal(0, 2.2, (H_, W_, 1))
    im = Image.fromarray(np.clip(base, 0, 255).astype(np.uint8))
    d = ImageDraw.Draw(im)
    for s, cap, yf in lines:
        d.text((W_ / 2, H_ * yf), s, font=ImageFont.truetype(FB, int(cap * scale / 0.716)), fill=(118, 118, 114), anchor='mm')
    if pin1:
        x, y, r = pin1; d.ellipse([x * scale - r * scale, y * scale - r * scale, x * scale + r * scale, y * scale + r * scale], fill=(32, 32, 32), outline=(12, 12, 12), width=2)
    im.save(os.path.join(OUTD, name), quality=92)
chip(35.56, 6.35, [('ATMEGA328P-PU', 1.6, 0.36), ('20PU  1931', 1.1, 0.68)], (2.2, 4.4, 0.8), 50, 'chip_dip.jpg')
chip(7.0, 7.0, [('ATMEGA16U2', 0.75, 0.38), ('-AU 1931', 0.6, 0.6)], None, 120, 'chip_tqfp.jpg')
# electrolytic cap top: aluminium, black minus segment toward +X, printed value
S_ = 120; Wc = int(6.6 * S_)
cap = Image.new('RGB', (Wc, Wc), (196, 198, 200)); d = ImageDraw.Draw(cap)
d.pieslice([0, 0, Wc, Wc], -62, 62, fill=(24, 24, 26))
d.rectangle([int(Wc * 0.74), 0, Wc, Wc], fill=(196, 198, 200)); d.pieslice([0, 0, Wc, Wc], -62, 62, fill=(24, 24, 26))
d.text((Wc * 0.42, Wc * 0.40), '47', font=ImageFont.truetype(FB, int(1.3 * S_ / 0.716)), fill=(30, 30, 32), anchor='mm')
d.text((Wc * 0.42, Wc * 0.62), '25V', font=ImageFont.truetype(FB, int(0.9 * S_ / 0.716)), fill=(30, 30, 32), anchor='mm')
for a in (0, 90):   # pressure vent score
    d.line([(Wc / 2 - Wc * 0.18, Wc / 2), (Wc / 2 + Wc * 0.18, Wc / 2)] if a == 0 else [(Wc / 2, Wc / 2 - Wc * 0.18), (Wc / 2, Wc / 2 + Wc * 0.18)], fill=(150, 152, 155), width=3)
cap.save(os.path.join(OUTD, 'cap_top.jpg'), quality=92)
print('texture', IW, IH)
