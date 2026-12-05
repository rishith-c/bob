"""Raspberry Pi 4 Model B top-side board maps, baked procedurally (no photos): baseColor 4096 px wide
(solder mask, copper traces and pours seen through the mask, tented vias, ENIG pads and mounting rings, white
silkscreen text), plus a height-derived normal map and an ORM (occlusion, roughness, metal) map at 2048.
Board frame: mm, x 0..85 right, y 0..56 up (GPIO along the top edge, USB/Ethernet on the right).
usage: pi4_board_tex.py out_dir [pads.json]"""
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

# keep-outs: parts that cover the board (traces under them are invisible anyway, but avoid silk there)
chips = {'soc': (21.7, 25.1, 36.8, 40.1), 'ram': (39.8, 25.2, 49.9, 39.7), 'vl805': (55.1, 19.6, 63.9, 28.4),
         'pmic': (55.1, 34.6, 61.9, 41.4), 'wifi': (6.5, 36.1, 17.5, 49.1), 'usbc': (6.7, 0, 15.7, 7.5),
         'hdmi0': (22.75, 0, 29.25, 5.5), 'hdmi1': (36.25, 0, 42.75, 5.5), 'audio': (50.4, 0, 57.6, 12.5),
         'csi': (43.9, 0.3, 48.9, 22.7), 'dsi': (1.6, 16.8, 6.6, 39.2), 'hdr': (6.9, 49.9, 57.9, 55.1)}

def trace(pts, w):
    dc.line([px(*p) for p in pts], fill=255, width=max(1, int(w * S)), joint='curve')
def route(a, b, w=0.16, bend=None):
    (x0, y0), (x1, y1) = a, b
    dx, dy = x1 - x0, y1 - y0
    if bend is None: bend = rng.random() < 0.5
    d = min(abs(dx), abs(dy))
    if bend:   # 45 deg first, then straight
        m = (x0 + math.copysign(d, dx), y0 + math.copysign(d, dy))
    else:
        m = (x1 - math.copysign(d, dx), y1 - math.copysign(d, dy))
    trace([a, m, b], w)
def vias_at(p, r=0.3):
    x, y = px(*p); rr = r * S
    dv.ellipse([x - rr, y - rr, x + rr, y + rr], fill=255)

# --- buses: SoC <-> RAM (dense parallel), SoC -> HDMI diff pairs, SoC -> USB-C/PMIC, VL805 -> USB stacks, SoC -> GPIO
for i in range(26):
    y = 26.0 + i * 0.52
    trace([(36.8, y), (38.0, y + 0.3), (39.8, y + 0.3)], 0.12)
for k, hx in enumerate((26.0, 39.5)):
    for j in range(4):
        for s_ in (-0.13, 0.13):
            x = 23.6 + k * 2.6 + j * 0.9 + s_
            route((x, 25.1), (hx - 1.6 + j * 1.05 + s_, 5.6), 0.11, bend=False)
for j in range(10):
    route((22.5 + j * 0.8, 40.1), (9.0 + j * 2.54, 49.6), 0.14, bend=True)
for j in range(8):
    route((36.0, 40.1 - j * 0.6), (55.0, 36.0 + j * 0.6), 0.14, bend=False)
for j in range(6):
    route((63.9, 20.0 + j * 1.2), (70.0, 6.0 + j * 2.2), 0.14, bend=True)
    route((63.9, 26.5 + j * 0.3), (72.0, 22.0 + j * 2.0), 0.14, bend=False)
for j in range(5):
    route((21.7, 27.0 + j * 1.2), (6.6, 20.0 + j * 3.6), 0.14, bend=True)
    route((44.0 + j * 0.9, 22.7), (36.8, 26.0 + j * 0.8), 0.13, bend=False)
for j in range(4):
    route((15.7, 4.0 + j * 0.8), (21.7, 26.0 + j * 0.7), 0.3, bend=True)
    route((61.9, 38.0 + j * 0.8), (66.0, 46.0 + j * 1.2), 0.25, bend=True)
