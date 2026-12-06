# Bob: the film

Draft 4, 2026-12-05 16:05. The cut is 2:15 (Rishith: 2:15 plus or minus 5 s). It is 1920x1080 16:9, H.264 and AAC, at -16 LUFS.
The cut is built by `tools/edit.py` (the shots, sounds and music, in order) and `tools/film.py` (the renderer). Where this
file and edit.py disagree, edit.py is the truth.

The idea in one line: for eighty years everyone has talked about robots. Then you sit down with a Raspberry Pi and a
servo and have no idea what you're looking at. Bob is the friend who sits next to you and helps you work it out
yourself.

Why this shape comes from launch-video research (Infinite's 194-video study and FORKOFF's breakdown):

- Open on a face, not a text card (about 6x the median views).
- Dynamic pacing and surprise are what separate the winners.
- 16:9 beat 9:16.
- 90 s and longer does fine as long as it never goes flat.

## Rules

- **Real only.** Every shot of Bob seeing, speaking, measuring or tracking is the real app on Rishith's Mac with the
  Brio overhead. Bob's voice is the real ElevenLabs output captured from the app. The servo moving is the real Pi
  driving the real MG996R.
- **Sources are credited.**
  - Act 1 clips: real interview and keynote footage (Google DeepMind, NVIDIA, CNBC, Bloomberg), short excerpts.
  - Music: Rhapsody in Blue, the 1924 Paul Whiteman Orchestra recording with George Gershwin. The composition has been
    public domain since 2020 and this recording since 2025.
  - The end card credits all of these.
- **Sound is recorded, never synthesized.** That means the clips' own voices, the score, paper, the
  servo, the room, our voices and Bob. There are no whooshes and no beeps. Music is one continuous piece, not a hit per cut.
- **No text over a subject.** The app's own captions carry the dialogue. Text is added only on empty frames.
- **The look (cinematography).**
  - Acts 1 and 2 and the end card are framed in 2.39:1 scope.
  - Act 1's clips keep their real colour with fine grain, framed per shot (zoom, x, y) to keep faces in the band and
    every news banner and burned-in subtitle out.
  - The datasheets are pages on a desk at night: lit by one warm lamp and sharp only in a band, like a macro lens.
  - Today's phone shots before Bob are true colour pulled a little toward night, with the same fine grain.
  - When Bob arrives the bars slide away and the film opens to the full 16:9 frame in clean, true colour. The talk and
    the confusion are cinema; Bob is now.

## Act 1: "Robotics" (0:00-0:05), today's real footage, one word each

Everyone is talking about robots. Seven real clips, each cut to the one word "robotics" or "robots" (word edges found
by whisper and checked again on the finished cut), in colour, in scope, each with its own sound levelled to about -14 dB.
Black and silence between the first hits, then they come faster.

| Shot | Who | Source |
|---|---|---|
| w_demis2, w_demis1 | Demis Hassabis: "robotics" | Google DeepMind |
| faces1, w_jensen3 | Jensen Huang among the robots on stage | NVIDIA, CES 2026 keynote |
| faces2 | Elon Musk | CNBC |
| faces3, w_altman2 | Sam Altman | Bloomberg |
| flash, black1 | The frame burns out white, then black. | Silence. |

These are copyrighted news clips used as short excerpts and credited on the end card: fine for a hackathon entry,
check before any wider or paid use. The 1940 film is no longer in the cut (Rishith, 15:23).

## Act 2: "What is this?" (0:19-0:29), today, phone camera

| Time | Shot | Picture | Sound |
|---|---|---|---|
| 0:19 | desk_wide | Rishith at the desk, the Pi 4 and the MG996R in front of him. | The room. |
| 0:22-0:26 | d_bcm, servo_wires, d_sch, d_mech, pins, d_reg, d_safety, d_pinout, d_wires | Fast cuts between real datasheet pages (BCM2711, the Pi 4 schematic and mechanical drawing, the safety page, the GPIO pinout, the MG996R wire colours) and close-ups of his hands, the three wires and the 40 pins. | A real page turn on every datasheet cut. |
| 0:26 | line_ground | He stops and looks at the camera. | Him: "Where do I start?" |
| 0:29 | black2 | Black. | The clarinet trill and run start. |

## Act 3: Bob (launch film), clean, true colour, the full 16:9 frame (0:12-2:10)

