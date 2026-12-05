// Run: npx -y node@22 --test main/twin.test.js
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

// Private cache dir per run so tests never touch a real cache.
process.env.TMPDIR = fs.mkdtempSync(path.join(os.tmpdir(), 'twin-test-'));
const twin = require('./twin');

const IMAGE = Buffer.from('not really a jpeg').toString('base64');
const realFetch = global.fetch;
function withEnv(env, fn) {
  const keep = { NVIDIA_API_KEY: process.env.NVIDIA_API_KEY, HF_TOKEN: process.env.HF_TOKEN };
  delete process.env.NVIDIA_API_KEY; delete process.env.HF_TOKEN;
  Object.assign(process.env, env);
  return Promise.resolve(fn()).finally(() => {
    for (const [k, v] of Object.entries(keep)) v === undefined ? delete process.env[k] : (process.env[k] = v);
    global.fetch = realFetch;
  });
}

test('no keys: simulated sample GLB', () => withEnv({}, async () => {
  global.fetch = () => { throw new Error('must not call the network'); };
  const r = await twin.build({ image: IMAGE });
  assert.strictEqual(r.simulated, true);
  assert.strictEqual(r.source, 'sample');
  assert.match(r.error, /no NVIDIA_API_KEY or HF_TOKEN/);
  assert.ok(r.glb, 'demo/assets/twin-sample.glb should exist');
  assert.strictEqual(Buffer.from(r.glb, 'base64').subarray(0, 4).toString(), 'glTF');
  assert.strictEqual(typeof r.ms, 'number');
}));

test('live success is cached by image sha1', () => withEnv({ NVIDIA_API_KEY: 'test-key' }, async () => {
  const glb = Buffer.from('glTF-fake-model').toString('base64');
  let calls = 0;
  global.fetch = async (url, opts) => {
    calls++;
    assert.match(String(url), /ai\.api\.nvidia\.com/);
    assert.strictEqual(JSON.parse(opts.body).mode, 'image');
    return new Response(JSON.stringify({ artifacts: [{ base64: glb, finishReason: 'SUCCESS', seed: 1 }] }));
  };
  const img = Buffer.from('frame-for-cache').toString('base64');
  const a = await twin.build({ image: img });
  assert.deepStrictEqual([a.source, a.simulated, a.glb], ['nvidia', false, glb]);
  const b = await twin.build({ image: img });
  assert.deepStrictEqual([b.source, b.simulated, b.glb], ['cache:nvidia', false, glb]);
  assert.strictEqual(calls, 1, 'second call must come from the cache');
}));

test('provider error falls back to simulated with error', () => withEnv({ NVIDIA_API_KEY: 'test-key' }, async () => {
  global.fetch = async () => new Response('{"detail":"bad image"}', { status: 422 });
  const r = await twin.build({ image: Buffer.from('frame-422').toString('base64') });
  assert.strictEqual(r.simulated, true);
  assert.match(r.error, /nvidia 422/);
}));

test('timeout after 120 s falls back to simulated', (t) => withEnv({ HF_TOKEN: 'test-token' }, async () => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  // A fetch that never answers until aborted.
  global.fetch = (_url, { signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
  const p = twin.build({ image: Buffer.from('frame-slow').toString('base64') });
  await new Promise((r) => setImmediate(r));
  t.mock.timers.tick(120000);
  const r = await p;
  assert.strictEqual(r.simulated, true);
  assert.match(r.error, /hf: timed out after 120 s/);
}));
