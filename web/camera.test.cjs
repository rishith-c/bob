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
  const canvases = [];
  const events = [];
  const placements = [];
  const element = () => ({
    textContent: '', value: '', disabled: false, readyState: 2, videoWidth: 1920, videoHeight: 1080,
    style: {}, attributes: {}, listeners: {},
    setAttribute(name, value) { this.attributes[name] = value; },
    addEventListener(name, fn) { (this.listeners[name] ??= []).push(fn); },
    click() { if (this.disabled) return; for (const fn of this.listeners.click || []) fn(); this.onclick?.(); },
    async play() {},
    replaceChildren(...children) { this.options = children; this.value = children.find(c => c.selected)?.value || ''; },
    ...(options.frames && { requestVideoFrameCallback(fn) { options.frames.push(fn); } }),
  });
  const track = { readyState: 'live', muted: false, stop() { this.readyState = 'ended'; },
    getSettings: () => ({ deviceId: 'brio' }) };
  const stream = { getTracks: () => [track], getVideoTracks: () => [track] };
  const devices = { enumerateDevices: async () => [{ kind: 'videoinput', deviceId: 'brio', label: 'Logitech Brio' }],
    getUserMedia: async () => stream, ...options.devices };
  const context = vm.createContext({
    setTimeout: options.setTimeout,
    fetch: options.fetch,
    Worker: options.Worker,
    VideoFrame: options.VideoFrame || class { close() {} },
    CustomEvent: class { constructor(type, { detail }) { this.type = type; this.detail = detail; } },
    document: {
      body: element(),
      getElementById(id) { if (!elements.has(id)) elements.set(id, element()); return elements.get(id); },
      createElement: tag => {
        if (tag !== 'canvas') return element();
        const canvas = { getContext: () => ({ drawImage() {} }),
          toDataURL: (mime, quality) => options.encodeJpeg ? options.encodeJpeg(quality) : 'data:image/jpeg;base64,/9j/2Q==' };
        canvases.push(canvas);
        return canvas;
      },
    },
    navigator: { mediaDevices: devices }, localStorage: options.storage || {},
    window: { addEventListener() {}, dispatchEvent(event) { events.push(event); return true; },
      bobTwin: { setPhase() {}, showCapture() {}, flyIn() {}, playStep() {}, placeParts(...args) { placements.push(args); } }, bob: {
      status: async () => ({ vision: false, voice: false }), steps: async () => steps,
      speak: options.speak || (async () => ({ audio: null, simulated: true })),
      look: options.look || (async () => ({ seen: 'Demo mode: sample bracket.', ask: 'Can you show the holes?', simulated: true })),
      ask: options.ask,
      spot: options.spot,
      flash: options.flash,
      boards: options.boards,
    } },
  });
  await vm.runInContext(fs.readFileSync(path.join(__dirname, 'app.js'), 'utf8'), context);
  elements.get('look').textContent = 'Look';
  return { run: code => vm.runInContext(code, context), track, stream, devices, elements, canvases, events, placements };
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

test('sample bench is explicitly labeled, leaves the camera off, and can expand', async () => {
  const app = await page();
  app.elements.get('vision-demo').click();
  assert.equal(app.run('stream'), null);
  assert.equal(app.run('frame()'), null);
  assert.equal(app.elements.get('live').dataset.visionSource, 'sample');
  assert.equal(app.elements.get('vision-sample').hidden, false);
  assert.equal(app.elements.get('vision-source').attributes['aria-label'], 'Sample bench, camera off');
  app.run('plan = {parts:["raspberry-pi-5"]}; showSampleBench()');
  assert.match(app.elements.get('vision-sample').src, /overhead-sample-pi\.jpg$/);
  app.elements.get('vision-expand').click();
  assert.equal(app.elements.get('vision-expand').attributes['aria-expanded'], 'true');
  await app.run('toggleCamera()');
  assert.equal(app.elements.get('live').dataset.visionSource, 'live');
  assert.equal(app.elements.get('vision-sample').hidden, true);
});

test('Brio capture requests 4K and keeps a bounded 2560-pixel frame for zoom', async () => {
  const app = await page();
  let constraints;
  app.devices.getUserMedia = async req => { constraints = req; return app.stream; };
  app.elements.get('camera').videoWidth = 3840;
  app.elements.get('camera').videoHeight = 2160;
  await app.run('toggleCamera()');
  app.run('frame()');
  assert.equal(constraints.video.width.ideal, 3840);
  assert.deepEqual([app.canvases.at(-1).width, app.canvases.at(-1).height], [2560, 1440]);
});

