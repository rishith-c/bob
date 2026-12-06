// Tests for main/brain.js with a fake Claude Code CLI (main/brain.test.js spawns itself as the CLI via node).
// Run: node --test main/
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

// ---- fake `claude -p --input-format stream-json --output-format stream-json` ----
if (process.env.BOB_FAKE_CLAUDE) {
  const mode = process.env.BOB_FAKE_CLAUDE;
  const log = process.env.BOB_FAKE_LOG;
  const args = process.argv.slice(2);
  fs.appendFileSync(log, JSON.stringify({ start: args }) + '\n');
  if (mode === 'oldcli' && args.includes('--safe-mode')) {
    process.stderr.write("error: unknown option '--safe-mode'\n");
    process.exit(1);
  }
  const ri = args.indexOf('--resume');
  const sid = ri >= 0 ? args[ri + 1] : `sess-${process.pid}`;
  const out = (o) => process.stdout.write(JSON.stringify({ ...o, session_id: sid }) + '\n');
  let turns = 0;
  let buf = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const msg = JSON.parse(buf.slice(0, i));
      buf = buf.slice(i + 1);
      turns++;
      const content = msg.message.content;
      fs.appendFileSync(log, JSON.stringify({ turn: turns, pid: process.pid, hasImage: content.some((b) => b.type === 'image'), text: content.find((b) => b.type === 'text')?.text }) + '\n');
      if (turns === 1) out({ type: 'system', subtype: 'init' });
      if (mode === 'crash' && turns === 2) process.exit(3);
      if (mode === 'login') { out({ type: 'result', subtype: 'success', is_error: true, result: 'Invalid API key · Please run /login' }); continue; }
      let text;
      if (mode === 'bad' || (mode === 'badonce' && turns === 1)) text = 'Sure! **Here** is my answer, no JSON.';
      else if (mode === 'messy') {
        text = '```json\n' + JSON.stringify({ say: '**Nice.** Two motors and a Pi.', phase: 'weird', action: 'explode',
          plan: { title: 'Rover', parts: ['tt-motor', 7], steps: [{ id: 'a', say: 'Unplug the battery.', check: 'battery away', scene: { part: 'battery-pack', action: 'fly', shot: 'top' } }, { say: 'no check' }] },
          inventory: { seen: [{ id: 'tt-motor', x: 1.7, y: -2, angle: 45, confidence: 3 }, { label: 'no id' }], missing: ['jumper', null], ask: 'Turn it?' } }) + '\n```';
      } else text = JSON.stringify({ say: `Got it, turn ${turns}.`, phase: content.some((b) => b.type === 'image') ? 'inventory' : 'plan' });
      out({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: text.slice(0, 20) } } });
      out({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: text.slice(20) } } });
      out({ type: 'result', subtype: 'success', is_error: false, result: text });
    }
  });
  return;
}

// ---- tests ----
const image = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0xff, 0xd9]).toString('base64');
const logFile = path.join(os.tmpdir(), `bob-brain-test-${process.pid}.log`);
const readLog = () => fs.readFileSync(logFile, 'utf8').trim().split('\n').map((l) => JSON.parse(l));

function fresh(mode) {
  fs.writeFileSync(logFile, '');
  process.env.BOB_FAKE_CLAUDE = mode;
  process.env.BOB_FAKE_LOG = logFile;
  process.env.BOB_CLAUDE_PATH = __filename;
  delete process.env.BOB_BRAIN;
  if (require.cache[require.resolve('./brain')]) require('./brain').reset(); // kill the previous fake CLI
  delete require.cache[require.resolve('./brain')];
  const brain = require('./brain');
  brain.reset();
  return brain;
}

test.after(() => {
  try { require('./brain').reset(); } catch { /* ignore */ }
  delete process.env.BOB_FAKE_CLAUDE;
  fs.rmSync(logFile, { force: true });
});

