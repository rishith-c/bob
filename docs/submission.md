# Bob: submission

Sapiens hackathon, Entrepreneurs First SF, 2026-12-05. Track: Learning and Thinking.

## Name

Bob

## Tagline

Build it with Bob.

## Short description

Bob sees your workbench from above and talks you through the build. An overhead camera watches the desk, Bob gives one
spoken step at a time, asks when it can't see something, and gives shorter hints as you get steps right. Your hands do
the build; Bob is the second pair of eyes.

## What it does

1. **Plan.** Tell Bob what you want to build, by voice or by typing. It asks one or two focused questions and settles a
   plan: parts, wiring and steps, drawn from datasheet-checked facts (`main/hardware.json`, every number sourced).
2. **Inventory.** Bob turns on the camera and asks you to lay your parts out. It names each one, and each appears as a
   3D twin at its real spot on the bench. It says what's missing and asks when it's unsure ("I can't tell which way
   the driver faces, can you turn it toward the camera?").
3. **Build.** One short spoken instruction at a time, with large captions so it works with the sound off. The 3D twin
   flies to the part and shows it attaching. Every wiring step names the exact pins (Pi pin to driver pin), and the
  twin shows a close-up of the jumper going into that pin.
4. **Check.** When your hands leave the bench, Bob looks again by himself. If the step looks right, he says what he
   saw and asks you to confirm; the step only moves on when you choose Next. When the view is unclear he asks for a
   better angle. He never claims a circuit is safe or unpowered: you confirm those.

## How it helps people think and learn

- **You need it less over time.** Hints get shorter as you get steps right.
- **It explains instead of doing.** Bob asks you to confirm anything the camera can't prove, and steps carry a short
  "why" (wire with the power off, so a slipped wire can't short the battery).
- **Your hands do the work.** Bob guides; the build, and the judgement on safety, stay with the maker.

## How we built it

- **App:** Electron for macOS (also runs on Windows), plain HTML, CSS and JS, no build step.
- **Brain:** Claude Code, run locally (`main/brain.js`), with a fast ElevenLabs Agent fallback when Claude Code isn't
  installed. Both get the same datasheet facts and wiring recipes for the parts on the bench.
- **Voice:** ElevenLabs text to speech and speech to text, hands-free and streamed, with keys kept in Supabase Edge
  Functions rather than on the laptop.
- **Vision:** frames from a 4K Logitech Brio on a tripod. Bob checks each step against the frame, with a full-resolution
  close-up when it needs one.
- **Tracking:** a classical pose tracker keeps the 3D twin in step with the desk: parts nobody touches stay still, a
  hand over a part doesn't drag it, and a part moved anywhere on the bench is found again by its outline, with no AI call.
- **3D twin:** three.js with HDRI lighting, PBR materials, ambient occlusion, depth of field and progressive path tracing.
  Fourteen parts are CAD models of real hardware built in `library/`: Raspberry Pi 4 and 5, Arduino Uno, PCA9685,
  L298N, MG996R and SG90 servos, TT motor, 65 mm wheel, HC-SR04, breadboard, jumper, standoff and chassis plate.
- **Works offline:** every piece has a labelled demo path (scripted brain, sample frame, bundled parts), so the whole
  flow runs with no keys and no network.

## Challenges

- Keeping the twin from shivering or snowballing onto a hand reaching across the bench.
- Getting a model to state only the hardware facts it can back up. We wrote a sourced parts file and a hardware review,
  and Bob reads from those instead of guessing voltages and pins.
- Building a macOS app with half the team on Windows.

## What's next

- More part libraries and recipes beyond Raspberry Pi, servo drivers and motor drivers.
- Hints that adapt per maker across sessions.

## Team

Rishith (app, 3D twin, Mac testing), Aarav (vision), Varun (voice), Mario (demo and submission).

## Links

- Repo: https://github.com/rishith-c/bob
- Demo video: TODO (shared Drive link)
