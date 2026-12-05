"""Raspberry Pi 5 top-side board maps, baked procedurally (no photos): baseColor 4096 px wide
(solder mask, copper traces and pours seen through the mask, tented vias, ENIG pads and mounting rings, white
silkscreen text), plus a height-derived normal map and an ORM (occlusion, roughness, metal) map at 2048.
Board frame: mm, x 0..85 right, y 0..56 up (GPIO along the top edge, USB/Ethernet on the right).
usage: pi5_board_tex.py out_dir [pads.json]"""
import sys, os, json, math
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter
out = sys.argv[1]; pads = json.load(open(sys.argv[2])) if len(sys.argv) > 2 else []
BW, BH = 85.0, 56.0
S = 4096 / BW                       # px per mm
W, H = 4096, int(round(BH * S))
rng = np.random.default_rng(4)
def px(x, y): return (x * S, (BH - y) * S)
def R(x0, y0, x1, y1): a, b = px(x0, y1), px(x1, y0); return [a[0], a[1], b[0], b[1]]

# layers as greyscale masks
cu = Image.new('L', (W, H), 0); dc = ImageDraw.Draw(cu)      # copper under mask (traces, pours)
gold = Image.new('L', (W, H), 0); dg = ImageDraw.Draw(gold)  # exposed ENIG
silk = Image.new('L', (W, H), 0); ds = ImageDraw.Draw(silk)
via = Image.new('L', (W, H), 0); dv = ImageDraw.Draw(via)

# keep-outs from the official STEP (board mm)
chips = {'soc': (24.4, 14.0, 41.9, 31.5), 'ram': (25.6, 33.9, 40.7, 44.5), 'rp1': (52.2, 28.8, 64.8, 41.4),
         'phy': (59.5, 19.0, 68.5, 28.0), 'pmic': (8.4, 12.4, 14.0, 18.0), 'wifi': (6.6, 35.9, 18.0, 49.5),
         'usbc': (6.4, 0, 16.0, 6.4), 'hdmi0': (21.9, 0, 29.7, 7.2), 'hdmi1': (35.3, 0, 43.1, 7.2),
         'ffc0': (46.8, 0, 50.9, 17.1), 'ffc1': (53.0, 0, 57.1, 17.1), 'pcie': (0.8, 22.8, 5.0, 37.1),
         'btn': (0, 16.0, 3.3, 21.0), 'hdr': (6.8, 49.7, 58.2, 55.3), 'fan': (65.0, 40.1, 70.0, 47.9)}

def trace(pts, w):
    dc.line([px(*p) for p in pts], fill=255, width=max(1, int(w * S)), joint='curve')
def route(a, b, w=0.16, bend=None):
    (x0, y0), (x1, y1) = a, b
    dx, dy = x1 - x0, y1 - y0
    if bend is None: bend = rng.random() < 0.5
    d = min(abs(dx), abs(dy))
    if bend: m = (x0 + math.copysign(d, dx), y0 + math.copysign(d, dy))
    else: m = (x1 - math.copysign(d, dx), y1 - math.copysign(d, dy))
    trace([a, m, b], w)
def vias_at(p, r=0.3):
    x, y = px(*p); rr = r * S
    dv.ellipse([x - rr, y - rr, x + rr, y + rr], fill=255)

# --- buses: SoC <-> RAM, SoC -> HDMI pairs, SoC -> RP1 (PCIe), RP1 -> GPIO / USB / Ethernet PHY, SoC -> PCIe FFC, PMIC
for i in range(26):
    x = 26.0 + i * 0.52
    trace([(x, 31.5), (x + 0.3, 32.6), (x + 0.3, 33.9)], 0.12)
for k, hx in enumerate((25.8, 39.2)):
    for j in range(4):
        for s_ in (-0.13, 0.13):
            x = 27.0 + k * 7.0 + j * 0.9 + s_
            route((x, 14.0), (hx - 1.6 + j * 1.05 + s_, 7.4), 0.11, bend=False)
for j in range(4):
    for s_ in (-0.13, 0.13):
        route((41.9, 24.0 + j * 1.0 + s_), (52.2, 31.0 + j * 1.0 + s_), 0.11, bend=True)
for j in range(12):
    route((53.0 + j * 0.9, 41.4), (9.0 + j * 4.1, 49.6), 0.13, bend=False)
