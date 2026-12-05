"""Writes library/src/arduino-nano.manifest.json from the build stats. usage: arduino_nano_manifest.py stats.json check.json out.json"""
import sys, json
st = json.load(open(sys.argv[1])); ck = json.load(open(sys.argv[2]))
worst = max(abs(v[0]) if v[0] is not None else 99 for v in ck.values())
e = {"id": "arduino-nano", "name": "Arduino Nano V3 (ATmega328P, CH340G clone, headers soldered pins-down)", "aliases": ["nano", "arduino-nano-v3"],
 "category": "microcontroller", "units": "m", "frame": "bob", "version": 1, "dims_mm": st['dims_mm'], "file": "parts/arduino-nano.glb",
 "bytes": st['bytes'], "tris": st['tris'],
 "source_url": "Original build123d model (library/src/arduino_nano_custom.py: 43.18 x 17.78 x 1.6 mm PCB with all 40 holes, two 1x15 pin strips, mini-USB B, reset switch, resonator, CH340G SOIC-16) to the Arduino Nano reference dimensions (1.7 x 0.7 in, rows 0.6 in apart) + KiCad 3D library https://gitlab.com/kicad/libraries/kicad-packages3D (TQFP-32 7x7, PinHeader_2x03 vertical, SOT-223, 0603/0805 R/C, LED, D_SMA, 4x0603 array); board maps library/src/arduino_nano_tex.py; built by library/src/build_arduino_nano.py",
 "license": "KiCad 3D models CC-BY-SA 4.0 with the KiCad exception; generated parts, maps and scripts: repo license. No logos on the silkscreen. Trace routing is plausible, not the real Nano routing.",
 "frame_note": "GLB metres, Y up, origin bottom-centre of the bbox (tips of the header pins); board top at y=%.5f m; mini-USB B on the -X end; D13..VIN row along +Z, D12..TX1 row along -Z; ICSP header at +X" % st['board_top_y_m'],
 "anchors_note": "one anchor per header pin by its silkscreen name, at the top of the 0.64 mm pin stub in its solder joint, 1.4 mm above the board top (ray-cast straight down: worst %.3f mm to gold); the second GND and RST (D12 row) are GND_2 and RST_2; ICSP-MISO/5V/SCK/MOSI/RST/GND = tops of the 2x3 ICSP pins" % worst,
 "anchors": st['anchors'], "thumb": "thumbs/arduino-nano.png"}
json.dump(e, open(sys.argv[3], 'w'), indent=1)
print('worst', worst, 'bytes', st['bytes'], 'tris', st['tris'], 'dims', st['dims_mm'])
