# Bob: 2-minute demo video script

Track: Learning and Thinking ("How can AI make you need it less over time?").
Story in one line: Bob sees the bench, asks when he is unsure, and talks less as you get better. Your hands do the build.

## Setup

- **Length:** 2:00. Record the whole build once, then cut it down to the beats below.
- **Machine:** Rishith's Mac. Start the app from Terminal with `npm start`, so macOS asks for camera and mic access.
- **Live check before recording:** Terminal shows `bob: vision live, voice live` and `brain: Claude Code at ...`.
  The pill next to the wordmark reads "Live" (hover it for the detail). "Demo mode" means something is simulated.
- **Camera:** Logitech Brio on a tripod, looking straight down, the whole mat in frame, good light. Pick the Brio in
  the camera menu in the dock (the arrow next to the camera button).
- **Mic:** hold Space to talk (push-to-talk). Hands-free also works, but a loud room can trigger it.
- **On the bench:** chassis plate, two TT motors, two 65 mm wheels, the L298N driver, a Raspberry Pi 5, jumper wires,
  and the battery pack with its leads out. The Pi's USB-C cable is unplugged.
- **Have open:** the Bob window at 1280x800, Terminal behind it, a screen recorder that also captures the Mac's sound
  (Bob's voice plays through the page), and this script on a second screen.
- **Before each take:** quit and restart the app, so Bob starts a fresh conversation.

Quotes marked **(code)** are Bob's exact lines from the repo. Lines marked **(live)** come from Claude Code and change
from take to take. The demo-mode line is given next to them so you know what to expect.

## Beats

| Time | On screen | Maker says or does | Bob says |
|---|---|---|---|
| 0:00-0:06 | Overhead Brio shot of hands over the parts. Cut to the Bob window: lamp-lit 3D bench, Bob the mascot, big caption. Title: "Build it with Bob." | Nothing. | "Hi, I am Bob. What are we building today?" (code, web/app.js) |
| 0:06-0:14 | Plan. The maker's words show in quotes under the caption while Bob thinks. | Hold Space: "I want to build a small two-wheel robot with my Raspberry Pi." | One focused question (live). Demo-mode line: "A rover sounds fun. Should it drive itself, or do you want to steer it from your phone?" (code, main/brain.js) |
| 0:14-0:22 | Bob settles the plan. The main button changes to "Build the ..." with the plan's name. | "I'll steer it from my phone." | Settles the plan (live). Demo-mode line: "Here's the plan: a two-wheel rover on your Pi with a motor driver. Say help me build it when you're ready." (code) |
| 0:22-0:30 | The camera turns on by itself. The overhead view moves to the centre. | "Help me build it." | Asks you to turn on the camera and lay the parts out (live). Demo-mode line: "Great. Turn on the camera and lay all the parts out flat where I can see them." (code) |
| 0:30-0:46 | **Capture, then the twin.** Bob looks toward the camera. The frame lands in the 3D scene as a photo. The camera eases from straight down into the bench, and each part appears as its photoreal 3D twin at its real spot. Missing parts show under the caption ("Missing: ..."). | Click "Check my parts". | Names the parts and says what is missing (live). |
| 0:46-0:58 | **The orientation question.** Bob tilts his head. His question shows under the caption. The maker turns the board, and the twin turns with it (live tracking). | Turn the driver board so its pins face the camera. | Asks when unsure (live). Demo-mode line: "I see the Pi, the motor driver, two motors and two wheels. I can't tell which way the driver faces, can you turn it toward the camera?" (code, main/brain.js) |
| 0:58-1:06 | **Before you start.** Missing parts, tools and safety list under the caption. Bob waits. | Click "Start building". Then say "Ready." | "Before we start: check these, then say ready." (code, caption). Spoken list includes "Keep the battery unplugged until the very last step." and ends "Check these yourself, then say ready." (code) |
| 1:06-1:14 | **Fly-in.** The camera flies down into the twin. Step 1 is large. The counter shows "1 of N". | Nothing. | Step 1 is always "unplug the battery" (live). Demo-mode line: "Before we start, unplug the battery and the Pi's power. Tell me when both are out." (code, demo/steps.json) |
| 1:14-1:22 | **Bob never says it's safe.** Overlay text: "A camera can't see power. You confirm." | Unplug both. Click "Look". Then click "Next" (or "Continue anyway"). | Live: Bob's eyes are told never to claim a circuit is unpowered, so he asks you to confirm (words vary). On the steps.json `power` step the line is fixed: "A camera cannot confirm that the circuit is unpowered." Spoken: "Please confirm the battery is unplugged and set aside." (code, main/brain.js). See Gaps. |
| 1:22-1:36 | **Bob checks by looking.** On a placing step, the camera view zooms into the spot Bob checks. If unsure he tilts his head, and Next becomes "Continue anyway". The maker fixes the part. When the hands leave the bench, Bob looks again by himself and nods. | Do the step with a hand half over the part. Click "Next". Fix it, lift your hands. | "Let me take a closer look." (code). Then a question when unsure (live). Demo-mode example: "Can you turn the bracket so the two holes face the camera?" (code, main/vision.js). After the hands-off check: "Does that match your build? Choose Next when you are ready." (code) |
| 1:36-1:46 | **Sound off, shorter hints.** Click the speaker button (it gets a slash). Three quick steps with captions only. Overlay: "Sound off. Captions carry it." then "Hints get shorter as you get them right." | Mute. Do three steps, click "Next" after each. | The hints shrink after each step you get right (live), e.g. a full line like "Press the wheel onto the motor shaft, flat side to flat side." down to a nudge like "Now the right motor." (the example in Bob's system prompt). |
| 1:46-1:52 | **Pin close-up.** On a wiring step, the twin pushes in on the exact Pi pin under a small raking light. | Plug the jumper in. | A wiring step that names both ends (live). Demo-mode line: "Run a jumper from the driver's GND terminal to Pi physical pin 14." (code, demo/steps.json) |
| 1:52-2:00 | **Pause.** The button reads "Paused", the step buttons dim, Bob rests. End card: "Bob. Your hands do the build." Team names, track. | Click the pause button in the dock. | Silent. |

Notes for the cut:
- Trim Bob's thinking gaps (first words come in about 1 to 5 seconds).
- "Repeat" says the full step again. That is the point: short hints by default, full detail when you ask.
- To slow Bob down, say or type "slow down" during the build. He answers "Okay, I will speak more slowly." (code)
- Spoken "Let's take a break" can also pause in live mode (Claude sends a pause), but the button always works.
  While paused, Bob ignores the mic. Click pause again to resume.

## Backup plan

**The camera fails** (no Brio, permission denied, black picture):
- Pick the Brio again in the dock's camera menu, or click "Try again" in the camera panel.
- Or click "Use sample bench" in the camera panel. "Check my parts" with no camera frame uses the bundled sample photo
  by itself. Under the caption: "No camera frame, so Bob is looking at the sample bench photo." Bob still looks at it
  and builds the twin.
- With no camera, Next does not run a camera check, and Look gives a labelled demo answer ("Demo mode (no camera
  frame): ...").

**The mic fails:** type in the "Talk to Bob" box at the bottom. Same path as speaking. Phrases that work:
"help me build it", "ready", "next", "repeat", "look", "slow down", "skip".

**The voice (ElevenLabs) fails:** captions carry every line and Bob's mouth moves for the reading time. Keep going.
The pill shows "Demo mode" (tooltip: "simulated voice").

**Claude Code fails:**
- Mid-build hiccup: Bob says "Hang on, I lost my thread for a second. Can you say that once more?" (code). Say it
  again. He keeps your plan.
- Not working from the start: Bob answers through the team's ElevenLabs Agent instead (needs the network and the
  `gh` login). The Agent cannot see camera frames, so at "Check my parts" it says so and asks which parts you have.
  No twin parts appear. For the video, switch to the sample build below.
- If the Agent is down too, Bob runs the scripted demo (main/brain.js), and the pill says "Demo mode".

**The network fails, or anything else:** use the sample build. It needs no keys and no network.
1. Restart the app if the build has started ("Try sample build" only shows before the build).
2. Click **"Try sample build"**. Bob: "Explore this sample bench. Check the parts, then build one step at a time."
   The pill reads "Demo mode" (tooltip: "Demo mode: sample build").
3. Click **"Check my parts"**. Bob: "I can see the chassis plate, two motors, two brackets, two wheels, the motor
   driver and four screws. Say start when you are ready."
4. Click **"Start building"**, then **"I'm ready"** (or type "ready"). The camera flies in to step 1 of 14.
5. Click **"Next"** for each step. On step 3 (bracket), click **"Look"** for the orientation question: "The sample
   bracket is partly obscured, so its holes are unclear." Spoken: "Can you turn the bracket so the two holes face the
   camera?" (code, main/vision.js, labelled "Demo mode (no camera frame)").
6. Last line: "That's the whole sample robot chassis. Check every screw yourself before you connect the battery." (code)

What the sample build can't show: shorter hints (it says the full steps.json line every time), the hands-off auto check,
and a question at the inventory (use Look on step 3 instead). Say "demo mode" out loud if you use it.

## 30-second cut

| Time | Beat |
|---|---|
| 0:00-0:04 | Hands over the bench, then the Bob window. "Hi, I am Bob. What are we building today?" |
| 0:04-0:11 | "Check my parts": the frame lands in 3D and the parts appear as twins at their real spots. |
| 0:11-0:16 | Bob tilts his head and asks which way the driver faces. The maker turns it, and the twin follows. |
| 0:16-0:20 | Fly-in to step 1: unplug the battery. Look: Bob asks you to confirm it; he never says it's safe. |
| 0:20-0:26 | Sound off. Three steps in captions, each hint shorter than the last. |
| 0:26-0:30 | Pause. End card: "Build it with Bob. Your hands do the build." |

## Gaps

- **Shorter hints are live-only.** Only Claude Code (or the Agent) shortens hints. The scripted demo and the sample
  build say each steps.json line in full. To show it offline, steps need a short form: `demo/steps.json` (new field,
  a contract change) plus `main/brain.js` `simulate()` and `web/app.js` `advanceStep()`.
- **No question at the sample inventory.** `scripted()` in `web/app.js` returns no `ask`. The driver question exists
  only in `main/brain.js` `simulate()`, which runs only when Claude Code and the Agent both fail. In the sample build,
  the orientation question comes from Look on the plate, bracket or motor steps (`main/vision.js`).
- **Order of the arc.** In the app, the twin parts appear at the inventory, the orientation question comes during the
  inventory, and the camera fly-in comes at step 1. The script follows the app, not the issue's order.
- **Sample-build twin (not checked on screen).** The sample bench has no Pi, battery or jumpers (`DEMO_SEEN` in
  `web/app.js`), and the bracket, screw and battery pack have no HD models in `library/manifest.json`. So those steps
  likely hold the bench shot with the photo still showing, and the Pi and pin 14 shots may push in on an empty spot.
  Check on the Mac before using the sample build on camera. Files: `web/app.js`, `library/`,
  `web/scene/twin-scene.js` (`stepShown`).
- **The fixed power line keys on the step id `power`.** `main/brain.js` `look()`, `main/vision.js` and `web/app.js`
  (`nextStep`, `autoCheck`) treat only `id: "power"` as "maker confirms, no camera check". A live plan names its own
  step ids, so on a live unplug step Next runs a camera check and Bob's eyes answer in their own words (still never
  claiming it's unpowered, per the eyes prompt). Fix: have the brain prompt in `main/brain.js` use `id: "power"` for
  the unplug step, or match the step by its check text.
- **Pause by voice** works only with the live brain. The scripted demo never pauses, and the mic is off while paused.
  The pause button always works.
- **docs/submission.md is out of date on the check.** It says Bob "moves on" when a step is plainly done. Current
  `web/app.js` (`autoCheck`) asks "Does that match your build? Choose Next when you are ready." and waits for the
  maker. Update `docs/submission.md` to match.
