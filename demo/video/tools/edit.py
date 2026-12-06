"""The cut. Shots in order (each has a kind and a duration), sound events tied to shots, and the music.

Kinds: image (a datasheet page, pushed), slot (a shot the team films; a card until
takes/<slot>.* exists), color (black or a white flash), end (end card).
"""
import os
from film import M, MODERN, TAKES, take_file

PAGE = f'{M}/sfx/page_turn.ogg'
SIDE1 = f'{M}/music/rhapblue11924.flac'
SIDE2 = f'{M}/music/rhapblue21924.flac'
D = f'{M}/docs'


SHOTS, EVENTS, MUSIC = [], [], []


def shot(id, kind, dur, **k):
    SHOTS.append(dict(id=id, kind=kind, dur=dur, **k))


def page(shot_id, off=-0.04, db=14):
    EVENTS.append(dict(file=PAGE, src_in=1.35, dur=1.0, shot=shot_id, off=off, db=db, fi=0.005, fo=0.25))


# ---------------------------------------------------------------- Act 1: "Robots" (today's real footage, one word each)
# Everyone is talking about robots. Each shot is a real clip cut to the one word "robot(s)/robotics" (word edges
# from whisper, checked on the finished cut), in colour, in scope, with its own sound levelled to about -14 dB.
# Black and silence between the first hits, then they come faster and faster, and a robot gets the last word.
def word(id, dur, take, take_in, db, who, **frame):
    shot(id, 'slot', dur, slot=id, take=take, take_in=take_in, take_db=db, grade=MODERN, push=0.03,
         what=f'{who}: "robots"', how='real clip', **frame)


def gap(id, dur):
    shot(id, 'color', dur)


gap('black0', 0.7)
word('w_demis2', 0.55, 'w_demis2', 0.48, 3, 'Demis Hassabis (Google DeepMind)', zoom=1.3, x=0.5, y=0.2)
gap('g1', 0.45)
word('faces1', 0.4, 'faces1', 0.74, -2, 'Jensen Huang (CES 2026)', y=0.45)
gap('g3', 0.25)
word('faces2', 0.44, 'faces2', 0.94, 8, 'Elon Musk (CNBC)', zoom=1.45, x=0.55, y=0.04)
word('faces3', 0.36, 'faces3', 0.55, 14, 'Sam Altman (Bloomberg)', zoom=1.15, x=0.45, y=0.2)
word('w_jensen3', 0.44, 'w_jensen3', 0.56, -3, 'Jensen Huang (CES 2026)', zoom=1.1, y=0.45)
word('w_altman2', 0.44, 'w_altman2', 0.56, 12, 'Sam Altman (Bloomberg)', zoom=1.4, x=0.3, y=0.35)
word('w_demis1', 0.55, 'w_demis1', 0.48, 5, 'Demis Hassabis (Google DeepMind)', zoom=1.2, x=0.5, y=0.25)
shot('flash', 'color', 0.45, flash=True)
shot('black1', 'color', 0.6)

# ---------------------------------------------------------------- Act 2: "What is this?" (today)
shot('desk_wide', 'slot', 2.2, slot='desk_wide', what='Rishith at the desk. Pi 4 and the MG996R in front of him.',
     how='Wide-ish, from the side, a bit of grain. He looks unsure.')
shot('d_bcm', 'image', 0.45, img=f'{D}/bcm2711_p5.png', crop=(0.2, 0.08, 0.85, 0.42))
page('d_bcm')
shot('servo_wires', 'slot', 0.6, slot='servo_wires', what='Close: his fingers turn the servo over, three wires',
     how='Brown, red, orange. Macro, hand-held.')
shot('d_sch', 'image', 0.4, img=f'{D}/pi4-schematic_p0.png', crop=(0.08, 0.05, 0.42, 0.45))
page('d_sch')
shot('d_mech', 'image', 0.4, img=f'{D}/pi4-mech_p0.png', crop=(0.0, 0.08, 0.5, 0.6), push=0.1)
page('d_mech', db=10)
shot('pins', 'slot', 0.6, slot='pins', what="Close: the Pi's 40 pins", how='Slide along the header, shallow focus.')
shot('d_reg', 'image', 0.35, img=f'{D}/bcm2711_p90.png', crop=(0.1, 0.12, 0.9, 0.5))
page('d_reg')
shot('d_safety', 'image', 0.35, img=f'{D}/pi4-brief_p4.png', crop=(0.05, 0.03, 0.95, 0.45))
page('d_safety', db=10)
shot('d_pinout', 'image', 0.5, img=f'{D}/gpio-pinout.png', crop=(0.45, 0.0, 1.0, 0.6), drift=0.02)
page('d_pinout')
shot('d_wires', 'image', 0.55, img=f'{D}/mg996r_p1.png', crop=(0.3, 0.2, 0.95, 0.4), push=0.12)
page('d_wires', db=10)
shot('line_ground', 'slot', 3.0, slot='line_ground', what='He stops. "Where do I start?"',
     fallback=dict(kind='type', dur=2.4, text='\u201cWhere do I start?\u201d', size=92),
     how='Medium close, he looks from the servo to the camera. Then a beat of silence.')
shot('black2', 'color', 0.55)

