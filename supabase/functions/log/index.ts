// Bob's assembly log (main/assembly.js, #17): writes rows to the team's Databricks table with the SQL Statement
// Execution API. Same gate as tts/stt/agent; the Databricks token never leaves Supabase. The SQL is built here from
// a fixed column list with every value bound as a parameter, so a caller can't send SQL of its own.
// Secrets: DATABRICKS_HOST (https://<workspace>.cloud.databricks.com), DATABRICKS_TOKEN, DATABRICKS_WAREHOUSE_ID,
// optional DATABRICKS_TABLE (default workspace.default.bob_assembly_events; created on first use).
import { gate, json } from '../_shared/team.ts';

const COLUMNS: Record<string, string> = {
  ts: 'TIMESTAMP', session: 'STRING', machine: 'STRING', project: 'STRING', kind: 'STRING', step_id: 'STRING',
  step_say: 'STRING', step_check: 'STRING', ok: 'BOOLEAN', attempt: 'INT', ms_on_step: 'BIGINT', seen: 'STRING', ask: 'STRING',
  eyes: 'STRING', brain: 'STRING', steps_total: 'INT', first_try: 'INT',
};
const KINDS = new Set(['check', 'plan', 'done']);

function clean(row: Record<string, unknown>): Record<string, string | null> | null {
  if (!row || typeof row !== 'object' || !KINDS.has(String(row.kind))) return null;
  const out: Record<string, string | null> = {};
  for (const [c, t] of Object.entries(COLUMNS)) {
    const v = row[c];
    if (v === undefined || v === null || v === '') { out[c] = null; continue; }
    if (t === 'BOOLEAN') out[c] = v === true || v === 'true' ? 'true' : 'false';
    else if (t === 'INT' || t === 'BIGINT') { const n = Math.round(Number(v)); out[c] = Number.isFinite(n) ? String(Math.max(0, Math.min(n, 1e12))) : null; }
    else if (t === 'TIMESTAMP') { const d = new Date(String(v)); out[c] = isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString(); }
    else out[c] = String(v).slice(0, 400);
  }
  return out;
}

async function sql(statement: string, parameters: unknown[] = []) {
  const host = (Deno.env.get('DATABRICKS_HOST') ?? '').replace(/\/+$/, '');
  const res = await fetch(`${host}/api/2.0/sql/statements`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${Deno.env.get('DATABRICKS_TOKEN')}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ warehouse_id: Deno.env.get('DATABRICKS_WAREHOUSE_ID'), statement, parameters, wait_timeout: '30s' }),
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok || out?.status?.state === 'FAILED') throw new Error(out?.status?.error?.message || out?.message || `Databricks ${res.status}`);
  return out;
}

const insightsSql = (table: string) => `WITH firsts AS (
  SELECT step_id, session, ok FROM ${table}
  WHERE kind = 'check' AND attempt = 1 AND coalesce(eyes, '') NOT IN ('simulated', 'live-test') AND (:project = '' OR project = :project)
), slips AS (
  SELECT step_id, seen, count(*) AS n FROM ${table}
  WHERE kind = 'check' AND NOT ok AND seen IS NOT NULL AND coalesce(eyes, '') NOT IN ('simulated', 'live-test') AND (:project = '' OR project = :project)
  GROUP BY step_id, seen
), top AS (SELECT step_id, max_by(seen, n) AS slip FROM slips GROUP BY step_id)
SELECT f.step_id, count(DISTINCT f.session) AS makers, count_if(NOT f.ok) AS missed_first, any_value(t.slip) AS slip
FROM firsts f LEFT JOIN top t ON t.step_id = f.step_id GROUP BY f.step_id`;

Deno.serve(async (req) => {
  const stop = await gate(req);
  if (stop) return stop;
  if (!Deno.env.get('DATABRICKS_HOST') || !Deno.env.get('DATABRICKS_TOKEN') || !Deno.env.get('DATABRICKS_WAREHOUSE_ID'))
    return json({ error: 'no Databricks secrets set (DATABRICKS_HOST, DATABRICKS_TOKEN, DATABRICKS_WAREHOUSE_ID)' }, 503);
  let body: { rows?: unknown[]; insights?: { project?: string } } = {};
  try { body = await req.json(); } catch { return json({ error: 'bad JSON' }, 400); }
  const table = /^[A-Za-z0-9_.]+$/.test(Deno.env.get('DATABRICKS_TABLE') ?? '') ? Deno.env.get('DATABRICKS_TABLE')! : 'workspace.default.bob_assembly_events';
  // Read side: what every builder's checks say about each step of a project (main/assembly.js insights()).
  // Counts only, per step; the one text is the slip Bob saw most often. Same SQL as main/assembly.js insightsSql.
  if (body?.insights) {
    const project = String(body.insights.project ?? '').slice(0, 120);
    try {
      const out = await sql(insightsSql(table), [{ name: 'project', value: project, type: 'STRING' }]);
      const steps: Record<string, unknown> = {};
      for (const [id, makers, missed, slip] of out?.result?.data_array ?? []) if (id) steps[id] = { makers: +makers || 0, missedFirst: +missed || 0, slip: slip ?? '' };
      return json({ steps });
    } catch (e) {
      if (/TABLE_OR_VIEW_NOT_FOUND|not found/i.test(String((e as Error).message))) return json({ steps: {} });
      return json({ error: String((e as Error).message).slice(0, 300) }, 502);
    }
  }
  const rows = (Array.isArray(body?.rows) ? body.rows : []).slice(0, 50).map((r) => clean(r as Record<string, unknown>)).filter(Boolean) as Record<string, string | null>[];
  if (!rows.length) return json({ written: 0 });
  const names = Object.keys(COLUMNS), parameters: unknown[] = [];
  const values = rows.map((row, i) => '(' + names.map((c) => {
    if (row[c] === null) return 'NULL';
    parameters.push({ name: `${c}_${i}`, value: row[c], type: COLUMNS[c] });
    return `:${c}_${i}`;
  }).join(', ') + ')');
  const insert = `INSERT INTO ${table} (${names.join(', ')}) VALUES ${values.join(', ')}`;
  try {
    try { await sql(insert, parameters); } catch (e) {
      if (!/TABLE_OR_VIEW_NOT_FOUND|not found/i.test(String((e as Error).message))) throw e;
      await sql(`CREATE TABLE IF NOT EXISTS ${table} (${Object.entries(COLUMNS).map(([c, t]) => `${c} ${t}`).join(', ')}) COMMENT 'Bob: one row per assembly event'`);
      await sql(insert, parameters);
    }
    return json({ written: rows.length });
  } catch (e) {
    return json({ error: String((e as Error).message).slice(0, 300) }, 502);
  }
});
