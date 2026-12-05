const { test } = require('node:test');
const assert = require('node:assert/strict');
const { look } = require('./vision');
const image = Buffer.from([0xff, 0xd8, 0xff, 0xd9]).toString('base64');

test('vision boundary and failure handling', async (t) => {
  const originalFetch = global.fetch;
  const originalKey = process.env.VISION_API_KEY;
  const originalModel = process.env.VISION_MODEL;
  t.after(() => {
    global.fetch = originalFetch;
    for (const [name, value] of [['VISION_API_KEY', originalKey], ['VISION_MODEL', originalModel]]) {
      if (value === undefined) delete process.env[name]; else process.env[name] = value;
    }
  });
  let calls = 0;
  global.fetch = async () => { calls++; throw new Error('secret-provider-error'); };
  delete process.env.VISION_API_KEY;
  for (const step of ['power', 'plate', 'bracket', 'motor']) {
    const result = await look({ image, step });
    assert.equal(result.simulated, true);
    assert.equal(result.confident, false);
    assert.ok(result.ask);
  }
  process.env.VISION_API_KEY = 'test-only-key';
  for (const request of [undefined, null, 42, 'invalid']) {
    assert.equal((await look(request)).simulated, true);
  }
  for (const bad of [null, 42, 'bad', 'YWJjZA==', 'A'.repeat(6 * 1024 * 1024)]) {
    assert.equal((await look({ image: bad, step: 'bracket' })).simulated, true);
  }
  assert.equal((await look({ image, step: 'unknown' })).simulated, true);
  const power = await look({ image, step: 'power' });
  assert.equal(power.confident, false);
  assert.match(power.ask, /confirm/);
  assert.equal(calls, 0);

  const failure = await look({ image, step: 'bracket' });
  assert.equal(failure.simulated, true);
  assert.doesNotMatch(JSON.stringify(failure), /secret-provider-error|test-only-key/);
  global.fetch = async () => ({ ok: false });
  assert.equal((await look({ image, step: 'bracket' })).simulated, true);
  for (const [status, expected] of [[401, /key needs attention/], [403, /key needs attention/], [429, /try again shortly/]]) {
    global.fetch = async () => ({ ok: false, status });
    assert.match((await look({ image, step: 'bracket' })).seen, expected);
  }
  for (const step of ['constructor', '__proto__', 'toString']) {
    assert.equal((await look({ step })).simulated, true);
  }
  for (const content of ['not json', '{}', '{"seen":"bracket","confident":"true","ask":"Confirm?"}']) {
    global.fetch = async () => ({ ok: true, json: async () => ({ outputs: [{ type: 'text', text: content }] }) });
    assert.equal((await look({ image, step: 'bracket' })).simulated, true);
  }

  process.env.VISION_MODEL = 'test-model';
  for (const confident of [true, false]) {
    global.fetch = async (url, options) => {
      assert.equal(new URL(url).hostname, 'generativelanguage.googleapis.com');
      assert.equal(options.headers['x-goog-api-key'], 'test-only-key');
      const body = JSON.parse(options.body);
      assert.equal(body.model, 'test-model');
      assert.equal(body.store, false);
      assert.equal(body.input[1].data, image);
      assert.match(body.input[0].text, /two holes face up/);
      // Same contract as Claude's eyes: a clear look carries no question, so Gemini never forces Continue anyway.
      assert.match(body.input[0].text, /leave ask empty/);
      assert.doesNotMatch(body.input[0].text, /Even when confident, ask/);
      assert.ok(options.signal);
      return { ok: true, json: async () => ({ outputs: [{ type: 'text',
        text: JSON.stringify({ seen: 'The bracket holes are visible.', confident, ask: '' }) }] }) };
    };
    const result = await look({ image, step: require('../demo/steps.json').find(s => s.id === 'bracket') });
    assert.equal(result.simulated, false);
    assert.equal(result.confident, confident);
    // Confident + empty ask means the check is done; only an unsure look asks the maker.
    if (confident) assert.equal(result.ask, '');
    else assert.match(result.ask, /confirm/);
  }
});

test('BOB_OFFLINE=1 never calls the vision provider, even with a key', async () => {
  const saved = { key: process.env.VISION_API_KEY, off: process.env.BOB_OFFLINE, fetch: global.fetch };
  let calls = 0;
  global.fetch = async () => { calls++; throw new Error('network'); };
  process.env.VISION_API_KEY = 'test-only-key';
  process.env.BOB_OFFLINE = '1';
  try {
    const image = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0]).toString('base64');
    const result = await look({ image, step: require('../demo/steps.json').find((s) => s.id === 'bracket') });
    assert.equal(result.simulated, true);
    assert.equal(calls, 0);
  } finally {
    for (const [k, v] of [['VISION_API_KEY', saved.key], ['BOB_OFFLINE', saved.off]]) if (v === undefined) delete process.env[k]; else process.env[k] = v;
    global.fetch = saved.fetch;
  }
});