for j in range(6):
    route((64.8, 31.0 + j * 1.4), (70.2, 24.0 + j * 2.4), 0.14, bend=True)
    route((64.8, 38.0 + j * 0.5), (70.2, 42.0 + j * 1.8), 0.14, bend=False)
    route((62.0 + j * 0.9, 28.8), (64.0 + j * 0.6, 28.0), 0.13, bend=True)
for j in range(4):
    for s_ in (-0.13, 0.13):
        route((24.4, 20.0 + j * 1.2 + s_), (5.0, 26.0 + j * 2.0 + s_), 0.11, bend=True)
        route((44.0 + j * 0.9, 17.1), (41.9, 15.0 + j * 0.8 + s_), 0.11, bend=False)
for j in range(4):
    route((16.0, 3.0 + j * 0.8), (24.4, 15.0 + j * 0.7), 0.3, bend=True)
    route((14.0, 13.0 + j * 1.0), (24.4, 22.0 + j * 1.0), 0.25, bend=False)
for _ in range(1000):
    x, y = rng.uniform(1.5, 69), rng.uniform(1.5, 54.5)
    if any(a - .3 < x < c + .3 and b - .3 < y < d + .3 for a, b, c, d in chips.values()): continue
    L = rng.uniform(0.6, 4.0); ang = rng.integers(0, 8) * math.pi / 4
    trace([(x, y), (x + L * math.cos(ang), y + L * math.sin(ang))], rng.choice([0.12, 0.15, 0.2]))
    if rng.random() < 0.55: vias_at((x, y), 0.28)
for x in np.arange(2.0, 84.0, 1.6):
    for y in (0.9, 55.1):
        if rng.random() < 0.8: vias_at((x, y), 0.25)
for y in np.arange(2.0, 54.0, 1.6):
    vias_at((0.9, y), 0.25); vias_at((69.6, y), 0.25)
dc.rectangle(R(16.5, 8.0, 22.0, 13.5), fill=150)
dc.rectangle(R(44.0, 19.0, 51.0, 27.0), fill=150)

# --- ENIG: mounting rings, test points, passive pads
for (x, y) in ((3.5, 3.5), (61.5, 3.5), (3.5, 52.5), (61.5, 52.5)):
    cx, cy = px(x, y); r = 3.1 * S
    dg.ellipse([cx - r, cy - r, cx + r, cy + r], fill=255)
for (x, y) in [(20.5, 11.0), (21.6, 11.0), (45.0, 30.0), (46.2, 30.0), (19.5, 46.0), (44.0, 38.0), (66.0, 12.0)]:
    cx, cy = px(x, y); r = 0.5 * S
    dg.ellipse([cx - r, cy - r, cx + r, cy + r], fill=255)
for p in pads:
    x, y, w, h = p
    dg.rectangle(R(x - w / 2, y - h / 2, x + w / 2, y + h / 2), fill=255)

# --- silkscreen (plain text, no logos)
FONT = '/System/Library/Fonts/Supplemental/Arial.ttf'; FONTB = '/System/Library/Fonts/Supplemental/Arial Bold.ttf'
def text(s, x, y, h_mm, rot=0, bold=False, anchor='lm'):
    f = ImageFont.truetype(FONTB if bold else FONT, max(8, int(h_mm * S)))
    l, t, r_, b = f.getbbox(s); tw, th = r_ - l + 8, b - t + 8
    im = Image.new('L', (tw, th), 0); ImageDraw.Draw(im).text((4 - l, 4 - t), s, font=f, fill=255)
    if rot: im = im.rotate(rot, expand=True)
    cx, cy = px(x, y)
    ox = {'l': 0, 'm': im.width / 2, 'r': im.width}[anchor[0]]; oy = {'t': 0, 'm': im.height / 2, 'b': im.height}[anchor[1]]
    silk.paste(255, (int(cx - ox), int(cy - oy)), im)
