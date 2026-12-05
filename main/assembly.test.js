// Assembly log (#17), with Databricks faked: no account, no network.
// node --test main/assembly.test.js
const { test, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const assembly = require('./assembly');

const saved = { fetch: global.fetch, env: { ...process.env } };
after(() => { global.fetch = saved.fetch; process.env = saved.env; });
let dir, calls;
const STEP = { id: 'sda', say: 'Jumper Pi pin 3 to the driver SDA pin.', check: 'a jumper from pin 3 to SDA' };

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bob-assembly-'));
  process.env = { ...saved.env, DATABRICKS_HOST: 'example.cloud.databricks.com', DATABRICKS_TOKEN: 'test-only', DATABRICKS_WAREHOUSE_ID: 'wh1', BOB_ASSEMBLY_LOG: '1', SUPABASE_URL: '', GITHUB_TOKEN: '', BOB_TEAM_TOKEN: '' };
  delete process.env.DATABRICKS_TABLE;
  calls = [];
  global.fetch = async (url, opts) => { calls.push({ url, body: JSON.parse(opts.body) }); return new Response(JSON.stringify({ status: { state: 'SUCCEEDED' } }), { status: 200 }); };
  assembly._internal.setOff(false);
  assembly._internal.setCrowd({});
  while (assembly._internal.queue.length) assembly._internal.queue.pop();
  assembly.reset();
  assembly.init(dir);
});

test('a step check becomes a row: attempt, ok, what was off, no camera frame and no maker words', async () => {
  assembly.reply({ say: 'Here is the plan.', phase: 'plan', via: 'elevenlabs-agent', plan: { title: 'Pan head', steps: [STEP, { id: 'ch0' }] } });
  assembly.check({ image: 'data:image/jpeg;base64,AAAA', text: 'my words', step: STEP }, { seen: 'The jumper is on pin 5.', confident: false, ask: 'Move it to pin 3?' });
  assembly.check({ image: 'data:image/jpeg;base64,AAAA', step: STEP }, { seen: 'Pin 3 to SDA.', confident: true, via: 'claude' });
  const rows = fs.readFileSync(assembly._internal.file, 'utf8').trim().split('\n').map(JSON.parse);
  assert.deepEqual(rows.map((r) => [r.kind, r.ok, r.attempt]), [['plan', undefined, undefined], ['check', false, 1], ['check', true, 2]]);
  assert.equal(rows[1].ask, 'Move it to pin 3?');
  assert.equal(rows[1].project, 'Pan head');
  assert.equal(rows[1].brain, 'elevenlabs-agent');
  assert.equal(rows[0].steps_total, 2);
  const raw = fs.readFileSync(assembly._internal.file, 'utf8');
  assert.doesNotMatch(raw, /base64|my words/);
});

