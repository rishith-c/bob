"""Side sticker texture for the MG996R (plain printed text, no logo artwork). usage: mg996r_label.py out.png"""
import sys
from PIL import Image, ImageDraw, ImageFont
W, H = 2048, 936          # 29.4 x 13.4 mm
im = Image.new('RGB', (W, H), (24, 25, 28)); d = ImageDraw.Draw(im)
F = lambda s, b=True: ImageFont.truetype('/System/Library/Fonts/Supplemental/Arial Bold.ttf' if b else '/System/Library/Fonts/Supplemental/Arial.ttf', s)
d.rectangle([0, 0, W, 120], fill=(30, 88, 170))
d.text((60, 22), 'DIGITAL HI-TORQUE  ·  METAL GEAR', font=F(68), fill=(240, 242, 245))
d.text((60, 190), 'MG996R', font=F(330), fill=(236, 238, 240))
d.line([60, 590, W - 60, 590], fill=(150, 152, 156), width=6)
d.text((60, 625), 'Stall torque  9.4 kg·cm (4.8 V)   11 kg·cm (6.0 V)', font=F(64, False), fill=(214, 216, 220))
d.text((60, 715), 'Speed  0.17 s/60° (4.8 V)   0.14 s/60° (6.0 V)', font=F(64, False), fill=(214, 216, 220))
d.text((60, 805), 'Operating voltage 4.8 – 7.2 V', font=F(64, False), fill=(214, 216, 220))
im.save(sys.argv[1])
