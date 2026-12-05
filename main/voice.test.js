// Voice boundary tests: ElevenLabs is mocked, so these run with no key and no network.
// node --test main/voice.test.js
const { test, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const voice = require('./voice');

const saved = { fetch: global.fetch, env: { ...process.env } };
after(() => { global.fetch = saved.fetch; process.env = saved.env; });
beforeEach(() => {
  voice._reset();
  process.env = { ...saved.env, ELEVENLABS_API_KEY: 'test-only-key', ELEVENLABS_VOICE_ID: 'voice123' };
  for (const k of ['ELEVENLABS_TTS_MODEL', 'ELEVENLABS_STT_MODEL', 'ELEVENLABS_LANGUAGE', 'SUPABASE_ANON_KEY', 'BOB_TEAM_TOKEN', 'BOB_OFFLINE']) delete process.env[k];
  process.env.SUPABASE_URL = ''; process.env.GITHUB_TOKEN = '';   // no shared path unless a test turns it on; never runs gh
});
const mp3 = Buffer.from('ID3fake-mp3-bytes');
const ok = (body, type = 'audio/mpeg') => new Response(body, { status: 200, headers: { 'Content-Type': type } });
const err = (status, body) => new Response(body, { status });
const speech = Buffer.alloc(4000, 7).toString('base64');

test('simulated without a key or text, and never calls the network', async () => {
  let calls = 0;
  global.fetch = async () => { calls++; return ok(mp3); };
  delete process.env.ELEVENLABS_API_KEY;
  assert.deepEqual(await voice.speak({ text: 'Hello' }), { audio: null, simulated: true });
  assert.deepEqual(await voice.listen({ audio: speech }), { text: null, simulated: true });
  process.env.ELEVENLABS_API_KEY = 'k';
  assert.equal((await voice.speak({ text: '   ' })).simulated, true);
  assert.equal((await voice.speak({})).simulated, true);
  assert.equal((await voice.listen({})).simulated, true);
  assert.equal(calls, 0);
});

test('speak: streams TTS with the voice, model and speed, returns base64 mp3', async () => {
  let req;
  global.fetch = async (url, init) => { req = { url, init }; return ok(mp3); };
  const r = await voice.speak({ text: 'Turn the bracket.', slow: true });
  assert.equal(r.simulated, false);
  assert.equal(Buffer.from(r.audio, 'base64').toString(), mp3.toString());
  assert.match(req.url, /\/v1\/text-to-speech\/voice123\/stream\?output_format=mp3_44100_128$/);
  assert.equal(req.init.headers['xi-api-key'], 'test-only-key');
  const body = JSON.parse(req.init.body);
  assert.equal(body.text, 'Turn the bracket.');
  assert.equal(body.model_id, 'eleven_v4_turbo');
  assert.equal(body.voice_settings.speed, 0.85);
});

test('speak: repeats come from the cache', async () => {
  let calls = 0;
  global.fetch = async () => { calls++; return ok(mp3); };
  await voice.speak({ text: 'Again' });
  const r = await voice.speak({ text: 'Again' });
  assert.equal(r.cached, true);
  assert.equal(calls, 1);
  await voice.speak({ text: 'Again', slow: true });           // a different speed is a different clip
  assert.equal(calls, 2);
});

test('speak: an unavailable model falls back to Flash v2.5 and stays skipped', async () => {
  const models = [];
  global.fetch = async (_u, init) => {
    const m = JSON.parse(init.body).model_id; models.push(m);
    return m === 'eleven_v4_turbo' ? err(400, '{"detail":{"status":"model_not_found","message":"model not available"}}') : ok(mp3);
  };
  assert.equal((await voice.speak({ text: 'One' })).model, 'eleven_flash_v2_5');
  assert.equal((await voice.speak({ text: 'Two' })).model, 'eleven_flash_v2_5');
  assert.deepEqual(models, ['eleven_v4_turbo', 'eleven_flash_v2_5', 'eleven_flash_v2_5']);
});

test('speak: auth, quota and network errors become captions-only, without leaking the key', async () => {
  for (const f of [async () => err(401, 'invalid api key'), async () => err(429, 'quota exceeded'), async () => { throw new Error('offline'); }]) {
    voice._reset();
    global.fetch = f;
    const r = await voice.speak({ text: 'Hi' });
    assert.equal(r.audio, null);
    assert.equal(r.simulated, true);
    assert.ok(r.error);
    assert.ok(!r.error.includes('test-only-key'));
  }
});

test('listen: sends the recording to Scribe and returns the transcript', async () => {
  let req;
  global.fetch = async (url, init) => { req = { url, init }; return ok(JSON.stringify({ text: ' next step ' }), 'application/json'); };
  const r = await voice.listen({ audio: speech, mime: 'audio/webm;codecs=opus' });
  assert.deepEqual([r.text, r.simulated, r.model], ['next step', false, 'scribe_v3']);
  assert.match(req.url, /\/v1\/speech-to-text$/);
  const form = req.init.body;
  assert.equal(form.get('model_id'), 'scribe_v3');
  assert.equal(form.get('language_code'), 'en');
  assert.equal(form.get('file').name, 'speech.webm');
  assert.equal(form.get('file').size, 4000);
});

test('listen: falls back to scribe_v2, ignores taps, and survives errors', async () => {
  const models = [];
  global.fetch = async (_u, init) => {
    const m = init.body.get('model_id'); models.push(m);
    return m === 'scribe_v3' ? err(422, 'unknown model_id') : ok(JSON.stringify({ text: 'look' }), 'application/json');
  };
  assert.equal((await voice.listen({ audio: speech })).text, 'look');
  assert.deepEqual(models, ['scribe_v3', 'scribe_v2']);
  assert.equal((await voice.listen({ audio: Buffer.alloc(50).toString('base64') })).text, '');   // too short to be speech
  global.fetch = async () => err(500, 'boom');
  voice._reset();
  const r = await voice.listen({ audio: speech });
  assert.deepEqual([r.text, r.simulated], [null, true]);
});

const useShared = () => Object.assign(process.env, { SUPABASE_URL: 'https://proj.supabase.co/', SUPABASE_ANON_KEY: 'anon-key', BOB_TEAM_TOKEN: 'team-token-1234567890' });

test('shared keys: speak goes through the Supabase tts function with the team token', async () => {
  useShared(); delete process.env.ELEVENLABS_API_KEY;
  let req;
  global.fetch = async (url, init) => { req = { url, init }; return new Response(mp3, { status: 200, headers: { 'x-bob-model': 'eleven_v4_turbo' } }); };
  const r = await voice.speak({ text: 'Hello', slow: true });
  assert.deepEqual([r.simulated, r.via, r.model], [false, 'supabase', 'eleven_v4_turbo']);
  assert.equal(req.url, 'https://proj.supabase.co/functions/v1/tts');
  assert.equal(req.init.headers['x-bob-token'], 'team-token-1234567890');
  assert.equal(req.init.headers.apikey, 'anon-key');
  assert.deepEqual(JSON.parse(req.init.body), { text: 'Hello', slow: true });
  assert.equal(voice.live(), true);
});

test('shared keys: listen posts the raw recording to the stt function', async () => {
  useShared(); delete process.env.ELEVENLABS_API_KEY;
  let req;
  global.fetch = async (url, init) => { req = { url, init }; return new Response(JSON.stringify({ text: 'next', model: 'scribe_v3' }), { status: 200 }); };
  const r = await voice.listen({ audio: speech, mime: 'audio/webm;codecs=opus' });
  assert.deepEqual([r.text, r.via, r.model], ['next', 'supabase', 'scribe_v3']);
  assert.equal(req.url, 'https://proj.supabase.co/functions/v1/stt');
  assert.equal(req.init.headers['Content-Type'], 'audio/webm;codecs=opus');
  assert.equal(req.init.body.length, 4000);
});

test('shared keys down: falls back to the direct key, then to captions only', async () => {
  useShared();
  global.fetch = async (url) => (String(url).includes('supabase') ? new Response('bad team token', { status: 401 }) : ok(mp3));
  assert.equal((await voice.speak({ text: 'A' })).via, 'direct');
  delete process.env.ELEVENLABS_API_KEY;
  const r = await voice.speak({ text: 'B' });
  assert.deepEqual([r.audio, r.simulated], [null, true]);
  assert.match(r.error, /401/);
  assert.ok(!r.error.includes('team-token'));
});

test('shared keys via GitHub: with no team token, the laptop GitHub login is sent instead', async () => {
  delete process.env.SUPABASE_URL; delete process.env.ELEVENLABS_API_KEY;
  process.env.GITHUB_TOKEN = 'gho_test_only';
  let req;
  global.fetch = async (url, init) => { req = { url, init }; return new Response(mp3, { status: 200 }); };
  const r = await voice.speak({ text: 'From GitHub' });
  assert.equal(r.via, 'supabase');
  assert.equal(req.url, 'https://dqqsnrliexruoyspxmnf.supabase.co/functions/v1/tts');
  assert.equal(req.init.headers['x-bob-github'], 'gho_test_only');
  assert.equal(req.init.headers['x-bob-token'], undefined);
});

test('BOB_OFFLINE=1: simulated even with a key, a GitHub login or a team token; no gh lookup, no network', async (t) => {
  delete process.env.SUPABASE_URL; delete process.env.GITHUB_TOKEN;   // the team project, unlocked by running gh...
  process.env.BOB_OFFLINE = '1';                                        // ...plus the direct key from beforeEach
  let calls = 0;
  global.fetch = async () => { calls++; return ok(mp3); };
  const gh = t.mock.method(require('child_process'), 'execFileSync', () => 'gho_must_not_be_read');
  for (const setup of [() => {}, useShared]) {
    setup();
    assert.equal(voice.live(), false);
    assert.equal(voice.sharedReady(), false);               // so the agent and the assembly log stay off too
    assert.deepEqual(await voice.speak({ text: 'Hello' }), { audio: null, simulated: true });
    assert.deepEqual(await voice.listen({ audio: speech }), { text: null, simulated: true });
    assert.equal(await voice.warm(['Hi.', 'Next.']), 0);
    await assert.rejects(voice.edge('log', '{}', 'application/json'), /offline/);
  }
  assert.deepEqual([calls, gh.mock.callCount()], [0, 0]);
});

test('BOB_OFFLINE unset, empty or 0: the live path is unchanged', async () => {
  global.fetch = async () => ok(mp3);
  for (const v of [undefined, '', '0']) {
    voice._reset();
    if (v === undefined) delete process.env.BOB_OFFLINE; else process.env.BOB_OFFLINE = v;
    assert.equal(voice.live(), true);
    const r = await voice.speak({ text: 'Hi' });
    assert.deepEqual([r.simulated, r.via], [false, 'direct']);
  }
});

test('gh lookup: tries PATH first, then this platform\'s install locations only', () => {
  assert.deepEqual(voice._ghCandidates('darwin', {}, '/Users/me'),
    ['gh', '/opt/homebrew/bin/gh', '/usr/local/bin/gh', '/Users/me/.local/bin/gh']);
  assert.deepEqual(voice._ghCandidates('linux', {}, '/home/me'),
    ['gh', '/opt/homebrew/bin/gh', '/usr/local/bin/gh', '/home/me/.local/bin/gh']);
  assert.deepEqual(voice._ghCandidates('win32', { ProgramFiles: 'D:\\Apps', LOCALAPPDATA: 'C:\\Users\\me\\AppData\\Local' }, 'C:\\Users\\me'),
    ['gh', 'D:\\Apps\\GitHub CLI\\gh.exe', 'C:\\Users\\me\\AppData\\Local\\Programs\\GitHub CLI\\gh.exe']);
  assert.deepEqual(voice._ghCandidates('win32', {}, 'C:\\Users\\me'), ['gh', 'C:\\Program Files\\GitHub CLI\\gh.exe']);
});

test('spoken: markdown, links, code and emoji are not read aloud; long replies stop at a sentence', () => {
  assert.equal(voice.spoken('**Plug** the `red` wire into [pin 9](https://x.io) 🔌'), 'Plug the red wire into pin 9');
  assert.equal(voice.spoken('Steps:\n- First one.\n2. Second one.\n```js\ncode()\n```'), 'Steps: First one. Second one.');
  const long = 'This is one sentence. '.repeat(120);
  const out = voice.spoken(long);
  assert.ok(out.length <= 1800 && out.endsWith('.'));
});

test('speak: sends the cleaned text, so the caption can keep its markdown', async () => {
  let body;
  global.fetch = async (_u, init) => { body = JSON.parse(init.body); return ok(mp3); };
  await voice.speak({ text: 'Use the **M3** screw.' });
  assert.equal(body.text, 'Use the M3 screw.');
});

test('warm: fetches each line once, and a line asked for meanwhile shares that request', async () => {
  let calls = 0;
  global.fetch = async () => { calls++; await new Promise((r) => setTimeout(r, 20)); return ok(mp3); };
  const warming = voice.warm(['Hi.', 'Next.', 'Hi.']);
  const hi = await voice.speak({ text: 'Hi.' });
  assert.equal(await warming, 2);
  assert.equal(hi.simulated, false);
  assert.equal(calls, 2);
  assert.equal((await voice.speak({ text: 'Next.' })).cached, true);
  delete process.env.ELEVENLABS_API_KEY;
  assert.equal(await voice.warm(['x']), 0);                  // no voice: nothing to warm, no network
});

test('pieces: first sentence alone, then grouped; same function as the page uses', () => {
  assert.deepEqual(voice.pieces('Grab the yellow TT motor first. Put it on the plate. Then add two screws. Done!'),
    ['Grab the yellow TT motor first.', 'Put it on the plate. Then add two screws. Done!']);
  assert.deepEqual(voice.pieces('Hi. I am Bob. What are we building today?'), ['Hi. I am Bob. What are we building today?']);   // short lines stay one clip
  assert.deepEqual(voice.pieces('No full stop at the end'), ['No full stop at the end']);
  assert.deepEqual(voice.pieces('Wire the red lead to the 3.3 volt pin. OK?'), ['Wire the red lead to the 3.3 volt pin.', 'OK?']);
  assert.deepEqual(voice.pieces(''), []);
  const page = require('fs').readFileSync(require('path').join(__dirname, '..', 'web', 'app.js'), 'utf8');
  const body = (src) => src.match(/function pieces\(text\) \{[\s\S]*?\n\}/)[0];
  assert.equal(body(page), body(require('fs').readFileSync(__filename.replace('voice.test.js', 'voice.js'), 'utf8')));
});

test('warm: warms the same pieces the page will ask for', async () => {
  const said = [];
  global.fetch = async (_u, init) => { said.push(JSON.parse(init.body).text); return ok(mp3); };
  await voice.warm(['Grab the yellow TT motor first. Put it on the plate.']);
  assert.deepEqual(said.sort(), ['Grab the yellow TT motor first.', 'Put it on the plate.']);
});