# ---------------------------------------------------------------- Act 3: Bob (the real app, live), cut like a launch film
# Each beat: one confident line on black, then the real app doing exactly that. Every app shot is the real app on the
# desk, captured through its debug port (take='app', from tools/assemble.py); take_in values come from that capture.
APP = dict(frame='full', take='app')


def beat(id, dur, what, how='', **k):
    shot(id, 'slot', dur, slot=id, what=what, how=how, **{**APP, **k})


def title(id, text, dur=1.25, **k):
    shot(id, 'type', dur, text=text, **k)


# The full demo: the real app on Rishith's desk (the 15:49 desk take -> takes/app3.mp4, plus two moments from the
# 15:20-15:35 capture: app1, app2). Every voice is Bob's real ElevenLabs line as the app played it; in-points are
# seconds into each take (line times from assemble.py / whisper).
def talk(who, dur=7.0, take_in=0.0):  # one of us, one line to the camera (team-script.md); dropped until takes/talk_<who>.* exists
    shot(f'talk_{who}', 'slot', dur, slot=f'talk_{who}', take=f'talk_{who}', take_in=take_in, frame='full',
         what=f'{who.title()} says their line', how='phone, to camera')


talk('rishith')
beat('bob_hello', 6.0, 'Bob opens: "Hi, I\'m Bob, put your parts on the table and say let\'s make something."',
     take='app3', take_in=5.4, open=True)
title('t_meet', 'Meet Bob.', 1.5)
talk('aarav')
title('t_sees', 'It sees your parts.')
beat('parts', 25.0, 'Bob looks through the camera; the twin of the real desk appears: "I see a Raspberry Pi 4, an '
     'MG996R servo and a PCA9685 servo driver. So let\'s make the Pi sweep the servo."', take='app3', take_in=21.5, split='app3_cam')
beat('zoom', 4.4, '"Zoom in on the servo driver": the twin flies to the board. "That\'s your Raspberry Pi 4 again."',
     take='app3', take_in=90.8, split='app3_cam')
beat('whole', 3.5, '"Here\'s the whole table."', take='app3', take_in=132.4, split='app3_cam')
talk('varun')
title('t_check', 'It checks your bench.')
beat('check', 17.5, '"Your Raspberry Pi 4 is about 41 centimetres from your PCA9685. Move them closer so the wires '
     'reach without pulling."', take='app3', take_in=187.2, split='app3_cam')
title('t_wire', 'It shows you every wire.')
beat('step1', 10.2, '"Step 1. Unplug the Pi and keep the servo battery unplugged. Why do you think we wire with '
     'everything off?"', take='app3', take_in=224.8, split='app3_cam')
beat('hand', 3.0, 'The guide hand on the Pi.', take='app1', take_in=128.0, mute=True, split='app1_cam')
beat('wire', 12.0, '"Jumper Pi pin 1, the 3.3 volt pin, to VCC on the driver." The wire on the twin.', take='app3',
     take_in=277.6)
title('t_you', 'You do the building.', 1.5)
# The real build: one of us wiring the servo circuit on the desk (phone, takes/build.*), beside Bob's step-by-step
# guide for the same build (app4: the nine steps run through with Next at 15:56:44, voice muted, checks skipped, so
# nothing here is captioned as Bob checking). Without takes/build.* this plays the app full-frame.
beat('build', 24.0, 'The real build beside Bob\'s steps.', take='app4', take_in=0.0, split='build', split_in=0,
     split_fit=True)
beat('done', 6.0, 'The finished twin, every wire in place.', take='app4', take_in=24.0)

talk('mario')

# ---------------------------------------------------------------- end
shot('end', 'end', 5.0, text='Build it with Bob.',
     sub='It sees your parts, plans the build and checks every step.\nYou do the building.',
     credit='Music: Rhapsody in Blue, Paul Whiteman Orchestra with George Gershwin (1924), public domain.\n'
            'Clips: Demis Hassabis (Google DeepMind), Jensen Huang (NVIDIA, CES 2026), Elon Musk (CNBC), '
            'Sam Altman (Bloomberg).')

# ---------------------------------------------------------------- music: one piece, the 1924 Rhapsody in Blue
# side 1 opens with the clarinet trill and run: it starts in the black after "Where do I start?" and lands on Bob.
MUSIC.append(dict(file=SIDE1, src_in=0.0, dur=16.0, shot='black2', off=0.0, db=-5, fi=0.01, fo=3.0))
# side 2's quiet warm section carries the whole demo, from Bob's first frame into the last chords on the end card
_a3 = [x for x in SHOTS[[x['id'] for x in SHOTS].index('bob_hello'):] if x['kind'] != 'end'
       and not (x['id'].startswith('talk_') and not take_file(x['take']))]
MUSIC.append(dict(file=SIDE2, src_in=144.0, dur=round(sum(x['dur'] for x in _a3) + 2.0 - 8.6 + 2.0, 2),
                  shot='bob_hello', off=-2.0, db=-6, fi=3.0, fo=3.0))
# the last chords, ending with the end card
MUSIC.append(dict(file=SIDE2, src_in=276.0, dur=13.6, shot='end', off=-8.6, db=-5, fi=2.0, fo=1.5))