A title card for each thing Bob does, then the real app doing it. Every app shot is the real app on Rishith's desk,
captured through its debug port (rec.py); Bob's voice is the app's real ElevenLabs output as the app played it. The
split beats put the real overhead camera (left) beside the app (right), on the same clock.

| Beat | Picture | Take |
|---|---|---|
| bob_hello | "Hi, I'm Bob. Put your parts on the table and say let's make something." The bars open to 16:9. | app3 5.4 |
| Meet Bob. / It sees your parts. | Title cards. | |
| parts | Split: the desk / the twin appears. "I see a Raspberry Pi 4, an MG996R servo and a PCA9685 servo driver. So let's make the Pi sweep the servo." | app3 21.5 |
| zoom | Split: "Here's the servo driver up close." | app3 90.8 |
| whole | Split: "Here's the whole table." | app3 132.4 |
| It checks your bench. / check | Split: "Your Raspberry Pi 4 is about 41 centimetres from your PCA9685. Move them closer." | app3 187.2 |
| It shows you every wire. / step1 | Split: "Step 1. Unplug the Pi... Why do you think we wire with everything off?" | app3 224.8 |
| hand | Split: the guide hand on the Pi. | app1 128.0 |
| wire | "Jumper Pi pin 1, the 3.3 volt pin, to VCC on the driver." | app3 277.6 |
| You do the building. / build | Split: one of us wiring the servo circuit for real (phone, takes/build.*) beside Bob's step-by-step guide. Without the phone clip, the app plays full-frame. Bob's checks were skipped in this run, so nothing here is captioned as Bob checking. | app4 0.0 |
| done | The finished twin, every wire in place. | app4 24.0 |

## End (2:10-2:15)

| Shot | Picture |
|---|---|
| end | The mascot and "Build it with Bob." on black; the credit line names the music and every clip. |

## Shots to film on a phone (iPhone, landscape, 4K 30, 1x lens, clap before every take)

Each take goes in `demo/video/takes/<slot>.mov` (for example `takes/faces1.mov`). The renderer trims, grades and places
it, and the faces get the 1940 look automatically. Until a take exists, its slot plays as a card describing the shot.

1. **Faces: done.** faces1-3 are real interview clips (Jensen Huang, CES 2026; Elon Musk, CNBC; Sam Altman,
   Bloomberg) cut to the one word "robots", in colour against the silver: 1940 vs now. They are credited on the end
   card. They are copyrighted news footage used in short excerpts: fine for a hackathon entry, but check before any
   wider or paid use.
2. **Confusion (now, 10 min):** desk_wide, servo_wires, pins, line_ground. Rishith at the desk with the Pi and servo.
   Then hands turning the servo, the wires and the pins, close. Then the line "Where do I start?"
3. **The demo take (15:30, before the freeze):** bob_hello through recap, as one continuous run. A phone films Rishith
   from the side while the app is captured from inside (below). One clap at the start syncs them.
4. **Team:** the four of us at the desk with the servo sweeping.

## Recording the app

`tools/rec.py PORT OUTDIR` captures the Bob window through its debug port. It gets the window only, at 2x Retina, with no
screen-recording permission and no extra Dock icon. Bob's spoken lines are captured as the exact audio the app plays, on
the same clock as the picture, along with the push-to-talk clips and the overhead camera feed.

After the take, `tools/assemble.py RECDIR app` turns the capture into `takes/app.mp4` (the window plus Bob's voice and
the mic clips) and `takes/app_cam.mp4` (the overhead camera), and it prints when each line starts. Each Act 3 slot then
points into that one file, for example `shot('plan', 'slot', 13.0, slot='plan', take='app', take_in=41.2, ...)`.

The take needs:

- the real app window, not a dev page;
- a 16:9 size (1600x900);
- nobody else driving it.

## Team page

The team page has the rough cut with a clickable timeline and the shot cards: https://claude.ai/artifact/ADsxR78NXXTpW3cHQxmL9K
(private to Rishith until he shares it).

## Status

- [x] Music found (public domain); Act 1 rebuilt from real modern clips (15:23)
- [x] Rough cut renders end to end with every slot as a card (2:36, -16 LUFS)
- [x] Faces: three real clips cut to the word
- [ ] Confusion shots (phone)
- [x] Demo take (app capture, 15:49 desk run)
- [x] Cut at 2:15, -16 LUFS, stills checked (16:05)
- [ ] Real build clip (phone) in the build beat
- [ ] Rishith says it's good