test('oversized frames reduce JPEG quality and never cross the vision upload limit', async () => {
  const qualities = [];
  const app = await page({ encodeJpeg: quality => {
    qualities.push(quality);
    return 'data:image/jpeg;base64,' + (quality > 0.5 ? 'A'.repeat(6 * 1024 * 1024) : '/9j/2Q==');
  } });
  await app.run('toggleCamera()');
  assert.equal(app.run('frame()'), '/9j/2Q==');
  assert.deepEqual(qualities, [0.85, 0.7, 0.5]);
});

test('uncertain automatic check holds the step and a second Next explicitly overrides', async () => {
  let calls = 0;
  const app = await page({ look: async () => { calls++; return { seen: 'The bracket is obscured.',
    confident: false, ask: 'Can you show the holes?', simulated: false }; } });
  await app.run('toggleCamera()');
  app.run('setPhase("build"); i = 2');
  await app.run('nextStep()');
  assert.equal(app.run('i'), 2);
  assert.match(app.elements.get('seen').textContent, /show the holes/);
  assert.equal(app.elements.get('next').textContent, 'Continue anyway');
  await app.run('nextStep()');
  assert.equal(app.run('i'), 3);
  assert.equal(calls, 1);
  assert.equal(app.elements.get('next').textContent, 'Next');
});

test('a stalled vision call times out: the step holds, Continue anyway works, and the late answer is dropped', async () => {
  let deadline = null, answer;
  const app = await page({
    setTimeout: (fn, ms) => { if (ms === 25000) deadline = fn; return 0; },
    look: () => new Promise((resolve) => { answer = resolve; }) });
  await app.run('toggleCamera()');
  app.run('setPhase("build"); i = 2');
  const mode = app.elements.get('mode').textContent;
  const checking = app.run('nextStep()');
  await new Promise((r) => setImmediate(r));
  assert.equal(app.elements.get('next').textContent, 'Checking…');
  assert.ok(deadline, 'the look has a deadline');
  deadline();
  await checking;
  assert.equal(app.run('i'), 2);
  assert.match(app.elements.get('seen').textContent, /clear look in time/);
  assert.equal(app.elements.get('next').textContent, 'Continue anyway');
  assert.equal(app.elements.get('mode').textContent, mode, 'a timeout is not reported as demo mode');
  answer({ seen: 'Both holes face up.', confident: true, ask: '', simulated: false });
  await new Promise((r) => setImmediate(r));
  assert.equal(app.run('i'), 2, 'a late answer never advances the step');
  await app.run('nextStep()');
  assert.equal(app.run('i'), 3);
});

test('clear visual check advances only after maker Next, while skip bypasses the request', async () => {
  for (const skip of [false, true]) {
    let calls = 0;
    const app = await page({ look: async () => { calls++; return {
      seen: 'Both holes face up.', confident: true, ask: '', simulated: false }; } });
    await app.run('toggleCamera()');
    app.run('setPhase("build"); i = 2');
    assert.equal(app.run('i'), 2);
    await app.run(skip ? 'nextStep({skip:true})' : 'nextStep()');
    assert.equal(app.run('i'), 3);
    assert.equal(calls, skip ? 0 : 1);
  }
});

test('pause and camera changes during an automatic check never advance the step', async () => {
  for (const action of ['$("pause").click()', 'stopCamera()']) {
    let finish;
    const app = await page({ look: () => new Promise(resolve => { finish = resolve; }) });
    await app.run('toggleCamera()');
    app.run('setPhase("build"); i = 2');
    const pending = app.run('nextStep()');
    assert.equal(app.elements.get('next').disabled, true);
    app.run(action);
    finish({ seen: 'Old frame', confident: true, ask: '', simulated: false });
    await pending;
    assert.equal(app.run('i'), 2);
  }
});

test('power isolation always relies on the maker and does not start a camera check', async () => {
  let calls = 0;
  const app = await page({ look: async () => { calls++; } });
  await app.run('toggleCamera()');
  app.run('setPhase("build"); i = 0');
  await app.run('nextStep()');
  assert.equal(app.run('i'), 1);
  assert.equal(calls, 0);
});

