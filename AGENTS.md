# AGENTS.md — bob

Read this whole file before you touch the repo. It is for every human on the team and every coding agent they run
(Claude Code, Codex, Cursor, anything else). `CLAUDE.md` points here, so there is one set of rules.

## What we are building

**Bob** is a voice assistant for a physical workbench, shipped as a **macOS app**. A camera on a tripod looks straight down at the desk. Bob uses
that view to understand the build and talks the maker through it one step at a time. The voice is ElevenLabs.

- Tagline: **Build it with Bob.**
- One-liner: Bob sees your workbench from above and talks you through the build.
- The full product and design brief is in [`docs/brief.md`](docs/brief.md). Read it before you build UI or voice lines.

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
copy .env.example .env      (Windows)    or    cp .env.example .env    (Mac)
npm start
```

Node 20 or newer. With no keys in `.env`, the app runs in simulated mode and says so.
Mac only: `npm run dist:mac` builds an unsigned `dist/mac*/Bob.app`. The first time, right-click it and choose Open.

## Team and lanes

Four people, each with their own agents. Each lane owns its files. **Don't edit another lane's files**: ask the owner
in the team chat, or change only the shared contract below and tell everyone.

| Person | Machine | Lane | Owns |
|---|---|---|---|
| Rishith | Mac | App UI and brand, Mac testing, packaging the .app | `web/index.html`, `web/style.css`, `web/assets/`, `package.json` build config |
| Aarav | Windows | Vision: frames to "what Bob sees", orientation checks, the "can you turn it toward me?" moment | `main/vision.js`, camera code in `web/app.js` |
| Varun | Windows | Voice: ElevenLabs TTS, mic and speech input, repeat, slow down and mute | `main/voice.js`, voice code in `web/app.js` |
| Mario (arrives late) | ? | Demo and submission: the guided chassis build, demo video, Devpost text, final run-through | `demo/`, `docs/submission.md` |

`web/app.js` is shared. Keep your part in its own clearly named functions, and pull right before you edit it.
Until Mario arrives, whoever is free takes `demo/`.

## Layout

```
main/main.js      Electron main process: window, camera and mic permission, IPC. Reads .env. Keys stay here.
main/preload.js   THE shared contract: the only bridge from the page to main (window.bob)
main/vision.js    vision lane: look({ image, step }) -> { seen, confident, ask?, simulated }
main/voice.js     voice lane: speak({ text }) -> { audio: base64 mp3 | null, simulated }
web/              the page: index.html, style.css, app.js. Plain HTML, CSS and JS, no build step.
demo/steps.json   the guided build: [{ id, say, check }]
docs/             brief.md (design brief), submission.md (Devpost text)
```

- **API keys live only in `main/`**, read from `.env` (gitignored; copy `.env.example`). Never put a key in `web/`, a
  commit, a screenshot or the chat. `web/` reaches the internet only through `window.bob`.
- **The contract** is `window.bob` in `main/preload.js`: `steps()`, `look({ image, step })`, `speak({ text })`.
  To add a call, add it in `preload.js` and `main.js` in the same commit and tell the team.
- **Simulated mode must always work.** With no camera, no keys or no network, the app runs on canned answers and
  labels itself "Demo mode". The live demo in a crowded room depends on it.

## Design rules (short version; details in `docs/brief.md`)

- Wordmark: lowercase **bob**, Roc Grotesk, medium weight, open spacing. Write "Bob" in sentences. If Roc isn't
  loading, use the fallback and say so. Don't fake it.
- Colors: `#141414` near-black, `#FFFFFF` white, quiet borders. Orange `#FF8800` and yellow `#FFD31A` belong to the
  mascot. Don't use them as UI accents.
- The workbench screen puts the overhead camera view, the current step in large text, and the camera, mic and voice
  controls first. Each control shows its **real** state.
- Voice lines: one instruction, short and specific. "Turn the bracket so the two holes face up." When unsure, say what
  Bob can and can't see and ask.
- The current step must be readable with the sound off. Typed input must work without the mic.
- No eyebrow labels (small tracked-caps kickers), no gradients and no glow.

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

## How to work (humans and agents)

- Take the most reasonable reading of a task and do it. Ask only when something only a teammate can decide is involved.
- Make the fewest changes that fully do the job. No speculative features.
- "Done" means you ran it and saw it work. Say what you checked and what you didn't.
- The camera can't prove a circuit is unpowered or a setup is safe, so Bob never says it is. The demo build is done
  with the power disconnected.
