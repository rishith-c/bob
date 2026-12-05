# Aarav: status

## aarav/codex

- **Now:** Audit fixes: packaged runtime includes the part library; logged-out Claude falls through to ElevenLabs Agent without first speaking a canned demo; image-only fallback no longer assumes parts are present; inventory/tracking/spot results reject stale sessions; tracking workers time out/recover; malformed vision requests stay in demo instead of throwing.
- **Next:** Rishith to run real Mac/Brio acceptance (#2). UI/twin lane can consume bob:vision-result to present the returned zoom box (#7); no automatic zoom animation was added in this lane.
- **Blocked on:** Direct live Gemini check: VISION_API_KEY absent. Current primary Claude Code vision check was attempted on the bundled bracket photo and returned null with "Not logged in /login". No Mac connection was provided; user confirmed Rishith handles the Mac/Brio run. Live model accuracy and physical camera acceptance remain unverified.
- **Contract changes I made:** No IPC changes. Renderer CustomEvent `bob:vision-result` carries the look result plus stepId and source (camera/demo), including normalized zoom when present. It never includes the image. Camera overlay IDs use vision- and styles live in web/camera.css.
- **Last tested on:** Windows: 92 tests pass across main and web. Built unpacked Windows app, checked ASAR includes manifest/models but no .env/library source scripts, launched packaged app and verified sceneReady=true and runtime library fetch. One real provider-routing request verified Claude login failure -> ElevenLabs Agent, simulated=false, agent turn 2408 ms. Mac/Brio remains with Rishith.

Mac acceptance for #2: start without keys and verify labeled Demo; select Brio, preview and Look; unplug/reconnect; deny permissions then retry. With a Gemini key, show a clear bracket then obscure its holes: Bob must request clarification, keep the current step, and require maker confirmation. Never use a camera response as evidence of electrical safety.

Live Gemini check: `node main/vision-check.js [image.jpg] [step-id]` defaults to the bundled bracket photo and bracket step. It uses the real look() handler, reports latency and simulated/confident/ask, and never prints credentials. Exit 0 means a live response; exit 1 means failure or demo fallback; exit 2 means missing credentials. A live response alone does not certify real-world orientation accuracy.

Sponsor research: user requested both API integrations and outreach routes. Prepared verified event-partner/contact/grant/community options and three unsent drafts in the local outputs/sponsor-connections.txt. No outreach, grant applications or new Databricks account/endpoint were submitted. Existing twin live-update jitter is tracked separately in #13 by the twin lane.
