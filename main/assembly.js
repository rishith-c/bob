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
//   insights(waitMs)     -> what every builder's log says about this project's steps (Databricks), cached per plan
//   coach(steps)         -> the steps with `known` (this maker got it right first time before, so Bob says less)
//                           and `heads` (a one-line heads-up where most builders slip, or where this maker did)
//   brief(steps)         -> the same, as one note for the brain ('' when nothing changed since the last note)
// Bob is meant to be needed less over time: he steps back where you've shown you know a step, and only speaks up
// where people really do slip. The crowd numbers count builders, not names: a session is a random id per build.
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
let crowd = {};                 // step id -> { makers, missedFirst, slip } from every builder's checks
let crowdFor = null, crowdAt = 0, asking = null;

const clip = (s, n = 300) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, n) : '');
function voiceLib() { try { return require('./voice'); } catch { return null; } }
const direct = () => !!(process.env.DATABRICKS_HOST && process.env.DATABRICKS_TOKEN && process.env.DATABRICKS_WAREHOUSE_ID);
// Opt-in: nothing about a build leaves this laptop (write or read) unless the owner sets BOB_ASSEMBLY_LOG=1.
const offline = () => /^(1|true|yes)$/i.test(process.env.BOB_OFFLINE || '');   // the scripted demo: no network at all
const remote = () => !off && !offline() && process.env.BOB_ASSEMBLY_LOG === '1' && (direct() || !!voiceLib()?.sharedReady?.());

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
      insights().catch(() => {});
      return add({ kind: 'plan', steps_total: stepsTotal || null });
    }
  }
  if (r.phase === 'done' && attempts.size && !doneLogged) {
    doneLogged = true;               // the done line, the recap and any chat after it are one finished build
    const row = add({ kind: 'done', steps_total: stepsTotal || attempts.size, first_try: passedFirst.size });
    flush().catch(() => {});
    return row;
  }
  return null;
}

// Start over: a new build, a new session id.
let doneLogged = false;
function reset() { doneLogged = false; lastBrief = ''; session = crypto.randomUUID(); project = ''; stepsTotal = 0; current = { id: null, since: 0 }; attempts.clear(); passedFirst.clear(); }

// The newest TAIL_BYTES of the log (thousands of checks): coach() reads it before every plan, and the file only grows.
// The first line of a cut read is partial; JSON.parse drops it.
const TAIL_BYTES = 2 * 1024 * 1024;
function tail(f) {
  const size = fs.statSync(f).size;
  if (size <= TAIL_BYTES) return fs.readFileSync(f, 'utf8');
  const fd = fs.openSync(f, 'r');
  try { const buf = Buffer.alloc(TAIL_BYTES); fs.readSync(fd, buf, 0, TAIL_BYTES, size - TAIL_BYTES); return buf.toString('utf8'); } finally { fs.closeSync(fd); }
}

