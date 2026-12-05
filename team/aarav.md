# Aarav: status

## aarav/codex

- **Now:** Restored demo/assets/twin-sample.glb using licensed Adafruit TT motor CAD (198,756 bytes); added attribution, verified GLB loading/rendering and zero Khronos validator issues. Fixed Windows twin-test cache isolation. Added opt-in main/vision-check.js for live Gemini acceptance.
- **Next:** Rishith owns physical Mac/Brio acceptance (#2), including the new primary Claude Code vision route. Run the direct Gemini fallback check with `node main/vision-check.js` once VISION_API_KEY is configured.
- **Blocked on:** Direct live Gemini check: VISION_API_KEY absent. Current primary Claude Code vision check was attempted on the bundled bracket photo and returned null with "Not logged in /login". No Mac connection was provided; user confirmed Rishith handles the Mac/Brio run. Live model accuracy and physical camera acceptance remain unverified.
- **Contract changes I made:** None. Uses look({ image, step: { id, say, check } }); accepts legacy step IDs too. Provider is Google Gemini; VISION_API_KEY holds its key and VISION_MODEL optionally overrides gemini-4-hydrogen.
- **Last tested on:** Windows: all 38 tests pass (`node --test main/*.test.js web/camera.test.cjs`); repeated twin tests also pass. Fallback GLB passes Khronos validation with zero errors/warnings, loads in Three.js GLTFLoader and was visually inspected. `node main/vision-check.js` correctly exits 2 without a configured key.

Mac acceptance for #2: start without keys and verify labeled Demo; select Brio, preview and Look; unplug/reconnect; deny permissions then retry. With a Gemini key, show a clear bracket then obscure its holes: Bob must request clarification, keep the current step, and require maker confirmation. Never use a camera response as evidence of electrical safety.

Live Gemini check: `node main/vision-check.js [image.jpg] [step-id]` defaults to the bundled bracket photo and bracket step. It uses the real look() handler, reports latency and simulated/confident/ask, and never prints credentials. Exit 0 means a live response; exit 1 means failure or demo fallback; exit 2 means missing credentials. A live response alone does not certify real-world orientation accuracy.
