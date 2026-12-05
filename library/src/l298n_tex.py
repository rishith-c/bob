"""L298N module maps (PIL + numpy), all original: board top baseColor 4096 px (red solder mask, copper under the
mask, HASL pads, white silkscreen with the real labels), normal + ORM at 2048; Multiwatt15 front marking,
78M05 top marking and the electrolytic sleeve (wrap-around, 470uF 25V, minus stripe).
usage: python l298n_tex.py outdir"""
import sys, os, math
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import l298n_layout as L

OUTD = sys.argv[1]
N = 4096; PX = N / L.BW
rng = np.random.default_rng(5)
FB = '/System/Library/Fonts/Supplemental/Arial Bold.ttf'
FR = '/System/Library/Fonts/Supplemental/Arial.ttf'
def P(x, y): return (x * PX, (L.BH - y) * PX)
def mm(v): return v * PX
cu, pad, silk = (Image.new('L', (N, N), 0) for _ in range(3))
dc, dp, ds = (ImageDraw.Draw(i) for i in (cu, pad, silk))

def trace(pts, w):
    q = [P(*p) for p in pts]
    dc.line(q, fill=255, width=int(mm(w)), joint='curve')
    for p in q: dc.ellipse([p[0] - mm(w) / 2, p[1] - mm(w) / 2, p[0] + mm(w) / 2, p[1] + mm(w) / 2], fill=255)
def via(x, y):
    cx, cy = P(x, y); r = mm(0.45); dp.ellipse([cx - r, cy - r, cx + r, cy + r], fill=255); dc.ellipse([cx - r, cy - r, cx + r, cy + r], fill=255)
    r = mm(0.2); dp.ellipse([cx - r, cy - r, cx + r, cy + r], fill=80)

# ---------------- copper: pours and traces (under the mask)
leads = L.chip_leads()
lp = lambda n: leads[n - 1]
poles = L.term_poles()
# GND pour around the heat sink and in the back corners
for poly in ([(0.8, 31.0), (10.0, 31.0), (10.0, 42.2), (0.8, 42.2)], [(33.0, 31.0), (42.2, 31.0), (42.2, 42.2), (33.0, 42.2)],
             [(11.0, 31.0), (32.0, 31.0), (32.0, 42.2), (11.0, 42.2)]):
    dc.polygon([P(*p) for p in poly], fill=255)
for x, y in L.HOLES:   # keep-out around the mounting holes
    cx, cy = P(x, y); r = mm(3.0); dc.ellipse([cx - r, cy - r, cx + r, cy + r], fill=0)
V12, GND, V5 = poles['12V'][:2], poles['GND'][:2], poles['5V'][:2]
trace([V12, (8.5, 9.0), (7.25, 13.9)], 1.5)                     # +12 V to C1 and on to VS (pin 4)
trace([(7.25, 13.9), (10.0, 17.0), (10.0, 24.6), (lp(4)[0], 24.6), lp(4)], 1.2)
trace([GND, (13.5, 9.5), (12.2, 10.8)], 1.5)
trace([(12.2, 10.8), (16.0, 10.8)], 1.2)
trace([V5, (18.5, 8.6), (20.2, 10.2)], 0.8)
trace([(lp(8)[0], lp(8)[1]), (lp(8)[0], 24.8), (21.5, 24.8)], 0.9)
trace([(19.8, 14.5), (21.9, 14.5)], 0.6); trace([(24.44, 14.5), (26.5, 14.5), (26.5, 9.0), (23.6, 7.6), (23.6, 6.54)], 0.5)
trace([(24.44, 14.5), (28.8, 13.95)], 0.35); trace([(28.8, 12.05), (28.8, 10.0), (36.3, 9.2), (36.3, 6.54)], 0.4)
# outputs to the terminals, through the flyback diodes
for pin, nm, dx in ((2, 'OUT1', -1), (3, 'OUT2', -1), (13, 'OUT3', 1), (14, 'OUT4', 1)):
    px, py = lp(pin); tx, ty = poles[nm][:2]
    trace([(px, py), (px, py - 1.2), (px + dx * 1.0, 24.4), (tx - dx * 4.2, 24.4 if nm in ('OUT2', 'OUT3') else ty), (tx, ty)], 1.0)
