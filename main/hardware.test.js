// Tests for main/hardware.json and main/hardware.js. Run: npx -y node@22 --test main/hardware.test.js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { factsFor, recipeFor, data, LIMIT } = require('./hardware');

const REQUIRED = ['raspberry-pi-4', 'raspberry-pi-5', 'arduino-uno', 'mg996r', 'sg90', 'tt-motor', 'l298n', 'hc-sr04',
  'breadboard', 'battery-pack', 'jumper-mm', 'jumper-mf', 'pca9685'];

test('hardware.json is valid JSON with every required part', () => {
  JSON.parse(fs.readFileSync(path.join(__dirname, 'hardware.json'), 'utf8'));
  for (const id of REQUIRED) assert.ok(data.parts[id], `missing part ${id}`);
});

test('every part has https sources, pins, never-rules and three mistakes with a camera cue', () => {
  for (const [id, p] of Object.entries(data.parts)) {
    assert.ok(Array.isArray(p.sources) && p.sources.length > 0, `${id} has no sources`);
    for (const s of p.sources) assert.match(s, /^https:\/\//, `${id} source ${s}`);
    assert.ok(p.pins && p.pins.length > 0, `${id} has no pins`);
    assert.ok(p.never && p.never.length > 0, `${id} has no never-rules`);
    assert.equal(p.mistakes.length, 3, `${id} should list 3 mistakes`);
    for (const m of p.mistakes) assert.ok(m.mistake && m.spot, `${id} mistake needs mistake and spot`);
  }
});

test('Pi header pins are 1 to 40 and agree with the header map', () => {
  for (const id of ['raspberry-pi-4', 'raspberry-pi-5']) {
    const map = data.parts['raspberry-pi-4'].header.map;
    assert.equal(Object.keys(map).length, 40);
    for (const p of data.parts[id].pins) {
      if (p.pin == null) continue;
      assert.ok(Number.isInteger(p.pin) && p.pin >= 1 && p.pin <= 40, `${id} pin ${p.pin}`);
      assert.equal(map[p.pin], p.name, `${id} pin ${p.pin} is ${map[p.pin]}, not ${p.name}`);
    }
  }
  const map = data.parts['raspberry-pi-4'].header.map;
  const gnd = Object.keys(map).filter((k) => map[k] === 'GND').map(Number);
  assert.deepEqual(gnd, [6, 9, 14, 20, 25, 30, 34, 39]);
  assert.deepEqual(Object.keys(map).filter((k) => map[k] === '5V').map(Number), [2, 4]);
});

test('other numbered pins stay inside their part', () => {
  for (const p of data.parts.l298n.pins) assert.ok(p.pin >= 1 && p.pin <= 15, `l298n pin ${p.pin}`);
  for (const p of data.parts['hc-sr04'].pins) assert.ok(p.pin >= 1 && p.pin <= 4, `hc-sr04 pin ${p.pin}`);
});

test('recipe wiring refers only to pins that exist on the named parts', () => {
  for (const [rid, r] of Object.entries(data.recipes)) {
    for (const w of r.wiring) {
      for (const end of [w.from, w.to]) {
        if (end.external) continue;
        const part = data.parts[end.part];
        assert.ok(part, `${rid}: unknown part ${end.part}`);
        const pins = part.pins.filter((p) => p.name === end.pin);
        assert.ok(pins.length > 0, `${rid}: ${end.part} has no pin ${end.pin}`);
        if (end.physical != null) {
          assert.ok(pins.some((p) => p.pin === end.physical), `${rid}: ${end.part} ${end.pin} is not physical pin ${end.physical}`);
        }
      }
    }
    for (const id of r.match) assert.ok(data.parts[id], `${rid}: match part ${id} unknown`);
    for (const p of r.parts) assert.ok(data.parts[p.id] || p.note, `${rid}: part ${p.id} needs an entry or a note`);
  }
});

test('recipe steps carry say, check, ask and why, and never claim safe or unpowered', () => {
  for (const [rid, r] of Object.entries(data.recipes)) {
    assert.ok(r.steps.length > 0 && r.code && r.code.lines.length > 0, rid);
    for (const s of r.steps) {
      for (const k of ['id', 'say', 'check', 'ask', 'why']) assert.ok(s[k], `${rid}/${s.id} missing ${k}`);
      assert.doesNotMatch(s.say, /\b(it'?s|is|now) (safe|unpowered|off)\b/i, `${rid}/${s.id} claims a state`);
    }
  }
});

test('pi4-mg996r: signal on GPIO17 pin 11, shared ground on pin 9, servo never on the Pi 5 V pins', () => {
  const r = data.recipes['pi4-mg996r-sweep'];
  const sig = r.wiring.find((w) => w.from.part === 'mg996r' && w.from.pin === 'signal');
  assert.deepEqual([sig.to.pin, sig.to.physical, sig.wire], ['GPIO17', 11, 'orange']);
  const gnd = r.wiring.find((w) => w.from.part === 'raspberry-pi-4' && w.from.pin === 'GND');
  assert.deepEqual([gnd.from.physical, gnd.to.pin], [9, 'minus-rail']);
  assert.ok(!r.wiring.some((w) => [w.from, w.to].some((e) => e.part === 'raspberry-pi-4' && e.pin === '5V')));
  assert.ok(r.wiring.some((w) => w.from.part === 'raspberry-pi-4' && w.from.pin === 'USB-C'), 'the Pi must be powered');
  assert.equal(r.code.lines.length, 6);
  assert.match(r.code.lines.join('\n'), /AngularServo\(17,.*min_pulse_width=1\/1000, max_pulse_width=2\/1000\)/);
});

test('pi4-pca9685: 3V3 pin 1 to VCC, SDA pin 3, SCL pin 5, GND pin 6, supply in the terminal, servo on channel 0', () => {
  const r = data.recipes['pi4-pca9685-mg996r-sweep'];
  const to = (pin) => r.wiring.find((w) => w.from.part === 'raspberry-pi-4' && w.to.part === 'pca9685' && w.to.pin === pin).from;
  assert.deepEqual([to('VCC').pin, to('VCC').physical], ['3V3', 1]);
  assert.deepEqual([to('SDA').pin, to('SDA').physical], ['GPIO2', 3]);
  assert.deepEqual([to('SCL').pin, to('SCL').physical], ['GPIO3', 5]);
  assert.deepEqual([to('GND').pin, to('GND').physical], ['GND', 6]);
  const sup = r.wiring.filter((w) => w.from.part === 'servo-supply').map((w) => w.to.pin).sort();
  assert.deepEqual(sup, ['terminal +', 'terminal -']);
  const sig = r.wiring.find((w) => w.from.part === 'mg996r' && w.from.pin === 'signal');
  assert.deepEqual([sig.to.pin, sig.to.channel, sig.wire], ['PWM row', 0, 'orange']);
  const ends = r.wiring.flatMap((w) => [w.from, w.to]);
  assert.ok(!ends.some((e) => e.part === 'raspberry-pi-4' && e.pin === '5V'), 'nothing on the Pi 5 V pins');
  assert.ok(!r.wiring.some((w) => [w.from.pin, w.to.pin].includes('V+') ), 'V+ side pin unused; power via terminal');
  assert.match(r.code.lines.join('\n'), /ServoKit\(channels=16\)[\s\S]*set_pulse_width_range\(1000, 2000\)/);
});

test('factsFor gives only the asked parts, each under the limit', () => {
  const txt = factsFor(['raspberry-pi-4', 'mg996r', 'not-a-part']);
  assert.match(txt, /Raspberry Pi 4/);
  assert.match(txt, /MG996R/);
  assert.doesNotMatch(txt, /Arduino UNO R3 \[/);
  for (const id of Object.keys(data.parts)) {
    const one = factsFor([id]);
    assert.ok(one.length > 0 && one.length <= LIMIT, `${id} briefing is ${one.length} chars`);
  }
  assert.equal(factsFor([]), '');
});

test('recipeFor picks the recipe whose key parts are all present', () => {
  assert.equal(recipeFor(['raspberry-pi-4', 'mg996r']).id, 'pi4-mg996r-sweep');
  assert.equal(recipeFor(['raspberry-pi-4', 'mg996r', 'pca9685']).id, 'pi4-pca9685-mg996r-sweep');
  assert.equal(recipeFor(['pca9685', 'jumper-mf', 'mg996r', 'raspberry-pi-4']).id, 'pi4-pca9685-mg996r-sweep');
  assert.equal(recipeFor(['raspberry-pi-4', 'pca9685']), null);
  assert.equal(recipeFor(['mg996r', 'breadboard', 'raspberry-pi-4', 'jumper-mf']).id, 'pi4-mg996r-sweep');
  assert.equal(recipeFor(['arduino-uno', 'sg90']).id, 'uno-sg90-sweep');
  assert.equal(recipeFor(['raspberry-pi-5', 'l298n', 'tt-motor']).id, 'pi5-l298n-rover');
  assert.equal(recipeFor(['raspberry-pi-4']), null);
  assert.equal(recipeFor([]), null);
  const a = recipeFor(['raspberry-pi-4', 'mg996r']); a.steps.length = 0;
  assert.ok(recipeFor(['raspberry-pi-4', 'mg996r']).steps.length > 0, 'returns a copy');
});