test('valid observations hand the focus box to the UI without exposing the frame', async () => {
  const zoom = { x: 0.2, y: 0.3, w: 0.25, h: 0.2 };
  const app = await page({ look: async () => ({ seen: 'Bracket.', confident: false,
    ask: 'Can you show the holes?', simulated: false, zoom }) });
  await app.run('toggleCamera()');
  await app.run('lookAtWorkbench()');
  const event = app.events.find(e => e.type === 'bob:vision-result');
  assert.deepEqual(event.detail.zoom, zoom);
  assert.equal(event.detail.source, 'camera');
  assert.equal(event.detail.stepId, steps[0].id);
  assert.equal(event.detail.image, undefined);
});

test('a fresh manual Look clears an old override so the next step is checked again', async () => {
  let calls = 0;
  const app = await page({ look: async () => { calls++; return { seen: 'Bracket partly visible.',
    confident: false, ask: 'Can you turn it?', simulated: false }; } });
  await app.run('toggleCamera()');
  app.run('setPhase("build"); i = 2');
  await app.run('nextStep()');
  assert.equal(app.elements.get('next').textContent, 'Continue anyway');
  await app.run('lookAtWorkbench()');
  assert.equal(app.elements.get('next').textContent, 'Next');
  await app.run('nextStep()');
  assert.equal(app.run('i'), 2);
  assert.equal(calls, 3);
});

test('explicit sample build follows the full flow without invoking the model or camera', async () => {
  let calls = 0;
  const app = await page({ ask: async () => { calls++; throw Error('must stay local'); },
    devices: { getUserMedia: async () => { throw Error('must not request camera'); } } });
  app.elements.get('vision-demo-start').click();
  assert.equal(app.run('phase'), 'layout');
  assert.equal(app.run('stream'), null);
  assert.equal(app.elements.get('live').dataset.visionSource, 'sample');
  await app.run('brain({image:"sample"}).then(r=>apply(r,true))');
  assert.equal(app.run('phase'), 'inventory');
  await app.run('talk("Start building")');
  await app.run('confirmBefore()');                    // "Before you start" (#11): the maker says ready
  assert.equal(app.run('phase'), 'build');
  await app.run('nextStep()');
  assert.equal(app.run('i'), 1);
  assert.equal(calls, 0);
});

test('skipping a sample step requires three new confirmations before shorter hints', async () => {
  const app = await page();
  app.elements.get('vision-demo-start').click();
  await app.run('brain({image:"sample"}).then(r=>apply(r,true))');
  await app.run('talk("Start building")');
  await app.run('confirmBefore()');
  await app.run('nextStep({skip:true})');
  await app.run('nextStep()');
  await app.run('nextStep()');
  assert.equal(app.elements.get('step').textContent, steps[3].say);
  await app.run('nextStep()');
  assert.equal(app.elements.get('step').textContent, steps[4].short);
});

test('late inventory cannot change the plan or twin after pause or camera shutdown', async () => {
  for (const action of ['$("pause").click()', 'stopCamera()']) {
    let finish;
    const app = await page({ ask: () => new Promise(resolve => { finish = resolve; }),
      setTimeout: (fn, ms) => { if (ms === 700) fn(); return 0; } });
    await app.run('toggleCamera()');
    app.run('setPhase("layout")');
    const pending = app.run('runInventory()');
    app.run(action);
    finish({ say: 'Late inventory', phase: 'inventory', simulated: false, inventory: { seen: [{ id: 'old-part' }] } });
    await pending;
    assert.equal(app.run('phase'), 'layout');
    assert.equal(app.run('thinking'), false);
    assert.equal(app.run('lastSeen'), null);
    assert.equal(app.placements.length, 0);
  }
});

function workers() {
  const instances = [];
  class FakeWorker {
    constructor() { instances.push(this); }
    postMessage() {}
    terminate() { this.terminated = true; }
  }
  return { instances, Worker: FakeWorker };
}

test('tracking from an old inventory or camera session is discarded', async () => {
  for (const action of ['lastSeen = [{id:"new-part"}]; trackReset()', 'stopCamera()']) {
    const pool = workers();
    const app = await page({ Worker: pool.Worker });
    await app.run('toggleCamera()');
    app.run('setPhase("inventory"); lastSeen = [{id:"initial-part"}]');
    const pending = app.run('trackTick()');
    app.run(action);
    pool.instances[0].onmessage({ data: { seen: [{ id: 'stale-part' }] } });
    await pending;
    assert.notEqual(app.run('lastSeen[0].id'), 'stale-part');
    assert.equal(app.placements.length, 0);
    assert.equal(app.run('trackBusy'), false);
  }
});

