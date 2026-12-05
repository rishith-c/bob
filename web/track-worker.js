// UI lane: turns a camera frame (ImageBitmap) into RGBA bytes off the main thread, so live tracking costs the
// page no frames. In: { bitmap, width, height }. Out: { data: ArrayBuffer (transferred), width, height }.
let canvas = null, ctx = null;
self.onmessage = ({ data: { bitmap, width, height } }) => {
  if (!canvas || canvas.width !== width || canvas.height !== height) {
    canvas = new OffscreenCanvas(width, height);
    ctx = canvas.getContext('2d', { willReadFrequently: true });
  }
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  const data = ctx.getImageData(0, 0, width, height).data.buffer;
  self.postMessage({ data, width, height }, [data]);
};