for i, (x, y) in enumerate(L.DIODES):
    trace([(x, y + 2.0), (x, 23.9)], 0.6); trace([(x, y - 2.0), (x, 17.9)], 0.6)
trace([(L.DIODES[0][0], 17.9), (L.DIODES[-1][0], 17.9)], 0.7)
# logic inputs (thin): header -> chip pins 5,7,10,12 (IN1-IN4), 6 (ENA), 11 (ENB)
for k, pin in enumerate((6, 5, 7, 10, 12, 11)):
    hx = L.HDR_X0 + 2.54 * k
    x, y = lp(pin)
    lane = 8.6 + 0.55 * k
    pts = [(hx, L.HDR_Y), (hx, L.HDR_Y + (3.4 if k in (0, 5) else 1.6))]
    if k in (0, 5): pts = [(hx, L.HDR_Y + 2.54), (hx + (-1.6 if k == 0 else 1.6), L.HDR_Y + 4.6)]
    pts += [(pts[-1][0], lane), (x + (k - 2.5) * 0.15, lane + 1.2), (x, 17.2)]
    trace(pts, 0.3); via(x, 17.2); via(*pts[-3])
for x, y in [(12.0, 33.0), (31.0, 33.5), (8.0, 39.0), (37.0, 36.5), (16.0, 6.4), (9.6, 32.6), (34.0, 32.6)]: via(x, y)

# ---------------- pads (HASL)
for x, y, d in L.tht_pins():
    cx, cy = P(x, y); r = mm(d / 2)
    square = (x, y) == (L.HDR_X0, L.HDR_Y) or (x, y) == poles['12V'][:2]
    (dp.rectangle if square else dp.ellipse)([cx - r, cy - r, cx + r, cy + r], fill=255)
    r = mm(0.5); dp.ellipse([cx - r, cy - r, cx + r, cy + r], fill=60)
