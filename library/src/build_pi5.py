"""Raspberry Pi 5 -> library/parts/raspberry-pi-5.glb
Geometry: the official Raspberry Pi 5 STEP (rpi-5b_no_graphics.step, Raspberry Pi Ltd, MIT), cached per solid by
step_cache.py (board mm, Z up, x 0..85, y 0..56, GPIO along y=56, USB/Ethernet on +x). BGA balls dropped (hidden),
the engraved logo inlay on RP1 replaced by a plain-text marking. Board maps: pi5_board_tex.py (4K, no photos).
usage: build_pi5.py cache_prefix work_dir out.glb"""
import sys, os, json, subprocess
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import make_glb as M, textures as T
from PIL import Image, ImageDraw, ImageFont
CACHE, W_, OUT = sys.argv[1], sys.argv[2], sys.argv[3]

gs = M.load_cache(CACHE)
CM = {'#9a9a9a': 'nickel', '#7f7f7f': 'tin', '#080808': 'epoxy', '#2f2f2f': 'black_plastic', '#ffd43e': 'gold',
      '#e2b331': 'gold', '#deb87a': 'gold', '#0a45ff': 'usb3_tongue', '#dadada': 'tin', '#040404': 'black_plastic',
      '#171717': 'black_plastic', '#0d0d0d': 'black_plastic', '#20191b': 'black_plastic', '#ffffff': 'white_body',
      '#f4f4f4': 'white_body', '#e9e9ba': 'ffc_body', '#241710': 'ffc_latch', '#1e0f0a': 'mlcc', '#676700': 'led_amber',
      '#0f3f0f': 'led_green', '#868686': 'tin', '#727272': 'tin', '#7f8e98': 'tin', '#0c2924': 'substrate',
      '#70331a': 'substrate'}
BY_ID = {561: 'soc_lid', 1428: 'can', 0: 'epoxy_ram', 1613: 'epoxy_rp1', 526: 'epoxy_pmic', 1321: 'epoxy_phy',
         1351: 'usb2_tongue', 1346: 'nickel_usb', 1350: 'nickel_usb', 1612: 'nickel_usb'}
DROP = {1615}                      # raised logo inlay on RP1
prims, pads = [], []
def add(cls, P, N, F, uv=None): prims.append([cls, P, N, F, uv])
for g in gs:
    c, P, N, F = g['color'], g['P'], g['N'], g['F']
    if c == '#6b7682' or g['g'] in DROP: continue
    lo, hi = P.min(0), P.max(0); diag = np.linalg.norm(hi - lo)
    if c == '#9a9a9a' and diag < 1.0 and len(F) >= 3000: continue          # BGA solder balls under RAM/SoC
    if c == '#004311':
        top = (N[F].mean(1)[:, 2] > 0.95) & (P[F].mean(1)[:, 2] > 1.2)
        add('pcb_top', P, N, F[top], M.rect_uv(P, (0.0, 0.0, 85.0, 56.0))); add('pcb_edge', P, N, F[~top]); continue
    cls = BY_ID.get(g['g'], CM.get(c, 'tin'))
    if cls == 'nickel' and diag < 3.2: cls = 'tin'
    if c in ('#7f7f7f', '#9a9a9a', '#dadada') and diag < 3.2 and 1.2 < lo[2] < 1.5:
        pads.append([round(float((lo[0] + hi[0]) / 2), 3), round(float((lo[1] + hi[1]) / 2), 3),
                     round(float(hi[0] - lo[0] + 0.15), 3), round(float(hi[1] - lo[1] + 0.15), 3)])
    add(cls, P, N, F)

# header pin tips (gold, in the 2x20 footprint)
tips = []
for cls, P, N, F, _ in prims:
    pass