test('sent to Databricks as one parameterized INSERT (values never pasted into the SQL)', async () => {
  assembly.check({ step: STEP }, { seen: "Robert'); DROP TABLE x;--", confident: false, ask: 'Which pin?' });
  assert.equal(await assembly.flush(), 1);
  const { url, body } = calls[0];
  assert.equal(url, 'https://example.cloud.databricks.com/api/2.0/sql/statements');
  assert.equal(body.warehouse_id, 'wh1');
  assert.match(body.statement, /^INSERT INTO workspace\.default\.bob_assembly_events \(ts, session, /);
  assert.doesNotMatch(body.statement, /DROP|Robert/);
  assert.ok(body.parameters.some((p) => p.value === "Robert'); DROP TABLE x;--" && p.type === 'STRING'));
  assert.ok(body.parameters.some((p) => p.name === 'ok_0' && p.value === 'false' && p.type === 'BOOLEAN'));
  assert.equal(assembly._internal.queue.length, 0);
});

test('first send to a new workspace creates the table, then inserts', async () => {
  let n = 0;
  global.fetch = async (url, opts) => {
    calls.push({ body: JSON.parse(opts.body) });
    if (n++ === 0) return new Response(JSON.stringify({ status: { state: 'FAILED', error: { message: '[TABLE_OR_VIEW_NOT_FOUND] bob_assembly_events' } } }), { status: 200 });
    return new Response(JSON.stringify({ status: { state: 'SUCCEEDED' } }), { status: 200 });
  };
  assembly.check({ step: STEP }, { seen: 'ok', confident: true });
  assert.equal(await assembly.flush(), 1);
  assert.deepEqual(calls.map((c) => c.body.statement.split(' ')[0]), ['INSERT', 'CREATE', 'INSERT']);
  assert.match(calls[1].body.statement, /CREATE TABLE IF NOT EXISTS workspace\.default\.bob_assembly_events \(ts TIMESTAMP, .*ok BOOLEAN/);
});

test('no rights or no table access: Databricks is switched off for the run, the local log keeps everything', async () => {
  global.fetch = async () => new Response(JSON.stringify({ message: 'PERMISSION_DENIED' }), { status: 403 });
  assembly.check({ step: STEP }, { seen: 'x', confident: true });
  assert.equal(await assembly.flush(), 0);
  assembly.check({ step: STEP }, { seen: 'y', confident: true });
  calls = []; global.fetch = async () => { calls.push(1); return new Response('{}'); };
  assert.equal(await assembly.flush(), 0);
  assert.equal(calls.length, 0);                                    // not tried again this run
  assert.equal(fs.readFileSync(assembly._internal.file, 'utf8').trim().split('\n').length, 2);
});

test('done row counts first-try passes; history tells which steps a maker tends to miss', async () => {
  assembly.reply({ say: 'Plan.', phase: 'plan', plan: { title: 'Pan head', steps: [STEP, { id: 'ch0' }] } });
  assembly.check({ step: STEP }, { seen: 'wrong pin', confident: false, ask: 'Pin 3?' });
  assembly.check({ step: STEP }, { seen: 'right', confident: true });
  assembly.check({ step: { id: 'ch0', say: 'Servo on channel 0.' } }, { seen: 'right', confident: true });
  const done = assembly.reply({ say: 'You built it!', phase: 'done' });
  assert.deepEqual([done.kind, done.steps_total, done.first_try], ['done', 2, 1]);
  assert.deepEqual(assembly.history(), { sda: { tries: 2, firstTry: 0, misses: 1 }, ch0: { tries: 1, firstTry: 1, misses: 0 } });
});

test('a look with no step (inventory, a spot) is not a step check', () => {
  assert.equal(assembly.check({ image: 'x' }, { seen: 'parts', confident: true }), null);
});

test('every builder\'s log: a step most people miss gets a heads-up, the slip Bob saw most, asked with the project bound', async () => {
  global.fetch = async (url, opts) => {
    calls.push({ body: JSON.parse(opts.body) });
    return new Response(JSON.stringify({ status: { state: 'SUCCEEDED' }, result: { data_array: [['sda', '5', '3', 'The jumper is on pin 5.'], ['ch0', '5', '0', null], ['gnd', '2', '2', 'No ground wire.']] } }), { status: 200 });
  };
  assembly.reply({ say: 'Plan.', phase: 'plan', plan: { title: "Pan head'; DROP", steps: [STEP, { id: 'ch0' }] } });
  await assembly.insights(1000);
  const q = calls.find((c) => /WITH firsts/.test(c.body.statement));
  assert.ok(q, 'insights query sent');
  assert.doesNotMatch(q.body.statement, /DROP/);
  assert.deepEqual(q.body.parameters, [{ name: 'project', value: "Pan head'; DROP", type: 'STRING' }]);
  const [sda, ch0, gnd] = assembly.coach([STEP, { id: 'ch0', say: 'Servo on channel 0.' }, { id: 'gnd', say: 'Ground.' }]);
  assert.equal(sda.heads, 'Heads up: 3 of 5 builders miss this one at first. Usually the jumper is on pin 5.');
  assert.equal(ch0.heads, undefined);                               // nobody misses it
  assert.equal(gnd.heads, undefined);                               // two builders are not a crowd
  assert.match(assembly.brief([STEP]), /step sda: when you give it, add this heads-up/);
  assert.equal(assembly.brief([STEP]), '');                         // told once
});

test('a step this maker got right first time in a past build is `known` (Bob says less); one they missed gets their own heads-up', () => {
  assembly.check({ step: STEP }, { seen: 'right', confident: true });
  assembly.check({ step: { id: 'ch0' } }, { seen: 'wrong channel', confident: false, ask: 'Channel 0?' });
  assert.deepEqual(assembly.coach([STEP]).map((s) => s.known), [undefined]);   // this build doesn't count yet
  assembly.reset();                                                             // a later build
  const [sda, ch0] = assembly.coach([STEP, { id: 'ch0', say: 'Servo on channel 0.', known: true }]);
  assert.equal(sda.known, true);
  assert.equal(ch0.known, undefined);
  assert.match(ch0.heads, /took you a couple of tries last time/);
});

test('no Databricks: coach still works from this laptop alone, nothing is asked', async () => {
  assembly._internal.setOff(true);
  calls = [];
  await assembly.insights(50);
  assert.equal(calls.length, 0);
  assert.equal(assembly.coach([STEP])[0].heads, undefined);
});

test('the shared log is opt-in: without BOB_ASSEMBLY_LOG=1 nothing is sent or asked for', async () => {
  delete process.env.BOB_ASSEMBLY_LOG;
  assembly.check({ step: { id: 's1', say: 'Wire VCC' } }, { pass: true, confident: true });
  assert.equal(await assembly.flush(), 0);
  await assembly.insights(50);
  assert.equal(calls.length, 0);
});

test('the note to the brain keeps every word and ends in one period', () => {
  assembly._internal.setCrowd({ sda: { makers: 5, missedFirst: 3, slip: 'The jumper is on pin 5.' } });
  assert.match(assembly.brief([STEP]), /Usually the jumper is on pin 5\.$/);
  assembly.reset();
  assembly._internal.setCrowd({});
  assembly.check({ step: { id: 'ch0' } }, { seen: 'right', confident: true });
  assembly.reset();
  assert.match(assembly.brief([{ id: 'ch0', say: 'Servo on channel 0.' }]), /let them do it\.$/);
});

test('a read-only SQL token: off for the run, and the warning says what to do', async () => {
  const warn = console.warn, said = [];
  console.warn = (m) => said.push(m);
  global.fetch = async () => new Response(JSON.stringify({ status: { state: 'FAILED', error: { message: '[OP_NOT_SUPPORTED_READ_ONLY] CreateTable' } } }), { status: 200 });
  try {
    assembly.check({ step: STEP }, { seen: 'x', confident: true });
    assert.equal(await assembly.flush(), 0);
    assert.match(said.join('\n'), /read-only SQL: make one with full SQL access/);
    calls = []; global.fetch = async () => { calls.push(1); return new Response('{}'); };
    assert.equal(await assembly.flush(), 0);
    assert.equal(calls.length, 0);
  } finally { console.warn = warn; }
});

test('heads-ups only count real desks: simulated eyes and live-test rows are filtered in the SQL', () => {
  assert.match(assembly._internal.insightsSql('t'), /NOT IN \('simulated', 'live-test'\)[\s\S]*NOT IN \('simulated', 'live-test'\)/);
});

test('tools/databricks-check.cjs test builds are rows the log function accepts, all marked live-test', () => {
  const rows = require('../tools/databricks-check.cjs').testBuilds(0);
  assert.equal(rows.length, 19);
  assert.ok(rows.every((r) => r.project === 'bob-livetest' && ['plan', 'check', 'done'].includes(r.kind)));
  assert.ok(rows.filter((r) => r.kind === 'check').every((r) => r.eyes === 'live-test' && r.step_id.startsWith('lt-')));
  assert.ok(rows.every((r) => Object.keys(r).every((k) => k in assembly._internal.COLUMNS)));
});

test('BOB_OFFLINE wins over the opt-in and direct keys: the scripted demo sends nothing', async () => {
  process.env.BOB_OFFLINE = '1';
  try {
    assembly.check({ step: STEP }, { seen: 'x', confident: true });
    assert.equal(await assembly.flush(), 0);
    await assembly.insights(50);
    assert.equal(calls.length, 0);
  } finally { delete process.env.BOB_OFFLINE; }
});

test('a huge local log: history reads only the newest part, fast, and still counts the latest builds', () => {
  const pad = JSON.stringify({ kind: 'check', step_id: 'old', ok: false, attempt: 1, session: 'o', seen: 'x'.repeat(200) }) + '\n';
  fs.writeFileSync(assembly._internal.file, pad.repeat(Math.ceil((assembly._internal.TAIL_BYTES * 1.5) / pad.length)));
  assembly.check({ step: STEP }, { seen: 'right', confident: true });
  const t = Date.now(), h = assembly.history();
  assert.ok(Date.now() - t < 500);
  assert.equal(h.sda.firstTry, 1);
  assert.ok(h.old.tries < Math.ceil((assembly._internal.TAIL_BYTES * 1.5) / pad.length));
});

test('the log function and the app ask Databricks the same heads-up question (the SQL is in both; this keeps them equal)', () => {
  const ts = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'functions', 'log', 'index.ts'), 'utf8');
  const m = ts.match(/const insightsSql = \(table: string\) => `([\s\S]*?)`;/);
  assert.ok(m, 'insightsSql in supabase/functions/log/index.ts');
  assert.equal(m[1].replaceAll('${table}', 'T'), assembly._internal.insightsSql('T'));
  const cols = ts.match(/const COLUMNS: Record<string, string> = \{([\s\S]*?)\};/)[1];
  assert.deepEqual(Object.fromEntries([...cols.matchAll(/(\w+): '(\w+)'/g)].map((x) => [x[1], x[2]])), assembly._internal.COLUMNS);
});
