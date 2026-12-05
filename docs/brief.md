# Bob — product and design brief

## What Bob is

Bob is a Jarvis-style voice assistant for a physical workbench. A camera on a tripod looks straight down at the desk. Bob uses that view to understand what the maker is working on and guides them aloud through hardware, electronics, and robotics builds. The intended spoken voice uses ElevenLabs.

**Tagline:** Build it with Bob.
**Short description:** Bob sees your workbench from above and talks you through the build.

The first audience is someone building a small hardware project who wants a second pair of eyes and can't keep stopping to type or read a tutorial.

## First experience to build

Design a desktop-first prototype for one overhead camera and one active build.

1. The maker opens Bob and sees whether the camera and microphone are connected. They can check that the camera frames the workbench.
2. They say what they want to build, or type it if they prefer. Bob asks one focused question if it needs more context.
3. Bob gives one spoken instruction at a time. The screen also shows the current step in plain text.
4. The maker can ask Bob to repeat, slow down, or look at what they've done. Bob explains what it can see and asks for a closer view or confirmation when needed.
5. The maker can pause guidance, mute Bob, or turn off the camera at any time. The interface shows the actual state of each control.

Use a simple demo project, such as orienting and assembling a small robot chassis with the power disconnected. Include a moment where the camera view is ambiguous and Bob asks the maker to confirm a part's orientation.

## Visual direction

- Use **bob** in lowercase for the display wordmark and **Bob** in sentences. The wordmark should feel medium weight, with enough space between letters to stay readable. The desired font is **Roc Grotesk**. The current HTML references Luma's stylesheet, but actual Roc rendering is unverified. Use a working Roc font source available to the project. If it's unavailable, show the fallback honestly.
- Keep the interface stripped down. Use white, near-black, simple type, and quiet borders. Grok Bot is a reference for visual restraint and expressive avatars. Give Bob a workbench layout built around its own camera and guidance flow.
- Keep the mascot in color. Bob is an orange cloud with three rounded lower lobes, two slightly tilted dark eyes, and an oversized yellow builder's hard hat. The yellow brim meets the orange directly. The mascot background is transparent. Keep the eyes only slightly larger than the earlier version.
- Current palette: near-black **#141414**, white **#FFFFFF**, orange **#FF8800**, hard-hat yellow **#FFD31A**. Orange and yellow belong primarily to the mascot.
- Keep the landing view to the name, a short value statement, and the mascot. The brand study can show a small palette row. In the app, prioritize the overhead view, current step, and camera, mic, and voice controls.
- Use short, specific voice lines. For example: "Turn the bracket so the two holes face up." If uncertain: "I can see the bracket, but the label is out of view. Can you turn it toward the camera?"

## Prototype scope and implementation

Start with what's in the workspace. The existing deliverable is a static brand page, so use it as an art direction reference. Make the prototype useful with a real camera preview where available, a readable current-step area, and simulated guidance if the vision or voice integrations aren't configured.

- For a browser prototype, check camera and mic support and handle denied permission, no device, and reconnecting. Make demo footage or sample states clearly identifiable.
- ElevenLabs is the intended voice output. Keep provider secrets on the server. Pick a stock voice for the demo unless a specific authorized voice is supplied. Keep typed input and captions usable independently of audio.
- Make camera and mic activity clear. If a future implementation sends frames or audio to a provider, explain when that happens. Treat the camera view as incomplete evidence. It can't establish that a circuit is unpowered or that a physical setup is safe.
- The tripod mount and exact hardware specifications are open. Use a generic setup illustration or placeholder if needed. The brief calls for the product experience, with physical mount design as a separate task.

## Assets

- `bob-brand.html`: the existing brand page, tagline, and visual direction (add to `docs/` when available)
- `bob-logo-larger-eyes.png`: the current full-color transparent mascot (add to `web/assets/`). The hat cutouts in this raster have some rough pixels. Preserve the silhouette and colors if cleaning up the artwork.

## Definition of done for the first pass

Deliver the workbench prototype and a short note describing what is live, what is simulated, and any setup needed to run it. Walk through the demo from connecting the camera to pausing guidance. Confirm the maker can read the current step with sound off and can still explore the demo without a camera.
