# bob

**Build it with Bob.** Bob sees your workbench from above and talks you through the build.

A voice assistant for hardware builds: an overhead camera on a tripod watches the desk, and Bob gives one spoken step at
a time (ElevenLabs voice), asks when it can't see something, and gives shorter hints as you improve.

Built at Sapiens, a hackathon for human intelligence (Entrepreneurs First SF, 2026-12-05). Track: Learning and Thinking,
"How can AI make you need it less over time?"

- Contributors and agents: start with [AGENTS.md](AGENTS.md).
- Design brief: [docs/brief.md](docs/brief.md). Submission text: [docs/submission.md](docs/submission.md).
- A macOS app (Electron). Build on Windows or Mac: `npm install`, then `npm start`. Keys go in `.env` (copy `.env.example`), never committed.

## How it works

1. **Plan.** Talk to Bob (hold Space, or just talk) or type. He asks one or two questions and settles a plan whose pins
   and voltages come from a sourced parts file (`main/hardware.json`), not from guessing.
2. **Inventory.** The camera turns on. Bob names each part and it appears as a 3D twin at its real spot on the bench. He
   says what's missing, and if parts are in each other's way or too far apart for a jumper, he suggests moving them (or
   keeping them where they are).
3. **Build.** One spoken step at a time. The twin flies to the part and shows it going in; wiring steps name the exact pins.
4. **Check.** Bob looks again when your hands leave the bench and moves on only after a clear look. He never claims a
   circuit is safe or unpowered: you confirm those steps.

## Needing Bob less

- **Within a build:** after three steps right in a row, Bob says the short form of each step.
- **Across builds:** a step you got right first time before is short from the start; one that tripped you up gets
  "take it slowly". This comes from a local log on your laptop.
- **From everyone (Databricks, opt-in):** every step check becomes a row in a Databricks table. Before a build, Bob
  asks it which steps builders miss most. Where 3+ builders tried a step and 40%+ missed it on the first look, he adds one
  line: "Heads up: 3 of 4 builders miss this one at first. Usually the jumper is on pin 5." No camera frames and none of
  the maker's words are stored; each build is a random id. See [docs/databricks.sql](docs/databricks.sql) for the
  dashboard, the AI mistake fingerprints (`ai_classify`) and the step rewording (`ai_query`).

## Run it

```sh
npm install
npm start          # the app
npm test           # every test, no keys or network needed
```

| Setting in `.env` | What it does |
| --- | --- |
| nothing | Works for the team: voice and the agent brain go through the team's Supabase functions, gated by `gh` push access. |
| `BOB_OFFLINE=1` | The scripted demo: no network at all. |
| `BOB_ASSEMBLY_LOG=1` | Turns on the shared Databricks log and the heads-ups. Off by default. |
| `ELEVENLABS_API_KEY` | Use your own ElevenLabs key instead of the team's. |

Claude Code on the laptop (`claude` signed in) is Bob's main brain and eyes. Without it, the ElevenLabs Agent brain
(Gemini Flash, about 1 s a turn) answers instead.

## Beta testing

1. `git pull`, `npm install`, `npm start`. Allow the camera and microphone.
2. Say "let's make something", or pick **Try sample build** to run with no camera.
3. Lay parts out under the camera. Move one, add one, take one away: the twin should follow within half a second.
4. Get a step wrong on purpose: Bob should say what he sees and hold the step.
5. With `BOB_ASSEMBLY_LOG=1`, finish a build, then start another: steps you got right should be shorter.
6. Check the Databricks pipe any time: `node tools/databricks-check.cjs` (writes labelled test rows Bob ignores).

File what you find as an issue with `to:<name>` (see AGENTS.md).

## Layout

| Path | What |
| --- | --- |
| `main/` | Electron main process: brain (`brain.js`, `agent.js`), voice (`voice.js`), vision, pose tracking, assembly log |
| `web/` | The window: `app.js` (flow), `scene/` (3D twin, three.js) |
| `supabase/functions/` | `tts`, `stt`, `agent`, `log`: shared keys stay server-side |
| `demo/` | The demo build's steps, sample frame and run sheet |
| `tools/` | Checks: gravity and overlap (`gravitycheck.js`), pose, release, Databricks |
| `docs/` | Brief, hardware review, submission, Databricks queries |

## Team

Rishith (app, 3D twin, Mac testing), Aarav (vision), Varun (voice, Databricks), Mario (demo and submission).
