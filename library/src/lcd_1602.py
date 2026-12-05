"""16x2 character LCD module (HD44780 "1602A") with the PCF8574 I2C backpack soldered on its back. Own build123d model.
Dimensions (1602A outline drawing): PCB 80.0 x 36.0 x 1.6, 4 x 3.0 mm holes on 75.0 x 31.0, bezel 71.2 x 24.2 standing
7.0 above the PCB, window 64.5 x 14.5, 16 x 2.54 mm pin row 2.54 from the top edge, pin 1 8.0 from the left edge.
Backpack 41.5 x 19 x 1.6 on a 2.54 mm header spacer under the pin row, 4-pin right-angle header (KiCad model, added in
the build script) out past the pin-1 short edge, 3362-style trim pot, backlight jumper, SO-16 PCF8574T (KiCad).
The KiCad Display.3dshapes WC1602A model was checked first: plain 9 mm box bezel, no tabs, flat glass, so not used.
Frame: X along the board (80), Y across (36, pin row at +Y), Z out of the front face; LCD PCB z = 0..1.6. Units mm.
Labels: pcb, bezel, diffuser, glass, tab, blob, hdr, pin, solder, bp_pcb, pot_body, pot_screw, jumper_cap.
usage: ~/.venvs/cad/bin/python lcd_1602.py out.step"""
import sys
from build123d import *
CM = (Align.CENTER, Align.CENTER, Align.MIN)
T = 1.6
CY = -0.75                       # bezel centre (room for the pin row above it)
ROW_Y, PIN1_X = 18.0 - 2.54, -40.0 + 8.0
PINS16 = [(PIN1_X + i * 2.54, ROW_Y) for i in range(16)]
BP_W, BP_H = 41.5, 19.0
BP_X = PIN1_X + 7.5 * 2.54       # backpack centred on the pin row
BP_Y = ROW_Y + 1.5 - BP_H / 2
ZB = -2.54 - T                   # backpack component face (faces -Z)
RA_X = BP_X - BP_W / 2 + 1.5     # right-angle header pad column
RA_Y = [BP_Y + 3.81 - i * 2.54 for i in range(4)]   # GND, VCC, SDA, SCL
JMP = (RA_X + 6.2, BP_Y)
POT = (BP_X + 10.0, BP_Y)
TABS = [(x, CY + s * 11.9, 0) for x in (-28.0, 0.0, 28.0) for s in (-1, 1)] + [(s * 35.4, CY, 90) for s in (-1, 1)]
BLOBS = [(20.5, -1.0, 6.2), (-7.0, -10.5, 5.0)]

def box(sx, sy, sz, x=0.0, y=0.0, z0=0.0): return Pos(x, y, z0) * Box(sx, sy, sz, align=CM)
parts = []
def put(shape, label): shape.label = label; parts.append(shape)

