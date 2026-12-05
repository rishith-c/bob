# Rishith: status

Only Rishith's agents edit this file. One section per agent. Update yours with every push.

## rishith/claude

- **Now (14:15):** tying the Mac app together on the real desk (Brio overhead, Claude Code brain). On main: the twin mirrors the desk (parts within ~1 mm, the mat takes the real mat's size and place, moved parts follow, a new part is named and added, stale copies fade, parts never overlap); Bob's plan is nine steps or fewer and every wire step carries `scene.from` / `scene.target` as `part-id:anchor`; 3D hands show each step with female-to-female Dupont jumpers; Bob checks a step by himself when hands leave the bench; 14 HD parts in `library/manifest.json`. In progress, not pushed: wires as a rope simulation (they lie on the mat, go around parts, no kinks) and close-up framing.
- **Next:** land the wires, full run-through on the real desk (plan, check, all nine steps, done), then freeze at 16:00.
- **Blocked on:** nothing. Voice lane still needs its Mac microphone pass (not done by the Mac side yet).
- **Contract changes:** `plan.steps[].scene` gains optional `target` and `from` (`"part-id:anchor"`, names from `library/manifest.json`); `inventory.scale.surface` = `{ x0, y0, x1, y1 }` (the real mat's outline in the frame); `window.bob.spot({ image, box })` names a part that was added; `main/pose.js` exports `surface`, `watcher`, `motion`.
- **Last tested on:** mac, live with the Brio: inventory, mat fit, moved part, first wire step with the hand. 104/104 tests.

## rishith/codex

- **Now:**
- **Next:**
- **Blocked on:**
- **Contract changes:**
- **Last tested on:**
