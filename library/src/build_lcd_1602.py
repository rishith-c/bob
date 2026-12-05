"""lcd.step (lcd_1602.py) + KiCad 3D models -> library/parts/lcd-1602.glb, lying face up (glass +Y in the GLB), resting on
the backpack's jumper cap (lowest point, y=0).
KiCad (CC-BY-SA 4.0): PinHeader_1x04_P2.54mm_Horizontal (backpack I2C header), SOIC-16 widened to the SO-16W PCF8574T,
0805 R/C. Board maps (LCD front + back, backpack), the STN glass map with the 16x2 grid of 5x8 cells and the chip
marking are generated here.
usage: build_lcd_1602.py lcd_cache_dir kicad_cache_dir out.glb"""
import sys, os, json
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import make_glb as M, textures as T, glbtool as G
import lcd_1602 as L
from PIL import Image, ImageDraw, ImageFont, ImageFilter
C, K, OUT = sys.argv[1], sys.argv[2], sys.argv[3]
rng = np.random.default_rng(16)
FT = '/System/Library/Fonts/Supplemental/Arial.ttf'; FB = '/System/Library/Fonts/Supplemental/Arial Bold.ttf'
prims = []
def add(cls, P, N, F, uv=None): prims.append([cls, np.asarray(P, float), np.asarray(N, float), np.asarray(F), uv])
def rotz(P, deg):
    a = np.radians(deg); c, s = np.cos(a), np.sin(a)
    return np.stack([c * P[:, 0] - s * P[:, 1], s * P[:, 0] + c * P[:, 1], P[:, 2]], 1)