test('crashed tracking worker is replaced and the next tick can succeed', async () => {
  const pool = workers();
  const app = await page({ Worker: pool.Worker });
  await app.run('toggleCamera()');
  app.run('setPhase("inventory"); lastSeen = [{id:"initial-part"}]');
  const failed = app.run('trackTick()');
  pool.instances[0].onerror();
  await failed;
  assert.equal(pool.instances[0].terminated, true);
  assert.equal(app.run('trackBusy'), false);
  const retry = app.run('trackTick()');
  pool.instances[1].onmessage({ data: { seen: [{ id: 'fresh-part' }] } });
  await retry;
  assert.equal(app.run('lastSeen[0].id'), 'fresh-part');
});

test('silent tracking worker times out instead of locking tracking forever', async () => {
  const pool = workers(), timers = [];
  const app = await page({ Worker: pool.Worker, setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; } });
  await app.run('toggleCamera()');
  app.run('setPhase("inventory"); lastSeen = [{id:"initial-part"}]');
  const pending = app.run('trackTick()');
  timers.find(t => t.ms === 3000).fn();
  await pending;
  assert.equal(app.run('trackBusy'), false);
  assert.equal(pool.instances[0].terminated, true);
});

test('late new-part recognition cannot add parts after the maker pauses', async () => {
  let finish;
  const app = await page({ spot: () => new Promise(resolve => { finish = resolve; }) });
  await app.run('toggleCamera()');
  app.run('setPhase("inventory"); lastSeen = [{id:"initial-part"}]');
  const pending = app.run('spot({x:0.2,y:0.2,w:0.1,h:0.1})');
  app.elements.get('pause').click();
  finish({ part: { id: 'late-part' }, say: 'New part.' });
  await pending;
  assert.equal(app.run('lastSeen.length'), 1);
  assert.equal(app.placements.length, 0);
});


test('late camera permission cannot replace a sample bench or turn the camera back on', async () => {
  for (const action of ['showSampleBench()', 'stopCamera()']) {
    let acquire;
    const app = await page({ devices: { getUserMedia: () => new Promise(resolve => { acquire = resolve; }) } });
    const pending = app.run('toggleCamera()');
    app.run(action);
    acquire(app.stream);
    await pending;
    assert.equal(app.run('stream'), null);
    assert.equal(app.track.readyState, 'ended');
    assert.equal(app.elements.get('cam-toggle').disabled, false);
    if (action === 'showSampleBench()') assert.equal(app.elements.get('live').dataset.visionSource, 'sample');
  }
});

test('late permission rejection preserves the maker’s sample choice', async () => {
  let reject;
  const app = await page({ devices: { getUserMedia: () => new Promise((_, fail) => { reject = fail; }) } });
  const pending = app.run('toggleCamera()');
  app.run('showSampleBench()');
  reject({ name: 'NotAllowedError' });
  await pending;
  assert.match(app.elements.get('camera-status').textContent, /Sample workbench/);
  assert.equal(app.run('cameraIssue'), null);
});

test('worker cleanup exceptions and unreadable messages release tracking for retry', async () => {
  const pool = workers();
  const app = await page({ Worker: pool.Worker, VideoFrame: class { close() { throw Error('detached'); } } });
  await app.run('toggleCamera()');
  app.run('setPhase("inventory"); lastSeen = [{id:"initial-part"}]');
  const pending = app.run('trackTick()');
  pool.instances[0].onmessageerror();
  await pending;
  assert.equal(app.run('trackBusy'), false);
  assert.equal(pool.instances[0].terminated, true);
  const retry = app.run('trackTick()');
  pool.instances[1].onmessage({ data: { seen: [{id:'recovered-part'}] } });
  await retry;
  assert.equal(app.run('lastSeen[0].id'), 'recovered-part');
});