test('live turns share one process, stream say early, report ms', async () => {
  const brain = fresh('good');
  const said = [];
  const r1 = await brain.ask({ text: 'I want to build a rover' }, { onSay: (s) => said.push(s) });
  assert.equal(r1.say, 'Got it, turn 1.');
  assert.equal(r1.phase, 'plan');
  assert.equal(r1.simulated, false);
  assert.equal(typeof r1.ms, 'number');
  assert.deepEqual(said, ['Got it, turn 1.']);
  const r2 = await brain.ask({ image });
  assert.equal(r2.say, 'Got it, turn 2.');
  assert.equal(r2.phase, 'inventory');
  const log = readLog();
  assert.equal(log.filter((l) => l.start).length, 1, 'one CLI process for the session');
  assert.ok(log.find((l) => l.turn === 2).hasImage, 'frame sent as an image block');
  assert.match(log.find((l) => l.turn === 1).text, /\[phase: plan\] I want to build a rover/);
  const start = log[0].start;
  for (const flag of ['-p', '--input-format', '--output-format', '--system-prompt-file', '--tools']) assert.ok(start.includes(flag), flag);
  assert.ok(!start.includes('--resume'));
  brain.reset();
});

test('concurrent asks are serialized', async () => {
  const brain = fresh('good');
  const [a, b] = await Promise.all([brain.ask({ text: 'one' }), brain.ask({ text: 'two' })]);
  assert.equal(a.say, 'Got it, turn 1.');
  assert.equal(b.say, 'Got it, turn 2.');
  brain.reset();
});

test('bad JSON retries once, then falls back to say only', async () => {
  let brain = fresh('badonce');
  const r = await brain.ask({ text: 'hi' });
  assert.equal(r.say, 'Got it, turn 2.');
  assert.match(readLog().find((l) => l.turn === 2).text, /not one valid JSON/);
  brain = fresh('bad');
  const f = await brain.ask({ text: 'hi' });
  assert.equal(f.simulated, false);
  assert.equal(f.phase, undefined);
  assert.equal(f.plan, undefined);
  assert.match(f.say, /Here is my answer/);
  assert.doesNotMatch(f.say, /\*/);
  brain.reset();
});

test('validation drops bad fields and clamps coordinates', async () => {
  const brain = fresh('messy');
  const r = await brain.ask({ text: 'go' });
  assert.equal(r.say, 'Nice. Two motors and a Pi.');
  assert.equal(r.phase, 'plan');
  assert.equal(r.action, undefined);
  assert.deepEqual(r.plan.parts, ['tt-motor']);
  assert.equal(r.plan.steps.length, 1);
  assert.deepEqual(r.plan.steps[0].scene, { part: 'battery-pack', action: 'inspect', shot: 'top' });
  assert.deepEqual(r.inventory.seen, [{ id: 'tt-motor', label: 'tt-motor', x: 1, y: 0, w: 0, h: 0, angle: 45, face: 'top', confidence: 1 }]);
  assert.deepEqual(r.inventory.missing, ['jumper']);
  assert.equal(r.inventory.ask, 'Turn it?');
  brain.reset();
});

test('a crashed process is resumed with its session id', async () => {
  const brain = fresh('crash');
  await brain.ask({ text: 'one' });
  const r2 = await brain.ask({ text: 'two' }); // the fake exits on its 2nd turn -> Bob asks to hear it again
  assert.equal(r2.simulated, false);           // never the scripted demo once the real Bob has answered
  assert.equal(r2.retry, true);
  const r3 = await brain.ask({ text: 'three' });
  assert.equal(r3.simulated, false);
  const starts = readLog().filter((l) => l.start);
  assert.equal(starts.length, 2);
  const s = starts[1].start;
  assert.match(s[s.indexOf('--resume') + 1], /^sess-\d+$/);
  brain.reset();
});

test('older CLI without optional flags is retried lean in the same turn', async () => {
  const brain = fresh('oldcli');
  const r = await brain.ask({ text: 'hi' });
  assert.equal(r.simulated, false);
  const starts = readLog().filter((l) => l.start);
  assert.ok(starts[0].start.includes('--safe-mode'));
  assert.ok(!starts[1].start.includes('--safe-mode'));
  brain.reset();
});

