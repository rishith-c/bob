const test = require('node:test');
const assert = require('node:assert');
const { refine, watcher } = require('./pose');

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

// Bench frames for the watcher: a grey mat, known parts and extras as axis-aligned boxes [x, y, w, h, shade].
function bench(boxes = [], W = 640, H = 360) {
  const data = Buffer.alloc(W * H * 4, 200);
  for (const [bx, by, bw, bh, shade = 40] of boxes)
    for (let y = by; y < by + bh; y++) for (let x = bx; x < bx + bw; x++) { const i = (y * W + x) * 4; data[i] = shade; data[i + 1] = shade + 30; data[i + 2] = shade; }
  return { data, width: W, height: H };
}
const run = (w, bmp, seen, ticks) => { let hit = null; for (let i = 0; i < ticks; i++) hit = w.step(bmp, seen) || hit; return hit; };

test('watcher reports a new thing once, after it has sat still', () => {
  const pi = [100, 100, 90, 60], seen = [{ id: 'raspberry-pi-4', x: 145 / 640, y: 130 / 360, w: 90 / 640, h: 60 / 640 }];
  const w = watcher({ still: 5 });
  assert.strictEqual(run(w, bench([pi]), seen, 8), null);                       // nothing new
  const added = bench([pi, [400, 200, 60, 40]]);
  assert.strictEqual(run(w, added, seen, 4), null);                            // not still for long enough yet
  const hit = w.step(added, seen);
  assert.ok(hit, 'reported on the fifth still tick');
  assert.ok(Math.abs(hit.x * 640 - 430) < 6 && Math.abs(hit.y * 360 - 220) < 6, `at ${hit.x * 640}, ${hit.y * 360}`);
  assert.ok(Math.abs(hit.w * 640 - 60) < 10 && Math.abs(hit.h * 640 - 40) < 10, `size ${hit.w * 640} x ${hit.h * 640}`);
  assert.strictEqual(run(w, added, seen, 20), null);                           // only once
});

test('watcher ignores a hand, a known part that moved, and the bare spot it left', () => {
  const seenAt = (x, y) => [{ id: 'raspberry-pi-4', x: (x + 45) / 640, y: (y + 30) / 360, w: 90 / 640, h: 60 / 640 }];
  const w = watcher({ still: 5 });
  w.step(bench([[100, 100, 90, 60]]), seenAt(100, 100));
  // An arm reaching in from the bottom edge, holding something.
  assert.strictEqual(run(w, bench([[100, 100, 90, 60], [380, 180, 80, 180, 150]]), seenAt(100, 100), 12), null);
  // The tracked board slid 200 px to the right: its new place is known, its old place is bare bench.
  assert.strictEqual(run(w, bench([[300, 100, 90, 60]]), seenAt(300, 100), 12), null);
  // After all that a real new part still gets through.
  assert.ok(run(w, bench([[300, 100, 90, 60], [100, 240, 50, 50]]), seenAt(300, 100), 6));
});

test('tracking holds a part still while a hand covers it, and two parts never merge', () => {
  const pi = [200, 120, 110, 70], board = [200, 230, 80, 34];
  let seen = refine(bench([pi, board]), [{ id: 'raspberry-pi-4', x: 255 / 640, y: 155 / 360, angle: 90 }, { id: 'pca9685', x: 240 / 640, y: 247 / 360, angle: 90 }]).seen;
  assert.ok(seen[0].measured && seen[1].measured);
  const before = seen.map((p) => [p.x, p.y, p.w, p.h]);
  // An arm comes in from the left edge and rests on the Pi: same colour as the part, one big blob.
  const armed = bench([pi, board, [0, 130, 210, 50]]);
  for (let i = 0; i < 20; i++) seen = refine(armed, seen).seen;
  assert.strictEqual(seen[0].measured, false);
  assert.strictEqual(seen[0].lost, 20);
  assert.deepStrictEqual([seen[0].x, seen[0].y, seen[0].w, seen[0].h], before[0], 'the Pi kept its last pose and size');
  assert.ok(seen[1].measured, 'the board beside it is still tracked');
  // The arm leaves: tracking picks the Pi up again where it is.
  seen = refine(bench([pi, board]), seen).seen;
  assert.ok(seen[0].measured && seen[0].lost === undefined);
  // The board is lifted away: it must not hop onto the Pi next to it.
  for (let i = 0; i < 20; i++) seen = refine(bench([pi]), seen).seen;
  assert.strictEqual(seen[1].measured, false);
  assert.deepStrictEqual([seen[1].x, seen[1].y], [before[1][0], before[1][1]]);
});

