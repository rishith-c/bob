# Aarav: status

- **Now:** Camera preview and JPEG capture, Gemini vision, orientation clarification, and labeled offline fallback implemented.
- **Next:** Rishith to verify the Logitech Brio on macOS; configure a Gemini key and run live-image checks.
- **Blocked on:** No live vision key or Mac/Brio available in this Windows session.
- **Contract changes I made:** None. Uses look({ image, step: { id, say, check } }); accepts legacy step IDs too. Provider is Google Gemini; VISION_API_KEY holds its key and VISION_MODEL optionally overrides gemini-4-hydrogen.
- **Last tested on:** Windows Electron with a synthetic camera: preview, capture, stop, denied permission, demo bracket clarification, stale responses. Node vision boundary tests include provider errors, bad responses, and full-step requests. Live provider and physical camera tests pending.
