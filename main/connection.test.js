const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createThink } = require('./connection');

test('an installed but logged-out Claude falls through to the live sponsor agent', async () => {
  const calls = [];
  const think = createThink({ brain: { available: () => true,
    ask: async (req, opts) => { calls.push('claude'); opts.onSay('Demo', { simulated: true }); return { say: 'Demo', simulated: true }; } },
    agent: { live: () => true, ask: async (req, opts) => {
      calls.push('agent'); assert.equal(req.text, 'Build a biped'); opts.onSay('Let’s plan it.');
      return { say: 'Let’s plan it.', simulated: false, via: 'elevenlabs-agent' };
    } } });
  const spoken = [];
  const reply = await think({ text: 'Build a biped' }, text => spoken.push(text));
  assert.equal(reply.simulated, false);
  assert.deepEqual(calls, ['claude', 'agent']);
  assert.deepEqual(spoken, ['Let’s plan it.']);
});

test('a working primary provider is kept and never calls the sponsor fallback', async () => {
  const think = createThink({ brain: { available: () => true, ask: async () => ({ say: 'Live', simulated: false }) },
    agent: { live: () => { throw Error('must not probe fallback'); } } });
  assert.equal((await think({ text: 'Hi' })).say, 'Live');
});

test('a failed sponsor connection is tried once before the offline demo', async () => {
  let calls = 0;
  const think = createThink({ brain: { available: () => false, ask: async () => ({ say: 'Offline', simulated: true }) },
    agent: { live: () => true, ask: async () => { calls++; throw Error('offline'); } } });
  assert.equal((await think({ text: 'Hi' })).simulated, true);
  assert.equal(calls, 1);
});

test('image fallback shares no frame and asks for confirmation instead of inventing inventory', async () => {
  const think = createThink({ brain: { available: () => false, ask: async () => { throw Error('must not run'); } },
    agent: { live: () => true, ask: async req => {
      assert.equal(req.image, undefined);
      assert.ok(!JSON.stringify(req).includes('private-frame'));
      assert.match(req.text, /cannot see camera frames/);
      assert.match(req.text, /Do not claim/);
      return { say: 'Which parts do you have?', simulated: false };
    } } });
  assert.equal((await think({ image: 'private-frame' })).simulated, false);
});

test('BOB_OFFLINE=1 with Claude Code kept out: the real agent is never tried; the scripted demo answers, no network', async (t) => {
  const saved = { env: process.env, fetch: global.fetch, WebSocket: global.WebSocket };
  t.after(() => { process.env = saved.env; Object.assign(global, { fetch: saved.fetch, WebSocket: saved.WebSocket }); });
  process.env = { ...saved.env, BOB_OFFLINE: '1', BOB_CLAUDE_PATH: require('path').join(require('os').tmpdir(), 'no-such-claude'),
    ELEVENLABS_API_KEY: 'test-only-key', SUPABASE_URL: 'https://proj.supabase.co', BOB_TEAM_TOKEN: 'team-token-1234567890' };
  delete process.env.BOB_BRAIN;
  let net = 0;
  global.fetch = async () => { net++; throw Error('no network in offline mode'); };
  global.WebSocket = class { constructor() { net++; throw Error('no network in offline mode'); } };
  const brain = require('./brain'), agent = require('./agent');
  const agentAsk = t.mock.method(agent, 'ask');
  const spoken = [];
  const reply = await createThink({ brain, agent })({ text: 'Build a biped' }, text => spoken.push(text));
  assert.equal(reply.simulated, true);
  assert.ok(reply.say);
  assert.deepEqual(spoken, [reply.say]);                // the demo line is spoken once
  assert.deepEqual([net, agentAsk.mock.callCount()], [0, 0]);
  brain.reset();
});
