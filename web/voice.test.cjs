// Run with: node --test web/voice.test.cjs
// Hands-free listening, tested on the real page logic with a scripted microphone: each tick of the fake mic has a
// loudness (RMS), the clock moves 50 ms per tick, and we count what Bob sends to speech to text.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const steps = require('../demo/steps.json');

async function page({ transcript = 'next step', ask, mics = [] } = {}) {
  const elements = new Map();
  const element = () => ({
    textContent: '', value: '', disabled: false, style: { setProperty() {} }, dataset: {}, attributes: {}, listeners: {}, classList: { toggle() {} },
    setAttribute(name, value) { this.attributes[name] = value; },
    addEventListener(name, fn) { (this.listeners[name] ??= []).push(fn); },
    click() { if (this.disabled) return; for (const fn of this.listeners.click || []) fn({ stopImmediatePropagation() {} }); this.onclick?.(); },
    requestSubmit() { this.onsubmit?.({ preventDefault() {} }); },
  });
  const sim = { level: 0, clock: 1_000_000, timers: [], heard: [], asked: [] };
  sim.opened = [];
  const open = (constraints) => {
    const want = constraints?.audio?.deviceId?.exact;
    const dev = mics.find((m) => m.deviceId === want) || mics.find((m) => m.deviceId === 'default') || { deviceId: 'default', label: 'Mic' };
    sim.current = dev; sim.opened.push(dev.label);
    const track = { label: dev.label, readyState: 'live', muted: false, stop() { this.readyState = 'ended'; }, getSettings: () => ({ deviceId: dev.deviceId }) };
    return { getTracks: () => [track], getAudioTracks: () => [track], getVideoTracks: () => [] };
  };
  class AudioContext {
    createMediaStreamSource() { return { connect() {}, disconnect() {} }; }
    createAnalyser() { return { fftSize: 1024, getFloatTimeDomainData(buf) { buf.fill(sim.current?.dead ? 0 : sim.level); } }; }
    resume() { return Promise.resolve(); }
  }
  class MediaRecorder {
    static isTypeSupported() { return true; }
    constructor() { this.state = 'inactive'; this.mimeType = 'audio/webm'; }
    start() { this.state = 'recording'; this.started = sim.clock; }
    stop() { this.state = 'inactive'; this.ondataavailable?.({ data: { size: 4000 } }); this.onstop?.(); }
  }
  class Blob { constructor(parts, opts) { this.size = parts.reduce((n, p) => n + (p.size || 0), 0); this.type = opts?.type; } }
  class FileReader { readAsDataURL() { this.result = 'data:audio/webm;base64,AAAA'; this.onload(); } }
  const context = vm.createContext({
    Date: { now: () => sim.clock },
    setTimeout: (fn, ms) => { sim.timers.push({ fn, at: sim.clock + (ms || 0) }); return sim.timers.length; },
    clearTimeout() {},
    requestAnimationFrame: () => 0, cancelAnimationFrame() {},
    AudioContext, MediaRecorder, Blob, FileReader,
    document: {
      body: element(), documentElement: element(),
      getElementById(id) { if (!elements.has(id)) elements.set(id, element()); return elements.get(id); },
      createElement: () => element(),
    },
    navigator: { mediaDevices: { enumerateDevices: async () => mics.map((m) => ({ kind: 'audioinput', ...m })), getUserMedia: async (c) => open(c) } },
    localStorage: {},
    window: { addEventListener() {}, bob: {
      status: async () => ({ vision: false, voice: true }), steps: async () => steps,
      speak: async () => ({ audio: null, simulated: true }),
      look: async () => ({ seen: '', simulated: true }),
      listen: async (req) => { sim.heard.push(req); return { text: typeof transcript === 'function' ? transcript() : transcript, simulated: false }; },
      ...(ask ? { ask: async (req) => { sim.asked.push(req.text); return ask(req); } } : {}),
    } },
  });
  await vm.runInContext(fs.readFileSync(path.join(__dirname, 'app.js'), 'utf8'), context);
  const run = (code) => vm.runInContext(code, context);
  const settle = () => new Promise((r) => setImmediate(r));
  // Runs timers that are due (Bob's simulated speech ending, settle delays).
  const timers = () => {
    const due = sim.timers.filter((t) => t.at <= sim.clock);
    sim.timers = sim.timers.filter((t) => t.at > sim.clock);
    for (const t of due) t.fn();
  };
  // Feeds `ms` of sound at `level` to the mic, one 50 ms tick at a time.
  const sound = async (level, ms) => {
    for (let t = 0; t < ms; t += 50) {
      sim.level = level;
      sim.clock += 50;
      timers();
      run('vadTick()');
      await settle();
    }
  };
  for (let k = 0; k < 120; k++) { sim.clock += 50; timers(); await settle(); }   // 6 s: the greeting has finished
  await run('startMic()');
  await sound(0.003, 1000);                                            // the room, quiet
  return { sim, run, sound, elements };
}

