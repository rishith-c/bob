# Aarav: status

## aarav/codex

- **Now:** Polished camera workbench with a direct Try sample build entry point (planning stays local, no camera permission or model login needed): visible labeled sample photos matched to the plan, live/sample switching, accessible expand/Escape controls, caption-aware sizing. Next checks the live frame before advancing; uncertain/simulated results hold the step, and Continue anyway/skip explicitly overrides. Requests Brio 4K and retains up to 2560 px with a 4 MiB cap for close-up analysis.
- **Next:** Rishith to run real Mac/Brio acceptance (#2). UI/twin lane can consume bob:vision-result to present the returned zoom box (#7); no automatic zoom animation was added in this lane.
- **Blocked on:** Direct live Gemini check: VISION_API_KEY absent. Current primary Claude Code vision check was attempted on the bundled bracket photo and returned null with "Not logged in /login". No Mac connection was provided; user confirmed Rishith handles the Mac/Brio run. Live model accuracy and physical camera acceptance remain unverified.
- **Contract changes I made:** No IPC changes. Renderer CustomEvent `bob:vision-result` carries the look result plus stepId and source (camera/demo), including normalized zoom when present. It never includes the image. Camera overlay IDs use vision- and styles live in web/camera.css.
- **Last tested on:** Windows: all 50 tests pass. Isolated Electron with synthetic 3840x2160 camera verified sample labeling, expand/Escape, camera switch, step hold, explicit override, and the complete sample layout -> inventory -> build -> next-step route. Inspected 1280x800 light/dark, compact camera, and 960x640 expanded layout; programmatically verified camera remains above captions. Physical Brio and live provider accuracy are still not verified locally.

Mac acceptance for #2: start without keys and verify labeled Demo; select Brio, preview and Look; unplug/reconnect; deny permissions then retry. With a Gemini key, show a clear bracket then obscure its holes: Bob must request clarification, keep the current step, and require maker confirmation. Never use a camera response as evidence of electrical safety.

Live Gemini check: `node main/vision-check.js [image.jpg] [step-id]` defaults to the bundled bracket photo and bracket step. It uses the real look() handler, reports latency and simulated/confident/ask, and never prints credentials. Exit 0 means a live response; exit 1 means failure or demo fallback; exit 2 means missing credentials. A live response alone does not certify real-world orientation accuracy.