test('automatic camera checks: a clear look moves Bob on by himself, an unsure look stays and asks once', async () => {
  let calls = 0;
  const app = await page({ ask: async () => { calls++; }, look: async () => ({ seen: 'Both bracket holes are visible.', confident: true, simulated: false }) });
  await app.run('toggleCamera()');
  app.run('setPhase("build"); i = 2; stopSpeaking(); render()');
  await app.run('autoCheck()');
  assert.equal(calls, 1);                              // "done, next step" went to the brain without a press on Next
  assert.doesNotMatch(app.elements.get('seen').textContent, /Choose Next/);

  let asks = 0;
  const unsure = await page({ ask: async () => { asks++; }, look: async () => ({ seen: 'One hole is hidden.', confident: false, ask: 'Turn the bracket so I can see both holes.', simulated: false }) });
  await unsure.run('toggleCamera()');
  unsure.run('setPhase("build"); i = 2; stopSpeaking(); render()');
  const instruction = unsure.elements.get('step').textContent;
  await unsure.run('autoCheck()');
  assert.equal(unsure.run('i'), 2);
  assert.equal(asks, 0);
  assert.match(unsure.elements.get('seen').textContent, /Turn the bracket/);
  assert.equal(unsure.elements.get('step').textContent, instruction);
});

test('a hands-free check that timed out is not reused: Next takes a fresh look', async () => {
  let deadline = null, calls = 0;
  const app = await page({
    setTimeout: (fn, ms) => { if (ms === 25000) deadline = fn; return 0; },
    look: () => { calls++; return calls === 1 ? new Promise(() => {})
      : Promise.resolve({ seen: 'Both bracket holes are visible.', confident: true, ask: '', simulated: false }); } });
  await app.run('toggleCamera()');
  app.run('setPhase("build"); i = 2; stopSpeaking(); render()');
  const auto = app.run('autoCheck()');
  await new Promise((r) => setImmediate(r));
  deadline();
  await auto;
  assert.equal(app.run('i'), 2);
  await app.run('nextStep()');
  assert.equal(calls, 2, 'Next looked again instead of reusing the timed-out check');
  assert.equal(app.run('i'), 3);
});

test('inventory and preflight use library names, with readable unknown-part ids', async () => {
  const app = await page({ fetch: async () => ({ ok: true, json: async () => [
    {id:'jumper-ff', label:'Female-to-female jumper wires'},
    {id:'raspberry-pi-5', name:'Raspberry Pi 5'},
  ] }) });
  await app.run('apply({say:"Parts checked",phase:"inventory", inventory:{seen:[], missing:["jumper-ff","raspberry-pi-5","custom-motor"]}},true)');
  assert.match(app.elements.get('seen').textContent, /Female-to-female jumper wires, Raspberry Pi 5, custom motor/);
  assert.equal(app.run('beforeList().missing.join(", ")'), 'Female-to-female jumper wires, Raspberry Pi 5, custom motor');
});

test('a failed library name lookup keeps inventory usable offline', async () => {
  const app = await page({ fetch: async () => { throw Error('offline'); } });
  await app.run('apply({say:"Parts checked",phase:"inventory", inventory:{seen:[], missing:["jumper-ff"]}},true)');
  assert.match(app.elements.get('seen').textContent, /Missing: female-to-female jumper wires/);
});

test('hands-free checks never inspect safety steps, including live-plan unplug instructions', async () => {
  for (const check of ['power', 'pipower', 'motorpower', 'live-unplug']) {
    let looks = 0, asks = 0;
    const app = await page({ look: async () => { looks++; }, ask: async () => { asks++; } });
    await app.run('toggleCamera()');
    app.run('setPhase("build"); stopSpeaking()');
    app.run(`steps = [{id:${JSON.stringify(check)}, say:"Disconnect power", check:"Unplug the supply (maker confirms)"}]; i=0`);
    await app.run('autoCheck()');
    assert.equal(looks, 0);
    assert.equal(asks, 0);
    assert.equal(app.run('i'), 0);
  }
});

test('queued Next during hands-free checking cannot advance after camera change or pause/resume', async () => {
  for (const action of ['stopCamera()', '$("pause").click(); $("pause").click()']) {
    let finish, asks = 0;
    const app = await page({ look: () => new Promise(resolve => { finish = resolve; }), ask: async () => { asks++; } });
    await app.run('toggleCamera()');
    app.run('setPhase("build"); i=2; stopSpeaking()');
    const pending = app.run('autoCheck()');
    await app.run('nextStep()');
    app.run(action);
    finish({ seen:'Old picture', confident:true, ask:'', simulated:false });
    await pending;
    assert.equal(asks, 0);
    assert.equal(app.run('i'), 2);
    assert.equal(app.run('nextAfterAuto'), false);
  }
});

