"""Arduino Nano parts the KiCad library has no fitting model for, in the arduino_nano_layout frame: PCB with every
hole drilled, two 1x15 pin strips soldered from below (moulded 2.54 mm cells, 0.64 mm square gold pins pointing down,
stubs + solder fillets on top), mini-USB B receptacle (open sheet-metal shell, tongue, 5 contacts, feet, leads),
low-profile reset switch, ceramic resonator, CH340G SOIC-16 underneath.
usage: ~/.venvs/cad/bin/python arduino_nano_custom.py out.step"""
import sys, os
from build123d import *
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import arduino_nano_layout as L
T = L.T
def box(w, d, h, x, y, z0): return Box(w, d, h).translate((x, y, z0 + h / 2))
def cyl(r, h, x, y, z0): return Cylinder(r, h).translate((x, y, z0 + h / 2))

pcb = box(L.BW, L.BH, T, L.BW / 2, L.BH / 2, -T)
pcb = fillet(pcb.edges().filter_by(Axis.Z), 0.4)
holes = [cyl(0.89, T + 1, x, y, -T - 0.5) for x, y in L.MOUNT] + [cyl(0.5, T + 1, x, y, -T - 0.5) for x, y in L.header_pins() + L.icsp_pins()]
pcb = pcb - Compound(holes)

cells, pins, sol = [], [], []
HH = 2.54
for x, y in L.header_pins():
    b = box(2.52, 2.52, HH, x, y, -T - HH)
    b = chamfer(b.edges().filter_by(Axis.Z), 0.28)
    b = chamfer(b.edges().group_by(Axis.Z)[0], 0.18)
    cells.append(b)
    p = box(0.64, 0.64, L.PIN_UP + T + HH + 6.1, x, y, -T - HH - 6.1)
    p = chamfer(p.edges().group_by(Axis.Z)[0], 0.22); p = chamfer(p.edges().group_by(Axis.Z)[-1], 0.12)
    pins.append(p)
prof = [(0.46, 0.0), (1.0, 0.0), (0.74, 0.16), (0.56, 0.42), (0.47, 0.85), (0.46, 0.85)]
with BuildPart() as fil:
    with BuildSketch(Plane.XZ): Polygon(*prof, align=None)
    revolve(axis=Axis.Z)
for x, y in L.header_pins(): sol.append(fil.part.moved(Location((x, y, 0))))
with BuildPart() as filb:
    with BuildSketch(Plane.XZ): Polygon(*[(r, -T - z * 0.7) for r, z in prof], align=None)
    revolve(axis=Axis.Z)
for x, y in L.icsp_pins(): sol.append(filb.part.moved(Location((x, y, 0))))

# ---- mini-USB B receptacle: opening faces -X
W, H, D, S = 7.7, 3.95, 9.0, 0.3
def profile(o):
    w, h = W / 2 - o, H - o
    return [(-w, h), (w, h), (w, 1.75 + o * 0.4), (w - 0.95, o), (-(w - 0.95), o), (-w, 1.75 + o * 0.4)]
def prism(o, x0, length):
    with BuildPart() as p:
        with BuildSketch(Plane.YZ.offset(x0)): Polygon(*profile(o), align=None)
        extrude(amount=length)
    return p.part
shell = prism(0, 0, D) - prism(S, -0.1, D - 0.6 + 0.1)
shell = shell - Compound([box(1.3, 1.0, 1.0, 2.6, sy * 2.3, H - 0.6) for sy in (-1, 1)])       # latch windows in the top
shell = shell - box(D + 1, 0.06, 0.2, D / 2, 0, -0.05)                                          # seam under the shell
feet = [box(1.7, 0.9, 0.3, fx, sy * (W / 2 + 0.4), 0) for fx in (1.6, 6.6) for sy in (-1, 1)]
shell = Compound([shell] + feet)
tongue = Compound([box(6.2, 5.2, 0.95, 1.2 + 3.1, 0, 2.05), box(1.6, W - 2 * S - 0.1, H - 2 * S - 0.5, D - 0.6 - 0.8, 0, S + 0.25)])
cont = Compound([box(4.6, 0.32, 0.1, 1.5 + 2.3, (k - 2) * 0.8, 1.95) for k in range(5)])
leads = [box(1.1, 0.42, 0.16, D + 0.45, (k - 2) * 0.8, 0) for k in range(5)]
mv = Location((L.USB_X0, L.USB_Y, 0))
shell, tongue, cont = shell.moved(mv), tongue.moved(mv), cont.moved(mv)
tin = [l.moved(mv) for l in leads]

# ---- reset switch (4.2 x 3.2 low-profile tact): black base, stamped steel cover, round plunger
bx, by = L.BTN
btn_base = box(4.2, 3.2, 0.7, bx, by, 0)
cover = box(4.0, 3.0, 0.9, bx, by, 0.7); cover = chamfer(cover.edges().group_by(Axis.Z)[-1], 0.2)
cover = cover - cyl(1.05, 1.0, bx, by, 1.2)
btn_cover = cover
plunger = cyl(0.9, 1.25, bx, by, 0.7); plunger = fillet(plunger.edges().group_by(Axis.Z)[-1], 0.25)
tin += [box(0.9, 0.6, 0.2, bx + sx * 2.45, by + sy * 1.0, 0) for sx in (-1, 1) for sy in (-1, 1)]

# ---- 16 MHz ceramic resonator (3.2 x 1.3): ceramic base, metal lid, three terminals
rx, ry = L.RES
res_base = box(3.2, 1.3, 0.45, rx, ry, 0)
res_lid = box(3.0, 1.1, 0.5, rx, ry, 0.45); res_lid = fillet(res_lid.edges().group_by(Axis.Z)[-1], 0.12)
tin += [box(0.5, 1.5, 0.2, rx + dx, ry, 0) for dx in (-1.2, 0, 1.2)]

# ---- CH340G SOIC-16 on the bottom
sx_, sy_ = L.SOIC
zb = -T
body = box(9.9, 3.9, 1.45, sx_, sy_, zb - 0.1 - 1.45); body = chamfer(body.edges().group_by(Axis.Z)[0], 0.2)
body = body - cyl(0.35, 0.2, sx_ + 4.2, sy_ - 1.3, zb - 1.56)
sl = []
for k in range(8):
    for s in (-1, 1):
        x = sx_ + (k - 3.5) * 1.27
        sl += [box(0.42, 0.75, 0.2, x, sy_ + s * 2.62, zb - 0.2), box(0.42, 0.2, 0.75, x, sy_ + s * 2.32, zb - 0.85),
               box(0.42, 0.5, 0.2, x, sy_ + s * 2.15, zb - 0.95)]

def lab(o, name):
    c = o if isinstance(o, (Part, Solid)) or (isinstance(o, Compound) and not isinstance(o, list)) else Compound(o)
    if isinstance(o, list): c = Compound(o)
    c.label = name; return c
parts = [lab(pcb, 'pcb'), lab(cells, 'hdr_body'), lab(pins, 'pin'), lab(sol, 'solder'), lab(shell, 'usb_shell'), lab(tongue, 'usb_insert'),
         lab(cont, 'usb_contacts'), lab(tin, 'tin'), lab(btn_base, 'btn_base'), lab(btn_cover, 'btn_cover'), lab(plunger, 'btn_cap'),
         lab(res_base, 'res_base'), lab(res_lid, 'res_lid'), lab(body, 'soic_body'), lab(sl, 'soic_leads')]
export_step(Compound(children=parts, label='nano_custom'), sys.argv[1])
print('ok', len(cells), len(pins), len(sol))
