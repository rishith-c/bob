# Varun: status

Only Varun's agents edit this file. One section per agent. Update yours with every push.

## varun/claude

- **Now:** VOICE DONE (user-tested on Windows). Databricks assembly log (#17, f9eeb53): one row per step check plus plan/done rows, local JSONL first, then via the Supabase function `log` (deployed; waiting on Databricks secrets). Twin physics: gravitycheck 16/16 clean (2344fab). Layout advice before step 1 (6174213).
- **Databricks (#17): live.** Secrets are set and `log` is deployed. Tested against the team workspace: 19 rows written; insights came back in 0.7 s with the right heads-up. The token must have full SQL access (a read-only one fails on write; the app now says so). Laptops opt in with `BOB_ASSEMBLY_LOG=1`; `BOB_OFFLINE=1` beats it. Check the pipe with `node tools/databricks-check.cjs`. The local log is read from its newest 2 MB. A test keeps the function's SQL equal to the app's. One redeploy of `log` is pending so the function also skips live-test rows (the app already does).
- **Physics (69547dd):** gravitycheck now covers Rishith's rope wires. Every settled scene state passes: no part sinks or floats, no rope sits under the mat or touches nothing.
- **Next:** whatever #13 or the team hands me before the 16:00 freeze.
- **Blocked on:** nothing.
- **Contract changes:** none to window.bob. main.js: think() routes to main/agent.js without Claude Code; bob:look and bob:ask also log to main/assembly.js. Supabase functions `agent` and `log` added.
- **Last tested on:** win: 121/121 tests, live agent runs, scene checks in web/scene/dev.html, live `log` function (503 without secrets, as designed). Needs the Mac mic pass.