def rpad(cx, cy, w, h, tx, ty, rot):
    q = [P(*L.xf(cx + a * w / 2, cy + b * h / 2, tx, ty, rot)) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    dp.polygon(q, fill=255)
for x, y in L.DIODES:
    for sx in (-1, 1): rpad(sx * 2.0, 0, 2.5, 1.7, x, y, 90)
rx, ry = L.REG
rpad(1.6, 0, 6.6, 5.8, rx, ry, 0)
for sy in (-2.28, 2.28): rpad(-4.6, sy, 2.4, 1.1, rx, ry, 0)
for (x, y), rot in ((L.LED, 0), (L.RLED, 0), (L.CREG, 90)):
    for sx in (-1, 1): rpad(sx * 0.95, 0, 1.0, 1.35, x, y, rot)

# ---------------- silkscreen
def font(h, f=FB): return ImageFont.truetype(f, int(mm(h)))
def text(s, x, y, h, rot=0, anchor='mm', f=FB):
    if rot == 0:
        ds.text(P(x, y), s, font=font(h, f), fill=255, anchor=anchor); return
    fnt = font(h, f); bb = ds.textbbox((0, 0), s, font=fnt)
    im = Image.new('L', (bb[2] - bb[0] + 8, bb[3] - bb[1] + 8), 0)
    ImageDraw.Draw(im).text((4 - bb[0], 4 - bb[1]), s, font=fnt, fill=255)
    im = im.rotate(rot, expand=True, resample=Image.BICUBIC)
    cx, cy = P(x, y); silk.paste(255, (int(cx - im.width / 2), int(cy - im.height / 2)), im)
def box(x0, y0, x1, y1, w=0.15):
    ds.rectangle([P(x0, y1), P(x1, y0)], outline=255, width=int(mm(w)))
def circ(x, y, r, w=0.15):
    cx, cy = P(x, y); R = mm(r); ds.ellipse([cx - R, cy - R, cx + R, cy + R], outline=255, width=int(mm(w)))
def line(pts, w=0.15): ds.line([P(*p) for p in pts], fill=255, width=int(mm(w)))
text('+12V', 8.5, 8.75, 1.05); text('GND', 13.5, 8.75, 1.05); text('+5V', 18.5, 8.75, 1.05)
text('OUT1', 4.4, 31.15, 1.1); text('OUT2', 4.4, 18.85, 1.0)
text('OUT3', 38.6, 18.85, 1.0); text('OUT4', 38.6, 31.15, 1.1)
for k, nm in enumerate(L.HDR_NAMES): text(nm, L.HDR_X0 + 2.54 * k, 1.55, 0.9)
text('5V-EN', L.EN5_X0 + 1.27, 16.55, 0.95)
text('PWR', L.LED[0] + 2.4, L.LED[1], 0.75)
text('L298N', 5.6, 35.0, 1.6)
for x, y, rot in L.CAPS:
    circ(x, y, 4.25); s = -1 if rot == 180 else 1
    text('+', x - s * 2.6, y - 2.6, 1.3)
text('C1', 1.2, 9.3, 0.8); text('C2', 41.8, 9.3, 0.8)
for i, (x, y) in enumerate(L.DIODES):
    for sx in (-1.5, 1.5): line([(x + sx, y - 0.6), (x + sx, y + 0.6)], 0.12)
box(rx - 6.3, ry - 3.7, rx + 5.0, ry + 3.7, 0.12)
box(L.CX - 10.3, 25.2, L.CX + 10.3, 29.5, 0.12)
box(L.HDR_X0 - 1.4, L.HDR_Y - 1.4, L.HDR_X0 + 12.7 + 1.4, L.HDR_Y + 1.4, 0.12)
box(L.EN5_X0 - 1.4, L.EN5_Y - 1.4, L.EN5_X0 + 2.54 + 1.4, L.EN5_Y + 1.4, 0.12)
box(L.LED[0] - 1.6, L.LED[1] - 0.9, L.LED[0] + 1.6, L.LED[1] + 0.9, 0.1)
box(L.RLED[0] - 1.6, L.RLED[1] - 0.9, L.RLED[0] + 1.6, L.RLED[1] + 0.9, 0.1)
for x, y in L.HOLES: circ(x, y, 2.25, 0.15)

# ---------------- compose
def arr(im, blur=0):
    if blur: im = im.filter(ImageFilter.GaussianBlur(blur))
    return np.asarray(im, np.float32) / 255
silk = Image.fromarray((np.asarray(silk) * (np.asarray(pad) == 0)).astype(np.uint8))   # silk is clipped off the pads
C, PD, SK = arr(cu, 1.2), arr(pad, 0.8), arr(silk, 0.9)
PD = np.clip(PD, 0, 1)
hole_dark = (np.asarray(pad) == 60) | (np.asarray(pad) == 80)
grain = rng.standard_normal((N // 4, N // 4)).astype(np.float32)
grain = np.asarray(Image.fromarray(((grain * 0.5 + 0.5).clip(0, 1) * 255).astype(np.uint8)).resize((N, N), Image.BICUBIC), np.float32) / 255 - 0.5
mask_rgb = np.array([150, 14, 22], np.float32); mask_cu = np.array([178, 30, 30], np.float32)
hasl = np.array([200, 201, 197], np.float32); silk_rgb = np.array([240, 238, 230], np.float32)
img = mask_rgb[None, None] * (1 - C[..., None]) + mask_cu[None, None] * C[..., None]
img *= (1 + grain[..., None] * 0.06)
img = img * (1 - PD[..., None]) + hasl[None, None] * PD[..., None] * (1 + grain[..., None] * 0.1)
img = img * (1 - SK[..., None]) + silk_rgb[None, None] * SK[..., None]
img[hole_dark] = (30, 26, 22)
Image.fromarray(img.clip(0, 255).astype(np.uint8)).save(os.path.join(OUTD, 'l298n_base.jpg'), quality=90)
# normal + ORM at 2048
h = np.maximum(C * 0.6, PD * 0.9) + SK * 0.7
hs = np.asarray(Image.fromarray((h / 2 * 255).astype(np.uint8)).resize((2048, 2048), Image.LANCZOS).filter(ImageFilter.GaussianBlur(1.0)), np.float32) / 255
dx = (np.roll(hs, -1, 1) - np.roll(hs, 1, 1)) * 6; dy = (np.roll(hs, -1, 0) - np.roll(hs, 1, 0)) * 6
n = np.stack([-dx, dy, np.ones_like(hs)], -1); n /= np.linalg.norm(n, axis=-1, keepdims=True)
Image.fromarray(((n * 0.5 + 0.5) * 255).astype(np.uint8)).save(os.path.join(OUTD, 'l298n_normal.png'))
pd2 = np.asarray(Image.fromarray((PD * 255).astype(np.uint8)).resize((2048, 2048), Image.LANCZOS), np.float32) / 255
sk2 = np.asarray(Image.fromarray((SK * 255).astype(np.uint8)).resize((2048, 2048), Image.LANCZOS), np.float32) / 255
g2 = np.asarray(Image.fromarray(((grain + 0.5) * 255).clip(0, 255).astype(np.uint8)).resize((2048, 2048)), np.float32) / 255 - 0.5
rough = 0.3 + g2 * 0.05; rough = rough * (1 - pd2) + 0.24 * pd2; rough = rough * (1 - sk2) + 0.62 * sk2
metal = pd2 * 0.95
Image.fromarray((np.stack([np.ones_like(rough), rough, metal], -1) * 255).clip(0, 255).astype(np.uint8)).save(os.path.join(OUTD, 'l298n_orm.png'))

# ---------------- chip markings (laser-etched: low-contrast grey on black epoxy)
def mark(w, h, lines, out, bg=(22, 22, 23), fg=(122, 122, 124)):
    im = Image.new('RGB', (w, h), bg); d = ImageDraw.Draw(im)
    nz = (rng.standard_normal((h, w)) * 3).astype(np.int16)
    for s, x, y, sz, f in lines: d.text((x * w, y * h), s, font=ImageFont.truetype(f, int(sz * h)), fill=fg, anchor='mm')
    a = np.asarray(im, np.int16) + nz[..., None]
    Image.fromarray(a.clip(0, 255).astype(np.uint8)).save(os.path.join(OUTD, out), quality=92)
mark(1024, 554, [('L298N', 0.5, 0.36, 0.2, FB), ('GK1A8 V5', 0.5, 0.6, 0.12, FB), ('MYS 412', 0.5, 0.78, 0.11, FB)], 'chip_front.jpg')
mark(512, 512, [('78M05', 0.5, 0.42, 0.16, FB), ('G 2C1', 0.5, 0.62, 0.11, FB)], 'reg_top.jpg')
# ---------------- capacitor sleeve: u = angle (0 = +x, counter-clockwise), v = height (0 bottom)
W, H = 1024, 768
im = Image.new('RGB', (W, H), (17, 17, 19)); d = ImageDraw.Draw(im)
st = int(W * 22.5 / 360)
d.rectangle([0, 0, st, H], fill=(150, 154, 160)); d.rectangle([W - st, 0, W, H], fill=(150, 154, 160))
for v in np.linspace(0.12, 0.88, 6):
    for x0 in (st // 2 - 2, W - st // 2):
        d.rectangle([x0 - 2, int(v * H) - 18, x0 + 2, int(v * H) + 18], fill=(22, 22, 24))   # minus signs (vertical)
def vtext(s, u, v, sz, col):
    fnt = ImageFont.truetype(FB, sz); bb = d.textbbox((0, 0), s, font=fnt)
    t = Image.new('L', (bb[2] - bb[0] + 6, bb[3] - bb[1] + 6), 0); ImageDraw.Draw(t).text((3 - bb[0], 3 - bb[1]), s, font=fnt, fill=255)
    t = t.rotate(90, expand=True)
    im.paste(Image.new('RGB', t.size, col), (int(u * W - t.width / 2), int(v * H - t.height / 2)), t)
vtext('470\u00b5F 25V', 0.5, 0.5, 70, (196, 168, 96))
vtext('105\u00b0C', 0.6, 0.5, 52, (196, 168, 96))
vtext('470\u00b5F 25V', 0.25, 0.5, 70, (196, 168, 96))
im.save(os.path.join(OUTD, 'cap_sleeve.jpg'), quality=90)
print('ok')
