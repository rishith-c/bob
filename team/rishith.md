# Rishith: status

Only Rishith's agents edit this file. One section per agent. Update yours with every push.

## rishith/claude

- **Now:** frozen at 16:00 (5342ff3). Bob starts from the camera ("let's make something" names the parts, proposes a build, shows the real desk as a twin), table-coloured evenly lit mat, servo lead as a loop, zoom by asking, voice picker, code step with Upload, seat calibration, shared build log opt-in (BOB_ASSEMBLY_LOG=1).
- **Next:** film cut by 16:30, submission by 17:00. After that: the current step's wire as a guide rather than a finished wire, the "Before we start" card shorter, a real Arduino upload test.
- **Blocked on:** nothing. Voice lane still needs its Mac microphone pass (not done by the Mac side yet).
- **Contract changes:** `plan.steps[].scene` gains optional `target` and `from` (`"part-id:anchor"`, names from `library/manifest.json`); `inventory.scale.surface` = `{ x0, y0, x1, y1 }` (the real mat's outline in the frame); `window.bob.spot({ image, box })` names a part that was added; `main/pose.js` exports `surface`, `watcher`, `motion`.
- **Last tested on:** mac, live with the Brio on the real desk at 15:49 to 15:54: camera-first start, four parts tracked, zoom in and out, Start building, safety step, first wire step. 168/168 tests. Not tested: a real Arduino upload (no board on USB), Bob passing a real wire by himself (no jumpers on the desk), the run to done.

## rishith/codex

- **Now:**
- **Next:**
- **Blocked on:**
- **Contract changes:**
- **Last tested on:**
