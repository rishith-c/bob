// Assembly log (varun/claude, #17): one row per thing that happens in a build, for Databricks. Every step check Bob
// does becomes a row (passed or not, what was off in Bob's words, which attempt, time on the step), plus a row when a
// plan is settled and when the build is done. Rows go to a local JSONL file first, so nothing is lost offline, then in
// batches to the team's Databricks table through the Supabase function `log` (the Databricks token stays in Supabase
// secrets), or straight to Databricks when DATABRICKS_HOST / DATABRICKS_TOKEN / DATABRICKS_WAREHOUSE_ID are in .env.
// Never logged: camera frames, and the maker's own words. Only Bob's step text and what he saw.
//   init(dir)            -> where the local log lives (Electron: app.getPath('userData'))
//   check(req, result)   -> a bob:look with a step: the step check
//   reply(r)             -> a brain reply: plan settled, build done
//   history()            -> { [step id]: { tries, firstTry, misses } } over every logged build on this laptop
//   flush()              -> sends what's queued now (also every 5 s, and at quit)
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const BATCH = 50;
const COLUMNS = { ts: 'TIMESTAMP', session: 'STRING', machine: 'STRING', project: 'STRING', kind: 'STRING', step_id: 'STRING',
  step_say: 'STRING', step_check: 'STRING', ok: 'BOOLEAN', attempt: 'INT', ms_on_step: 'BIGINT', seen: 'STRING', ask: 'STRING',
  eyes: 'STRING', brain: 'STRING', steps_total: 'INT', first_try: 'INT' };

let file = null;
let session = crypto.randomUUID();
let project = '';
let brainVia = '';
let stepsTotal = 0;
let current = { id: null, since: 0 };
const attempts = new Map();     // step id -> checks so far this session
const passedFirst = new Set();  // step ids passed on the first check this session
let queue = [];
let timer = null;
let sending = null;
let off = false;                // Databricks said no for good (no table rights, bad token): stop trying this run

const clip = (s, n = 300) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, n) : '');
function voiceLib() { try { return require('./voice'); } catch { return null; } }
const direct = () => !!(process.env.DATABRICKS_HOST && process.env.DATABRICKS_TOKEN && process.env.DATABRICKS_WAREHOUSE_ID);
const remote = () => !off && (direct() || !!voiceLib()?.sharedReady?.());

function init(dir) {
  try { fs.mkdirSync(dir, { recursive: true }); file = path.join(dir, 'assembly-log.jsonl'); } catch { file = null; }
  if (!timer) { timer = setInterval(() => { flush().catch(() => {}); }, 5000); timer.unref?.(); }
}

function add(row) {
  const full = { ts: new Date().toISOString(), session, machine: process.platform, project, brain: brainVia, ...row };
  for (const k of Object.keys(full)) if (!(k in COLUMNS)) delete full[k];
  if (file) { try { fs.appendFileSync(file, JSON.stringify(full) + '\n'); } catch { /* the queue still has it */ } }
  queue.push(full);
  if (queue.length > 500) queue = queue.slice(-500);
  return full;
}

// A step check: bob:look({ image, step: { id, say, check } }) -> { seen, confident, ask?, simulated, via? }
function check(req, result) {
  const step = req && req.step;
  if (!step || !step.id || !result) return null;
  const id = clip(String(step.id), 80);
  if (current.id !== id) current = { id, since: Date.now() };
  const n = (attempts.get(id) || 0) + 1;
  attempts.set(id, n);
  const ok = !!result.confident && !result.ask;
  if (ok && n === 1) passedFirst.add(id);
  return add({ kind: 'check', step_id: id, step_say: clip(step.say), step_check: clip(step.check), ok, attempt: n,
    ms_on_step: Date.now() - current.since, seen: clip(result.seen), ask: clip(result.ask),
    eyes: result.simulated ? 'simulated' : clip(result.via || result.source || 'live', 40) });
}

// A brain reply: the plan it settles, and the end of the build.
function reply(r) {
  if (!r || typeof r !== 'object') return null;
  if (r.via || r.simulated !== undefined) brainVia = r.simulated ? 'simulated' : clip(r.via || 'claude', 40);
  if (r.plan && r.plan.title) {
    const title = clip(r.plan.title, 120), total = Array.isArray(r.plan.steps) ? r.plan.steps.length : 0;
    if (title !== project || (total && total !== stepsTotal)) {
      project = title; if (total) stepsTotal = total;
      return add({ kind: 'plan', steps_total: stepsTotal || null });
    }
  }
  if (r.phase === 'done' && attempts.size) {
    const row = add({ kind: 'done', steps_total: stepsTotal || attempts.size, first_try: passedFirst.size });
    flush().catch(() => {});
    return row;
  }
  return null;
}