if __name__ == '__main__':
    # ---- LCD PCB
    pcb = box(80, 36, T)
    pcb = fillet(pcb.edges().filter_by(Axis.Z), 0.5)
    for sx in (-1, 1):
        for sy in (-1, 1): pcb -= Pos(sx * 37.5, sy * 15.5, -1) * Cylinder(1.5, 4, align=CM)
    for x, y in PINS16: pcb -= Pos(x, y, -1) * Cylinder(0.5, 4, align=CM)
    for x, y, a in TABS: pcb -= Pos(x, y, -1) * Rot(0, 0, a) * Box(2.4, 0.8, 4, align=CM)
    put(pcb, 'pcb')

    # ---- bezel: folded steel frame, rounded bends, chamfered window, side cut-outs showing the backlight frame
    bz = box(71.2, 24.2, 7.0, 0, CY, T)
    bz = fillet(bz.edges().filter_by(Axis.Z), 0.6)
    bz = fillet(bz.edges().group_by(Axis.Z)[-1], 0.5)
    bz -= box(64.5, 14.5, 2.0, 0, CY, T + 7.0 - 0.9)
    win = [e for e in bz.edges() if abs(e.center().Z - (T + 7.0)) < 1e-4 and abs(e.center().X) < 32.3 and abs(e.center().Y - CY) < 7.3]
    bz = chamfer(win, 0.3)
    for x in (-20.0, 20.0):
        for s in (-1, 1): bz -= box(12.0, 1.2, 3.0, x, CY + s * 12.1, T)
    put(bz, 'bezel')
    put(box(70.2, 23.2, 4.0, 0, CY, T + 0.02), 'diffuser')
    led = box(2.2, 10.0, 3.4, 35.6 + 1.1, CY, T)                    # backlight LED tab on the right end
    led = fillet(led.edges().group_by(Axis.X)[-1], 0.4)
    put(led, 'diffuser')
    put(box(64.46, 14.46, 0.12, 0, CY, T + 7.0 - 0.9), 'glass')
    for x, y, a in TABS:                                              # tab through the slot, twisted on the back
        foot = Pos(x, y, 0) * Rot(0, 0, a) * Box(2.0, 0.4, T, align=CM)
        twist = Pos(x, y, 0) * Rot(0, 0, a + 35) * Box(2.0, 0.4, 1.3, align=(Align.CENTER, Align.CENTER, Align.MAX))
        put(foot + twist, 'tab')
    for x, y, r in BLOBS:                                             # chip-on-board epoxy domes on the back
        b = Cylinder(r, 1.5, align=(Align.CENTER, Align.CENTER, Align.MAX))
        b = fillet(b.edges().group_by(Axis.Z)[0], 1.3)
        put(Pos(x, y, 0) * b, 'blob')

    # ---- solder fillet (cone about a pin), pointing +Z from z=0
    with BuildPart() as sj:
        with BuildSketch(Plane.XZ):
            with BuildLine():
                Polyline((0, 0), (0.95, 0), (0.95, 0.04), (0.62, 0.3), (0.47, 0.8), (0, 0.8), close=True)
            make_face()
        revolve(axis=Axis.Z)
    cone = sj.part
    up = lambda x, y, z: Pos(x, y, z) * cone
    dn = lambda x, y, z: Pos(x, y, z) * Rot(180, 0, 0) * cone

    # ---- 16-pin header between the boards: plastic in the gap, long pins up through the LCD
    seg = Box(2.54, 2.54, 2.54, align=CM); seg = chamfer(seg.edges().filter_by(Axis.Z), 0.45)
    pin = Box(0.64, 0.64, 11.64, align=CM)
    pin = chamfer(pin.edges().group_by(Axis.Z)[0] + pin.edges().group_by(Axis.Z)[-1], 0.15)
    for x, y in PINS16:
        put(Pos(x, y, -2.54) * seg, 'hdr'); put(Pos(x, y, ZB - 1.4) * pin, 'pin')
        put(up(x, y, T), 'solder'); put(dn(x, y, ZB), 'solder')
    for y in (CY - 2.54, CY + 2.54):                                   # backlight A / K joints
        put(up(38.6, y, T), 'solder')

    # ---- backpack
    bp = box(BP_W, BP_H, T, BP_X, BP_Y, ZB)
    put(fillet(bp.edges().filter_by(Axis.Z), 0.4), 'bp_pcb')
    for y in RA_Y: put(up(RA_X, y, -2.54), 'solder')                   # right-angle header tails (LCD side)
    down = lambda x, y, s: Pos(x, y, ZB) * Rot(180, 0, 0) * s           # local z-up part -> hanging under the backpack
    # trim pot (3362 style): blue body, recessed brass cross-slot adjuster
    body = Box(6.6, 7.0, 4.9, align=CM)
    body = fillet(body.edges().filter_by(Axis.Z), 0.45)
    body = fillet(body.edges().group_by(Axis.Z)[-1], 0.35)
    body -= Pos(0, 0, 4.9 - 0.3) * Cylinder(2.05, 1, align=CM)
    put(down(POT[0], POT[1], body), 'pot_body')
    scr = Pos(0, 0, 4.3) * Cylinder(1.9, 0.5, align=CM)
    scr = chamfer(scr.edges().group_by(Axis.Z)[-1], 0.1)
    for a in (0, 90): scr -= Pos(0, 0, 4.8 - 0.3) * Rot(0, 0, a) * Box(3.2, 0.55, 1, align=CM)
    put(down(POT[0], POT[1], scr), 'pot_screw')
    for dx, dy in ((-2.54, 2.54), (0, -2.54), (2.54, 2.54)): put(up(POT[0] + dx, POT[1] - dy, -2.54), 'solder')
    # backlight jumper: 2-pin header + shorting cap
    for dy in (-1.27, 1.27):
        put(down(JMP[0], JMP[1] + dy, Box(2.54, 2.54, 2.54, align=CM) if False else seg), 'hdr')
        put(down(JMP[0], JMP[1] + dy, Pos(0, 0, -3.0) * Box(0.64, 0.64, 11.2, align=CM)), 'pin')
        put(up(JMP[0], JMP[1] + dy, -2.54), 'solder')
    cap = Pos(0, 0, 2.54) * Box(2.5, 5.0, 6.0, align=CM)
    cap = fillet(cap.edges().filter_by(Axis.Z), 0.3)
    cap = fillet(cap.edges().group_by(Axis.Z)[-1], 0.25)
    for dy in (-1.27, 1.27): cap -= Pos(0, dy, 2.54 + 6.0 - 1.5) * Box(0.9, 0.9, 3, align=CM)
    put(down(JMP[0], JMP[1], cap), 'jumper_cap')

    export_step(Compound(children=parts, label='lcd_1602'), sys.argv[1])
    print('bbox', Compound(parts).bounding_box().min, Compound(parts).bounding_box().max, len(parts), 'parts')
