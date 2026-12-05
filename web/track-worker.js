// UI lane: live tracking off the main thread. main/pose.js refines the parts' poses here, so no frame crosses IPC.
// In: { data (RGBA ArrayBuffer, transferred), width, height, seen }. Out: { seen, scale }, or the bytes handed back
// as { data, width, height } when pose.js can't load, so the page can fall back to window.bob.track.
// (The page reads the frame itself: a GPU canvas read there is ~3 ms, an ImageBitmap read in a worker ~60 ms.)
try { importScripts('../main/pose.js'); } catch { /* fallback below */ }
self.onmessage = ({ data: { data, width, height, seen } }) => {
  if (!self.bobPose) return self.postMessage({ data, width, height }, [data]);
  try {
    const r = self.bobPose.refine({ data: new Uint8ClampedArray(data), width, height }, seen) || {};
    self.postMessage({ seen: r.seen, scale: r.scale });
  } catch { self.postMessage({}); }
};
