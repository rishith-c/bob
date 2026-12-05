"""1-channel relay module maps (PIL + numpy), all original: board top baseColor 4096 px wide (dark blue solder mask,
copper under the mask, HASL pads, white silkscreen with every pin and terminal label), normal + ORM at 2048;
relay top pad print (white on the blue shell), PC817 top marking.
usage: python relay_module_tex.py outdir"""
import sys, os
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import relay_module_layout as L

OUTD = sys.argv[1]
W = 4096; PX = W / L.BW; H = int(round(L.BH * PX))
rng = np.random.default_rng(11)
FB = '/System/Library/Fonts/Supplemental/Arial Bold.ttf'
FR = '/System/Library/Fonts/Supplemental/Arial.ttf'
def P(x, y): return (x * PX, (L.BH - y) * PX)
def mm(v): return v * PX
cu, pad, silk = (Image.new('L', (W, H), 0) for _ in range(3))
dc, dp, ds = (ImageDraw.Draw(i) for i in (cu, pad, silk))

def trace(pts, w):
    q = [P(*p) for p in pts]
    dc.line(q, fill=255, width=int(mm(w)), joint='curve')
    for p in q: dc.ellipse([p[0] - mm(w) / 2, p[1] - mm(w) / 2, p[0] + mm(w) / 2, p[1] + mm(w) / 2], fill=255)
def via(x, y):
    cx, cy = P(x, y); r = mm(0.45); dp.ellipse([cx - r, cy - r, cx + r, cy + r], fill=255); dc.ellipse([cx - r, cy - r, cx + r, cy + r], fill=255)
    r = mm(0.2); dp.ellipse([cx - r, cy - r, cx + r, cy + r], fill=80)

# ---------------- copper (under the mask)
poles = L.term_poles(); RP = L.RELAY_PINS
trace([RP['NO'], (9.6, 7.4), poles['NO'][:2]], 2.4)                    # contact side: wide, well spaced traces
trace([RP['NC'], (9.6, 18.6), poles['NC'][:2]], 2.4)
trace([RP['COM'], poles['COM'][:2]], 2.4)
hy = L.HDR
trace([(L.HDR_X, hy['VCC']), (45.2, 17.3), (42.2, 17.3), (41.2, 18.3), (41.2, 22.6), (34.6, 22.6), (33.8, 21.8), (29.5, 21.8), RP['COIL2']], 0.8)
trace([(L.D1[0] - 2.0, L.D1[1]), (34.2, 20.6), (33.8, 21.8)], 0.7)
trace([(L.D1[0] + 2.0, L.D1[1]), (40.3, 19.4), (38.2, 17.3), (35.0, 17.3), (34.34, 16.0), (L.Q1[0] + 0.94, L.Q1[1])], 0.6)
trace([RP['COIL1'], (30.6, 10.4), (30.6, 11.6), (31.5, 12.65), (L.Q1[0] - 0.94, L.Q1[1] - 0.95)], 0.6)
trace([(L.Q1[0] - 0.94, L.Q1[1] + 0.95), (32.46, 16.4), (33.95, 17.6), (L.R3[0] + 0.95, L.R3[1])], 0.4)
trace([(L.R3[0] - 0.95, L.R3[1]), (31.4, 18.6)], 0.4); via(31.4, 18.6)
trace([(L.R1[0] + 0.95, L.R1[1]), (L.LED1[0] - 0.95, L.LED1[1])], 0.45)
trace([(L.R2[0] + 0.95, L.R2[1]), (L.LED2[0] - 0.95, L.LED2[1])], 0.45)
trace([(L.R1[0] - 0.95, L.R1[1]), (35.0, 11.0), (34.4, 10.4)], 0.4); via(34.4, 10.4)
trace([(L.R2[0] - 0.95, L.R2[1]), (35.0, 15.4), (34.6, 14.4), (L.Q1[0] + 0.94, L.Q1[1])], 0.4)
trace([(L.LED1[0] + 0.95, L.LED1[1]), (41.6, 12.0), (42.4, 13.0), (L.HDR_X, hy['GND'])], 0.7)
trace([(L.LED2[0] + 0.95, L.LED2[1]), (41.3, 15.4), (41.3, 17.3), (42.2, 17.3)], 0.45)
op = L.opto_pins()   # [(-x,-y), (-x,+y), (+x,-y), (+x,+y)]
trace([(L.HDR_X, hy['IN']), (44.0, 8.7), (41.6, 8.7), op[3]], 0.45)
trace([op[2], (42.8, 4.93), (43.6, 5.8)], 0.45); via(43.6, 5.8)
trace([op[1], (32.69, 9.7)], 0.45); via(32.69, 9.7)
trace([op[0], (31.5, 3.7), (29.6, 3.7)], 0.45); via(29.6, 3.7)
# ground pour along the back edge of the low-voltage side
dc.polygon([P(*p) for p in [(42.6, 19.2), (49.2, 19.2), (49.2, 25.2), (31.0, 25.2), (31.0, 23.6), (42.6, 23.6)]], fill=255)
trace([(L.HDR_X, hy['GND']), (48.6, 14.6), (48.6, 19.6)], 0.7)
for x, y in L.HOLES:
    cx, cy = P(x, y); r = mm(2.7); dc.ellipse([cx - r, cy - r, cx + r, cy + r], fill=0)