gold = [g for g in gs if g['color'] == '#ffd43e']
for g in gold:
    lo, hi = g['P'].min(0), g['P'].max(0)
    if 7 < lo[0] and hi[0] < 58 and 49.5 < lo[1] and hi[1] < 55.5 and hi[2] > 8 and hi[0] - lo[0] < 1.2:
        tips.append(((lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, hi[2]))
tips.sort(key=lambda t: (round(t[0] / 2.54), t[1]))
assert len(tips) == 40, len(tips)

# board maps
tex = os.path.join(W_, 'tex5'); os.makedirs(tex, exist_ok=True)
json.dump(pads, open(os.path.join(W_, 'pi5_pads.json'), 'w'))
subprocess.run([sys.executable, os.path.join(HERE, 'pi5_board_tex.py'), tex, os.path.join(W_, 'pi5_pads.json')], check=True)

# chip markings (plain text, laser-etched look)
FT = '/System/Library/Fonts/Supplemental/Arial.ttf'
def mark(lines, w=512, h=512, bg=(22, 22, 24), fg=(118, 118, 120), dot=True):
    im = Image.new('RGB', (w, h), bg); d = ImageDraw.Draw(im)
    y = h * 0.22
    for s_, sz in lines:
        f = ImageFont.truetype(FT, int(sz)); tw = d.textlength(s_, font=f); d.text(((w - tw) / 2, y), s_, font=f, fill=fg); y += sz * 1.35
    if dot: d.ellipse([w * 0.08, h * 0.82, w * 0.14, h * 0.88], fill=(40, 40, 42))
    return im
marks = {'epoxy_ram': (mark([('D8CJN', 72), ('MT53E1G32D2FW', 42), ('-046 WT:C', 40)], 720, 512), (25.9, 34.2, 40.4, 44.2)),
         'epoxy_rp1': (mark([('RP1-C0', 76), ('Raspberry Pi', 48), ('2340 TW', 44)]), (52.5, 29.1, 64.5, 41.1)),
         'epoxy_pmic': (mark([('DA9091', 70), ('3S2 24', 52)]), (8.7, 12.7, 13.7, 17.7)),
         'epoxy_phy': (mark([('54213PE', 58), ('B1KFBG', 46), ('2338', 42)]), (59.8, 19.3, 68.2, 27.7)),
         'soc_lid': (mark([('BROADCOM', 76), ('BCM2712', 104), ('D0KFSB06', 60), ('2402 P31', 60), ('T32511 XE', 54)],
                          1024, 1024, bg=(200, 202, 204), fg=(150, 152, 155), dot=False), (24.7, 14.3, 41.6, 31.2))}
rect_of = {k: v[1] for k, v in marks.items()}

J = lambda im, q=88: M.img_bytes(im, 'JPEG', q)
nB, oB = T.brushed(512, 0.26, 0.05, 1.4); nB, oB = J(nB, 85), J(oB, 85)
nP, oP = T.plastic(256, 0.45, 0.05, 1.0); nP, oP = J(nP, 85), J(oP, 85)
mats = {
 'pcb_top': {'color': '#ffffff', 'rough': 1.0, 'metal': 1.0, 'base': J(Image.open(os.path.join(tex, 'pi5_board_base.jpg')), 79),
             'orm': J(Image.open(os.path.join(tex, 'pi5_board_orm.jpg')), 84), 'normal': J(Image.open(os.path.join(tex, 'pi5_board_normal.jpg')), 86),
             'normal_scale': 0.6, 'clearcoat': (0.3, 0.35)},
 'pcb_edge': {'color': '#123f22', 'rough': 0.55},
 'nickel': {'color': '#c9c9c5', 'metal': 1.0, 'rough': 0.3, 'normal': nB, 'orm': oB, 'normal_scale': 0.25, 'uv': 1},
 'nickel_usb': {'color': '#c9c9c5', 'metal': 1.0, 'rough': 0.3, 'normal': nB, 'orm': oB, 'normal_scale': 0.25, 'uv': 1},
 'tin': {'color': '#c3c5c7', 'metal': 1.0, 'rough': 0.32},
 'gold': {'color': '#e8c47c', 'metal': 1.0, 'rough': 0.2},
 'can': {'color': '#cfd0d2', 'metal': 1.0, 'rough': 0.3},
 'substrate': {'color': '#3a4a2c', 'rough': 0.4, 'clearcoat': (0.4, 0.3)},
 'black_plastic': {'color': '#121212', 'rough': 0.45, 'normal': nP, 'orm': oP, 'normal_scale': 0.15, 'uv': 1},
 'usb2_tongue': {'color': '#0e0e0e', 'rough': 0.42},
 'usb3_tongue': {'color': '#1b4fc4', 'rough': 0.38, 'clearcoat': (0.2, 0.3)},
 'ffc_body': {'color': '#e6e2d6', 'rough': 0.5},
 'ffc_latch': {'color': '#2b2622', 'rough': 0.45},
 'led_green': {'color': '#35d05a', 'rough': 0.15, 'clearcoat': (1.0, 0.05)},
 'led_amber': {'color': '#ffad1f', 'rough': 0.15, 'clearcoat': (1.0, 0.05)},
 'white_body': {'color': '#e9e6da', 'rough': 0.45},
 'mlcc': {'color': '#7a6548', 'rough': 0.55},
 'epoxy': {'color': '#161618', 'rough': 0.42},
}
for k, (im, _) in marks.items():
    mats[k] = {'color': '#ffffff', 'rough': 0.42, 'base': J(im)}
mats['soc_lid'].update({'metal': 1.0, 'rough': 0.26, 'aniso': (0.5, 0.0)})

# merge per class, cluster over-tessellated classes, write
merged = {}
for cls, P, N, F, uv in prims:
    merged.setdefault(cls, []).append((P, N, F, uv))
out_prims = []
CELL = float(os.environ.get('PI5_CELL', '0.05'))
for cls, lst in merged.items():
    Ps, Ns, Fs, UVs, n = [], [], [], [], 0
    for P, N, F, uv in lst:
        used = np.unique(F); remap = -np.ones(len(P), np.int64); remap[used] = np.arange(len(used))
        Ps.append(P[used]); Ns.append(N[used]); Fs.append(remap[F] + n); n += len(used)
        UVs.append(uv[used] if uv is not None else None)
    P2, N2, F2 = np.concatenate(Ps), np.concatenate(Ns), np.concatenate(Fs)
    uv2 = np.concatenate(UVs) if all(u is not None for u in UVs) else None
    if cls not in ('pcb_top',) and len(F2) > 400:
        P2, N2, F2 = M.cluster(P2, N2, F2, {'nickel_usb': 0.15, 'usb3_tongue': 0.15, 'usb2_tongue': 0.15, 'gold': 0.12,
                                            'nickel': 0.12, 'tin': 0.12, 'ffc_body': 0.11, 'black_plastic': 0.1}.get(cls, CELL))
        uv2 = None
    if cls in rect_of: uv2 = M.rect_uv(P2, rect_of[cls])
    if cls == 'pcb_top' and uv2 is None: uv2 = M.rect_uv(P2, (0.0, 0.0, 85.0, 56.0))
    if uv2 is None and mats[cls].get('uv'): uv2 = M.box_uv(P2, N2, 4.0)
    out_prims.append((cls, P2, N2, F2, uv2))
frame = M.Frame([{'P': p[1]} for p in out_prims])
st = M.write_glb(OUT, out_prims, mats, frame, 'raspberry-pi-5')
pins = {}
for i, (x, y, z) in enumerate(tips):
    col = i // 2
    pair = sorted(tips[col * 2: col * 2 + 2], key=lambda t: t[1])     # inner row (lower y) = odd pin
    k = col * 2 + 1 if (x, y, z) == pair[0] else col * 2 + 2
    pins[str(k)] = [round(v, 6) for v in frame([[x, y, z]])[0].tolist()]
st['dims_mm'] = frame.size_mm; st['anchors'] = dict(sorted(pins.items(), key=lambda kv: int(kv[0])))
st['pcb_top_y_m'] = round(float(frame([[0, 0, 1.3]])[0][1]), 6)
st['pin1_board_mm'] = [round(float(v), 3) for v in sorted(tips[:2], key=lambda t: t[1])[0]]
st['per_class'] = {p[0]: int(len(p[3])) for p in out_prims}
json.dump(st, open(os.path.join(W_, 'pi5_build.json'), 'w'))
print(json.dumps({k: v for k, v in st.items() if k != 'anchors'}))
