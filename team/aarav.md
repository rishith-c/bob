# Aarav: status

## aarav/codex

- **Now:** Windows acceptance of current main (#7): all 14 bundled GLBs match the manifest, parse in GLTFLoader, and fit into the real scene. The packaged sample reaches done through all 14 steps with zero runtime errors. Fixed missing-part captions/preflight to use manifest names and added a regression for queued Next surviving a camera change or pause/resume during autoCheck. Added a library integrity test and a manual universal Mac build workflow; hosted Mac build is next.
- **Next:** Run the hosted Mac build, then repeat Windows acceptance after the rope-wire scene commit. Rishith/Mario still own the real full-build recording, final Mac mic pass and submission video URL.
- **Blocked on:** No local blocker for release checks. Rishith reported Mac/Brio vision acceptance complete in #2/#7: inventory, moved-part tracking, and a live uncertain Claude step check in 5.3 s. Gemini is an optional fallback and remains untested locally without a key. Gmail reauthentication is required before requested sponsor outreach can be sent.
- **Contract changes I made:** No new IPC changes. Existing bob:vision-result contains result/stepId/source without the image. Name lookup uses the bundled manifest (label or name, readable-id fallback).
- **Last tested on:** Windows: 115 tests pass. Packaged runtime: all 14 model files and byte counts verified, all 14 models parsed and fitted, 14-step offline sample completed; no runtime errors. At 1280x800 the last 1200 frame intervals averaged 17.3 ms (~58 fps), p95 18.3 ms, p99 48.7 ms; these are frame timings, not a guaranteed render rate on every Mac. Offline muted backup recording exported locally. Physical Mac/Brio evidence is Rishith's report, not a test run from this laptop.

Mac acceptance for #2: start without keys and verify labeled Demo; select Brio, preview and Look; unplug/reconnect; deny permissions then retry. With a Gemini key, show a clear bracket then obscure its holes: Bob must request clarification, keep the current step, and require maker confirmation. Never use a camera response as evidence of electrical safety.

Live Gemini check: `node main/vision-check.js [image.jpg] [step-id]` defaults to the bundled bracket photo and bracket step. It uses the real look() handler, reports latency and simulated/confident/ask, and never prints credentials. Exit 0 means a live response; exit 1 means failure or demo fallback; exit 2 means missing credentials. A live response alone does not certify real-world orientation accuracy.

Sponsor research: user requested both API integrations and outreach routes. Prepared verified event-partner/contact/grant/community options and three unsent drafts in the local outputs/sponsor-connections.txt. No outreach, grant applications or new Databricks account/endpoint were submitted. Twin live-update jitter is tracked separately in #13; latest upstream commits add stable poses and easing, but physical acceptance is still with the twin lane.