test('a program step: the card shows Bob\u2019s sketch, the maker presses Upload, and only a real upload passes the step', async () => {
  const code = { board: 'arduino:avr:uno', language: 'arduino', file: 'sweep.ino', source: '#include <Servo.h>\nServo s;', explain: 'It sweeps the horn.' };
  const results = [{ ok: false, reason: 'no-board', log: '' }, { ok: false, reason: 'compile', line: 'Line 2: expected a semicolon', log: '' }, { ok: true, port: '/dev/cu.usbmodem1', log: '' }];
  const sent = [];
  let asked = 0;
  const app = await page({ setTimeout, ask: async () => { asked++; return { say: '', phase: 'build', simulated: true }; },
    flash: async (req) => { sent.push(req); return results.shift(); } });
  app.run(`steps = [{ id: 'wire', say: 'Wire it.', check: 'wired', scene: {} }, { id: 'upload', say: 'Plug the Arduino in, then press Upload.', check: 'program uploaded (maker confirms)', scene: {}, code: ${JSON.stringify(code)} }, { id: 'power', say: 'Power on.', check: 'on', scene: {} }]; setPhase("build"); i = 0; showStep()`);
  assert.equal(app.elements.get('code-card').hidden, true);            // no program on this step: no card, no button
  assert.equal(app.elements.get('code-run').hidden, true);
  await app.run('runCode()');
  assert.equal(sent.length, 0);
  app.run('i = 1; showStep()');
  assert.equal(app.elements.get('code-card').hidden, false);
  assert.equal(app.elements.get('code-source').textContent, code.source);
  assert.equal(app.elements.get('code-run').textContent, 'Upload to Arduino');
  assert.equal(app.elements.get('seen').textContent, 'It sweeps the horn.');
  assert.equal(app.run('makerConfirms(steps[1])'), true);              // the camera never checks a program step
  await app.run('runCode()');                                          // nothing on USB
  assert.equal(JSON.stringify(sent[0]), JSON.stringify({ board: code.board, file: code.file, source: code.source }));
  assert.match(app.elements.get('seen').textContent, /Plug the Arduino into this computer/);
  assert.equal(app.run('i'), 1);
  await app.run('runCode()');                                          // it does not compile: Bob says the line, the step stays
  assert.match(app.elements.get('seen').textContent, /did not compile\. Line 2: expected a semicolon/);
  assert.equal(app.run('i'), 1);
  assert.equal(asked, 0);
  await app.run('runCode()');                                          // a real upload: the step passes by itself
  assert.equal(asked, 1);                                              // "done, next step" went to the brain
  assert.equal(app.run('flashing'), null);
  app.run('paused = true');
  await app.run('runCode()');                                          // paused: the button does nothing
  assert.equal(sent.length, 3);
});

test('Bob sends the program himself once the board is on USB, and tries again only after a replug', async () => {
  const code = { board: 'arduino:avr:uno', file: 'sweep.ino', source: 'void setup() {}\nvoid loop() {}', explain: 'It sweeps the horn.' };
  const results = [{ ok: false, reason: 'upload', log: '' }, { ok: true, port: '/dev/cu.usbmodem1', log: '' }];
  const sent = [];
  let ports = [];
  const app = await page({ setTimeout, ask: async () => ({ say: '', phase: 'build', simulated: true }),
    boards: async () => ports, flash: async (req) => { sent.push(req); return results.shift(); } });
  app.run(`steps = [{ id: 'upload', say: 'Plug the Arduino in.', check: 'program uploaded (maker confirms)', scene: {}, code: ${JSON.stringify(code)} }, { id: 'power', say: 'Power it.', check: 'on (maker confirms)', scene: {} }]; i = 0; setPhase('build'); stopSpeaking(); showStep(); stopSpeaking()`);
  await app.run('watchBoard()');                                       // nothing on USB: nothing sent
  assert.equal(sent.length, 0);
  ports = [{ port: '/dev/cu.usbmodem1', fqbn: 'arduino:avr:uno', name: 'Arduino Uno' }];
  await app.run('watchBoard()');                                       // the board is there: Bob uploads without a button
  assert.equal(sent.length, 1);
  assert.match(app.elements.get('seen').textContent, /did not reach the board/);
  await app.run('watchBoard()');                                       // a failed try is not repeated while it stays plugged in
  assert.equal(sent.length, 1);
  ports = [];
  await app.run('watchBoard()');                                       // unplugged
  ports = [{ port: '/dev/cu.usbmodem1', fqbn: null, name: null }];
  await app.run('watchBoard()');                                       // plugged back in: a fresh try, and the step passes
  assert.equal(sent.length, 2);
});

