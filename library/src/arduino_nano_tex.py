"""Arduino Nano board-top maps (PIL + numpy), all original: 4096 px base colour (deep blue solder mask, copper under
the mask, HASL tin pads and rings, white silkscreen with every pin name), normal + ORM at 2048; ATmega328P laser
marking. Layout from arduino_nano_layout.py, so the maps are UV-exact on the board rect. Routing is plausible, not
the real Nano routing. No logos. usage: arduino_nano_tex.py out_dir"""
import sys, os, math
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import arduino_nano_layout as L
OUT = sys.argv[1]; os.makedirs(OUT, exist_ok=True)
WI = 4096; PX = WI / L.BW; HI = int(round(L.BH * PX))
rng = np.random.default_rng(11)
FB = '/System/Library/Fonts/Supplemental/Arial Bold.ttf'
FN = '/System/Library/Fonts/Supplemental/Arial Narrow Bold.ttf'
if not os.path.exists(FN): FN = FB
def P(x, y): return (x * PX, (L.BH - y) * PX)
cu, pad, silk, hole = (Image.new('L', (WI, HI), 0) for _ in range(4))
dc, dp, ds, dh = (ImageDraw.Draw(i) for i in (cu, pad, silk, hole))
def disc(d, x, y, r, f=255):
    cx, cy = P(x, y); r *= PX; d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=f)
def trace(pts, w, d=None):
    d = d or dc; q = [P(*p) for p in pts]; d.line(q, fill=255, width=max(2, int(round(w * PX))), joint='curve')
    for p in pts: disc(d, p[0], p[1], w / 2)
def via(x, y):
    disc(dc, x, y, 0.42); disc(dp, x, y, 0.3); disc(dh, x, y, 0.15)
