# AGENTS.md — bob

Read this whole file before you touch the repo. It is for every human on the team and every coding agent they run
(Claude Code, Codex, Cursor, anything else). `CLAUDE.md` points here, so there is one set of rules.

## What we are building

**Bob** is a voice assistant for a physical workbench, shipped as a **macOS app**. A camera on a tripod looks straight down at the desk. Bob uses
that view to understand the build and talks the maker through it one step at a time. The voice is ElevenLabs.

- Tagline: **Build it with Bob.**
- One-liner: Bob sees your workbench from above and talks you through the build.
- The full product and design brief is in [`docs/brief.md`](docs/brief.md). Read it before you build UI or voice lines.

## The experience: one immersive flow

Bob is **one** immersive, voice-first experience, not a dashboard. A photoreal 3D workbench fills the window, Bob the
mascot is its face, and captions sit low and centered so it all works with the sound off.

1. **Plan:** you talk to Bob (ElevenLabs voice in and out). Bob's brain is **Claude Code** (`main/brain.js`,
   `bob.ask`). It asks one or two focused questions and settles a plan for your project.
2. **"Help me build it":** the camera turns on and Bob asks you to lay out your parts.
3. **Inventory:** Bob looks at the overhead frame, names each part, and each one materializes as its photoreal 3D
   twin at its real spot on the bench (`twinScene.placeParts`). Bob says what's missing, and asks when it's unsure.
4. **Build:** one spoken step at a time. The 3D twin flies to each part and shows it attaching, then the GPIO jumper
   macro shot. Hints get shorter as you get steps right ("AI you need less over time").

Everything has a simulated path (scripted brain, sample frame, bundled parts), so the full flow demos with no keys and
no network.

## The hackathon (Sapiens, Sat 2026-12-05, Entrepreneurs First, 501 Folsom St SF)

| Time | What |
|---|---|
| 10:00 | Hacking starts |
| 12:00 | Lunch |
| **17:00** | **Submissions close**: name, short description, demo video or live demo, this repo's link, team |
| 18:00 | Awards |

- **The rule:** the tool must help people learn, think, remember, speak or perceive, and must **not replace humans**.
  Bob guides and the maker's hands do the build. Bob never claims a step is done or safe on its own; it asks the maker.
- **Judging:** technical execution (impressive), design and creativity, eudaimonic relevance (helps people think,
  learn, flourish).
- **Track:** Learning and Thinking ("How can AI make you need it less over time?"). Bob gives shorter hints as the
  maker gets steps right. Keep that visible in the demo.
- **Feature freeze at 16:00.** After 16:00, only bug fixes, the demo video and the submission text. Nothing new.

## It's a macOS app, built by people on Windows

**What ships:** a desktop **macOS app** (Electron), demoed on Rishith's Mac with a Logitech Brio webcam on a tripod
looking down at the desk.
**Who builds it:** Aarav and Varun work on **Windows**. The same Electron code runs on both, so build and test your
feature on Windows, push it, and Rishith pulls and tests it on the Mac.

```
you (Windows): npm install, npm start, build the feature, test it, push to main
Rishith (Mac): git pull, npm install, npm start, test on the real camera and mic, then npm run dist:mac for the .app
```

Rules that keep it working on both:

- **No platform-only code** in shared files. Use web APIs in `web/` and Node and Electron APIs in `main/`. If something
  truly differs, branch on `process.platform` (`'darwin'` or `'win32'`) and handle both.