test('a board plugged in before the program step gets the program at once, and that step then passes by itself', async () => {
  const code = { board: 'esp32:esp32:esp32', file: 'sweep.ino', source: 'void setup() {}\nvoid loop() {}', explain: 'It sweeps the horn.' };
  const sent = [];
  let ports = [], asked = 0;
  const app = await page({ setTimeout, ask: async () => { asked++; return { say: '', phase: 'build', simulated: true }; },
    boards: async () => ports, flash: async (req) => { sent.push(req); return { ok: true, port: '/dev/cu.usbserial-10', log: '' }; } });
  app.run(`steps = [{ id: 'wire', say: 'Wire it.', check: 'wired', scene: {} }, { id: 'upload', say: 'Plug the ESP32 in.', check: 'program uploaded (maker confirms)', scene: {}, code: ${JSON.stringify(code)} }, { id: 'watch', say: 'Watch it.', check: 'sweeping', scene: {} }]; i = 0; setPhase('build'); stopSpeaking(); showStep(); stopSpeaking()`);
  await app.run('watchBoard()');
  assert.equal(sent.length, 0);                                        // nothing on USB yet
  ports = [{ port: '/dev/cu.usbserial-10', fqbn: null, name: null }];
  await app.run('watchBoard()');                                       // plugged in during the wiring step
  assert.equal(sent.length, 1);
  assert.equal(sent[0].board, 'esp32:esp32:esp32');
  assert.equal(app.run('i'), 0);                                       // the wiring step is still the maker's
  assert.equal(app.run('steps[1].uploaded'), true);
  await app.run('watchBoard()');
  assert.equal(sent.length, 1);                                        // not sent twice
  app.run('i = 1; showStep(); stopSpeaking()');
  await app.run('watchBoard()');                                       // on the program step: already there, so it passes
  assert.equal(sent.length, 1);
  assert.equal(asked, 1);                                              // the program step passed without a second upload: "done, next step" went to the brain
});

test('a reply with a view moves the twin\u2019s camera and leaves the step alone; a seat turns the twin', async () => {
  const app = await page({});
  app.run('window.calls = []; window.bobTwin.focus = (v) => window.calls.push(["focus", v]); window.bobTwin.resetView = () => window.calls.push(["reset"]); window.bobTwin.setViewer = (d) => window.calls.push(["viewer", d])');
  app.run('setPhase("build"); i = 2; stopSpeaking(); render()');
  await app.run('apply({ say: "Here is the SDA pin.", phase: "build", action: "next_step", view: "pca9685:SDA" })');
  assert.equal(app.run('i'), 2);                                       // a view never advances the build
  await app.run('apply({ say: "The whole bench.", phase: "done", view: "reset", seat: "left" })');
  assert.equal(app.run('phase'), 'build');
  assert.equal(app.run('seat'), 'left');
  assert.deepEqual(JSON.parse(app.run('JSON.stringify(window.calls)')), [['focus', 'pca9685:SDA'], ['viewer', 90], ['reset']]);
});

test('tracking runs on every new camera frame, one tick in flight at a time', async () => {
  const pool = workers(), frames = [];
  const app = await page({ Worker: pool.Worker, frames });
  assert.equal(frames.length, 1);                         // armed on the camera element at load
  await app.run('toggleCamera()');
  app.run('setPhase("inventory"); lastSeen = [{id:"initial-part"}]');
  frames.shift()();                                       // a frame arrives: a tick starts and the next frame is awaited
  assert.equal(frames.length, 1);
  assert.equal(app.run('trackBusy'), true);
  frames.shift()();                                       // a frame while the tick is in flight starts no second one
  assert.equal(pool.instances.length, 1);
  pool.instances[0].onmessage({ data: { seen: [{ id: 'moved-part', x: 0.6 }] } });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(app.run('lastSeen[0].id'), 'moved-part');
  assert.equal(app.placements.at(-1)[0][0].x, 0.6);       // the twin is placed from that frame straight away
});