// Start over: a new build, a new session id.
function reset() { session = crypto.randomUUID(); project = ''; stepsTotal = 0; current = { id: null, since: 0 }; attempts.clear(); passedFirst.clear(); }

// The maker's record on this laptop, from the local log: which steps they tend to miss. Bob can use it to say less
// where they never miss, and slow down where they do.
function history() {
  const out = {};
  if (!file) return out;
  let lines = [];
  try { lines = fs.readFileSync(file, 'utf8').split('\n'); } catch { return out; }
  for (const line of lines) {
    let r; try { r = JSON.parse(line); } catch { continue; }
    if (r.kind !== 'check' || !r.step_id) continue;
    const h = (out[r.step_id] ??= { tries: 0, firstTry: 0, misses: 0 });
    h.tries++;
    if (!r.ok) h.misses++;
    else if (r.attempt === 1) h.firstTry++;
  }
  return out;
}

// ---- sending to Databricks ----
function insertSql(rows, table) {
  const names = Object.keys(COLUMNS), params = [];
  const values = rows.map((row, i) => '(' + names.map((c) => {
    const v = row[c];
    if (v === undefined || v === null || v === '') return 'NULL';
    params.push({ name: `${c}_${i}`, value: String(v), type: COLUMNS[c] });
    return `:${c}_${i}`;
  }).join(', ') + ')');
  return { statement: `INSERT INTO ${table} (${names.join(', ')}) VALUES ${values.join(', ')}`, parameters: params };
}
const tableName = () => (/^[A-Za-z0-9_.`]+$/.test(process.env.DATABRICKS_TABLE || '') ? process.env.DATABRICKS_TABLE : 'workspace.default.bob_assembly_events');
const createSql = (table) => `CREATE TABLE IF NOT EXISTS ${table} (${Object.entries(COLUMNS).map(([c, t]) => `${c} ${t}`).join(', ')}) COMMENT 'Bob: one row per assembly event (step checks, plans, finished builds)'`;

async function sql(body) {
  const host = process.env.DATABRICKS_HOST.replace(/\/+$/, '').replace(/^(?!https?:\/\/)/, 'https://');
  const res = await fetch(`${host}/api/2.0/sql/statements`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.DATABRICKS_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ warehouse_id: process.env.DATABRICKS_WAREHOUSE_ID, wait_timeout: '30s', ...body }),
    signal: AbortSignal.timeout(40000),
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok || out.status?.state === 'FAILED') throw Object.assign(new Error(out.status?.error?.message || out.message || `Databricks ${res.status}`), { status: res.status });
  return out;
}

async function send(rows) {
  if (direct()) {
    const table = tableName();
    try { await sql(insertSql(rows, table)); } catch (e) {
      if (!/TABLE_OR_VIEW_NOT_FOUND|not found/i.test(e.message)) throw e;
      await sql({ statement: createSql(table) });
      await sql(insertSql(rows, table));
    }
    return;
  }
  const res = await voiceLib().edge('log', JSON.stringify({ rows }), 'application/json');
  await res.json().catch(() => ({}));
}

function flush() {
  if (sending) return sending;
  if (!queue.length || !remote()) return Promise.resolve(0);
  const rows = queue.slice(0, BATCH);
  sending = send(rows).then(() => { queue = queue.slice(rows.length); return rows.length; }, (e) => {
    const msg = String(e.message || e);
    // no rights, no function deployed, no secrets yet: stop for this run
    if (/\b(401|403|404|503)\b|PERMISSION|not set|no databricks/i.test(msg)) { off = true; console.warn(`assembly: Databricks off for this run (${msg.slice(0, 160)}); rows stay in the local log`); }
    else console.warn(`assembly: will retry (${msg.slice(0, 160)})`);
    return 0;
  }).finally(() => { sending = null; });
  return sending;
}

module.exports = { init, check, reply, reset, history, flush, _internal: { insertSql, createSql, COLUMNS, get queue() { return queue; }, get file() { return file; }, setOff: (v) => { off = v; } } };