test('not logged in or not installed -> scripted demo from demo/steps.json', async () => {
  for (const setup of [() => fresh('login'), () => { const b = fresh('good'); process.env.BOB_CLAUDE_PATH = path.join(os.tmpdir(), 'no-such-claude'); return b; }]) {
    const brain = setup();
    const said = [];
    const plan1 = await brain.ask({ text: 'I want to build a little rover with my Raspberry Pi' }, { onSay: (s) => said.push(s) });
    assert.equal(plan1.simulated, true);
    assert.equal(plan1.phase, 'plan');
    assert.equal(said[0], plan1.say);
    const plan2 = await brain.ask({ text: 'from my phone' });
    assert.ok(plan2.plan.steps.length >= 4);
    assert.equal(plan2.plan.steps[0].id, 'power');
    const cam = await brain.ask({ text: 'help me build it' });
    assert.equal(cam.action, 'camera_on');
    const inv = await brain.ask({ image });
    assert.equal(inv.action, 'inventory');
    assert.ok(inv.inventory.seen.every((s) => s.x >= 0 && s.x <= 1 && typeof s.angle === 'number'));
    assert.ok(inv.inventory.ask);
    const s1 = await brain.ask({ text: 'ready' });
    assert.equal(s1.phase, 'build');
    assert.match(s1.say, /battery/i);
    brain.reset();
  }
});

test('system prompt carries the rules and library ids', () => {
  const brain = fresh('good');
  const sp = brain._internal.systemPrompt();
  for (const s of ['raspberry-pi-5', 'tt-motor', 'Never claim', 'JSON', 'camera_on', 'shorter']) assert.ok(sp.includes(s), s);
});

test('room chatter: an ignore reply is silent and keeps the phase', () => {
  const { normalizeReply } = require('./brain')._internal;
  assert.deepStrictEqual(normalizeReply({ say: '', ignore: true }, 'build'), { say: '', phase: 'build', ignored: true });
  assert.strictEqual(normalizeReply({ say: '' }, 'build'), null);
});

test('a step keeps the program Bob wrote, and a reply keeps a view or seat request; anything malformed is dropped', () => {
  const { normalizeReply } = require('./brain')._internal;
  const code = { board: 'arduino:avr:uno', file: 'sweep.ino', source: '#include <Servo.h>\r\nServo s;\nvoid setup() { s.attach(9); }\nvoid loop() {}\n', explain: 'It sweeps the horn.  Line three says which pin.' };
  const step = (c) => normalizeReply({ say: 'Go.', phase: 'build', plan: { title: 'servo sweep', parts: [], steps: [{ id: 'upload', say: 'Plug in the Arduino, then press Upload.', check: 'program uploaded (maker confirms)', scene: { part: 'arduino-uno', action: 'plug', shot: 'close' }, code: c }] } }, 'plan').plan.steps[0];
  const kept = step(code).code;
  assert.strictEqual(kept.board, 'arduino:avr:uno');
  assert.strictEqual(kept.language, 'arduino');
  assert.strictEqual(kept.source, '#include <Servo.h>\nServo s;\nvoid setup() { s.attach(9); }\nvoid loop() {}');   // newlines kept, CRLF folded
  assert.strictEqual(step({ ...code, board: 'raspberry-pi', file: 'sweep.py' }).code.language, 'python');
  for (const bad of [{ ...code, board: 'esp8266:esp8266:generic' }, { ...code, file: '../x.ino' }, { ...code, source: 'x'.repeat(6001) }, { ...code, source: '' }, 'code'])
    assert.strictEqual(step(bad).code, undefined);
  assert.strictEqual(normalizeReply({ say: 'Here.', view: 'pca9685:SDA' }, 'build').view, 'pca9685:SDA');
  assert.strictEqual(normalizeReply({ say: 'Here.', view: 'reset', seat: 'left' }, 'build').seat, 'left');
  assert.strictEqual(normalizeReply({ say: 'Here.', view: 'look at; this', seat: 'north' }, 'build').view, undefined);
  assert.strictEqual(normalizeReply({ say: 'Here.', seat: 'north' }, 'build').seat, undefined);
});