def rpoly(d, cx, cy, w, h, deg, f=255):
    q = [L.rot(sx * w / 2, sy * h / 2, deg) for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    d.polygon([P(cx + a, cy + b) for a, b in q], fill=f)
def text(s, x, y, size, deg=0, anchor='c', font=FB):
    """silk text centred at (x, y) (anchor c), or with its start (s) / end (e) edge at (x, y) along the reading direction"""
    f = ImageFont.truetype(font, max(8, int(round(size * PX * 1.38))))
    l, t, r, b = f.getbbox(s); im = Image.new('L', (r - l + 6, b - t + 6), 0); ImageDraw.Draw(im).text((3 - l, 3 - t), s, font=f, fill=255)
    w = im.size[0] / PX
    if anchor != 'c':
        k = (w / 2) * (1 if anchor == 's' else -1); dx, dy = L.rot(k, 0, deg); x, y = x + dx, y + dy
    if deg: im = im.rotate(deg, expand=True, resample=Image.BICUBIC)
    cx, cy = P(x, y); silk.paste(255, (int(cx - im.size[0] / 2), int(cy - im.size[1] / 2)), im)

# ---------- header pads, labels
for names, y, sgn in ((L.NAMES_LO, L.ROW_LO, 1), (L.NAMES_HI, L.ROW_HI, -1)):
    for i, (nm, x) in enumerate(zip(names, L.PIN_X)):
        disc(dp, x, y, 0.9); disc(dc, x, y, 0.95)
        text(nm, x, y + sgn * 1.12, 0.78, 90, 's' if sgn == 1 else 'e', FN)
for x, y in L.MOUNT: disc(dp, x, y, 1.35); disc(dc, x, y, 1.4)
for i, (x, y) in enumerate(L.icsp_pins()):
    if i == 0: rpoly(dp, x, y, 1.7, 1.7, 0)
    disc(dp, x, y, 0.85); disc(dc, x, y, 0.9)
# ---------- SMD lands
for k, x, y, r, side in L.PLACE:
    if side != 'top' or k not in L.PADS: continue
    for px_, py_, w, h in L.PADS[k]:
        a, b = L.rot(px_, py_, r); rpoly(dp, x + a, y + b, w, h, r)
bx, by = L.BTN
for sx in (-1, 1):
    for sy in (-1, 1): rpoly(dp, bx + sx * 2.55, by + sy * 1.0, 1.2, 0.85, 0)
rx, ry = L.RES
for dx in (-1.2, 0, 1.2): rpoly(dp, rx + dx, ry, 0.6, 1.8, 0)
ux, uy = L.USB_X0, L.USB_Y
for k in range(5): rpoly(dp, ux + 9.55, uy + (k - 2) * 0.8, 1.4, 0.5, 0)
for fx in (1.6, 6.6):
    for sy in (-1, 1): rpoly(dp, max(ux + fx, 1.0), uy + sy * 4.3, 2.0 if fx > 2 else 1.6, 1.3, 0)

# ---------- copper under the mask: chip fan-out to the header rows, power and USB, vias
leads = L.chip_leads()
lo = sorted([l for l in leads if l[3] < 0], key=lambda l: l[0]); hi = sorted([l for l in leads if l[3] > 0], key=lambda l: l[0])
for grp, rowy, sgn in ((lo, L.ROW_LO, -1), (hi, L.ROW_HI, 1)):
    left = [l for l in grp if l[2] < 0][::-1]; right = [l for l in grp if l[2] > 0]
    for side, pads_i in ((left, [5, 4, 3, 2, 1, 0]), (right, [6, 7, 8, 9, 10, 11, 12])):
        for j, l in enumerate(side):
            x, y, nx, ny = l[:4]; a = (x + nx * 0.35, y + ny * 0.35)
            if j < len(pads_i):
                px_ = L.PIN_X[pads_i[j]]
                trace([(x - nx * 0.6, y - ny * 0.6), a, (px_ + (0.9 if nx < 0 else -0.9) * (abs(a[1] - rowy) > 3.2), a[1]), (px_, a[1] + sgn * min(1.0, abs(rowy - a[1]) - 1.0)), (px_, rowy)], 0.22)
            else:
                e = (a[0] + nx * 0.9 + (j - 5) * nx * 0.5, a[1] + ny * 0.1); trace([(x - nx * 0.6, y - ny * 0.6), a, e], 0.22); via(*e)
# USB: D+/D- drop to the CH340G underneath, VBUS out to the 5V pin, shield to GND
trace([(ux + 9.9, uy - 0.8), (ux + 10.6, uy - 0.8)], 0.22); via(ux + 10.7, uy - 0.8)
trace([(ux + 9.9, uy), (ux + 10.3, uy), (ux + 10.9, uy + 0.5)], 0.22); via(ux + 11.0, uy + 0.55)
trace([(ux + 9.9, uy + 1.6), (ux + 10.4, uy + 1.6), (9.6, 11.0)], 0.4)
trace([(ux + 9.9, uy - 1.6), (9.6, 6.8)], 0.4)
# resonator, networks, button, LEDs, ICSP
trace([(rx - 1.2, ry + 0.9), (rx - 1.2, ry + 1.6), (23.6, 8.3)], 0.22); trace([(rx + 1.2, ry + 0.9), (rx + 1.2, ry + 1.9), (23.9, 9.2)], 0.22)
for i, (lx, ly, nm) in enumerate(L.LEDS):
    trace([(lx + 0.8, ly), (36.3, ly), (36.3, 4.3), (L.PIN_X[13], 3.0), (L.PIN_X[13], L.ROW_LO)] if i == 3 else [(lx + 0.8, ly), (36.3, ly), (36.3, 5.6)], 0.3)
trace([(bx + 2.55, by + 1.0), (bx + 3.2, by + 1.6), (bx + 3.2, 13.6), (L.PIN_X[12], 14.6), (L.PIN_X[12], L.ROW_HI)], 0.25)
trace([(bx - 2.55, by - 1.0), (bx - 3.0, by - 1.6), (30.4 - 0.8, 5.2)], 0.25)
ip = L.icsp_pins()
trace([ip[4], (ip[4][0] - 1.3, ip[4][1] - 1.0), (36.9, 4.6)], 0.25); via(36.9, 4.6)
trace([ip[0], (ip[0][0] - 1.2, ip[0][1] + 1.0), (36.6, 13.0)], 0.25); via(36.6, 13.0)
trace([ip[1], (ip[1][0] + 1.2, ip[1][1] + 1.2), (L.PIN_X[14] + 1.2, 14.6)], 0.4); trace([ip[5], (ip[5][0] + 1.2, ip[5][1] - 1.2), (L.PIN_X[13] + 2.0, 3.4), (L.PIN_X[13], L.ROW_LO)], 0.4)
for k, x, y, r, side in L.PLACE:
    if side == 'top' and k == 'rn4':
        for yy in (-1.2, -0.4, 0.4, 1.2):
            trace([(x - 0.85, y + yy), (x - 1.5, y + yy)], 0.2); trace([(x + 0.85, y + yy), (x + 1.5, y + yy)], 0.2)
for vx, vy in ((13.2, 8.9), (23.4, 5.0), (28.9, 9.6), (22.9, 12.9), (32.9, 8.9)): via(vx, vy)

# ---------- silk: outlines, part names, board name
def outline(cx, cy, w, h, deg=0, lw=0.14):
    q = [L.rot(sx * w / 2, sy * h / 2, deg) for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1), (-1, -1))]
    trace([(cx + a, cy + b) for a, b in q], lw, ds)
