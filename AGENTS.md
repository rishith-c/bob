# AGENTS.md — bob

Read this whole file before you touch the repo. It is for every human on the team and every coding agent they run
(Claude Code, Codex, Cursor, anything else). `CLAUDE.md` points here, so there is one set of rules.

## What we are building

**Bob** is a voice assistant for a physical workbench. A camera on a tripod looks straight down at the desk. Bob uses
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

## Team and lanes

Four people, each with their own agents. Each lane owns its folder. **Don't edit another lane's files**: ask the
owner in the team chat, or change only the shared contract below and tell everyone.

| Person | Lane | Owns |
|---|---|---|
| Rishith | App UI and brand: landing, workbench screen, mascot, type, controls | `web/` |
| Aarav | Vision: camera frames to "what Bob sees", orientation checks, the "can you turn it toward me?" moment | `server/vision*`, `web/camera*` |
| Varun | Voice: ElevenLabs TTS, mic and speech input, repeat, slow down and mute | `server/voice*`, `web/voice*` |
| Mario (arrives late) | Demo and submission: guide script for the chassis build, demo video, Devpost text, final run-through | `demo/`, `docs/submission.md` |

Swap lanes if you like, then update this table in the same commit. Until Mario arrives, whoever is free takes `demo/`.

## Stack and layout

Keep it boring so four people and their agents can work at once without setup fights.

```
web/        static frontend: plain HTML, CSS, JS. No build step.
server/     one small server: serves web/, holds API keys, proxies vision and voice calls
demo/       the guided build script (steps, voice lines), sample frames and states for no-camera mode
docs/       brief.md (design brief), submission.md (Devpost text)
```

- **API keys live only on the server**, read from `.env`. `.env` is gitignored; copy `.env.example`. Never put a key in
  `web/`, a commit, a screenshot or the chat.
- Shared contract between lanes. Change it only with a heads-up to the team:
  - `POST /api/look` gets `{ image: <base64 jpeg>, step }` and returns `{ seen, confident: bool, ask?: string }`
  - `POST /api/speak` gets `{ text }` and returns `audio/mpeg`
  - `GET /api/steps` returns the guided build: `[{ id, say, check }]`
- **Simulated mode must always work.** With no camera, no keys or no network, the app runs on `demo/` sample frames
  and canned lines, and labels itself clearly as a demo. The live demo in a noisy, crowded room depends on this.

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
6. **Don't break `main`.** Before you push, load the app and check that your change works and the page still opens.
7. Agents: commit your own work with a clear message. Don't "clean up", reformat or refactor files you weren't asked to
   change. Report problems in other lanes to your human instead of fixing them.

## How to work (humans and agents)

- Take the most reasonable reading of a task and do it. Ask only when something only a teammate can decide is involved.
- Make the fewest changes that fully do the job. No speculative features.
- "Done" means you ran it and saw it work. Say what you checked and what you didn't.
- The camera can't prove a circuit is unpowered or a setup is safe, so Bob never says it is. The demo build is done
  with the power disconnected.
