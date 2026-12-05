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
    setAttribute() {}, addEventListener() {}, async play() {},
    replaceChildren(...children) { this.options = children; this.value = children.find(c => c.selected)?.value || ''; },
  });
  const track = { readyState: 'live', muted: false, stop() { this.readyState = 'ended'; },
    getSettings: () => ({ deviceId: 'brio' }) };
  const stream = { getTracks: () => [track], getVideoTracks: () => [track] };
  const devices = { enumerateDevices: async () => [{ kind: 'videoinput', deviceId: 'brio', label: 'Logitech Brio' }],
    getUserMedia: async () => stream, ...options.devices };
  const context = vm.createContext({
    document: {
      getElementById(id) { if (!elements.has(id)) elements.set(id, element()); return elements.get(id); },
      createElement: tag => tag === 'canvas'
        ? { getContext: () => ({ drawImage() {} }), toDataURL: () => 'data:image/jpeg;base64,/9j/2Q==' }
        : element(),
    },
    navigator: { mediaDevices: devices }, localStorage: {},
    window: { addEventListener() {}, bob: {
      status: async () => ({ vision: false, voice: false }), steps: async () => steps,
      speak: async () => ({ audio: null, simulated: true }),
      look: options.look || (async () => ({ seen: 'Demo mode: sample bracket.', ask: 'Can you show the holes?', simulated: true })),
    } },
  });
  await vm.runInContext(fs.readFileSync(path.join(__dirname, 'app.js'), 'utf8'), context);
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