# random short stubs + vias across the open board
for _ in range(900):
    x, y = rng.uniform(1.5, 66), rng.uniform(1.5, 54.5)
    if any(a - .3 < x < c + .3 and b - .3 < y < d + .3 for a, b, c, d in chips.values()): continue
    L = rng.uniform(0.6, 4.0); ang = rng.integers(0, 8) * math.pi / 4
    trace([(x, y), (x + L * math.cos(ang), y + L * math.sin(ang))], rng.choice([0.12, 0.15, 0.2]))
    if rng.random() < 0.55: vias_at((x, y), 0.28)
# ground stitching vias along the edges and the RJ45 side
for x in np.arange(2.0, 84.0, 1.6):
    for y in (0.9, 55.1):
        if rng.random() < 0.8: vias_at((x, y), 0.25)
for y in np.arange(2.0, 54.0, 1.6):
    vias_at((0.9, y), 0.25); vias_at((65.3, y), 0.25)
# copper pours (hatched area under the PMIC/power section reads as a lighter flat field)
dc.rectangle(R(63.5, 30.0, 69.0, 42.0), fill=150)
dc.rectangle(R(16.5, 7.0, 21.0, 17.0), fill=150)

# --- ENIG: mounting rings, test points, passive pads
for (x, y) in ((3.5, 3.5), (61.5, 3.5), (3.5, 52.5), (61.5, 52.5)):
    cx, cy = px(x, y); r = 3.1 * S
    dg.ellipse([cx - r, cy - r, cx + r, cy + r], fill=255)
for (x, y) in [(18.5, 9.0), (19.6, 9.0), (20.7, 9.0), (64.2, 15.0), (64.2, 16.2), (33.0, 45.0), (34.2, 45.0), (5.0, 45.0), (52.0, 46.5)]:
    cx, cy = px(x, y); r = 0.5 * S
    dg.ellipse([cx - r, cy - r, cx + r, cy + r], fill=255)
for p in pads:      # [x, y, w, h] pads of placed SMD parts
    x, y, w, h = p
    dg.rectangle(R(x - w / 2, y - h / 2, x + w / 2, y + h / 2), fill=255)

# --- silkscreen
FONT = '/System/Library/Fonts/Supplemental/Arial.ttf'; FONTB = '/System/Library/Fonts/Supplemental/Arial Bold.ttf'
def text(s, x, y, h_mm, rot=0, bold=False, anchor='lm'):
    f = ImageFont.truetype(FONTB if bold else FONT, max(8, int(h_mm * S)))
    l, t, r_, b = f.getbbox(s); tw, th = r_ - l + 8, b - t + 8
    im = Image.new('L', (tw, th), 0); ImageDraw.Draw(im).text((4 - l, 4 - t), s, font=f, fill=255)
    if rot: im = im.rotate(rot, expand=True)
    cx, cy = px(x, y)
    ox = {'l': 0, 'm': im.width / 2, 'r': im.width}[anchor[0]]; oy = {'t': 0, 'm': im.height / 2, 'b': im.height}[anchor[1]]
    silk.paste(255, (int(cx - ox), int(cy - oy)), im)
text('Raspberry Pi 4 Model B', 30.5, 47.6, 1.25, anchor='lm')
text('\u00a9 Raspberry Pi 2018', 30.5, 45.9, 1.0, anchor='lm')
text('CE', 33.0, 20.0, 2.2, bold=True, anchor='mm')
text('FC', 22.0, 18.2, 2.0, bold=True, anchor='mm')
text('HDMI', 32.7, 12.5, 1.5, rot=90, bold=True, anchor='mm')
text('HDMI0', 26.0, 7.0, 0.8, anchor='mm'); text('HDMI1', 39.5, 7.0, 0.8, anchor='mm')
text('POWER IN', 11.2, 9.0, 0.8, anchor='mm')
text('AUDIO', 54.0, 14.0, 0.8, anchor='mm')
text('CAMERA', 50.0, 11.5, 0.8, rot=90, anchor='mm')
text('DISPLAY', 7.6, 28.0, 0.8, rot=90, anchor='mm')
text('PoE', 61.5, 49.6, 0.9, anchor='mm')
text('RUN', 66.0, 7.0, 0.7, anchor='mm'); text('J2', 66.0, 8.4, 0.7, anchor='mm')
text('GLOBAL_EN', 69.0, 30.0, 0.7, rot=90, anchor='mm')
text('Made in UK', 18.5, 23.0, 0.8, anchor='mm')
text('PWR', 2.4, 6.0, 0.6, anchor='lm'); text('ACT', 2.4, 13.4, 0.6, anchor='lm')
text('1', 6.6, 50.2, 0.8, anchor='mm')
for i, lab in enumerate(('U3', 'U8', 'U5', 'U2', 'U6', 'U10')):
    text(lab, [37.5, 52.0, 64.6, 19.2, 54.6, 18.3][i], [42.0, 23.0, 29.5, 42.0, 43.0, 35.5][i], 0.7, anchor='mm')
