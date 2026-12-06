// UI lane: live tracking off the main thread. The page sends the camera's VideoFrame (no pixel read on the page);
// here it is copied out as RGBA, sampled down to `width`, and main/pose.js refines the parts' poses, so neither
// a frame read nor the maths costs the page a frame and nothing crosses IPC.
// In: { frame (VideoFrame, transferred), width, seen } or { reset: true }. Out: { seen, scale, fresh }, or, if
// pose.js can't load, { data (RGBA ArrayBuffer), width, height } so the page can fall back to window.bob.track.
// fresh: null, or { x, y, w, h } once something new has sat still on the bench (pose.js watcher).
// settled: true once, when the picture goes still after movement (pose.js motion): time for Bob to check the step.
try { importScripts('../main/pose.js'); } catch { /* fallback below */ }
let full = null, watch = null, hands = null, canvas = null, ctx = null, slowAt = -Infinity;
// The frame at tracking size. Fast path: the GPU scales it (same nearest-pixel sampling as before) and only the small
// picture is read back, instead of copying the whole 4K frame (~33 MB) to memory every tick. Else the CPU copy.
async function pixels(frame, width, height) {
  if (typeof createImageBitmap === 'function' && typeof OffscreenCanvas === 'function') {
    try {
      const small = await createImageBitmap(frame, { resizeWidth: width, resizeHeight: height, resizeQuality: 'pixelated' });
      if (!canvas) { canvas = new OffscreenCanvas(width, height); ctx = canvas.getContext('2d', { willReadFrequently: true }); }
      if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
      ctx.drawImage(small, 0, 0);
      small.close();
      return ctx.getImageData(0, 0, width, height).data;
    } catch { /* fall back to the CPU copy */ }
  }
  const W = frame.displayWidth, H = frame.displayHeight;
  const size = frame.allocationSize({ format: 'RGBA' });
  if (full?.length !== size) full = new Uint8Array(size);
  await frame.copyTo(full, { format: 'RGBA' });
  const src = new Uint32Array(full.buffer), out = new Uint32Array(width * height);   // nearest-pixel downsample, at pixel centres like the GPU path
  for (let y = 0; y < height; y++) {
    const row = Math.floor((y + 0.5) * H / height) * W;
    for (let x = 0; x < width; x++) out[y * width + x] = src[row + Math.floor((x + 0.5) * W / width)];
  }
  return new Uint8ClampedArray(out.buffer);
}
self.onmessage = async ({ data: { frame, width, seen, reset } }) => {
  if (reset) { hands?.reset(); return watch?.reset(); }
  try {
    const height = Math.round(width * frame.displayHeight / frame.displayWidth);
    const data = await pixels(frame, width, height);
    frame.close();
    if (!self.bobPose) return self.postMessage({ data: data.buffer, width, height }, [data.buffer]);
    const r = self.bobPose.refine({ data, width, height }, seen) || {};
    // The watcher and the hands check count ticks (still 12, calm 18): step them at 15 Hz however fast frames come,
    // so "hands gone" and "a new part" still mean the same number of seconds. Poses above update every frame.
    const now = Date.now(), slow = now - slowAt >= 60;
    if (slow) slowAt = now;
    watch ??= self.bobPose.watcher?.() || null;        // one watcher for the whole session
    const fresh = (slow && r.seen && watch?.step({ data, width, height }, r.seen)) || null;
    hands ??= self.bobPose.motion?.() || null;         // settled: the maker's hands just left the bench
    const settled = slow && !!hands?.step({ data, width, height });
    self.postMessage({ seen: r.seen, scale: r.scale, fresh, settled });
  } catch { frame?.close?.(); self.postMessage({}); }
};
