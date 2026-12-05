// Databricks connection check for Bob's assembly log (#17), through the same Supabase function the app uses.
//   node tools/databricks-check.cjs          -> writes 4 labelled test builds, reads the step numbers back
//   node tools/databricks-check.cjs --read   -> only reads (safe with a read-only token)
// Test rows: project 'bob-livetest', step ids 'lt-*', eyes 'live-test'. Bob's heads-ups never count them.
// Needs what the app needs: `gh auth login` with push access to the repo, or BOB_TEAM_TOKEN.
const crypto = require('crypto');
const voice = require('../main/voice.js');

const P = 'bob-livetest';
async function call(body) {
  const t = Date.now();
  const res = await voice.edge('log', JSON.stringify(body), 'application/json');
  return { out: await res.json(), ms: Date.now() - t };
}

function testBuilds(now = Date.now()) {
  const rows = [], base = { machine: process.platform, project: P, brain: 'live-test' };
  for (let k = 0; k < 4; k++) {
    const session = crypto.randomUUID(), miss = k < 3, at = (s) => new Date(now + s * 1000).toISOString();
    rows.push({ ...base, kind: 'plan', ts: at(0), session, steps_total: 2 });
    rows.push({ ...base, kind: 'check', ts: at(1), session, step_id: 'lt-sda', step_say: 'Jumper Pi pin 3 to the driver SDA pin.', ok: !miss, attempt: 1,
      ms_on_step: 20000, seen: miss ? 'The jumper is on pin 5.' : 'Pin 3 to SDA.', ask: miss ? 'Move it to pin 3?' : '', eyes: 'live-test' });
    if (miss) rows.push({ ...base, kind: 'check', ts: at(2), session, step_id: 'lt-sda', ok: true, attempt: 2, ms_on_step: 35000, seen: 'Pin 3 to SDA.', eyes: 'live-test' });
    rows.push({ ...base, kind: 'check', ts: at(3), session, step_id: 'lt-ch0', ok: true, attempt: 1, ms_on_step: 9000, seen: 'Servo on channel 0.', eyes: 'live-test' });
    rows.push({ ...base, kind: 'done', ts: at(4), session, steps_total: 2, first_try: miss ? 1 : 2 });
  }
  return rows;
}

async function main() {
  if (!process.argv.includes('--read')) {
    const w = await call({ rows: testBuilds() });
    console.log(w.out.written ? `write: ${w.out.written} rows in ${w.ms} ms` : `write FAILED: ${w.out.error || JSON.stringify(w.out)}`);
    if (/READ_ONLY/.test(w.out.error || '')) console.log('  -> the token is read-only SQL: make one with full SQL access, then supabase secrets set DATABRICKS_TOKEN=...');
  }
  const r = await call({ insights: { project: P } });
  if (!r.out.steps) return console.log(`read FAILED: ${r.out.error || JSON.stringify(r.out)}`);
  console.log(`read: ${Object.keys(r.out.steps).length} steps in ${r.ms} ms (live-test rows are filtered out of real heads-ups, so 0 is normal once the function is redeployed)`);
  for (const [id, s] of Object.entries(r.out.steps)) console.log(`  ${id}: ${s.missedFirst} of ${s.makers} missed first time${s.slip ? ` - usually "${s.slip}"` : ''}`);
}

if (require.main === module) main().then(() => process.exit(0), (e) => { console.error('FAILED:', e.message); process.exit(1); });
module.exports = { testBuilds };