cx_, cy_, cr = L.CHIP
a, b = L.rot(-4.9, 4.9, cr); disc(ds, cx_ + a, cy_ + b, 0.28)                 # pin-1 dot
outline(bx, by, 4.6, 3.6); text('RST', bx - 0.6, by - 2.42, 0.62)
outline(rx, ry, 3.9, 2.2)
for lx, ly, nm in L.LEDS: text(nm, lx - 1.45, ly, 0.62, 0, 'e', FN)
outline((ip[0][0] + ip[1][0]) / 2, ip[2][1], 5.3, 7.8)
text('USB', 2.2, 14.3, 0.6)
for k, x, y, r, side in L.PLACE:
    if side == 'top' and k in ('c0603', 'r0603'):
        for s in (-1, 1):
            p0 = L.rot(-0.25, s * 0.62, r); p1 = L.rot(0.25, s * 0.62, r); trace([(x + p0[0], y + p0[1]), (x + p1[0], y + p1[1])], 0.12, ds)

A = lambda im: np.asarray(im, np.float32) / 255
blur = lambda a, r: np.asarray(Image.fromarray((a * 255).clip(0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(r)), np.float32) / 255
cuA, padA, holeA = A(cu), A(pad), A(hole)
silkA = A(silk) * (1 - (blur(padA, 1.5) > 0.05))            # silk is clipped off the pads
noise = np.asarray(Image.fromarray((rng.standard_normal((HI // 6, WI // 6)) * 40 + 128).clip(0, 255).astype(np.uint8)).resize((WI, HI), Image.BICUBIC), np.float32) / 255 - 0.5
fine = rng.standard_normal((HI, WI)).astype(np.float32)
mask = np.array([13, 40, 112], np.float32); mask_cu = np.array([24, 70, 158], np.float32)
tin = np.array([198, 200, 202], np.float32); silkc = np.array([238, 238, 232], np.float32)
cus = blur(cuA, 1.3)[..., None]
col = mask * (1 - cus) + mask_cu * cus
col *= (1 + 0.06 * noise[..., None])
pd = blur(padA, 0.8)[..., None]
col = col * (1 - pd) + tin * (1 + 0.035 * fine[..., None]) * pd
sl = blur(silkA, 0.7)[..., None]
col = col * (1 - sl) + silkc * (1 + 0.03 * fine[..., None]) * sl
ho = blur(holeA, 0.6)[..., None]; col = col * (1 - ho) + np.array([16, 16, 18], np.float32) * ho
Image.fromarray(col.clip(0, 255).astype(np.uint8)).save(os.path.join(OUT, 'nano_base.jpg'), quality=90)
rough = 0.3 + 0.04 * noise
rough = rough * (1 - sl[..., 0]) + 0.72 * sl[..., 0]
rough = rough * (1 - pd[..., 0]) + (0.3 + 0.02 * fine) * pd[..., 0]
orm = np.stack([np.ones_like(rough), rough.clip(0, 1), pd[..., 0]], -1)
Image.fromarray((orm * 255).astype(np.uint8)).resize((2048, HI // 2), Image.LANCZOS).save(os.path.join(OUT, 'nano_orm.jpg'), quality=90)
h = blur(cuA, 1.6) * 0.6 + blur(silkA, 0.9) * 0.45 + blur(padA, 1.6) * 0.7 + 0.02 * noise
h = np.asarray(Image.fromarray((h * 120).clip(0, 255).astype(np.uint8)).resize((2048, HI // 2), Image.LANCZOS), np.float32) / 120
dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * 2.4; dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * 2.4
n = np.stack([-dx, dy, np.ones_like(h)], -1); n /= np.linalg.norm(n, axis=-1, keepdims=True)
Image.fromarray(((n * 0.5 + 0.5) * 255).astype(np.uint8)).save(os.path.join(OUT, 'nano_normal.jpg'), quality=92)

# ---------- chip markings (laser etched: lighter, matte)
def chip(lines, size, fname, wh=(512, 512), dot=True):
    im = Image.new('RGB', wh, (23, 23, 25)); d = ImageDraw.Draw(im)
    g = rng.standard_normal((wh[1], wh[0])) * 2.0
    y = wh[1] * 0.2
    for s, sz in lines:
        f = ImageFont.truetype(FB if sz > 60 else '/System/Library/Fonts/Supplemental/Arial.ttf', sz); w = d.textlength(s, font=f)
        d.text(((wh[0] - w) / 2, y), s, font=f, fill=(122, 122, 124)); y += sz * 1.3
    if dot: d.ellipse([42, wh[1] - 92, 92, wh[1] - 42], fill=(12, 12, 13))
    a = np.asarray(im, np.float32) + g[..., None]
    im = Image.fromarray(a.clip(0, 255).astype(np.uint8))
    im.rotate(-90, expand=True).save(os.path.join(OUT, fname), quality=90)
chip([('ATMEGA328P', 62), ('AU 1848', 58), ('35473D', 50)], 60, 'nano_tqfp.jpg')
print('maps', WI, HI)