text('Raspberry Pi 5', 42.3, 47.4, 1.45, bold=True, anchor='lm')
text('\u00a9 2023 Raspberry Pi Ltd', 42.3, 45.4, 0.75, anchor='lm')
text('HDMI0', 25.8, 8.4, 0.8, anchor='mm'); text('HDMI1', 39.2, 8.4, 0.8, anchor='mm')
text('CAM/DISP 0', 46.0, 9.0, 0.75, rot=90, anchor='mm'); text('CAM/DISP 1', 52.0, 9.0, 0.75, rot=90, anchor='mm')
text('PCIe', 6.0, 30.0, 0.8, rot=90, anchor='mm')
text('FAN', 67.5, 39.2, 0.75, anchor='mm')
text('POWER', 11.2, 7.3, 0.75, anchor='mm')
text('BAT', 19.0, 8.0, 0.7, anchor='mm'); text('UART', 32.5, 7.4, 0.7, anchor='mm')
text('PoE', 67.6, 49.4, 0.7, anchor='mm')
text('PWR', 4.6, 19.8, 0.6, anchor='lm')
text('Made in UK', 44.5, 21.5, 0.8, anchor='mm')
text('1', 7.4, 48.9, 0.8, anchor='mm')
for i, lab in enumerate(('U1', 'U2', 'U3', 'U5', 'U7', 'U8')):
    text(lab, [23.4, 24.6, 51.6, 58.8, 15.0, 9.0][i], [22.0, 41.5, 35.0, 18.4, 15.0, 33.5][i], 0.7, anchor='mm')
for (a, b, c, d) in ((24.2, 13.8, 42.1, 31.7), (52.0, 28.6, 65.0, 41.6), (25.4, 33.7, 40.9, 44.7)):
    ds.rectangle(R(a, b, c, d), outline=255, width=int(0.12 * S))
for (x, y) in ((23.9, 31.9), (51.6, 41.9), (25.0, 45.0)):
    cx, cy = px(x, y); r = 0.25 * S; ds.ellipse([cx - r, cy - r, cx + r, cy + r], fill=255)
ds.rectangle(R(6.8, 49.6, 58.1, 55.4), outline=255, width=int(0.12 * S))
ds.line([px(9.6, 49.6), px(9.6, 55.4)], fill=255, width=int(0.12 * S))

# --- compose
def arr(im, blur=0):
    if blur: im = im.filter(ImageFilter.GaussianBlur(blur))
    return np.asarray(im, np.float32) / 255
cuA, goA, siA, viA = arr(cu, 0.6), arr(gold, 0.5), arr(silk, 0.7), arr(via, 0.6)
noise = np.asarray(Image.fromarray((rng.random((H // 8, W // 8)) * 255).astype(np.uint8)).resize((W, H), Image.BICUBIC), np.float32) / 255
mask = np.array([14, 92, 44], np.float32)          # Pi green solder mask over bare laminate
over_cu = np.array([30, 116, 60], np.float32)       # mask over copper reads lighter
col = mask[None, None] * (1 - cuA[..., None]) + over_cu[None, None] * cuA[..., None]
col = col * (0.94 + 0.1 * noise[..., None])
viaC = np.array([40, 118, 64], np.float32); col = col * (1 - viA[..., None]) + viaC * viA[..., None]
goldC = np.array([214, 172, 92], np.float32); col = col * (1 - goA[..., None]) + goldC * goA[..., None]
silkC = np.array([236, 238, 230], np.float32); col = col * (1 - siA[..., None]) + silkC * siA[..., None]
Image.fromarray(np.clip(col, 0, 255).astype(np.uint8)).save(os.path.join(out, 'pi5_board_base.jpg'), quality=86, optimize=True)
# height -> normal (2048), ORM (2048)
h2 = lambda a: np.asarray(Image.fromarray((a * 255).astype(np.uint8)).resize((2048, int(2048 * H / W)), Image.BILINEAR), np.float32) / 255
ht = 0.35 * h2(cuA) + 0.6 * h2(siA) + 0.45 * h2(viA) - 0.2 * h2(goA)
g = 6.0
dx = (np.roll(ht, -1, 1) - np.roll(ht, 1, 1)) * g; dy = (np.roll(ht, -1, 0) - np.roll(ht, 1, 0)) * g
n = np.stack([-dx, dy, np.ones_like(ht)], -1); n /= np.linalg.norm(n, axis=-1, keepdims=True)
Image.fromarray(((n * .5 + .5) * 255).astype(np.uint8)).save(os.path.join(out, 'pi5_board_normal.jpg'), quality=90)
G2, S2 = h2(goA), h2(siA)
rough = 0.35 * (1 - G2 - S2).clip(0, 1) + 0.2 * G2 + 0.6 * S2
metal = G2
orm = np.stack([np.ones_like(rough), rough, metal], -1)
Image.fromarray((orm * 255).astype(np.uint8)).save(os.path.join(out, 'pi5_board_orm.jpg'), quality=90)
print('ok', W, H)
