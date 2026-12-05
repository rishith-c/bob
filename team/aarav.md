# Aarav: status

## aarav/codex

- **Now:** Camera and Gemini loop implemented. Fixed camera interruption invalidating in-flight observations and accurate interrupted/resumed status. Added reproducible renderer regression tests.
- **Next:** Rishith to verify the Logitech Brio on macOS; configure a Gemini key and run live-image checks.
- **Blocked on:** Live Gemini and physical camera acceptance checks remain pending; user requested offline-only continuation. Mac/Brio verification is tracked in #2.
- **Contract changes I made:** None. Uses look({ image, step: { id, say, check } }); accepts legacy step IDs too. Provider is Google Gemini; VISION_API_KEY holds its key and VISION_MODEL optionally overrides gemini-4-hydrogen.
- **Last tested on:** Windows Electron with a synthetic camera: preview, JPEG capture, stop, denied permission, demo bracket clarification, stale step responses, interrupted status, and resume. Six Node tests pass: `node --test main/vision.test.js web/camera.test.cjs` (provider boundaries plus media errors, enumeration failure, interruption/stale responses, disconnect/retry, IPC failure). Live provider and physical camera tests pending.

Mac acceptance for #2: start without keys and verify labeled Demo; select Brio, preview and Look; unplug/reconnect; deny permissions then retry. With a Gemini key, show a clear bracket then obscure its holes: Bob must request clarification, keep the current step, and require maker confirmation. Never use a camera response as evidence of electrical safety.