# part outlines (silk boxes) for a few parts and the pin-1 marks
for (a, b, c, d) in ((54.6, 19.1, 64.4, 28.9), (54.6, 34.1, 62.4, 41.9), (39.3, 24.7, 50.4, 40.2)):
    ds.rectangle(R(a, b, c, d), outline=255, width=int(0.12 * S))
for (x, y) in ((54.2, 29.3), (54.2, 42.3), (38.9, 40.6), (21.2, 40.6)):
    cx, cy = px(x, y); r = 0.25 * S; ds.ellipse([cx - r, cy - r, cx + r, cy + r], fill=255)
ds.rectangle(R(6.8, 49.6, 57.9, 55.4), outline=255, width=int(0.12 * S))       # GPIO outline
ds.line([px(9.6, 49.6), px(9.6, 55.4)], fill=255, width=int(0.12 * S))

# --- compose
def arr(im, blur=0):
    if blur: im = im.filter(ImageFilter.GaussianBlur(blur))
    return np.asarray(im, np.float32) / 255
cuA, goA, siA, viA = arr(cu, 0.6), arr(gold, 0.5), arr(silk, 0.7), arr(via, 0.6)
noise = np.asarray(Image.fromarray((rng.random((H // 8, W // 8)) * 255).astype(np.uint8)).resize((W, H), Image.BICUBIC), np.float32) / 255
mask = np.array([28, 112, 62], np.float32)          # Pi green solder mask over bare laminate
over_cu = np.array([44, 136, 76], np.float32)       # mask over copper reads lighter
col = mask[None, None] * (1 - cuA[..., None]) + over_cu[None, None] * cuA[..., None]
col = col * (0.94 + 0.1 * noise[..., None])
viaC = np.array([60, 140, 84], np.float32); col = col * (1 - viA[..., None]) + viaC * viA[..., None]
goldC = np.array([214, 172, 92], np.float32); col = col * (1 - goA[..., None]) + goldC * goA[..., None]
silkC = np.array([236, 238, 230], np.float32); col = col * (1 - siA[..., None]) + silkC * siA[..., None]
Image.fromarray(np.clip(col, 0, 255).astype(np.uint8)).save(os.path.join(out, 'pi4_board_base.jpg'), quality=86, optimize=True)
# height -> normal (2048), ORM (2048)
h2 = lambda a: np.asarray(Image.fromarray((a * 255).astype(np.uint8)).resize((2048, int(2048 * H / W)), Image.BILINEAR), np.float32) / 255
ht = 0.35 * h2(cuA) + 0.6 * h2(siA) + 0.45 * h2(viA) - 0.2 * h2(goA)
g = 6.0
dx = (np.roll(ht, -1, 1) - np.roll(ht, 1, 1)) * g; dy = (np.roll(ht, -1, 0) - np.roll(ht, 1, 0)) * g
n = np.stack([-dx, dy, np.ones_like(ht)], -1); n /= np.linalg.norm(n, axis=-1, keepdims=True)
Image.fromarray(((n * .5 + .5) * 255).astype(np.uint8)).save(os.path.join(out, 'pi4_board_normal.jpg'), quality=90)
G2, S2 = h2(goA), h2(siA)
rough = 0.35 * (1 - G2 - S2).clip(0, 1) + 0.2 * G2 + 0.6 * S2
metal = G2
orm = np.stack([np.ones_like(rough), rough, metal], -1)
Image.fromarray((orm * 255).astype(np.uint8)).save(os.path.join(out, 'pi4_board_orm.jpg'), quality=90)
print('ok', W, H)