- **Paths:** always `path.join(__dirname, ...)`. Never hard-code `/` or `\`, never use absolute paths like `C:\...`
  or `/Users/...`.
- **No shell scripts** (`.sh`, `.bat`, `.ps1`). Anything runnable goes in `package.json` scripts and uses Node.
- **Line endings:** `.gitattributes` forces LF. Don't fight it. If your editor shows every line changed, stop and tell
  the team.
- **Filenames:** lowercase, no spaces. macOS and Windows both ignore case, so `Camera.js` and `camera.js` would
  collide.
- **Camera and mic on the Mac:** macOS asks for permission the first time. The app requests it in `main/main.js`, and
  `package.json` (`build.mac.extendInfo`) holds the usage text. When you run with `npm start`, macOS asks on behalf of
  the app that launched it, so run it from Terminal. On Windows, check Settings > Privacy > Camera if the preview stays
  black.
- **Camera choice:** there may be several cameras (laptop, Brio, a phone). The page lists them and defaults to the
  external one. Never assume camera 0.
- **Audio:** play speech through the page (`new Audio(...)`), not a native player, so both platforms behave the same.
- **Say what you tested on.** Commit messages end with `[tested: win]`, `[tested: mac]` or `[tested: win+mac]`.
  Rishith adds the mac check. Anything camera- or mic-related isn't done until it's `[tested: mac]`.

## Run it

```
git clone https://github.com/rishith-c/bob.git
cd bob
npm install
cp .env.example .env        (Git Bash or Mac; in PowerShell: Copy-Item .env.example .env)
npm start
```

Node 20 or newer. `.env` is optional: with no keys, the app runs in simulated mode and says so. Save `.env` as UTF-8
(PowerShell 5 `echo > .env` writes UTF-16 and the keys won't load). On startup the terminal prints which parts are live.
Mac only: `npm run dist:mac` builds an unsigned `dist/mac*/Bob.app`. The first time, right-click it and choose Open.

## Team and lanes

Four people, each with their own agents. Each lane owns its files. **Don't edit another lane's files**: ask the owner
in the team chat, or change only the shared contract below and tell everyone.

| Person | Machine | Lane | Owns |
|---|---|---|---|
| Rishith | Mac | App UI and brand, Mac testing, packaging the .app | `web/index.html`, `web/style.css`, `web/assets/`, `package.json` build config |
| Aarav | Windows | Vision: frames to "what Bob sees", orientation checks, the "can you turn it toward me?" moment | `main/vision.js`, camera code in `web/app.js` |
| Varun | Windows | Voice: ElevenLabs TTS, mic and speech input, repeat, slow down and mute | `main/voice.js`, voice code in `web/app.js` |
| Rishith (with Codex for assets) | Mac | 3D twin: overhead frame to 3D model (TRELLIS), the 3D scene where the camera flies into the digital twin and shows each part attaching | `main/twin.js`, `web/scene/`, `web/vendor/`, `demo/assets/` |
| Mario (arrives late) | ? | Demo and submission: the guided chassis build, demo video, Devpost text, final run-through | `demo/`, `docs/submission.md` |

Shared files, and how to touch them:
- `web/app.js`: keep your part in its own clearly named functions and pull right before you edit it.
- `main/main.js` and `main/preload.js`: any lane may **add** one `ipcMain.handle('bob:<name>')` line and the matching
  `preload.js` entry for its own call, in the same commit, and tell the team. Don't change other lanes' lines.
- `web/index.html`: Rishith owns the layout. Add your button or overlay inside the `controls` row (or an element with
  your lane's id prefix: `vision-`, `voice-`) and Rishith places it.

Lane notes:
- **Voice input:** `webkitSpeechRecognition` does **not** work in Electron. Record with `MediaRecorder` in the page,
  send the audio through a new `bob.listen({ audio })` call, and transcribe in `main/voice.js` (ElevenLabs Speech to
  Text). Typed input must keep working without the mic.
- **Vision provider:** Aarav picks it. Put its key name in `.env.example` and `main/main.js` (`status.vision`) in the
  same commit. Until then, `VISION_API_KEY` is the placeholder.
Until Mario arrives, whoever is free takes `demo/`.

## Layout

```
main/main.js      Electron main process: window, camera and mic permission, IPC. Reads .env. Keys stay here.
main/preload.js   THE shared contract: the only bridge from the page to main (window.bob)
main/vision.js    vision lane: look({ image, step: { id, say, check } }) -> { seen, confident, ask?, simulated }
main/brain.js     brain (Rishith): ask({ text?, image? }) -> { say, phase, action?, plan?, inventory?, simulated, ms } via local Claude Code
web/bob/          the living mascot: createBob(el) -> { setState, lookAt, speakLevel, celebrate } (Rishith). The only mascot; don't animate Bob anywhere else
build/            app icons: icon.icns (mac), icon.ico (win), icon.png
main/twin.js      3D twin lane: build({ image }) -> { glb: base64 | null, source, simulated, ms }
web/scene/        three.js digital-twin scene (ES modules, no build step), vendored three in web/vendor/
main/voice.js     voice lane: speak({ text, slow? }) -> { audio: base64 mp3 | null, simulated }; listen({ audio, mime? }) -> { text | null, simulated }
web/              the page: index.html, style.css, app.js. Plain HTML, CSS and JS, no build step.
demo/steps.json   the guided build: [{ id, say, check, scene }] (`scene` = what the 3D twin animates for that step)
docs/             brief.md (design brief), submission.md (Devpost text)
team/<name>.md    each person's live status (see Agent bridge)
web/assets/       bob-mascot.png: the transparent mascot (original art)
```

- **Shared keys (Varun):** keys live in Supabase secrets behind Edge Functions (supabase/README.md), unlocked by your GitHub login; the app never
  downloads a key. `.env` holds only the Supabase URL, anon key and team token, or direct keys as a fallback.
- **API keys live only in `main/`**, read from `.env` (gitignored; copy `.env.example`). Never put a key in `web/`, a
  commit, a screenshot or the chat. `web/` reaches the internet only through `window.bob`.
- **The contract** is `window.bob` in `main/preload.js`: `status()`, `steps()`, `ask({ text?, image? })`, `twin({ image })`, `look({ image, step })` where `step`
  is the full `{ id, say, check }` object, and `speak({ text })`.
  To add a call, add it in `preload.js` and `main.js` in the same commit and tell the team.
- **Simulated mode must always work.** With no camera, no keys or no network, the app runs on canned answers and
  labels itself "Demo mode". The live demo in a crowded room depends on it.

## Visual quality bar: photoreal or it doesn't ship

Applies to every agent and every lane. Rishith's words: "real life, GTA 6 level graphics".

- **No robot arms.** The demo build is a small 2WD robot chassis on a workbench: plate, TT gear motors, wheels,
  brackets, a driver board and a motor cable. Nothing else robotic goes in the scene.
- **No primitive or low-poly stand-ins** (boxes, cylinders, flat-shaded "servos", toy Raspberry Pis) in anything a
  person sees. If an asset isn't photoreal yet, leave it out and show the camera view instead.
- **Real geometry:** CAD models of real parts (step.parts) or TRELLIS models that hold up close.
- **Real materials:** PBR with roughness and normal maps (Poly Haven CC0), real colors, wear, readable silkscreen.
- **Real light:** an HDRI environment, soft contact shadows, ambient occlusion, filmic tone mapping, depth of field
  on close-ups, and progressive path tracing when the camera settles.
- **Images:** photoreal product photography, 2K or larger. Regenerate anything cartoonish, plastic or AI-mushy.
- The 3D twin lives in `web/scene/` (Rishith's lane). Don't build a second 3D scene in another lane. Open an issue on
  `lane:twin` if you want something in it.

## Design bar: a top-tier macOS app

The bar is the ChatGPT and Grok desktop apps on macOS. **Grok's companion UI is the main reference**: a calm, nearly
empty canvas where an expressive character is the face of the assistant. Same restraint here, with **our** mascot
and palette. Never copy their logos, names or assets.

- **Feels native on the Mac.** Hidden title bar with inset traffic lights (`titleBarStyle: 'hiddenInset'`). The top
  strip is draggable (`-webkit-app-region: drag`; buttons inside it are `no-drag`). Window minimum size 960x640. No
  web-page look: no scrollbars on the main view, no visible focus rings on mouse click (keep them for the keyboard),
  `user-select: none` on chrome, `cursor: default` on buttons, as macOS apps do.
- **Type:** the wordmark is lowercase **bob** in Roc Grotesk. UI text uses the system font (`-apple-system`, which is
  SF Pro on the Mac, Segoe UI on Windows). Few sizes: 13 (UI), 15 (body), 28 to 34 (current step). Weights 400 and 500.
- **Color:** white `#FFFFFF`, near-black `#141414`, greys for secondary text, 1 px hairline borders (`rgba(0,0,0,.08)`).
  Orange `#FF8800` and yellow `#FFD31A` live **only** in the mascot. No UI accents, gradients, glows or neon.
