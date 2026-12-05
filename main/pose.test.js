const test = require('node:test');
const assert = require('node:assert');
const { refine } = require('./pose');

// A white desk with one dark board (rotated rectangle) and a thin wire loop hanging off it.
function scene({ W = 1280, H = 720, cx, cy, long, short, deg }) {
  const data = Buffer.alloc(W * H * 4, 245);
  const t = (deg * Math.PI) / 180;            // clockwise from up
  const ux = Math.sin(t), uy = -Math.cos(t);  // long axis
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const dx = x - cx, dy = y - cy;
    const a = dx * ux + dy * uy, b = -dx * uy + dy * ux;
    const body = Math.abs(a) <= long / 2 && Math.abs(b) <= short / 2;
    const wire = Math.abs(Math.hypot(dx - 90, dy - 40) - 60) < 2;   // a thin ring beside the body
    if (body || wire) { const i = (y * W + x) * 4; data[i] = 30; data[i + 1] = 90; data[i + 2] = 40; }
  }
  return { data, width: W, height: H };
}

test('measures centre, angle and size of a tilted board, ignoring a wire', () => {
  const bmp = scene({ cx: 700, cy: 350, long: 170, short: 112, deg: 10 });
  const { seen, scale } = refine(bmp, [{ id: 'raspberry-pi-4', x: 0.53, y: 0.5, angle: 0 }]);
  const p = seen[0];
  assert.ok(p.measured);
  assert.ok(Math.abs(p.x * 1280 - 700) < 4, `x ${p.x * 1280}`);
  assert.ok(Math.abs(p.y * 720 - 350) < 4, `y ${p.y * 720}`);
  assert.ok(Math.abs(p.angle - 10) < 2, `angle ${p.angle}`);
  assert.ok(Math.abs(p.w * 1280 - 170) < 8 && Math.abs(p.h * 1280 - 112) < 8, `size ${p.w * 1280} x ${p.h * 1280}`);
  assert.ok(Math.abs(scale.mmPerFrameWidth - (88 / 170) * 1280) < 40);
});

test('picks the end of the long axis nearest the rough heading', () => {
  const bmp = scene({ cx: 400, cy: 300, long: 160, short: 80, deg: 10 });
  const { seen } = refine(bmp, [{ id: 'mg996r', x: 0.31, y: 0.42, angle: 170 }]);
  assert.ok(Math.abs(seen[0].angle - -170) < 2, `angle ${seen[0].angle}`);
});

test('leaves a part alone when nothing is there', () => {
  const bmp = { data: Buffer.alloc(640 * 360 * 4, 240), width: 640, height: 360 };
  const part = { id: 'tt-motor', x: 0.5, y: 0.5, angle: 20 };
  assert.deepStrictEqual(refine(bmp, [part]).seen[0], part);
});
