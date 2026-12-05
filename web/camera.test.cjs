// Run with: node --test web/camera.test.cjs
// Exercises the actual page logic with controllable media and IPC failures.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const steps = require('../demo/steps.json');

async function page(options = {}) {
  const elements = new Map();
  const element = () => ({
    textContent: '', value: '', disabled: false, readyState: 2, videoWidth: 1920, videoHeight: 1080,
    style: {}, attributes: {}, listeners: {},
    setAttribute(name, value) { this.attributes[name] = value; },
    addEventListener(name, fn) { (this.listeners[name] ??= []).push(fn); },
    click() { if (this.disabled) return; for (const fn of this.listeners.click || []) fn(); this.onclick?.(); },
    async play() {},
    replaceChildren(...children) { this.options = children; this.value = children.find(c => c.selected)?.value || ''; },
  });
  const track = { readyState: 'live', muted: false, stop() { this.readyState = 'ended'; },
    getSettings: () => ({ deviceId: 'brio' }) };
  const stream = { getTracks: () => [track], getVideoTracks: () => [track] };
  const devices = { enumerateDevices: async () => [{ kind: 'videoinput', deviceId: 'brio', label: 'Logitech Brio' }],
    getUserMedia: async () => stream, ...options.devices };
  const context = vm.createContext({
    setTimeout: options.setTimeout,
    document: {
      body: element(),
      getElementById(id) { if (!elements.has(id)) elements.set(id, element()); return elements.get(id); },
      createElement: tag => tag === 'canvas'
        ? { getContext: () => ({ drawImage() {} }), toDataURL: () => 'data:image/jpeg;base64,/9j/2Q==' }
        : element(),
    },
    navigator: { mediaDevices: devices }, localStorage: options.storage || {},
    window: { addEventListener() {}, bob: {
      status: async () => ({ vision: false, voice: false }), steps: async () => steps,
      speak: options.speak || (async () => ({ audio: null, simulated: true })),
      look: options.look || (async () => ({ seen: 'Demo mode: sample bracket.', ask: 'Can you show the holes?', simulated: true })),
    } },
  });
  await vm.runInContext(fs.readFileSync(path.join(__dirname, 'app.js'), 'utf8'), context);
  elements.get('look').textContent = 'Look';
  return { run: code => vm.runInContext(code, context), track, stream, devices, elements };
}

test('media errors leave controls usable and demo guidance available', async () => {
  for (const name of ['NotAllowedError', 'NotFoundError', 'NotReadableError', 'OverconstrainedError']) {
    const app = await page({ devices: { getUserMedia: async () => { throw { name }; } } });
    await app.run('toggleCamera()');
    assert.equal(app.run('stream'), null);
    assert.equal(app.elements.get('cam-toggle').disabled, false);
    assert.match(app.elements.get('camera-status').textContent, /Demo mode/);
    await app.run('lookAtWorkbench()');
    assert.match(app.elements.get('seen').textContent, /show the holes/);
  }
});

test('enumeration failure does not prevent loading the guided build', async () => {
  const app = await page({ devices: { enumerateDevices: async () => { throw Error('unavailable'); } } });
  assert.equal(app.elements.get('step').textContent, steps[0].say);
  await app.run('lookAtWorkbench()');
  assert.equal(app.elements.get('look').disabled, false);
});

test('camera interruption invalidates pending observations and survives a render', async () => {
  let resolve;
  const app = await page({ look: () => new Promise(done => { resolve = done; }) });
  await app.run('toggleCamera()');
  const pending = app.run('lookAtWorkbench()');
  app.track.muted = true;
  app.track.onmute();
  app.run('render()');
  assert.match(app.elements.get('camera-status').textContent, /interrupted/);
  resolve({ seen: 'Old frame', confident: true, simulated: false });
  await pending;
  assert.doesNotMatch(app.elements.get('seen').textContent, /Old frame/);
  assert.match(app.elements.get('seen').textContent, /fresh observation/);
  app.track.muted = false;
  app.track.onunmute();
  assert.match(app.elements.get('camera-status').textContent, /Camera on/);
});

