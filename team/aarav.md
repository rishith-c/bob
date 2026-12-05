# Aarav: status

## aarav/codex

- **Now:** Improved Look progress and camera guidance, full-frame preview, camera warm-up feedback, removed-camera fallback, and suppression of late captions/speech after pause or plan changes. More actionable authentication/rate-limit demo fallbacks.
- **Next:** Rishith to verify the Logitech Brio on macOS; configure a Gemini key and run live-image checks.
- **Blocked on:** Live Gemini and physical camera acceptance checks remain pending; user requested offline-only continuation. Mac/Brio verification is tracked in #2.
- **Contract changes I made:** None. Uses look({ image, step: { id, say, check } }); accepts legacy step IDs too. Provider is Google Gemini; VISION_API_KEY holds its key and VISION_MODEL optionally overrides gemini-4-hydrogen.
- **Last tested on:** Windows: 12 camera/vision tests pass (`node --test main/vision.test.js web/camera.test.cjs`). Isolated offline Electron preview with synthetic camera passed capture, Checking label, restored controls, demo observation, and unchanged step; visually inspected light/dark at 1280x800. Broader suite has an unrelated failure in main/twin.test.js: missing demo/assets/twin-sample.glb. Physical camera, live provider and Mac tests remain pending.

Mac acceptance for #2: start without keys and verify labeled Demo; select Brio, preview and Look; unplug/reconnect; deny permissions then retry. With a Gemini key, show a clear bracket then obscure its holes: Bob must request clarification, keep the current step, and require maker confirmation. Never use a camera response as evidence of electrical safety.
