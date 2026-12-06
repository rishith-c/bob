# Bob: live demo (four of us, about 3 minutes)

Mario builds at the desk, under the camera. Everyone else stands beside him and talks. The ESP32, the SG90 and three
jumper wires start off the mat. Before going on: Bob open, the camera on the mat, sound up, the ESP32 unplugged, and
`BOB_ASSEMBLY_LOG=1` set if we want to show the Databricks heads-up.

## 1. The problem (Rishith, 20 s)

"Hi, we're Bob. The first time you sit down with a board and a servo, you have no idea where to start. Datasheets,
pinouts, YouTube at 2x. We wanted the friend who sits next to you and walks you through it. So Mario has never wired
this servo. Let's see if Bob can get him there."

## 2. Bob sees the parts (Aarav, 30 s)

Mario puts the ESP32, the SG90 and three wires on the mat and says "Let's make something."

Aarav: "Bob looks through the camera above the desk. It doesn't use a parts list we typed in; it names what's actually on the
table. And it builds a 3D twin of the desk, so every step shows you exactly where things go."

Point at the twin when it appears.

## 3. Bob talks you through it (Varun, 40 s)

Mario: "Make the servo sweep."

Varun: "Everything you hear is ElevenLabs, both ways. Bob speaks every step and hears you, so your hands never leave the
wires. And every step check goes into Databricks, so Bob learns which steps people get wrong and warns you before you
get there."

Let Bob give step 1. Mario does it.

## 4. The build (Mario, 60 s)

Mario plugs the three wires one at a time, the way Bob says: brown to GND, red to VIN, orange to pin 18. He says
"done" after each one, and Bob checks before moving on.

Mario, while wiring: "I'm not copying a diagram. Bob tells me one wire, I do it, it checks, then the next. If I get it
wrong, it tells me."

## 5. It works (Mario, 20 s)

Plug the ESP32 into USB and press Upload in Bob. The servo sweeps. Hold it up to the judges.

Mario: "Bob doesn't build it for you. You do the building, and Bob makes sure it works."

## 6. Close (Rishith, 10 s)

"Bob runs on Claude Code for the brain and eyes, ElevenLabs for the voice and Databricks for what it learns. Build it
with Bob. Thank you."

## If something breaks

- **Bob is slow to answer:** Varun fills: "It's looking at the desk right now, through the camera."
- **Bob misnames a part:** Aarav says so out loud and Mario corrects it by voice. That shows Bob listens.
- **The upload fails:** say it plainly, then play the last 10 s of `~/Desktop/bob-demo.mp4`, the real servo sweep we
  recorded today.
- Never claim a check that Bob skipped.

## Questions we might get

| Question | Who | Answer |
|---|---|---|
| Is the vision real? | Aarav | Yes: Claude Code looks at the camera frame on the laptop. Nothing is pre-set. |
| What does Databricks add? | Varun | One row per step check. AI Functions sort the mistakes into kinds, and Bob warns the next builder about the step people miss most. |
| What boards does it support? | Rishith | ESP32, Arduino Uno and Mega, and Raspberry Pi. Upload goes straight to the board over USB. |
| Why not just a video tutorial? | Mario | A video can't see your desk. Bob sees your wiring and tells you when it's wrong. |