test('unplugging the active camera releases the preview and permits retry', async () => {
  const app = await page();
  await app.run('toggleCamera()');
  app.track.readyState = 'ended';
  app.track.onended();
  assert.equal(app.run('stream'), null);
  assert.equal(app.elements.get('camera').srcObject, null);
  assert.match(app.elements.get('camera-status').textContent, /disconnected/);
  app.track.readyState = 'live';
  await app.run('toggleCamera()');
  assert.ok(app.run('stream'));
  app.run('stopCamera()');
  assert.equal(app.track.readyState, 'ended');
});

test('failed vision IPC releases Look and preserves the current instruction', async () => {
  const app = await page({ look: async () => { throw Error('unavailable'); } });
  await app.run('lookAtWorkbench()');
  assert.equal(app.elements.get('look').disabled, false);
  assert.equal(app.elements.get('step').textContent, steps[0].say);
  assert.match(app.elements.get('mode').textContent, /Demo mode/);
});

test('Look shows progress, blocks duplicate requests, and restores its label', async () => {
  let finish, calls = 0;
  const app = await page({ look: () => { calls++; return new Promise(done => { finish = done; }); } });
  const pending = app.run('lookAtWorkbench()');
  assert.equal(app.elements.get('look').textContent, 'Checking…');
  assert.equal(app.elements.get('look').attributes['aria-busy'], 'true');
  await app.run('lookAtWorkbench()');
  assert.equal(calls, 1);
  finish({ seen: 'Sample scene', simulated: true });
  await pending;
  assert.equal(app.elements.get('look').textContent, 'Look');
  assert.equal(app.elements.get('look').attributes['aria-busy'], 'false');
});

test('pausing or replacing a plan discards a pending result, including after resume', async () => {
  for (const action of [
    '$("pause").click()',
    '$("pause").click(); $("pause").click()',
    'steps = steps.map(s => ({...s, check: "a new plan"}))',
    'setPhase("layout")',
  ]) {
    let finish;
    const app = await page({ look: () => new Promise(done => { finish = done; }) });
    const pending = app.run('lookAtWorkbench()');
    app.run(action);
    finish({ seen: 'An obsolete result', ask: 'An obsolete question', simulated: false });
    await pending;
    assert.doesNotMatch(app.elements.get('seen').textContent, /obsolete/);
    assert.equal(app.elements.get('look').textContent, 'Look');
  }
});

test('a warming camera offers guidance instead of analyzing a missing frame', async () => {
  let calls = 0;
  const app = await page({ look: async () => { calls++; } });
  await app.run('toggleCamera()');
  app.elements.get('camera').readyState = 0;
  const result = await app.run('lookAtWorkbench()');
  assert.match(result.ask, /preview/);
  assert.equal(calls, 0);
  assert.equal(app.elements.get('camera').style.objectFit, 'contain');
});

test('paused guidance never starts a vision request', async () => {
  let calls = 0;
  const app = await page({ look: async () => { calls++; } });
  app.elements.get('pause').click();
  await app.run('lookAtWorkbench()');
  assert.equal(calls, 0);
});

test('pause and resume during the mascot delay cannot speak an old observation', async () => {
  const timers = [], spoken = [];
  const app = await page({
    setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
    speak: async ({ text }) => { spoken.push(text); return { audio: null, simulated: true }; },
  });
  const pending = app.run('look()');
  await Promise.resolve();
  app.elements.get('pause').click();
  app.elements.get('pause').click();
  for (const timer of timers.filter(t => t.ms === 700)) timer.fn();
  await pending;
  assert.ok(!spoken.includes('Can you show the holes?'));
});

test('a removed saved camera does not prevent selecting the external webcam', async () => {
  let permission = false;
  const picked = [];
  const app = await page({ storage: { cam: 'removed-camera' }, devices: {
    enumerateDevices: async () => [
      { kind: 'videoinput', deviceId: 'laptop', label: permission ? 'Integrated Camera' : '' },
      { kind: 'videoinput', deviceId: 'brio', label: permission ? 'Logitech Brio' : '' },
    ],
  } });
  app.devices.getUserMedia = async ({ video }) => {
    const id = video.deviceId.exact;
    picked.push(id);
    permission = true;
    app.track.readyState = 'live';
    app.track.getSettings = () => ({ deviceId: id });
    return app.stream;
  };
  await app.run('toggleCamera()');
  assert.deepEqual(picked, ['laptop', 'brio']);
  assert.equal(app.elements.get('cam-pick').value, 'brio');
});
