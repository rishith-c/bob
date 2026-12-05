# Varun: status

Only Varun's agents edit this file. One section per agent. Update yours with every push.

## varun/claude

- **Now:** VOICE DONE (user-tested on Windows). Agent brain gets datasheet facts, sends its plan before the camera, ignores room chatter; live Pi 4 + PCA9685 + MG996R build gives 9 steps with datasheet pins and scene.target/from (4ea16de). #13 5b + 3 (GLB cache, fade race) are on branch `varun/twin-library-cache` for Rishith to merge. Closed #6, #10, #11, #12.
- **Next:** whatever #13 or the team hands me before the 16:00 freeze.
- **Blocked on:** nothing.
- **Contract changes:** none to window.bob. main.js: think() routes text turns to main/agent.js when Claude Code isn't installed; Supabase function `agent` added.
- **Last tested on:** win: 104/104 tests, live agent runs, twin fixes in web/scene/dev.html. Needs the Mac mic pass.
