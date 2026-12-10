const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { boards, flash, _internal: { findCli, pick, errorLine } } = require('./flash');

const SKETCH = '#include <Servo.h>\nServo s;\nvoid setup() { s.attach(9); }\nvoid loop() { s.write(90); }\n';
const list = (ports) => JSON.stringify({ detected_ports: ports.map(([address, fqbn]) => ({ port: { address }, ...(fqbn ? { matching_boards: [{ name: 'Arduino', fqbn }] } : {}) })) });
// A fake execFile: answers `board list` with the given ports and records every call.
function fake(ports, compile = { code: 0, out: 'Sketch uses 2000 bytes', err: '' }) {
  const calls = [];
  const exec = (file, args, opts, cb) => {
    const sketch = args[0] === 'compile' ? fs.readdirSync(args[6]).map((n) => fs.readFileSync(path.join(args[6], n), 'utf8')).join('') : null;
    calls.push({ file, args, opts, sketch });
    if (args[0] === 'board') return cb(null, list(ports), '');
    const e = compile.code ? Object.assign(new Error('exit'), { code: compile.code, killed: !!compile.killed }) : null;
    cb(e, compile.out, compile.err);
  };
  return { exec, calls };
}
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'bob-flash-test-'));

test('flash: uploads to the port whose board matches, and the program never reaches a command line', async () => {
  const f = fake([['/dev/cu.Bluetooth-Incoming-Port'], ['/dev/cu.usbmodem1101', 'arduino:avr:uno'], ['/dev/cu.usbmodem2201', 'arduino:renesas_uno:minima']]);
  const r = await flash({ board: 'arduino:avr:uno', file: 'sweep.ino', source: SKETCH }, { exec: f.exec, cli: '/x/arduino-cli', tmp: tmp() });
  assert.equal(r.ok, true);
  assert.equal(r.port, '/dev/cu.usbmodem1101');
  const c = f.calls[1];
  assert.deepEqual(c.args.slice(0, 6), ['compile', '--fqbn', 'arduino:avr:uno', '--upload', '-p', '/dev/cu.usbmodem1101']);
  assert.ok(!c.args.join(' ').includes('Servo'));                     // the source is only in the file
  assert.equal(c.sketch, SKETCH);
  assert.equal(path.basename(c.args[6]), 'sweep');                    // folder named like the sketch
  assert.ok(!fs.existsSync(path.dirname(c.args[6])));                 // the temp folder is gone after the upload
});

test('flash: a different Arduino on USB is compiled for what is really plugged in; one unknown USB port is used as asked', async () => {
  let f = fake([['/dev/cu.usbmodem2201', 'arduino:renesas_uno:minima']]);
  let r = await flash({ board: 'arduino:avr:uno', file: 'sweep.ino', source: SKETCH }, { exec: f.exec, cli: '/x/arduino-cli', tmp: tmp() });
  assert.equal(r.board, 'arduino:renesas_uno:minima');
  f = fake([['/dev/cu.debug-console'], ['/dev/cu.usbserial-1420']]);                                  // a clone with a CH340: no fqbn
  r = await flash({ board: 'arduino:avr:uno', file: 'sweep.ino', source: SKETCH }, { exec: f.exec, cli: '/x/arduino-cli', tmp: tmp() });
  assert.equal(r.port, '/dev/cu.usbserial-1420');
  assert.equal(r.board, 'arduino:avr:uno');
});

test('flash: no board, two unknown boards, no arduino-cli, a Pi, and bad requests never run a compile', async () => {
  const none = fake([['/dev/cu.Bluetooth-Incoming-Port'], ['/dev/cu.debug-console']]);
  assert.equal((await flash({ board: 'arduino:avr:uno', file: 'a.ino', source: SKETCH }, { exec: none.exec, cli: '/x/arduino-cli', tmp: tmp() })).reason, 'no-board');
  assert.equal(none.calls.length, 1);
  const two = fake([['/dev/cu.usbserial-1'], ['/dev/cu.usbserial-2']]);
  assert.equal((await flash({ board: 'arduino:avr:uno', file: 'a.ino', source: SKETCH }, { exec: two.exec, cli: '/x/arduino-cli', tmp: tmp() })).reason, 'no-board');
  const f = fake([['/dev/cu.usbmodem1', 'arduino:avr:uno']]);
  assert.equal((await flash({ board: 'arduino:avr:uno', file: 'a.ino', source: SKETCH }, { exec: f.exec, cli: null })).reason, 'no-cli');
  assert.equal((await flash({ board: 'raspberry-pi', file: 'sweep.py', source: 'print(1)' }, { exec: f.exec, cli: '/x/arduino-cli' })).reason, 'copy');
  for (const bad of [{ board: 'esp8266:esp8266:generic', file: 'a.ino', source: SKETCH }, { board: 'arduino:avr:uno', file: '../a.ino', source: SKETCH },
    { board: 'arduino:avr:uno', file: 'a.ino', source: 'x'.repeat(6001) }, { board: 'arduino:avr:uno', file: 'a.ino', source: ' ' }, null]) {
    assert.equal((await flash(bad, { exec: f.exec, cli: '/x/arduino-cli', tmp: tmp() })).reason, 'bad-request');
  }
  assert.equal(f.calls.length, 0);
});

