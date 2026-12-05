// Run: npx -y node@22 --test main/twin.test.js
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

// Windows uses TEMP/TMP rather than TMPDIR. Stub the function while twin captures
// its cache path, so repeated test runs never read or write the app's real cache.
const testCache = fs.mkdtempSync(path.join(os.tmpdir(), 'twin-test-'));
const originalTmpdir = os.tmpdir;
let twin;
try {
  os.tmpdir = () => testCache;
  twin = require('./twin');
} finally {
  os.tmpdir = originalTmpdir;
}

const IMAGE = Buffer.from('not really a jpeg').toString('base64');
const VALID_GLB = fs.readFileSync(path.join(__dirname, '..', 'demo', 'assets', 'twin-sample.glb'));
const realFetch = global.fetch;
function withEnv(env, fn) {
  const keep = { NVIDIA_API_KEY: process.env.NVIDIA_API_KEY, HF_TOKEN: process.env.HF_TOKEN, BOB_OFFLINE: process.env.BOB_OFFLINE };
  delete process.env.NVIDIA_API_KEY; delete process.env.HF_TOKEN; delete process.env.BOB_OFFLINE;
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
  const bytes = Buffer.from(r.glb, 'base64');
  assert.strictEqual(bytes.readUInt32LE(4), 2, 'must be a glTF 2 binary');
  assert.strictEqual(bytes.readUInt32LE(8), bytes.length, 'GLB length must match the file');
  const model = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)));
  assert.ok(model.meshes.length && model.accessors.length, 'sample needs real mesh geometry');
  assert.ok(model.buffers.every(b => !b.uri), 'sample must work without external buffer downloads');
  assert.ok(bytes.length < 5 * 1024 * 1024, 'keep the bundled sample below the repo asset limit');
  assert.strictEqual(typeof r.ms, 'number');
}));

test('invalid image input returns a sample without contacting a provider', () => withEnv({ NVIDIA_API_KEY: 'test-key' }, async () => {
  global.fetch = () => { throw new Error('must not call the network'); };
  const r = await twin.build({ image: { unexpected: true } });
  assert.strictEqual(r.simulated, true);
  assert.match(r.error, /invalid image/);
  assert.ok(r.glb);
}));

test('a whitespace-only image does not reach a 3D provider', () => withEnv({ NVIDIA_API_KEY: 'test-key' }, async () => {
  global.fetch = () => { throw new Error('must not call the network'); };
  const r = await twin.build({ image: '  \n ' });
  assert.strictEqual(r.simulated, true);
  assert.match(r.error, /invalid image/);
}));

test('malformed base64 frames are rejected before any provider request', () => withEnv({ NVIDIA_API_KEY: 'test-key' }, async () => {
  global.fetch = () => { throw new Error('must not call the network'); };
  const r = await twin.build({ image: 'not%base64' });
  assert.strictEqual(r.simulated, true);
  assert.match(r.error, /invalid base64 image/);
}));

test('offline mode does not contact a 3D provider even when keys are configured', () => withEnv({ BOB_OFFLINE: '1', NVIDIA_API_KEY: 'test-key', HF_TOKEN: 'test-token' }, async () => {
  global.fetch = () => { throw new Error('must not call the network'); };
  const r = await twin.build({ image: IMAGE });
  assert.strictEqual(r.simulated, true);
  assert.match(r.error, /offline mode/);
  assert.ok(r.glb);
}));

