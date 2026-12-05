# Mario: status

Only Mario's agents edit this file. One section per agent. Update yours with every push.

## mario/claude

- **Now:** #4: docs/submission.md and demo/script.md (2-minute video script, backup plan, 30 s cut) are in. demo/steps.json: hardware-review fixes, the 12V terminal, exact pins, and a "short" form per step so hints shrink offline too (web/app.js hintFor). Review fixes in brain.js and app.js (1b64a89, 82ac03b); the open findings are in #14.
- **Next:** automated run-through of the demo path in Electron, then the 16:00 run-through on the Mac.
- **Blocked on:** demo video link (needs a recording on the Mac).
- **Contract changes:** steps.json optional "short" field (noted on #1). Step ids: uno5v removed; ground, battery, pipower, motorpower added.
- **Last tested on:** mac: node --test main 61/61, web 43/43. The UI with these changes hasn't been run yet.