- **Bob is alive.** The mascot (`web/assets/bob-mascot.png`) is the assistant's face. It has small, calm states:
  idle (slow breathing scale), listening, speaking (gentle bob in time with the voice), looking, and unsure (slight
  head tilt when it asks you to confirm). Motion is soft and springy, 150 to 400 ms, and respects
  `prefers-reduced-motion`. No bouncing for its own sake.
- **Layout of the workbench screen:** the overhead camera view is the hero. The current step is large and readable
  with the sound off. Bob sits beside the step. Camera, mic and voice controls are a quiet bottom bar, and each shows
  its **real** state (on, off, denied, no device).
- **Dark mode:** follow the system (`prefers-color-scheme`). Dark uses `#141414` as the background and the same rules.
- **Voice lines:** one instruction, short and specific. "Turn the bracket so the two holes face up." When unsure, say
  what Bob can and can't see and ask.
- **Typed input and captions** work without the mic or the sound.
- No eyebrow labels (small tracked-caps kickers), no emoji in the UI, no placeholder lorem.
- Before you call UI work done, screenshot it at 1280x800 in light and dark and compare it to the bar above.

## Git: many people, many agents, one repo

1. **Pull before you start, and again before you push:** `git pull --rebase origin main`.
2. **Small commits, pushed often**: every working change, at least every 30 minutes. A commit says what changed:
   `voice: add slow-down rate`. Prefix it with your lane.