test('hands-free: with the mic on, speech is heard and answered without holding anything', async () => {
  const app = await page({ transcript: 'I want to build a small robot chassis' });
  await app.sound(0.08, 1500);                                         // the maker talks
  assert.equal(app.elements.get('seen').textContent, 'Listening…');
  await app.sound(0.003, 1200);                                        // ...and pauses
  assert.equal(app.sim.heard.length, 1);
  assert.equal(app.sim.heard[0].mime, 'audio/webm');
  assert.equal(app.run('phase'), 'layout');                            // Bob answered and moved the flow on
});

test('hands-free: short knocks and claps are not sent', async () => {
  const app = await page();
  for (let k = 0; k < 4; k++) { await app.sound(0.5, 50); await app.sound(0.003, 1500); }
  assert.equal(app.sim.heard.length, 0);
  assert.notEqual(app.elements.get('seen').textContent, 'Listening…');
});

test('hands-free: a steady fan is learned as the room, and speech over it still gets through', async () => {
  const app = await page();
  await app.sound(0.012, 8000);                                        // fan on
  assert.equal(app.sim.heard.length, 0);
  await app.sound(0.09, 1500);
  await app.sound(0.012, 1200);
  assert.equal(app.sim.heard.length, 1);
});

test('hands-free: a loud constant noise is sent once at most, then ignored', async () => {
  const app = await page({ transcript: '' });                          // speech to text hears no words in it
  await app.sound(0.05, 40000);
  assert.ok(app.sim.heard.length <= 1, `sent ${app.sim.heard.length} times`);
});

test('hands-free: Bob does not listen to himself, nor while paused', async () => {
  const app = await page();
  app.run("speak('This is a long sentence that Bob is saying out loud right now, so the mic must ignore it.')");
  await app.sound(0.1, 1500);                                          // his own voice in the mic
  assert.equal(app.sim.heard.length, 0);
  app.run('stopSpeaking()');
  await app.sound(0.003, 1000);
  app.run('paused = true');
  await app.sound(0.1, 1500);
  await app.sound(0.003, 1200);
  assert.equal(app.sim.heard.length, 0);
  app.run('paused = false');
  await app.sound(0.1, 1500);
  await app.sound(0.003, 1200);
  assert.equal(app.sim.heard.length, 1);
});

test('hands-free: in the build, "next step" said aloud moves to the next step', async () => {
  const app = await page({ transcript: 'Next step.' });
  app.run("setPhase('build'); i = 0;");
  await app.sound(0.08, 1000);
  await app.sound(0.003, 1200);
  assert.equal(app.sim.heard.length, 1);
  assert.equal(app.run('i'), 1);
});

test('hands-free: one sentence is one brain turn, and Bob waits for the answer to his question', async () => {
  const said = ['I want to build a biped', 'from my phone'];
  const app = await page({
    transcript: () => said[app.sim.heard.length - 1],
    ask: async ({ text }) => ({ say: /biped/.test(text) ? 'A biped! Should it walk on its own, or do you steer it from your phone?' : 'Phone it is.', phase: 'plan' }),
  });
  await app.sound(0.08, 1500);
  await app.sound(0.003, 1200);                                        // the maker stops; Bob starts answering
  assert.deepEqual(app.sim.asked, ['I want to build a biped']);
  assert.match(app.elements.get('line').textContent, /biped/);
  await app.sound(0.1, 2000);                                          // Bob's question, picked up by the mic
  await app.sound(0.003, 300);                                         // and its echo dies down
  assert.equal(app.sim.asked.length, 1, 'Bob answered his own question');
  for (let k = 0; k < 100; k++) await app.sound(0.003, 50);            // Bob finishes his line (simulated voice)
  await app.sound(0.08, 1200);                                         // the maker answers
  await app.sound(0.003, 1200);
  assert.deepEqual(app.sim.asked, ['I want to build a biped', 'from my phone']);
});

