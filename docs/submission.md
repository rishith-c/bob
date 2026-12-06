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
4. **Check.** When your hands leave the bench, Bob can look again by himself and move to the next step after a clear
   visual check. When the view is unclear, he asks for a better angle and stays on the step. He never claims a circuit
   is safe or unpowered: you confirm those steps yourself.

5. **Code.** When the build needs a program, Bob writes it for the exact pins you wired, explains the one line worth
   understanding, and sends it to the Arduino with arduino-cli as soon as the board is plugged in.

## How it helps people think and learn

- **You need it less over time.** Hints get shorter as you get steps right, and it carries across builds: a step you
  got right first time last build is short from the start, and one that tripped you up gets "take it slowly".
- **It learns where people really slip, not where it guesses they might.** Every step check is a row in Databricks.
  Where 3+ builders tried a step and 40%+ missed it on the first look, Bob adds one line with the slip his camera saw
  most ("Usually the jumper is on pin 5"). Everywhere else he stays quiet.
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
- **Databricks:** one row per step check (passed or not, attempt, time on step, what Bob saw), written through a
  Supabase function with every value bound as a SQL parameter. Before a build Bob reads back per-step miss rates for the
  heads-ups. Databricks AI Functions sort the mistakes into kinds (`ai_classify`) and suggest clearer step wording
  (`ai_query`). Opt-in per laptop, no camera frames or the maker's words stored, a random id per build.
- **Works offline:** every piece has a labelled demo path (scripted brain, sample frame, bundled parts), so the whole
  flow runs with no keys and no network.

## Challenges

- Keeping the twin from shivering or snowballing onto a hand reaching across the bench.
- Getting a model to state only the hardware facts it can back up. We wrote a sourced parts file and a hardware review,
  and Bob reads from those instead of guessing voltages and pins.
- Building a macOS app with half the team on Windows.

## What's next

- More part libraries and recipes beyond Raspberry Pi, servo drivers and motor drivers.
- A Databricks dashboard on the shared table, and Genie for "which step do beginners miss most?".

## Team

Rishith (app, 3D twin, Mac testing), Aarav (vision), Varun (voice, Databricks), Mario (demo and submission).

## Links

- Repo: https://github.com/rishith-c/bob
- Devpost draft: https://devpost.com/software/bob-qvu48p (name, pitch, description, tags, repo link and track saved 16:05; video link and the final Submit are still open)
- Demo video: TODO (YouTube or Vimeo link, Devpost requires one)