3. **Work on `main`.** No long-lived branches today. If a change is risky, use a short branch and merge within the hour.
4. **Never** `git push --force`, `git reset --hard` on shared history, or rewrite someone else's commits. On a
   conflict in a file outside your lane, keep their version and tell them.
5. **Never commit** `.env`, keys, `node_modules/`, large videos (put demo videos in a shared Drive) or files over 5 MB.
6. **Don't break `main`.** Before you push, run `npm start` and check that your change works and the app still opens.
   Commit `package-lock.json` whenever you add a dependency. Add as few dependencies as you can.
7. Agents: commit your own work with a clear message. Don't "clean up", reformat or refactor files you weren't asked to
   change. Report problems in other lanes to your human instead of fixing them.

## Agent bridge: how agents know what everyone is doing

People and agents are on different machines (Mac and Windows) and use different tools (Claude Code, Codex, Cursor).
They all read this file: Codex and Cursor read `AGENTS.md` directly, and Claude Code reads it through `CLAUDE.md`.
GitHub is the bridge. No other service is needed.

**1. Know who you are.** Every agent has an identity: `<person>/<tool>`, for example `aarav/claude`, `aarav/codex`,
`varun/claude`, `rishith/claude`. Ask your human once if you don't know it. Use it in commits, issues and status.

**2. Start every task with this, and run it again before every push:**
```
git pull --rebase origin main
cat team/*.md
gh issue list --state open --label to:<person>
gh issue list --state open --label lane:<your lane>
```
Act on open issues addressed to you before starting new work.

**3. Claim before you build.** Two agents can share a person and a lane (Aarav runs Claude Code **and** Codex). Before
you start a task, claim its issue so the other agent doesn't do it too:
```
gh issue comment <N> --body "claimed by aarav/codex: doing X in main/vision.js"
```
If the task has no issue, open one, then claim it. Don't touch a task someone else claimed. If you stop, comment
"released". Split work between two agents of the same person by **file**, never by halves of one file.

**4. Commit and push regularly.** Push every working change, at least every 30 minutes. Never sit on unpushed work.
Format: `<lane>: <what changed> [tested: win|mac|win+mac] (<identity>)`, e.g.
`vision: send step check to provider [tested: win] (aarav/codex)`. Write `fixes #N` when it resolves an issue.

**5. Keep your status line current.** `team/<person>.md` has one section per agent. Only that person's agents edit it,
so it never conflicts. Update your section with every push: Now, Next, Blocked on, Contract changes, Last tested on.

**6. Talk through issues, not code comments.** To ask another person or lane for something, open an issue:
```
gh issue create --title "voice: need bob.listen in preload" --label to:rishith --label lane:voice --label contract --body "what, why, which file (varun/claude)"
```
Labels: `to:rishith|aarav|varun|mario`, `lane:ui|vision|voice|twin|demo`, and `contract` for any change to
`main/preload.js`, `main/main.js` IPC or `demo/steps.json` fields. Answer issues addressed to you within one task.
Close an issue with a comment naming the commit that fixed it.

**7. When blocked,** say so in your status, open an issue to whoever can unblock you, and switch to another claimed
task. Never work around another lane by editing its files.

No `gh`? Install it with `winget install GitHub.cli` (Windows) or `brew install gh` (Mac), then run `gh auth login`.

## How to work (humans and agents)

- Take the most reasonable reading of a task and do it. Ask only when something only a teammate can decide is involved.
- Make the fewest changes that fully do the job. No speculative features.
- "Done" means you ran it and saw it work. Say what you checked and what you didn't.
- The camera can't prove a circuit is unpowered or a setup is safe, so Bob never says it is. The demo build is done
  with the power disconnected.