# ---------------- pads (HASL)
for x, y, d in L.tht_pins():
    cx, cy = P(x, y); r = mm(d / 2)
    square = (x, y) == (L.HDR_X, hy['VCC']) or (x, y) == L.opto_pins()[1]
    (dp.rectangle if square else dp.ellipse)([cx - r, cy - r, cx + r, cy + r], fill=255)
    r = mm(0.5 if d > 1.6 else 0.4); dp.ellipse([cx - r, cy - r, cx + r, cy + r], fill=60)
def rpad(cx, cy, w, h, tx, ty, rot=0):
    q = [P(*L.xf(cx + a * w / 2, cy + b * h / 2, tx, ty, rot)) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    dp.polygon(q, fill=255)
for (x, y) in (L.R1, L.R2, L.R3, L.LED1, L.LED2):
    for sx in (-1, 1): rpad(sx * 0.95, 0, 1.0, 1.35, x, y)
for sx in (-1, 1): rpad(sx * 2.0, 0, 2.5, 1.7, *L.D1)
for px_, py_ in ((-0.94, 0.95), (-0.94, -0.95), (0.94, 0.0)): rpad(px_ * 1.12, py_, 1.0, 0.75, *L.Q1)

# ---------------- silkscreen
def font(h, f=FB): return ImageFont.truetype(f, int(mm(h)))
def text(s, x, y, h, anchor='mm', f=FB): ds.text(P(x, y), s, font=font(h, f), fill=255, anchor=anchor)
def box(x0, y0, x1, y1, w=0.15): ds.rectangle([P(x0, y1), P(x1, y0)], outline=255, width=int(mm(w)))
def circ(x, y, r, w=0.15):
    cx, cy = P(x, y); R = mm(r); ds.ellipse([cx - R, cy - R, cx + R, cy + R], outline=255, width=int(mm(w)))
def line(pts, w=0.15): ds.line([P(*p) for p in pts], fill=255, width=int(mm(w)))
for nm, y in hy.items(): text(nm, 44.75, y, 1.15, 'rm')
for nm, v in poles.items(): text(nm, 8.55, v[1] + (1.9 if nm != 'COM' else 0.0) * (1 if nm == 'NC' else -1) * 0 , 1.05, 'lm')
text('1 Relay Module', 20.5, 2.5, 1.7)
text('5V', 36.0, 2.5, 1.3)
text('10A 250VAC  10A 30VDC', 20.5, 23.4, 1.05, f=FR)
text('K1', 9.6, 23.4, 0.9)
text('PWR', L.LED1[0], 10.35, 0.8); text('ON', L.LED2[0], 17.0, 0.8)
text('U1', 36.5, 9.75, 0.75); text('Q1', 31.6, 15.9, 0.7); text('D1', 37.6, 18.75, 0.7)
text('R1', L.R1[0], 13.35, 0.65); text('R2', L.R2[0], 16.75, 0.65); text('R3', L.R3[0], 20.0, 0.65)
box(L.RX - L.RL / 2 - 0.25, L.RY - L.RW / 2 - 0.25, L.RX + L.RL / 2 + 0.25, L.RY + L.RW / 2 + 0.25, 0.18)
box(L.HDR_X - 1.45, hy['IN'] - 1.45, L.HDR_X + 1.45, hy['VCC'] + 1.45, 0.15)
box(0.5, 5.3, 8.4, 20.7, 0.15)
box(L.OX - 3.0, L.OY - 2.5, L.OX + 3.0, L.OY + 2.5, 0.12); circ(L.OX - 2.3, L.OY + 3.2, 0.25, 0.25)
for (x, y) in (L.R1, L.R2, L.R3, L.LED1, L.LED2):
    for sy in (-0.85, 0.85): line([(x - 0.35, y + sy), (x + 0.35, y + sy)], 0.1)
box(L.D1[0] - 3.4, L.D1[1] - 1.55, L.D1[0] + 3.4, L.D1[1] + 1.55, 0.12); line([(L.D1[0] - 3.0, L.D1[1] - 1.55), (L.D1[0] - 3.0, L.D1[1] + 1.55)], 0.3)
for x, y in L.HOLES: circ(x, y, 2.3, 0.15)

# ---------------- compose
def arr(im, blur=0):
    if blur: im = im.filter(ImageFilter.GaussianBlur(blur))
    return np.asarray(im, np.float32) / 255
silk = Image.fromarray((np.asarray(silk) * (np.asarray(pad) == 0)).astype(np.uint8))
C, PD, SK = arr(cu, 1.2), np.clip(arr(pad, 0.8), 0, 1), arr(silk, 0.9)
hole_dark = (np.asarray(pad) == 60) | (np.asarray(pad) == 80)
grain = rng.standard_normal((H // 4, W // 4)).astype(np.float32)
grain = np.asarray(Image.fromarray(((grain * 0.5 + 0.5).clip(0, 1) * 255).astype(np.uint8)).resize((W, H), Image.BICUBIC), np.float32) / 255 - 0.5
mask_rgb = np.array([9, 27, 84], np.float32); mask_cu = np.array([17, 46, 124], np.float32)
hasl = np.array([200, 201, 197], np.float32); silk_rgb = np.array([238, 238, 232], np.float32)
img = mask_rgb[None, None] * (1 - C[..., None]) + mask_cu[None, None] * C[..., None]
img *= (1 + grain[..., None] * 0.06)
img = img * (1 - PD[..., None]) + hasl[None, None] * PD[..., None] * (1 + grain[..., None] * 0.1)
img = img * (1 - SK[..., None]) + silk_rgb[None, None] * SK[..., None]
img[hole_dark] = (26, 24, 22)
Image.fromarray(img.clip(0, 255).astype(np.uint8)).save(os.path.join(OUTD, 'relay_base.jpg'), quality=90)
W2, H2 = 2048, H // 2
h = np.maximum(C * 0.6, PD * 0.9) + SK * 0.7
hs = np.asarray(Image.fromarray((h / 2 * 255).astype(np.uint8)).resize((W2, H2), Image.LANCZOS).filter(ImageFilter.GaussianBlur(1.0)), np.float32) / 255
dx = (np.roll(hs, -1, 1) - np.roll(hs, 1, 1)) * 6; dy = (np.roll(hs, -1, 0) - np.roll(hs, 1, 0)) * 6
n = np.stack([-dx, dy, np.ones_like(hs)], -1); n /= np.linalg.norm(n, axis=-1, keepdims=True)
Image.fromarray(((n * 0.5 + 0.5) * 255).astype(np.uint8)).save(os.path.join(OUTD, 'relay_normal.png'))
rs = lambda a: np.asarray(Image.fromarray((a * 255).clip(0, 255).astype(np.uint8)).resize((W2, H2), Image.LANCZOS), np.float32) / 255
pd2, sk2, g2 = rs(PD), rs(SK), rs(grain + 0.5) - 0.5
rough = 0.3 + g2 * 0.05; rough = rough * (1 - pd2) + 0.24 * pd2; rough = rough * (1 - sk2) + 0.62 * sk2
Image.fromarray((np.stack([np.ones_like(rough), rough, pd2 * 0.95], -1) * 255).clip(0, 255).astype(np.uint8)).save(os.path.join(OUTD, 'relay_orm.png'))

# ---------------- relay top pad print: white on the shell blue (same RGB as the 'relay_blue' material)
BLUE = (33, 96, 198)
TW, TH = 1520, 1240
im = Image.new('RGB', (TW, TH), BLUE); ink = Image.new('L', (TW, TH), 0); d = ImageDraw.Draw(ink)
def t(s, x, y, sz, f=FB): d.text((x * TW, y * TH), s, font=ImageFont.truetype(f, int(sz * TH)), fill=255, anchor='mm')
t('SONGLE', 0.5, 0.2, 0.15)
d.rectangle([0.2 * TW, 0.295 * TH, 0.8 * TW, 0.302 * TH], fill=255)
t('SRD-05VDC-SL-C', 0.5, 0.42, 0.105)
t('10A 250VAC   10A 125VAC', 0.5, 0.6, 0.068, FR)
t('10A 30VDC    10A 28VDC', 0.5, 0.72, 0.068, FR)
t('5VDC', 0.5, 0.86, 0.06, FR)
a = np.asarray(ink.filter(ImageFilter.GaussianBlur(1.1)), np.float32) / 255
spk = np.asarray(Image.fromarray((rng.random((TH // 3, TW // 3)) * 255).astype(np.uint8)).resize((TW, TH), Image.BICUBIC), np.float32) / 255
a = a * (0.86 + 0.14 * spk)                                             # pad print: slightly uneven ink
rgb = np.asarray(im, np.float32) * (1 - a[..., None]) + np.array([236, 238, 240], np.float32) * a[..., None]
Image.fromarray(rgb.clip(0, 255).astype(np.uint8)).save(os.path.join(OUTD, 'relay_top.jpg'), quality=93)

# ---------------- PC817 marking (laser-etched grey on black epoxy), u along the 6.5 mm side
im = Image.new('RGB', (650, 460), (22, 22, 23)); d = ImageDraw.Draw(im)
d.text((325, 170), 'PC817', font=ImageFont.truetype(FB, 120), fill=(126, 126, 128), anchor='mm')
d.text((325, 310), 'C 2437', font=ImageFont.truetype(FB, 84), fill=(126, 126, 128), anchor='mm')
d.ellipse([40, 30, 96, 86], fill=(12, 12, 13))
nz = (rng.standard_normal((460, 650)) * 3).astype(np.int16)
Image.fromarray((np.asarray(im, np.int16) + nz[..., None]).clip(0, 255).astype(np.uint8)).save(os.path.join(OUTD, 'opto_top.jpg'), quality=92)
print('ok', W, H)
