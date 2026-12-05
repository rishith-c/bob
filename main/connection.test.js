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
