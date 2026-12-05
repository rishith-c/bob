// ElevenLabs Agent brain, with the agent's WebSocket faked: no key, no network.
// node --test main/agent.test.js
const { test, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const agent = require('./agent');

const saved = { fetch: global.fetch, WebSocket: global.WebSocket, env: { ...process.env } };
after(() => { Object.assign(global, { fetch: saved.fetch, WebSocket: saved.WebSocket }); process.env = saved.env; });

let sockets, reply;
class FakeSocket {
  constructor(url) {
    this.url = url; this.sent = []; this.handlers = {};
    sockets.push(this);
    setImmediate(() => this.emit('open'));
  }
  addEventListener(name, fn) { (this.handlers[name] ??= []).push(fn); }
  emit(name, data) { for (const fn of this.handlers[name] || []) fn(data === undefined ? {} : { data: JSON.stringify(data) }); }
  send(raw) {
    const m = JSON.parse(raw);
    this.sent.push(m);
    if (m.type === 'conversation_initiation_client_data') {
      setImmediate(() => { this.emit('message', { type: 'ping', ping_event: { event_id: 7 } }); this.emit('message', { type: 'conversation_initiation_metadata' }); });
    }
    if (m.type === 'user_message') setImmediate(() => this.emit('message', { type: 'agent_response', agent_response_event: { agent_response: reply(m.text) } }));
  }
  close() { this.emit('close', undefined); }
}

beforeEach(() => {
  agent.reset();
  sockets = [];
  process.env = { ...saved.env, ELEVENLABS_API_KEY: 'test-only-key', ELEVENLABS_AGENT_ID: 'agent_test1234', SUPABASE_URL: '', GITHUB_TOKEN: '', BOB_TEAM_TOKEN: '', BOB_OFFLINE: '' };
  global.WebSocket = FakeSocket;
  global.fetch = async (url) => {
    assert.match(String(url), /get-signed-url\?agent_id=agent_test1234$/);
    return new Response(JSON.stringify({ signed_url: 'wss://example.test/convai?token=abc' }), { status: 200 });
  };
});

test('answers what the maker said, with Bob\'s own prompt, in Bob\'s reply format', async () => {
  reply = (text) => JSON.stringify({ say: /boat/.test(text) ? 'A boat! Should it steer itself, or do you drive it from your phone?' : '?', phase: 'plan' });
  let early = null;
  const r = await agent.ask({ text: 'I want to build a boat' }, { onSay: (s) => { early = s; } });
  assert.equal(r.say, 'A boat! Should it steer itself, or do you drive it from your phone?');
  assert.deepEqual([r.phase, r.simulated, r.via], ['plan', false, 'elevenlabs-agent']);
  assert.equal(early, r.say);                                           // spoken as soon as it arrives
  const ws = sockets[0];
  assert.equal(ws.url, 'wss://example.test/convai?token=abc');
  const hello = ws.sent[0];
  assert.match(hello.conversation_config_override.agent.prompt.prompt, /You are Bob/);
  assert.equal(hello.conversation_config_override.conversation.text_only, true);
  assert.deepEqual(ws.sent.find((m) => m.type === 'pong'), { type: 'pong', event_id: 7 });
});

test('one conversation for the whole session, so the agent remembers; reset starts a new one', async () => {
  const heard = [];
  reply = (text) => { heard.push(text); return JSON.stringify({ say: 'Okay.', phase: 'plan' }); };
  await agent.ask({ text: 'a boat' });
  await agent.ask({ text: 'with a Jetson Nano, for fun' });
  assert.equal(sockets.length, 1);
  assert.deepEqual(heard, ['a boat', 'with a Jetson Nano, for fun']);
  agent.reset();
  await agent.ask({ text: 'start over' });
  assert.equal(sockets.length, 2);
});

test('a plan with steps comes through parsed, ready for the build', async () => {
  reply = () => '```json\n' + JSON.stringify({ say: 'Unplug the battery first.', phase: 'build', action: 'show_step',
    plan: { title: 'RC boat', parts: ['mg996r', 'battery-pack'], steps: [
      { id: 'power', say: 'Unplug the battery and set it aside.', check: 'battery away from the boat', scene: { part: 'battery-pack', action: 'place', shot: 'top' } },
      { id: 'servo', say: 'Screw the servo to the hull.', check: 'servo on the hull' }] } }) + '\n```';
  const r = await agent.ask({ text: 'ready' });
  assert.equal(r.action, 'show_step');
  assert.equal(r.plan.title, 'RC boat');
  assert.equal(r.plan.steps.length, 2);
  assert.equal(r.plan.steps[1].scene.action, 'inspect');                // filled in by the brain's parser
});

test('plain words instead of JSON are still spoken, and the phase is kept', async () => {
  reply = () => 'Sure, a boat sounds great. What should it carry?';
  const r = await agent.ask({ text: 'boat' });
  assert.deepEqual([r.say, r.phase], ['Sure, a boat sounds great. What should it carry?', 'plan']);
});

test('no agent, no key, or a failure: null, so the scripted brain takes over', async () => {
  delete process.env.ELEVENLABS_API_KEY;                              // no key and no team backend: no agent
  assert.equal(agent.live(), false);
  assert.equal(await agent.ask({ text: 'hi' }), null);
  process.env.ELEVENLABS_API_KEY = 'test-only-key';
  global.fetch = async () => new Response('missing the permission convai_write', { status: 401 });
  assert.equal(await agent.ask({ text: 'hi' }), null);
  assert.equal(sockets.length, 0);
});

test('BOB_OFFLINE=1: no agent even with a key and a team token; no signed URL, no socket, null so the scripted brain answers', async () => {
  Object.assign(process.env, { BOB_OFFLINE: '1', SUPABASE_URL: 'https://proj.supabase.co', BOB_TEAM_TOKEN: 'team-token-1234567890' });
  let calls = 0;
  global.fetch = async () => { calls++; return new Response(JSON.stringify({ signed_url: 'wss://example.test/x' }), { status: 200 }); };
  reply = () => JSON.stringify({ say: 'Live agent.', phase: 'plan' });
  assert.equal(agent.live(), false);
  agent.warm();                                                         // the startup warm-up stays quiet too
  assert.equal(await agent.ask({ text: 'I want to build a boat' }), null);
  assert.deepEqual([calls, sockets.length], [0, 0]);
  process.env.BOB_OFFLINE = '';                                         // unset: the agent is back, unchanged
  assert.equal(agent.live(), true);
});

test('the parts in the plan bring the brain lane\'s datasheet facts and recipe with the next message, once', async () => {
  require('./brain').reset();
  const heard = [];
  reply = (text) => { heard.push(text); return JSON.stringify({ say: 'Okay.', phase: 'plan', plan: { title: 'Pan head', parts: ['raspberry-pi-4', 'mg996r', 'propeller'] } }); };
  await agent.ask({ text: 'a pan head with a Pi and a big servo' });
  await agent.ask({ text: 'yes' });
  await agent.ask({ text: 'ok' });
  assert.doesNotMatch(heard[0], /Reference for Bob/);                     // nothing known yet
  assert.match(heard[1], /^yes\n\[Reference for Bob/);                    // after the maker's words, like the Claude brain
  assert.match(heard[1], /MG996R/);
  assert.match(heard[1], /Raspberry Pi 4/);
  assert.equal(heard[2], 'ok');                                           // once per part, not every turn
  require('./brain').reset();
});

test('room chatter the agent ignores: Bob stays quiet and keeps the phase', async () => {
  let said = 0;
  reply = (text) => (/pizza/.test(text) ? JSON.stringify({ say: '', ignore: true }) : JSON.stringify({ say: 'A boat! Who steers it?', phase: 'plan' }));
  await agent.ask({ text: 'I want to build a boat' });
  const r = await agent.ask({ text: 'and then he said the pizza was cold' }, { onSay: () => { said++; } });
  assert.deepEqual([r.say, r.ignored, r.phase, said], ['', true, 'plan', 0]);
});