test('before you start: the build waits for the maker to say ready, after hearing tools and safety', async () => {
  const app = await page();
  app.run("plan = { title: 'Rover', parts: ['m3-screw', 'battery-pack', 'raspberry-pi-5'] }; setPhase('inventory');");
  app.run("apply({ inventory: { seen: [], missing: ['jumper'] }, phase: 'inventory', say: '' })");
  app.run("apply({ say: 'Unplug the battery.', phase: 'build', action: 'show_step' })");
  assert.equal(app.run('phase'), 'inventory');                         // held
  const seen = app.elements.get('seen').textContent;
  assert.match(seen, /Missing: jumper/);
  assert.match(seen, /Phillips screwdriver/);
  assert.match(seen, /battery unplugged/);
  assert.equal(app.elements.get('primary-action').textContent, 'I’m ready');
  const input = app.elements.get('ask-input'), form = app.elements.get('ask');
  input.value = 'Okay, I am ready.'; form.requestSubmit();
  assert.equal(app.run('phase'), 'build');
  assert.equal(app.elements.get('step').textContent, 'Unplug the battery.');
  app.run("apply({ say: 'Next one.', phase: 'build', action: 'next_step' })");   // asked once per plan
  assert.equal(app.run('phase'), 'build');
});

const WINDOWS_WITH_CAMO = [
  { deviceId: 'default', label: 'Default - Microphone (Camo)', dead: true },
  { deviceId: 'communications', label: 'Communications - Microphone (Camo)', dead: true },
  { deviceId: 'amd', label: 'Microphone Array (AMD Audio Device)' },
  { deviceId: 'camo', label: 'Microphone (Camo)', dead: true },
];

test('mic: a virtual default (Camo) is skipped for the real built-in mic, and speech gets through', async () => {
  const app = await page({ mics: WINDOWS_WITH_CAMO });
  assert.deepEqual(app.sim.opened, ['Microphone Array (AMD Audio Device)']);
  await app.sound(0.03, 1200);                                         // a normal speaking voice on a laptop mic
  await app.sound(0.002, 1200);
  assert.equal(app.sim.heard.length, 1);
});

test('mic: if the chosen mic sends only silence, Bob moves to the next one by himself', async () => {
  const mics = [{ deviceId: 'brio', label: 'Logitech BRIO', dead: true }, { deviceId: 'amd', label: 'Microphone Array (AMD Audio Device)' }];
  const app = await page({ mics });
  assert.equal(app.sim.opened[0], 'Logitech BRIO');
  await app.sound(0.002, 3500);                                        // a quiet room, but the Brio sends exact silence
  assert.equal(app.sim.opened.at(-1), 'Microphone Array (AMD Audio Device)');
  assert.match(app.elements.get('seen').textContent, /listening with Microphone Array/);
  await app.sound(0.03, 1200);
  await app.sound(0.002, 1200);
  assert.equal(app.sim.heard.length, 1);
});

test('mic: quiet speech on a laptop mic (RMS 0.015) is still heard', async () => {
  const app = await page();
  await app.sound(0.015, 1500);
  await app.sound(0.001, 1200);
  assert.equal(app.sim.heard.length, 1);
});

test('noisy room: chatter in the background stops counting, while a person at the mic is heard', async () => {
  const app = await page({ transcript: '' });                          // count what is sent, not the replies
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let k = 0; k < 400; k++) await app.sound(0.008 + rnd() * 0.022, 50);   // 20 s of hackathon chatter
  const fromChatter = app.sim.heard.length;
  assert.ok(fromChatter <= 1, `chatter was sent ${fromChatter} times`);
  for (let k = 0; k < 30; k++) await app.sound(0.08 + rnd() * 0.05, 50);        // the maker talks at the mic
  for (let k = 0; k < 30; k++) await app.sound(0.008 + rnd() * 0.022, 50);      // and stops; the chatter goes on
  assert.equal(app.sim.heard.length, fromChatter + 1);
});

test('noisy room, worst case: chatter that transcribes as words is still not sent over and over', async () => {
  const app = await page({ transcript: 'so then we went to the', ask: async () => ({ say: 'Okay.', phase: 'plan' }) });
  let seed = 11; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let k = 0; k < 600; k++) await app.sound(0.008 + rnd() * 0.022, 50);   // 30 s of chatter
  assert.ok(app.sim.heard.length <= 2, `chatter was sent ${app.sim.heard.length} times in 30 s`);
});

