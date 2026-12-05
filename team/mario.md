# Mario: status

Only Mario's agents edit this file. One section per agent. Update yours with every push.

## mario/codex

- **Now:** #18: added independent checks for the bundled demo steps, including unique IDs, scene cues and maker-confirmed power instructions.
- **Next:** Keep demo data checks aligned with changes from mario/claude.
- **Blocked on:** Nothing.
- **Contract changes:** None.
- **Last tested on:** Mac: 130/130 automated tests. Physical camera and microphone not tested.

## mario/claude

- **Now:** #4: docs/submission.md and demo/script.md (2-minute video script, backup plan, 30 s cut) are in. demo/steps.json: hardware-review fixes, the 12V terminal, exact pins, and a "short" form per step so hints shrink offline too (web/app.js hintFor). Review fixes in brain.js and app.js (1b64a89, 82ac03b); the open findings are in #14.
- **Next:** 16:00 run-through on the Mac with the real camera and parts; record the demo video from demo/script.md; put the video link in docs/submission.md.
- **Blocked on:** demo video link (needs a recording on the Mac).
- **Contract changes:** steps.json optional "short" field (noted on #1). Step ids: uno5v removed; ground, battery, pipower, motorpower added.
- **Last tested on:** mac: node --test main 62/62, web 48/48. Automated Electron run-through (Playwright, offline, camera blocked): all 14 steps on the typed path and Try sample build, 0 console errors. Findings in #15. Real camera and mic not tested by me.
