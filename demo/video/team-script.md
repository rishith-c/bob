# Bob: what we film on the phone (four of us)

The main part of the video is one phone recording of us building a real circuit with Bob: an Arduino Mega, an SG90
servo and three jumper wires, Bob guiding each step out loud. Around it, each of us says one line to the camera. The
lines are about the same length (6 to 8 s each).

Phone: landscape, 1x lens, 4K or 1080p at 30 fps. Clap once at the start of every take.
Save the takes into `demo/video/takes/` with the exact names below (any of .mov or .mp4).

## 1. The lines (one take each, to the camera, at the desk)

| File | Who | Line |
|---|---|---|
| `talk_rishith.mov` | Rishith | "I'm Rishith. None of us had ever wired a servo on our own, so we built Bob: a friend who sits next to you while you build." |
| `talk_aarav.mov` | Aarav | "I'm Aarav. Bob looks through the camera above your desk, names every part on the table, and builds a 3D twin of it." |
| `talk_varun.mov` | Varun | "I'm Varun. Bob talks and listens with ElevenLabs, so your hands stay on the wires. Every step check goes into Databricks, so Bob warns you where other builders slipped." |
| `talk_mario.mov` | Mario | "I'm Mario. Bob never does it for you. It shows you each wire, checks it, and you do the building. Build it with Bob." |

Say it once, plainly, like you'd say it to a friend. One clean take is enough; a stumble means do it again, not fix it
in the edit.

## 2. The build (one continuous take: `build.mov`)

Film over the shoulder of whoever builds, so the parts, the hands and the laptop screen with Bob are all in frame.
Keep Bob's sound on, because his voice is part of the take. Don't stop recording between steps.

1. The empty mat. Put the Arduino Mega, the SG90 and three jumper wires on it.
2. Say "Let's make something." Bob names the parts he sees.
3. Ask Bob to make the servo sweep. He plans it.
4. Follow Bob's steps, one wire at a time, the way he says them. On an SG90, brown is ground, red is 5 V and orange is
   the signal pin. Plug each wire, then let Bob check it before the next one.
5. Press Upload in Bob with the Mega on USB.
6. The servo sweeps. Hold on it for 3 s.

30 s to 3 min is fine. I speed it up to fit and keep the end, the servo sweeping.

## Rules

- Everything filmed is real: the real app, the real wires, the servo really moving. If something fails, film it
  again; don't fake it.
- If Bob's check is skipped, I don't caption that step as checked.