// The maker's record on this laptop, from the local log: which steps they tend to miss. Bob can use it to say less
// where they never miss, and slow down where they do.
function history({ past = false } = {}) {
  const out = {};
  if (!file) return out;
  let lines = [];
  try { lines = tail(file).split('\n'); } catch { return out; }
  for (const line of lines) {
    let r; try { r = JSON.parse(line); } catch { continue; }
    if (r.kind !== 'check' || !r.step_id || (past && r.session === session)) continue;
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

// Errors that won't fix themselves this run: no rights, no function, no secrets, offline, or a read-only token.
const stopFor = (msg) => /\b(401|403|404|503)\b|PERMISSION|not set|no databricks|offline|READ_ONLY/i.test(msg);
// A read-only SQL token reads fine and fails on the first write, with an error that doesn't say what to do.
const why = (msg) => (/READ_ONLY/i.test(msg) ? 'the Databricks token is read-only SQL: make one with full SQL access and set DATABRICKS_TOKEN again' : msg.slice(0, 160));

function flush() {
  if (sending) return sending;
  if (!queue.length || !remote()) return Promise.resolve(0);
  const rows = queue.slice(0, BATCH);
  sending = send(rows).then(() => { queue = queue.slice(rows.length); return rows.length; }, (e) => {
    const msg = String(e.message || e);
    if (stopFor(msg)) { off = true; console.warn(`assembly: Databricks off for this run (${why(msg)}); rows stay in the local log`); }
    else console.warn(`assembly: will retry (${msg.slice(0, 160)})`);
    return 0;
  }).finally(() => { sending = null; });
  return sending;
}

// ---- learning from every build ----
// Per step of this project: how many builders checked it, how many missed it on the first look, and the slip Bob
// saw most often. Simulated eyes and tools/databricks-check.js rows (eyes 'live-test') don't count: a heads-up has to
// come from real desks.
const insightsSql = (table) => `WITH firsts AS (
  SELECT step_id, session, ok FROM ${table}
  WHERE kind = 'check' AND attempt = 1 AND coalesce(eyes, '') NOT IN ('simulated', 'live-test') AND (:project = '' OR project = :project)
), slips AS (
  SELECT step_id, seen, count(*) AS n FROM ${table}
  WHERE kind = 'check' AND NOT ok AND seen IS NOT NULL AND coalesce(eyes, '') NOT IN ('simulated', 'live-test') AND (:project = '' OR project = :project)
  GROUP BY step_id, seen
), top AS (SELECT step_id, max_by(seen, n) AS slip FROM slips GROUP BY step_id)
SELECT f.step_id, count(DISTINCT f.session) AS makers, count_if(NOT f.ok) AS missed_first, any_value(t.slip) AS slip
FROM firsts f LEFT JOIN top t ON t.step_id = f.step_id GROUP BY f.step_id`;

function crowdFrom(rows) {
  const out = {};
  for (const [id, makers, missed, slip] of rows || []) if (id) out[id] = { makers: +makers || 0, missedFirst: +missed || 0, slip: slip || '' };
  return out;
}

async function fetchCrowd(proj) {
  if (direct()) {
    try {
      const out = await sql({ statement: insightsSql(tableName()), parameters: [{ name: 'project', value: proj || '', type: 'STRING' }] });
      return crowdFrom(out.result?.data_array);
    } catch (e) { if (/TABLE_OR_VIEW_NOT_FOUND|not found/i.test(e.message)) return {}; throw e; }
  }
  const res = await voiceLib().edge('log', JSON.stringify({ insights: { project: proj || '' } }), 'application/json');
  return (await res.json().catch(() => ({}))).steps || {};
}

// Waits at most waitMs for fresh numbers; whatever is cached is used after that.
function insights(waitMs = 0) {
  if (!remote()) return Promise.resolve(crowd);
  if (!asking && (crowdFor !== project || Date.now() - crowdAt > 60000)) {
    const proj = project;
    asking = fetchCrowd(proj).then((c) => { crowd = c; crowdFor = proj; crowdAt = Date.now(); return c; }, (e) => {
      if (stopFor(String(e.message))) { off = true; console.warn(`assembly: no insights this run (${why(String(e.message))})`); }
      return crowd;
    }).finally(() => { asking = null; });
  }
  if (!asking) return Promise.resolve(crowd);
  return Promise.race([asking, new Promise((r) => setTimeout(() => r(crowd), waitMs).unref?.())]);
}

const lowerFirst = (t) => t.replace(/^[A-Z](?![A-Z])/, (c) => c.toLowerCase()).replace(/[.!]+$/, '');
const MIN_MAKERS = 3, SLIP_RATE = 0.4;
function coach(steps) {
  if (!Array.isArray(steps)) return steps;
  const mine = history({ past: true });
  return steps.map((s) => {
    if (!s || !s.id) return s;
    const out = { ...s }, m = mine[s.id], c = crowd[s.id];
    delete out.known; delete out.heads;
    if (m && m.firstTry > 0 && m.misses === 0) out.known = true;                 // right first time, every time
    else if (m && m.misses) out.heads = 'This one took you a couple of tries last time, so take it slowly.';
    else if (c && c.makers >= MIN_MAKERS && c.missedFirst / c.makers >= SLIP_RATE)
      out.heads = `Heads up: ${c.missedFirst} of ${c.makers} builders miss this one at first${c.slip ? `. Usually ${lowerFirst(clip(c.slip, 90))}` : ''}.`;
    return out;
  });
}

let lastBrief = '';
function brief(steps) {
  const lines = (coach(steps) || []).filter((s) => s && (s.known || s.heads)).map((s) => s.known
    ? `step ${s.id}: this maker has done it right before - say it in a few words and let them do it`
    : `step ${s.id}: when you give it, add this heads-up in your own words: ${s.heads}`);
  const text = lines.length ? `From Bob's assembly log: ${lines.join('; ').replace(/\.$/, '')}.` : '';
  if (text === lastBrief) return '';                                            // told once per change
  lastBrief = text;
  return text;
}

module.exports = { init, check, reply, reset, history, flush, insights, coach, brief, _internal: { TAIL_BYTES, insertSql, createSql, insightsSql, COLUMNS, get queue() { return queue; }, get file() { return file; }, setOff: (v) => { off = v; }, setCrowd: (c) => { crowd = c; crowdFor = project; crowdAt = Date.now(); } } };