# ---------------- board maps
class Map:
    def __init__(self, rect, wi):
        self.r = rect; self.WI = wi; self.PX = wi / (rect[2] - rect[0]); self.HI = int(round((rect[3] - rect[1]) * self.PX))
        self.L = {k: Image.new('L', (self.WI, self.HI), 0) for k in ('cu', 'pad', 'silk', 'hole')}
        self.d = {k: ImageDraw.Draw(v) for k, v in self.L.items()}; self.back = False
    def px(self, x, y): return (((self.r[0] + self.r[2] - x if self.back else x) - self.r[0]) * self.PX, (self.r[3] - y) * self.PX)
    def txt(self, s, x, y, size, font=FT, rot=0):
        f = ImageFont.truetype(font, int(size * self.PX)); l, t, r, b = f.getbbox(s); cx, cy = self.px(x, y)
        if rot:
            im = Image.new('L', (r - l + 8, b - t + 8), 0); ImageDraw.Draw(im).text((4 - l, 4 - t), s, font=f, fill=255)
            im = im.rotate(rot, expand=True); self.L['silk'].paste(255, (int(cx - im.width / 2), int(cy - im.height / 2)), im)
        else: self.d['silk'].text((cx - (l + r) / 2, cy - (t + b) / 2), s, font=f, fill=255)
    def circ(self, k, x, y, r, w=None):
        cx, cy = self.px(x, y); rr = r * self.PX
        if w: self.d[k].ellipse([cx - rr, cy - rr, cx + rr, cy + rr], outline=255, width=max(1, int(w * self.PX)))
        else: self.d[k].ellipse([cx - rr, cy - rr, cx + rr, cy + rr], fill=255)
    def rect(self, k, x, y, w, h, lw=None):
        a, b = self.px(x - w / 2, y + h / 2), self.px(x + w / 2, y - h / 2); q = [min(a[0], b[0]), a[1], max(a[0], b[0]), b[1]]
        if lw: self.d[k].rectangle(q, outline=255, width=max(1, int(lw * self.PX)))
        else: self.d[k].rectangle(q, fill=255)
    def trace(self, pts, w):
        q = [self.px(x, y) for x, y in pts]; ww = max(2, int(w * self.PX)); self.d['cu'].line(q, fill=255, width=ww, joint='curve')
        for x, y in q: self.d['cu'].ellipse([x - ww / 2, y - ww / 2, x + ww / 2, y + ww / 2], fill=255)
    def route(self, a, b, w):
        (x0, y0), (x1, y1) = a, b; dx, dy = x1 - x0, y1 - y0
        if abs(dx) > abs(dy): pts = [(x0, y0), (x1 - np.sign(dx) * abs(dy), y0), (x1, y1)]
        else: pts = [(x0, y0), (x0, y1 - np.sign(dy) * abs(dx)), (x1, y1)]
        self.trace(pts, w)
    def compose(self, mask, mcu, pad, rough=0.36):
        WI, HI = self.WI, self.HI
        A = {k: np.asarray(v.filter(ImageFilter.GaussianBlur(0.6)), np.float32)[..., None] / 255 for k, v in self.L.items()}
        lo = np.asarray(Image.fromarray((rng.standard_normal((HI // 4, WI // 4)) * 40 + 128).clip(0, 255).astype(np.uint8)).resize((WI, HI), Image.BICUBIC), np.float32)[..., None] / 255 - 0.5
        col = np.array(mask, np.float32) * (1 - A['cu']) + np.array(mcu, np.float32) * A['cu']; col = col * (1 + 0.06 * lo)
        silk = A['silk'] * (1 - A['pad'])
        col = col * (1 - A['pad']) + np.array(pad, np.float32) * A['pad']
        col = col * (1 - silk) + np.array([232, 232, 224], np.float32) * silk
        col = col * (1 - A['hole']) + np.array([18, 18, 18], np.float32) * A['hole']
        r = (rough + 0.03 * lo[..., 0]) * (1 - silk[..., 0]) + 0.7 * silk[..., 0]
        r = r * (1 - A['pad'][..., 0]) + 0.3 * A['pad'][..., 0]
        orm = np.stack([np.ones_like(r), r.clip(0, 1), A['pad'][..., 0]], -1)
        h = A['cu'][..., 0] * 0.6 + silk[..., 0] * 0.5 + A['pad'][..., 0] * 0.8 + 0.02 * lo[..., 0]
        return Image.fromarray(col.clip(0, 255).astype(np.uint8)), Image.fromarray((orm * 255).astype(np.uint8)), T.normal_from_height(h, 2.0)

RECT = (-40.0, -18.0, 40.0, 18.0)
HOLES = [(sx * 37.5, sy * 15.5) for sx in (-1, 1) for sy in (-1, 1)]
GREEN, GREEN_CU, GOLD = (20, 86, 46), (30, 112, 60), (214, 178, 98)
# LCD front
f = Map(RECT, 2048)
for x, y in HOLES: f.circ('pad', x, y, 2.6); f.circ('hole', x, y, 1.5)
for i, (x, y) in enumerate(L.PINS16):
    if i == 0: f.rect('pad', x, y, 1.8, 1.8)
    else: f.circ('pad', x, y, 0.9)
    f.circ('hole', x, y, 0.5)
    xe = x * 0.82 - 2.0; f.trace([(x, y), (x, y - 1.6), (xe, y - 1.6 - abs(x - xe)), (xe, 10.6)], 0.28)
f.rect('silk', (L.PINS16[0][0] + L.PINS16[-1][0]) / 2, L.ROW_Y, 40.9, 2.7, lw=0.15)
f.txt('1', L.PIN1_X - 2.6, L.ROW_Y, 1.5); f.txt('16', L.PINS16[-1][0] + 3.0, L.ROW_Y, 1.5)
for y, s in ((L.CY + 2.54, 'A'), (L.CY - 2.54, 'K')): f.circ('pad', 38.6, y, 0.9); f.txt(s, 38.6, y + (1.9 if s == 'A' else -1.9), 1.2)
for k, y in enumerate((-14.3, -15.1, -15.9)): f.trace([(-33 + k, y), (-10 - k, y), (-8 - k, y - 0.0), (30 - 2 * k, y), (31.5 - 2 * k, y + 1.4)], 0.25)
f.rect('silk', 0, L.CY, 72.0, 25.0, lw=0.15)
fb, fo, fn = f.compose(GREEN, GREEN_CU, GOLD)
# LCD back
b = Map(RECT, 2048); b.back = True
lcd_back_parts = [('r0805', 30.0, 10.0, 90), ('r0805', 33.0, 10.0, 90), ('c0805', 13.0, 9.5, 0), ('r0805', -22.0, -8.0, 0), ('r0805', -26.5, -8.0, 0),
                  ('c0805', 8.5, -11.0, 90), ('r0805', 33.0, -9.5, 0), ('r0805', 12.0, -14.5, 0)]
empty = [(26.0, 13.5, 0), (20.0, 13.5, 0), (-18.0, -13.5, 0), (-30.0, -13.5, 0), (36.0, 0.0, 90), (3.0, -4.5, 0)]
def pads0805(m, x, y, r):
    for s in (-1, 1): m.rect('pad', x + (s * 0.95 if r == 0 else 0), y + (0 if r == 0 else s * 0.95), 1.0 if r == 0 else 1.3, 1.3 if r == 0 else 1.0)
for x, y in HOLES: b.circ('pad', x, y, 2.6); b.circ('hole', x, y, 1.5)
for i, (x, y) in enumerate(L.PINS16):
    b.circ('pad', x, y, 0.9); b.circ('hole', x, y, 0.5)
    b.route((x, y), (L.BLOBS[0][0] - 8 + i * 0.9, L.BLOBS[0][1] + 7.0 + (i % 2) * 0.6), 0.25)
for x, y, a in L.TABS: b.rect('pad', x, y, 3.4 if a == 0 else 1.8, 1.8 if a == 0 else 3.4); b.rect('hole', x, y, 2.4 if a == 0 else 0.8, 0.8 if a == 0 else 2.4)
vias = []
for bx, by, br in L.BLOBS:
    n = int(br * 9)
    for k in range(n):
        a = 2 * np.pi * k / n; r1 = br + 1.6 + (k % 3) * 0.7
        b.trace([(bx + (br - 0.6) * np.cos(a), by + (br - 0.6) * np.sin(a)), (bx + r1 * np.cos(a), by + r1 * np.sin(a))], 0.16)
        if k % 2 == 0: b.circ('pad', bx + r1 * np.cos(a), by + r1 * np.sin(a), 0.32); vias.append((bx + r1 * np.cos(a), by + r1 * np.sin(a)))
for k in range(14):
    y = -3.5 - k * 0.55; b.trace([(L.BLOBS[0][0] - 7.5, y + 2.0), (L.BLOBS[0][0] - 9.5, y), (L.BLOBS[1][0] + 8.5, y), (L.BLOBS[1][0] + 6.5 - k * 0.1, y - 2.0)], 0.2)
for nm, x, y, r in lcd_back_parts: pads0805(b, x, y, r)
for x, y, r in empty: pads0805(b, x, y, r)
for k, (nm, x, y, r) in enumerate(lcd_back_parts):
    b.txt(('R' if nm[0] == 'r' else 'C') + str(k + 1), x + (2.6 if r == 0 else 0), y + (0 if r == 0 else -2.4), 0.9)
    v = vias[(k * 7) % len(vias)]; b.route((x + (0.95 if r == 0 else 0), y + (0 if r == 0 else 0.95)), v, 0.22)
for k, x in enumerate((24.0, 28.0, 32.0)): b.rect('pad', x - 0.55, -14.5, 0.8, 1.2); b.rect('pad', x + 0.55, -14.5, 0.8, 1.2); b.txt('J' + str(k + 1), x, -16.3, 0.9)
b.txt('1602A', -24.0, -15.0, 2.0, FB); b.txt('16', L.PINS16[-1][0] + 3.0, L.ROW_Y, 1.4); b.txt('1', L.PIN1_X - 2.4, L.ROW_Y, 1.4)
bb_, bo, bn = b.compose(GREEN, GREEN_CU, GOLD)
# backpack component face (seen from the back)
BR = (L.BP_X - L.BP_W / 2, L.BP_Y - L.BP_H / 2, L.BP_X + L.BP_W / 2, L.BP_Y + L.BP_H / 2)
CHIP = (L.BP_X - 2.0, L.BP_Y)
ADDR = [(L.BP_X + 17.0, L.BP_Y + dy) for dy in (4.6, 0.6, -3.4)]
bp_parts = [('r0805', L.BP_X - 9.4, L.BP_Y + 4.6, 90), ('c0805', L.BP_X - 9.4, L.BP_Y - 0.6, 90), ('led', L.BP_X - 9.4, L.BP_Y - 6.2, 0),
            ('r0805', L.BP_X + 4.8, L.BP_Y + 4.2, 90), ('c0805', L.BP_X + 4.8, L.BP_Y - 3.8, 90), ('r0805', L.BP_X + 10.0, L.BP_Y - 6.6, 0)]
p = Map(BR, 1536); p.back = True
for x, y in L.PINS16: p.circ('pad', x, y, 0.85); p.circ('hole', x, y, 0.5)
for nm, y in zip(('GND', 'VCC', 'SDA', 'SCL'), L.RA_Y):
    p.circ('pad', L.RA_X, y, 0.85); p.circ('hole', L.RA_X, y, 0.5); p.txt(nm, L.RA_X + 2.75, y, 1.05, FB)
for dy in (-1.27, 1.27): p.circ('pad', L.JMP[0], L.JMP[1] + dy, 0.85)
p.txt('LED', L.JMP[0], L.JMP[1] - 4.3, 1.05, FB); p.rect('silk', L.JMP[0], L.JMP[1], 3.0, 5.6, lw=0.15)
for i in range(8):
    x = CHIP[0] + (i - 3.5) * 1.27
    for s in (-1, 1): p.rect('pad', x, CHIP[1] + s * 4.65, 0.6, 2.0)
    p.route((x, CHIP[1] + 5.6), L.PINS16[4 + i], 0.25)
    if i < 4: p.route((x, CHIP[1] - 5.6), (L.RA_X + 0.8, L.RA_Y[3 - i] - 0.0), 0.25)
p.rect('silk', CHIP[0], CHIP[1], 10.6, 6.4, lw=0.15); p.circ('silk', CHIP[0] - 6.0, CHIP[1] - 4.2, 0.3)
p.rect('silk', L.POT[0], L.POT[1], 7.4, 7.8, lw=0.15)
for k, (x, y) in enumerate(ADDR):
    p.rect('pad', x - 0.7, y, 1.0, 1.4); p.rect('pad', x + 0.7, y, 1.0, 1.4); p.txt('A' + str(k), x, y - 1.75, 1.0, FB)
for nm, x, y, r in bp_parts: pads0805(p, x, y, r)
pb, po, pn = p.compose((17, 18, 21), (25, 27, 31), (198, 200, 202), rough=0.42)

# ---------------- STN glass: unlit blue-black, 16 x 2 cells of 5 x 8 dots (2.95 x 5.55 on a 3.55 x 5.95 pitch)
GW, GH = 3072, 690; gp = GW / 64.5
dots = Image.new('L', (GW, GH), 0); dd = ImageDraw.Draw(dots); cell = Image.new('L', (GW, GH), 0); dc = ImageDraw.Draw(cell)
gx = lambda x: (x + 32.25) * gp; gy = lambda y: (7.25 - y) * gp
for c in range(16):
    for r in range(2):
        x0 = -28.1 + c * 3.55; y0 = 5.75 - r * 5.95
        dc.rectangle([gx(x0 - 0.1), gy(y0 + 0.1), gx(x0 + 3.05), gy(y0 - 5.65)], fill=255)
        for i in range(5):
            for j in range(8): dd.rectangle([gx(x0 + i * 0.6 + 0.03), gy(y0 - j * 0.7 - 0.03), gx(x0 + i * 0.6 + 0.52), gy(y0 - j * 0.7 - 0.62)], fill=255)
D = np.asarray(dots.filter(ImageFilter.GaussianBlur(0.8)), np.float32)[..., None] / 255
Cc = np.asarray(cell.filter(ImageFilter.GaussianBlur(2.0)), np.float32)[..., None] / 255
yy, xx = np.mgrid[0:GH, 0:GW]; vig = (1 - 0.25 * (((xx / GW - 0.5) * 2) ** 2 + ((yy / GH - 0.5) * 2) ** 2) / 2)[..., None]
gcol = np.array([8, 12, 30], np.float32) * vig * (1 + 0.08 * Cc) * (1 - D) + np.array([13, 21, 50], np.float32) * vig * D
view = np.zeros((GH, GW, 1), np.float32); m_ = int(1.3 * gp); view[m_:-m_, m_:-m_] = 1     # polariser / seal margin, darker
gcol = gcol * (0.55 + 0.45 * view)
glass_base = Image.fromarray(gcol.clip(0, 255).astype(np.uint8))

# ---------------- geometry from the STEP cache
for g in M.load_cache(os.path.join(C, 'lcd')):
    lab = g['path'][-1]; P, N, F = g['P'], g['N'], g['F']
    c = P[F].mean(1); n = N[F].mean(1)
    if lab == 'pcb':
        fr = (n[:, 2] > 0.95) & (c[:, 2] > L.T - 0.01); bk = (n[:, 2] < -0.95) & (c[:, 2] < 0.01)
        add('pcb_front', P, N, F[fr], M.rect_uv(P, RECT))
        uvb = M.rect_uv(P, RECT); uvb[:, 0] = 1 - uvb[:, 0]; add('pcb_back', P, N, F[bk], uvb)
        add('pcb_edge', P, N, F[~fr & ~bk])
    elif lab == 'bp_pcb':
        bk = (n[:, 2] < -0.95) & (c[:, 2] < L.ZB + 0.01)
        uvb = M.rect_uv(P, BR); uvb[:, 0] = 1 - uvb[:, 0]; add('bp_face', P, N, F[bk], uvb); add('bp_edge', P, N, F[~bk])
    elif lab == 'glass':
        top = n[:, 2] > 0.95
        add('glass', P, N, F[top], M.rect_uv(P, (-32.25, L.CY - 7.25, 32.25, L.CY + 7.25))); add('bezel', P, N, F[~top])
    elif lab == 'solder':
        P, N, F = M.cluster(P, N, F, 0.05, 4); add('solder', P, N, F)
    elif lab == 'diffuser' and P[:, 0].min() < 0: add('bezel', P, N, F)   # backlight frame behind the side cut-outs: in shadow, reads black
    else: add({'pin': 'tin', 'jumper_cap': 'hdr'}.get(lab, lab), P, N, F)

# ---------------- KiCad parts
def kback(name, colmap, rot, dx, dy, z0, sx=1.0, uvrect=None, uvcls=None):   # on a face that looks -Z: turn 180 deg about X
    for g in M.load_cache(os.path.join(K, name)):
        P, N = g['P'].copy(), g['N'].copy(); cls = colmap[g['color']]
        uv = M.rect_uv(P, uvrect) if cls == uvcls else None
        P[:, 0] *= sx; N[:, 0] /= sx; N /= np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-12)
        P, N = rotz(P, rot), rotz(N, rot); P[:, 1:] *= -1; N[:, 1:] *= -1
        add(cls, P + [dx, dy, z0], N, g['F'], uv)
PASS = {'#d1d0c6': 'tin', '#e3e2ce': 'white_body', '#1c1c1e': 'resistor_top', '#61473a': 'mlcc'}
for nm, x, y, r in lcd_back_parts: kback(nm, PASS, r, x, y, 0.0)
for nm, x, y, r in bp_parts:
    if nm == 'led': kback('c0805', {'#d1d0c6': 'tin', '#61473a': 'led_off'}, r, x, y, L.ZB)
    else: kback(nm, PASS, r, x, y, L.ZB)
kback('so16', {'#2a2a2a': 'chip', '#d1d0c6': 'tin', '#afa897': 'pin1'}, 90, CHIP[0], CHIP[1], L.ZB, sx=1.75, uvrect=(-1.95, -4.95, 1.95, 4.95), uvcls='chip')
# I2C header: KiCad (pins +x, row 0..-7.62 in y, z up) turned 180 deg about Y -> pins point -X, hanging under the backpack
for g in M.load_cache(os.path.join(K, 'ra4')):
    P, N = g['P'].copy(), g['N'].copy(); P[:, [0, 2]] *= -1; N[:, [0, 2]] *= -1
    add({'#2a2a2a': 'hdr', '#dabb7e': 'tin'}[g['color']], P + [L.RA_X, L.RA_Y[0], L.ZB], N, g['F'])

im = Image.new('RGB', (1024, 400), (24, 24, 26)); d = ImageDraw.Draw(im)
for i, (s, sz) in enumerate((('PCF8574T', 120), ('KRA1938  2', 84), ('Hnn19181', 84))):
    ff = ImageFont.truetype(FT, sz); w = d.textlength(s, font=ff); d.text(((1024 - w) / 2, 30 + i * 118), s, font=ff, fill=(126, 126, 128))
chip_im = im.rotate(90, expand=True)

J = lambda im, q=88: M.img_bytes(im, 'JPEG', q)
nP, oP = T.plastic(256, 0.42, 0.05, 1.0); nP, oP = J(nP, 85), J(oP, 85)
nS, oS = T.plastic(256, 0.40, 0.04, 0.6); nS, oS = J(nS, 85), J(oS, 85)
board = lambda ba, o, n: {'color': '#ffffff', 'rough': 1.0, 'metal': 1.0, 'base': J(ba), 'orm': J(o, 90), 'normal': J(n, 90), 'normal_scale': 0.5, 'clearcoat': (0.15, 0.35)}
mats = {
 'pcb_front': board(fb, fo, fn), 'pcb_back': board(bb_, bo, bn), 'bp_face': board(pb, po, pn),
 'pcb_edge': {'color': '#4a5230', 'rough': 0.6},
 'bp_edge': {'color': '#17181a', 'rough': 0.55},
 'bezel': {'color': '#121213', 'rough': 0.40, 'normal': nS, 'orm': oS, 'normal_scale': 0.12, 'uv': 1, 'clearcoat': (0.2, 0.35)},
 'diffuser': {'color': '#dedcd0', 'rough': 0.55},
 'glass': {'color': '#ffffff', 'rough': 0.07, 'base': J(glass_base, 92), 'clearcoat': (1.0, 0.03)},
 'tab': {'color': '#9a9c9e', 'metal': 1.0, 'rough': 0.4},
 'blob': {'color': '#0b0b0c', 'rough': 0.25, 'clearcoat': (0.6, 0.15)},
 'hdr': {'color': '#0f0f10', 'rough': 0.34, 'normal': nP, 'orm': oP, 'normal_scale': 0.15, 'uv': 1, 'clearcoat': (0.3, 0.25)},
 'tin': {'color': '#c6c8ca', 'metal': 1.0, 'rough': 0.28},
 'solder': {'color': '#c9cbcc', 'metal': 1.0, 'rough': 0.24},
 'pot_body': {'color': '#1f55a6', 'rough': 0.4, 'normal': nP, 'orm': oP, 'normal_scale': 0.15, 'uv': 1, 'clearcoat': (0.2, 0.35)},
 'pot_screw': {'color': '#c8a24c', 'metal': 1.0, 'rough': 0.36},
 'chip': {'color': '#ffffff', 'rough': 0.45, 'base': J(chip_im)},
 'pin1': {'color': '#3a3a3c', 'rough': 0.6},
 'white_body': {'color': '#e9e6da', 'rough': 0.45},
 'resistor_top': {'color': '#151515', 'rough': 0.5},
 'mlcc': {'color': '#8a7252', 'rough': 0.55},
 'led_off': {'color': '#e2d9b8', 'rough': 0.2, 'clearcoat': (0.8, 0.1)},
}
out = []
for cls, P, N, F, uv in prims:
    if len(F) == 0: continue
    if uv is None and mats[cls].get('uv'): uv = M.box_uv(P, N, 3.0)
    out.append((cls, P, N, F, uv))
frame = M.Frame([{'P': q[1]} for q in out])
st = M.write_glb(OUT, out, mats, frame, 'lcd-1602')
st['dims_mm'] = frame.size_mm
tip = {nm: [L.RA_X - 10.04, y, L.ZB - 1.27] for nm, y in zip(('GND', 'VCC', 'SDA', 'SCL'), L.RA_Y)}
st['anchors'] = {k: [round(float(v), 6) for v in frame([q])[0]] for k, q in tip.items()}
# ray-cast each anchor along +X from 1 mm beyond the tip on the written GLB
js, bb = G.load(OUT); TR, names = G.triangles(js, bb); chk = {}
for k, a in st['anchors'].items():
    o = np.array(a) - [0.001, 0, 0]; t, hit = G.raycast(TR, o, np.array([1.0, 0, 0]))
    idx = np.nonzero(hit)[0]
    e1 = TR[idx, 1] - TR[idx, 0]; e2 = TR[idx, 2] - TR[idx, 0]; dv = np.array([1.0, 0, 0]); pv = np.cross(dv, e2); det = (e1 * pv).sum(1)
    tt = (np.cross(o - TR[idx, 0], e1) * e2).sum(1) / det
    chk[k] = [round(float(t[0]) * 1000 - 1.0, 3), str(names[idx[np.argmin(tt)]])] if len(t) else None
st['anchor_ray_mm'] = chk
st['glass_top_y_m'] = round(float(frame([[0, L.CY, L.T + 7.0 - 0.78]])[0][1]), 6)
st['board_top_y_m'] = round(float(frame([[0, 0, L.T]])[0][1]), 6)
print(json.dumps(st))