test('flash: a compiler error comes back as the one line worth saying; an upload failure is told apart', async () => {
  const err = "/tmp/x/sweep/sweep.ino: In function 'void loop()':\n/tmp/x/sweep/sweep.ino:5:3: error: 'pos' was not declared in this scope\n   pos = 3;\n   ^~~\nexit status 1";
  let f = fake([['/dev/cu.usbmodem1', 'arduino:avr:uno']], { code: 1, out: '', err });
  let r = await flash({ board: 'arduino:avr:uno', file: 'sweep.ino', source: SKETCH }, { exec: f.exec, cli: '/x/arduino-cli', tmp: tmp() });
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'compile');
  assert.equal(r.line, "Line 5: 'pos' was not declared in this scope");
  assert.match(r.log, /was not declared/);
  f = fake([['/dev/cu.usbmodem1', 'arduino:avr:uno']], { code: 1, out: 'Sketch uses 2000 bytes (6%) of program storage space.', err: 'avrdude: stk500_recv(): programmer is not responding' });
  r = await flash({ board: 'arduino:avr:uno', file: 'sweep.ino', source: SKETCH }, { exec: f.exec, cli: '/x/arduino-cli', tmp: tmp() });
  assert.equal(r.reason, 'upload');
  assert.match(r.line, /not responding/);
});

test('boards: reads both arduino-cli list shapes; findCli looks past a short PATH on each platform', async () => {
  const f = fake([['/dev/cu.usbmodem1', 'arduino:avr:uno'], ['/dev/cu.debug-console']]);
  assert.deepEqual(await boards({ exec: f.exec, cli: '/x/arduino-cli' }), [{ port: '/dev/cu.usbmodem1', fqbn: 'arduino:avr:uno', name: 'Arduino' }, { port: '/dev/cu.debug-console', fqbn: null, name: null }]);
  const old = (file, args, opts, cb) => cb(null, JSON.stringify([{ address: 'COM3', boards: [{ name: 'Arduino Uno', FQBN: 'arduino:avr:uno' }] }]), '');
  assert.deepEqual(await boards({ exec: old, cli: 'x' }), [{ port: 'COM3', fqbn: 'arduino:avr:uno', name: 'Arduino Uno' }]);
  assert.deepEqual(await boards({ exec: (f2, a, o, cb) => cb(null, 'not json', ''), cli: 'x' }), []);
  assert.equal(findCli({ PATH: '/usr/bin:/bin' }, 'darwin', (p) => p === '/opt/homebrew/bin/arduino-cli'), '/opt/homebrew/bin/arduino-cli');
  assert.equal(findCli({ Path: 'C:\\Windows', LOCALAPPDATA: 'C:\\Users\\a\\AppData\\Local' }, 'win32', (p) => p.endsWith('Arduino CLI\\arduino-cli.exe')), 'C:\\Users\\a\\AppData\\Local\\Programs\\Arduino CLI\\arduino-cli.exe');
  assert.equal(findCli({ PATH: '/usr/bin' }, 'linux', () => false), null);
  assert.deepEqual(pick([{ port: 'COM3', fqbn: null }], 'arduino:avr:uno'), { port: 'COM3', board: 'arduino:avr:uno', guessed: true });   // an unnamed port: the board is the plan's guess
  assert.equal(errorLine('all good'), '');
});

test('flash: a Mega on USB gets a Mega build, and an unnamed clone that refuses one AVR upload is tried as the other', async () => {
  let f = fake([['/dev/cu.usbmodem1101', 'arduino:avr:mega']]);
  let r = await flash({ board: 'arduino:avr:uno', file: 'sweep.ino', source: SKETCH }, { exec: f.exec, cli: '/x/arduino-cli', tmp: tmp() });
  assert.equal(r.ok, true);
  assert.equal(r.board, 'arduino:avr:mega');                // compiled for what is really plugged in
  assert.equal(f.calls.find((x) => x.args[0] === 'compile').args[2], 'arduino:avr:mega');
  const tried = [];
  const exec = (file, args, opts, cb) => {
    if (args[0] === 'board') return cb(null, list([['/dev/cu.usbserial-1410']]), '');
    tried.push(args[2]);
    if (args[2] === 'arduino:avr:mega') return cb(null, 'Sketch uses 2000 bytes', '');
    cb(Object.assign(new Error('exit'), { code: 1 }), 'Sketch uses 2000 bytes (6%) of program storage space.', 'avrdude: stk500_getsync(): not in sync');
  };
  r = await flash({ board: 'arduino:avr:uno', file: 'sweep.ino', source: SKETCH }, { exec, cli: '/x/arduino-cli', tmp: tmp() });
  assert.deepEqual(tried, ['arduino:avr:uno', 'arduino:avr:mega']);
  assert.equal(r.ok, true);
  assert.equal(r.board, 'arduino:avr:mega');
  assert.equal('guessed' in r, false);
});