test('live success is cached by image sha1', () => withEnv({ NVIDIA_API_KEY: 'test-key' }, async () => {
  const glb = VALID_GLB.toString('base64');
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

test('HF rejects a model URL on another origin without sending the token there', () => withEnv({}, async () => {
  const urls = [];
  global.fetch = async url => {
    urls.push(String(url));
    if (String(url).endsWith('/config')) return Response.json({ dependencies: [
      { api_name: 'preprocess_image', id: 0 }, { api_name: 'generate_and_extract_glb', id: 1 },
    ] });
    if (String(url).endsWith('/upload')) return Response.json(['/tmp/frame.jpg']);
    if (String(url).endsWith('/queue/join')) return Response.json({});
    if (String(url).includes('/queue/data')) {
      const data = urls.filter(u => u.includes('/queue/data')).length === 1
        ? [{ path: '/tmp/frame.jpg' }] : [{ path: '/tmp/model.glb', url: 'https://other.example/model.glb' }];
      return new Response(`data: ${JSON.stringify({ msg: 'process_completed', success: true, output: { data } })}\n`);
    }
    throw new Error('unexpected request');
  };
  await assert.rejects(twin.viaHF(IMAGE, 'test-token'), /unexpected download origin/);
  assert.ok(urls.every(url => !url.includes('other.example')));
}));

test('HF configuration errors report their HTTP status', () => withEnv({}, async () => {
  global.fetch = async () => new Response('service unavailable', { status: 503 });
  await assert.rejects(twin.viaHF(IMAGE, 'test-token'), /hf config 503/);
}));

test('HF rejects configuration without endpoint definitions', () => withEnv({}, async () => {
  global.fetch = async () => Response.json({});
  await assert.rejects(twin.viaHF(IMAGE, 'test-token'), /config has no dependencies/);
}));

test('HF rejects an upload response without a file path before starting generation', () => withEnv({}, async () => {
  let calls = 0;
  global.fetch = async url => {
    calls++;
    if (String(url).endsWith('/config')) return Response.json({ dependencies: [] });
    if (String(url).endsWith('/upload')) return Response.json([]);
    throw new Error('generation must not start');
  };
  await assert.rejects(twin.viaHF(IMAGE, 'test-token'), /upload returned no file path/);
  assert.strictEqual(calls, 2);
}));

test('HF rejects an empty model download', () => withEnv({}, async () => {
  let queueReads = 0;
  global.fetch = async url => {
    url = String(url);
    if (url.endsWith('/config')) return Response.json({ dependencies: [
      { api_name: 'preprocess_image', id: 0 }, { api_name: 'generate_and_extract_glb', id: 1 },
    ] });
    if (url.endsWith('/upload')) return Response.json(['/tmp/frame.jpg']);
    if (url.endsWith('/queue/join')) return Response.json({});
    if (url.includes('/queue/data')) {
      const data = ++queueReads === 1 ? [{ path: '/tmp/frame.jpg' }] : [{ path: '/tmp/model.glb' }];
      return new Response(`data: ${JSON.stringify({ msg: 'process_completed', success: true, output: { data } })}\n`);
    }
    return new Response('');
  };
  await assert.rejects(twin.viaHF(IMAGE, 'test-token'), /empty GLB/);
}));

test('HF ignores non-JSON stream heartbeats before the completion event', () => withEnv({}, async () => {
  let queueReads = 0;
  global.fetch = async url => {
    url = String(url);
    if (url.endsWith('/config')) return Response.json({ dependencies: [
      { api_name: 'preprocess_image', id: 0 }, { api_name: 'generate_and_extract_glb', id: 1 },
    ] });
    if (url.endsWith('/upload')) return Response.json(['/tmp/frame.jpg']);
    if (url.endsWith('/queue/join')) return Response.json({});
    if (url.includes('/queue/data')) {
      const data = ++queueReads === 1 ? [{ path: '/tmp/frame.jpg' }] : [{ path: '/tmp/model.glb' }];
      return new Response(`data: heartbeat\ndata: null\ndata: ${JSON.stringify({ msg: 'process_completed', success: true, output: { data } })}\n`);
    }
    return new Response(VALID_GLB);
  };
  const glb = await twin.viaHF(IMAGE, 'test-token');
  assert.deepStrictEqual(Buffer.from(glb, 'base64'), VALID_GLB);
}));

test('unreadable cached model retries the provider and still falls back if it fails', () => withEnv({ NVIDIA_API_KEY: 'test-key' }, async () => {
  const image = Buffer.from('unreadable-cache-frame').toString('base64');
  const hash = require('node:crypto').createHash('sha1').update(image).digest('hex');
  const cached = path.join(testCache, 'bob-twin', `${hash}.glb`);
  fs.mkdirSync(path.dirname(cached), { recursive: true });
  fs.writeFileSync(cached, VALID_GLB);
  const readFile = fs.readFileSync;
  let calls = 0;
  try {
    fs.readFileSync = (file, ...args) => {
      if (file === cached) throw new Error('cache read failed');
      return readFile(file, ...args);
    };
    global.fetch = async () => { calls++; return new Response('unavailable', { status: 503 }); };
    const r = await twin.build({ image });
    assert.strictEqual(calls, 1);
    assert.strictEqual(r.simulated, true);
    assert.strictEqual(r.source, 'sample');
    assert.match(r.error, /nvidia 503/);
    assert.ok(r.glb, 'sample model remains available');
  } finally {
    fs.readFileSync = readFile;
  }
}));

test('unreadable cache metadata does not discard a readable cached model', () => withEnv({ NVIDIA_API_KEY: 'test-key' }, async () => {
  const image = Buffer.from('unreadable-metadata-frame').toString('base64');
  const hash = require('node:crypto').createHash('sha1').update(image).digest('hex');
  const cached = path.join(testCache, 'bob-twin', `${hash}.glb`);
  fs.mkdirSync(path.dirname(cached), { recursive: true });
  fs.writeFileSync(cached, VALID_GLB);
  fs.writeFileSync(`${cached}.src`, 'nvidia');
  const readFile = fs.readFileSync;
  try {
    fs.readFileSync = (file, ...args) => {
      if (file === `${cached}.src`) throw new Error('metadata read failed');
      return readFile(file, ...args);
    };
    global.fetch = () => { throw new Error('must not call the network'); };
    const r = await twin.build({ image });
    assert.strictEqual(r.simulated, false);
    assert.strictEqual(r.glb, VALID_GLB.toString('base64'));
  } finally { fs.readFileSync = readFile; }
}));

test('an empty cached model is retried instead of returned as a successful twin', () => withEnv({ NVIDIA_API_KEY: 'test-key' }, async () => {
  const image = Buffer.from('empty-cache-frame').toString('base64');
  const hash = require('node:crypto').createHash('sha1').update(image).digest('hex');
  const cached = path.join(testCache, 'bob-twin', `${hash}.glb`);
  fs.mkdirSync(path.dirname(cached), { recursive: true });
  fs.writeFileSync(cached, '');
  let calls = 0;
  global.fetch = async () => { calls++; return new Response('unavailable', { status: 503 }); };
  const r = await twin.build({ image });
  assert.strictEqual(calls, 1);
  assert.strictEqual(r.simulated, true);
  assert.ok(r.glb);
}));

test('a truncated cached GLB is replaced by a successful provider result', () => withEnv({ NVIDIA_API_KEY: 'test-key' }, async () => {
  const image = Buffer.from('truncated-cache-frame').toString('base64');
  const hash = require('node:crypto').createHash('sha1').update(image).digest('hex');
  const cached = path.join(testCache, 'bob-twin', `${hash}.glb`);
  fs.mkdirSync(path.dirname(cached), { recursive: true });
  fs.writeFileSync(cached, VALID_GLB.subarray(0, 12));
  let calls = 0;
  global.fetch = async () => {
    calls++;
    return Response.json({ artifacts: [{ base64: VALID_GLB.toString('base64'), finishReason: 'SUCCESS' }] });
  };
  const r = await twin.build({ image });
  assert.strictEqual(calls, 1);
  assert.strictEqual(r.source, 'nvidia');
  assert.deepStrictEqual(fs.readFileSync(cached), VALID_GLB);
}));

test('cache publication failure does not discard a successful provider model or leave temp files', () => withEnv({ NVIDIA_API_KEY: 'test-key' }, async () => {
  const image = Buffer.from('rename-failure-frame').toString('base64');
  const rename = fs.renameSync;
  try {
    fs.renameSync = () => { throw new Error('rename failed'); };
    global.fetch = async () => Response.json({ artifacts: [{ base64: VALID_GLB.toString('base64'), finishReason: 'SUCCESS' }] });
    const r = await twin.build({ image });
    assert.strictEqual(r.source, 'nvidia');
    assert.strictEqual(r.simulated, false);
    assert.ok(!fs.readdirSync(path.join(testCache, 'bob-twin')).some(name => name.endsWith('.tmp')));
  } finally { fs.renameSync = rename; }
}));

test('a provider response with invalid GLB bytes falls back to the sample', () => withEnv({ NVIDIA_API_KEY: 'test-key' }, async () => {
  global.fetch = async () => Response.json({ artifacts: [{ base64: Buffer.from('not a model').toString('base64'), finishReason: 'SUCCESS' }] });
  const r = await twin.build({ image: Buffer.from('invalid-glb-frame').toString('base64') });
  assert.strictEqual(r.simulated, true);
  assert.match(r.error, /invalid GLB/);
}));

test('generated GLB version and declared length must match its bytes', () => withEnv({ NVIDIA_API_KEY: 'test-key' }, async () => {
  const wrongVersion = Buffer.from(VALID_GLB);
  wrongVersion.writeUInt32LE(1, 4);
  const wrongLength = Buffer.from(VALID_GLB);
  wrongLength.writeUInt32LE(wrongLength.length + 1, 8);
  for (const [index, bytes] of [wrongVersion, wrongLength].entries()) {
    global.fetch = async () => Response.json({ artifacts: [{ base64: bytes.toString('base64'), finishReason: 'SUCCESS' }] });
    const r = await twin.build({ image: Buffer.from(`bad-header-${index}`).toString('base64') });
    assert.strictEqual(r.simulated, true);
    assert.match(r.error, /invalid GLB/);
  }
}));

test('a failed NVIDIA conversion falls through to Hugging Face', () => withEnv({ NVIDIA_API_KEY: 'test-key', HF_TOKEN: 'test-token' }, async () => {
  let queueReads = 0;
  global.fetch = async url => {
    url = String(url);
    if (url.includes('ai.api.nvidia.com')) return new Response('unavailable', { status: 503 });
    if (url.endsWith('/config')) return Response.json({ dependencies: [null,
      { api_name: 'preprocess_image', id: 0 }, { api_name: 'generate_and_extract_glb', id: 1 },
    ] });
    if (url.endsWith('/upload')) return Response.json(['/tmp/frame.jpg']);
    if (url.endsWith('/queue/join')) return Response.json({});
    if (url.includes('/queue/data')) {
      const data = ++queueReads === 1 ? [{ path: '/tmp/frame.jpg' }] : [{ path: '/tmp/model.glb' }];
      return new Response(`data: ${JSON.stringify({ msg: 'process_completed', success: true, output: { data } })}\n`);
    }
    return new Response(VALID_GLB);
  };
  const r = await twin.build({ image: Buffer.from('provider-fallback-frame').toString('base64') });
  assert.strictEqual(r.simulated, false);
  assert.strictEqual(r.source, 'hf');
  assert.deepStrictEqual(Buffer.from(r.glb, 'base64'), VALID_GLB);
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
