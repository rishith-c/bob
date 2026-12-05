// UI lane: live tracking off the main thread. The page sends the camera's VideoFrame (no pixel read on the page);
// here it is copied out as RGBA, sampled down to `width`, and main/pose.js refines the parts' poses, so neither
// a frame read nor the maths costs the page a frame and nothing crosses IPC.
// In: { frame (VideoFrame, transferred), width, seen } or { reset: true }. Out: { seen, scale, fresh }, or, if
// pose.js can't load, { data (RGBA ArrayBuffer), width, height } so the page can fall back to window.bob.track.
// fresh: null, or { x, y, w, h } once something new has sat still on the bench (pose.js watcher).
// settled: true once, when the picture goes still after movement (pose.js motion): time for Bob to check the step.
try { importScripts('../main/pose.js'); } catch { /* fallback below */ }
let full = null, watch = null, hands = null;
self.onmessage = async ({ data: { frame, width, seen, reset } }) => {
  if (reset) { hands?.reset(); return watch?.reset(); }
  try {
    const W = frame.displayWidth, H = frame.displayHeight, height = Math.round(width * H / W);
    const size = frame.allocationSize({ format: 'RGBA' });
    if (full?.length !== size) full = new Uint8Array(size);
    await frame.copyTo(full, { format: 'RGBA' });
    frame.close();
    const src = new Uint32Array(full.buffer), out = new Uint32Array(width * height);   // nearest-pixel downsample
    for (let y = 0; y < height; y++) {
      const row = Math.floor(y * H / height) * W;
      for (let x = 0; x < width; x++) out[y * width + x] = src[row + Math.floor(x * W / width)];
    }
    const data = new Uint8ClampedArray(out.buffer);
    if (!self.bobPose) return self.postMessage({ data: out.buffer, width, height }, [out.buffer]);
    const r = self.bobPose.refine({ data, width, height }, seen) || {};
    watch ??= self.bobPose.watcher?.() || null;        // one watcher for the whole session
    const fresh = (r.seen && watch?.step({ data, width, height }, r.seen)) || null;
    hands ??= self.bobPose.motion?.() || null;         // settled: the maker's hands just left the bench
    const settled = !!hands?.step({ data, width, height });
    self.postMessage({ seen: r.seen, scale: r.scale, fresh, settled });
  } catch { frame?.close?.(); self.postMessage({}); }
};