test('push-to-talk while Bob is thinking: the words stay in the box instead of vanishing', async () => {
  const app = await page({ transcript: 'use the blue wheels', ask: async () => ({ say: 'Okay.', phase: 'plan' }) });
  app.run('thinking = true');
  await app.run('startTalking()');
  app.sim.clock += 1000;
  app.run('stopTalking()');
  for (let k = 0; k < 5; k++) await new Promise((r) => setImmediate(r));
  assert.equal(app.sim.heard.length, 1);
  assert.equal(app.sim.asked.length, 0);
  assert.equal(app.elements.get('ask-input').value, 'use the blue wheels');
  assert.equal(app.elements.get('ask-send').disabled, false);
  assert.match(app.elements.get('seen').textContent, /still thinking/);
});

// Layout advice before step 1: positions are the tracker's (x, y of the frame; w, h as fractions of its width).
const PI = (x, y) => ({ id: 'raspberry-pi-4', label: 'Raspberry Pi', x, y, angle: 0, w: 0.085, h: 0.056, measured: true });
const PCA = (x, y) => ({ id: 'pca9685', label: 'servo driver', x, y, angle: 90, w: 0.062, h: 0.025, measured: true });
const SERVO = (x, y) => ({ id: 'mg996r', label: 'servo', x, y, angle: 0, w: 0.054, h: 0.02, measured: true });
const WIRING = [{ id: 'sda', say: 'Jumper SDA.', scene: { part: 'jumper-ff', from: 'raspberry-pi-4:3', target: 'pca9685:SDA' } },
  { id: 'ch0', say: 'Plug the servo onto channel 0.', scene: { part: 'mg996r', target: 'pca9685:ch0-PWM', from: 'mg996r:signal' } }];
async function laidOut(seen) {
  const app = await page();
  app.run(`plan = { title: 'Pan head', parts: ['raspberry-pi-4', 'pca9685', 'mg996r'], steps: ${JSON.stringify(WIRING)} }; steps = plan.steps; setPhase('inventory');`);
  app.run(`apply({ inventory: { seen: ${JSON.stringify(seen)}, missing: [], scale: { mmPerFrameWidth: 1000 } }, phase: 'inventory', say: '' })`);
  return app;
}

test('layout: parts laid out well for the wiring get no advice', async () => {
  const app = await laidOut([PI(0.35, 0.5), PCA(0.5, 0.5), SERVO(0.62, 0.5)]);
  assert.equal(app.run('layoutAdvice().tips.length'), 0);
});

test('layout: two parts on top of each other, and a part too far for its jumpers, are pointed out; keeping them is offered', async () => {
  const app = await laidOut([PI(0.08, 0.5), PCA(0.6, 0.5), SERVO(0.62, 0.5)]);
  const { tips, note } = app.run('layoutAdvice()');
  assert.match(tips[0], /servo driver is partly on top of your servo/);
  assert.match(tips[1], /Raspberry Pi is about 4\d centimeters from your servo driver/);
  assert.match(tips[tips.length - 1], /keep them where they are/);
  assert.match(note, /Layout: .*\(or keep it as is\)/);
  app.run("apply({ say: 'First, jumper SDA.', phase: 'build', action: 'show_step' })");     // Before you start says it
  assert.match(app.elements.get('seen').textContent, /Layout: servo driver and servo too close/);
});

test('layout: servo leads are 30 cm, so a servo can sit farther from the driver than a jumper reaches', async () => {
  const app = await laidOut([PI(0.4, 0.5), PCA(0.55, 0.5), SERVO(0.78, 0.5)]);   // servo ~20 cm from the driver
  assert.equal(app.run('layoutAdvice().tips.length'), 0);
});

test('layout: a part at the edge of the camera view, and no scale yet: no distances guessed', async () => {
  const app = await page();
  app.run(`steps = ${JSON.stringify(WIRING)}; apply({ inventory: { seen: ${JSON.stringify([PI(0.03, 0.5), PCA(0.9, 0.5)])}, missing: [] }, phase: 'inventory', say: '' })`);
  const { tips } = app.run('layoutAdvice()');
  assert.equal(tips.length, 2);
  assert.match(tips[0], /Raspberry Pi is at the edge of what I can see/);
});