test('a part picked up and put down somewhere else is found again by its outline', () => {
  const pi = [200, 120, 110, 70], board = [200, 230, 80, 34];
  let seen = refine(bench([pi, board]), [{ id: 'raspberry-pi-4', x: 255 / 640, y: 155 / 360, angle: 90 }, { id: 'pca9685', x: 240 / 640, y: 247 / 360, angle: 90 }]).seen;
  // The board now lies far away, right beside the Pi's corner; a cup stands on the bench too.
  const moved = bench([pi, [330, 60, 80, 34], [500, 250, 60, 60, 120]]);
  for (let i = 0; i < 9; i++) seen = refine(moved, seen).seen;
  assert.ok(seen[1].measured, 'found again');
  assert.ok(Math.abs(seen[1].x * 640 - 370) < 4 && Math.abs(seen[1].y * 360 - 77) < 4, `at ${seen[1].x * 640}, ${seen[1].y * 360}`);
  assert.ok(Math.abs(seen[0].x * 640 - 255) < 4, 'the Pi did not move');
});

test('a part nobody touches reports exactly the same pose every tick', () => {
  const frame = (dx) => scene({ cx: 700 + dx, cy: 350, long: 170, short: 112, deg: 10 });
  let seen = refine(frame(0), [{ id: 'raspberry-pi-4', x: 0.53, y: 0.5, angle: 0 }]).seen;
  seen = refine(frame(0), seen).seen;
  const still = JSON.stringify(seen);
  for (const dx of [1, 0, -1, 1, 0]) seen = refine(frame(dx), seen).seen;      // one pixel of camera noise
  assert.strictEqual(JSON.stringify(seen), still);
  seen = refine(frame(40), seen).seen;                                         // a real move still follows
  assert.ok(Math.abs(seen[0].x * 1280 - 740) < 4, `x ${seen[0].x * 1280}`);
});

test('motion reports once when hands leave the bench, not for a still bench or a flicker', () => {
  const { motion } = require('./pose');
  const m = motion({ calm: 5, busy: 3 });
  const still = bench([[100, 100, 90, 60]]), hand = (x) => bench([[100, 100, 90, 60], [x, 200, 80, 160, 150]]);
  let hits = 0;
  for (let i = 0; i < 20; i++) hits += m.step(still);
  assert.strictEqual(hits, 0);
  for (let i = 0; i < 6; i++) hits += m.step(hand(300 + i * 20));     // an arm moving across
  for (let i = 0; i < 4; i++) hits += m.step(still);
  assert.strictEqual(hits, 0, 'not yet calm');
  for (let i = 0; i < 10; i++) hits += m.step(still);
  assert.strictEqual(hits, 1);
});

test('surface: the real mat is found as a rectangle, and a part or a hand on it does not move its edges', () => {
  const W = 640, H = 360, data = Buffer.alloc(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4, on = x >= 64 && x < 512 && y >= 36 && y < 288;
    const part = x >= 200 && x < 260 && y >= 150 && y < 190, hand = x >= 40 && x < 120 && y >= 100 && y < 140;
    const c = hand ? [190, 140, 110] : part ? [20, 90, 40] : on ? [240, 240, 238] : [40, 42, 50];
    data[i] = c[0]; data[i + 1] = c[1]; data[i + 2] = c[2]; data[i + 3] = 255;
  }
  const s = require('./pose').surface({ data, width: W, height: H });
  assert.ok(Math.abs(s.x0 - 0.1) < 0.01 && Math.abs(s.x1 - 0.8) < 0.01 && Math.abs(s.y0 - 0.1) < 0.02 && Math.abs(s.y1 - 0.8) < 0.02, JSON.stringify(s));
  assert.equal(require('./pose').surface({ data: Buffer.alloc(W * H * 4).map((_, k) => (k * 7919) % 251), width: W, height: H }), null);
});

test('scale comes only from a part whose outline has its real shape', () => {
  // The Pi hint lands on a square patch (a chip shield, say): no scale rather than a wrong one for the whole session.
  const square = scene({ cx: 700, cy: 350, long: 120, short: 118, deg: 0 });
  assert.equal(refine(square, [{ id: 'raspberry-pi-4', x: 0.55, y: 0.5, angle: 0 }]).scale, undefined);
  // A real Pi-shaped board still sets it.
  const board = scene({ cx: 700, cy: 350, long: 170, short: 112, deg: 0 });
  assert.ok(refine(board, [{ id: 'raspberry-pi-4', x: 0.55, y: 0.5, angle: 0 }]).scale?.mmPerFrameWidth > 0);
});

test('a big part cut off by its first window grows into its real box instead of being dropped', () => {
  const big = [180, 150, 200, 50];                       // 0.31 of the frame wide; the rough hint says 0.12
  const frame = bench([big]);
  let seen = refine(frame, [{ id: 'l298n', x: 280 / 640, y: 175 / 360, angle: 90, w: 0.12, h: 0.05 }]).seen;
  assert.strictEqual(seen[0].clipped, true, 'the first window cuts it off');
  for (let i = 0; i < 6; i++) seen = refine(frame, seen).seen;
  assert.strictEqual(seen[0].measured, true, 'still measured on a still frame');
  assert.ok(Math.abs(seen[0].w - 200 / 640) < 0.01, `long side ${seen[0].w}`);
});
