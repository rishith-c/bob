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

Deno.serve(async (req) => {
  const stop = await gate(req);
  if (stop) return stop;
  if (!Deno.env.get('DATABRICKS_HOST') || !Deno.env.get('DATABRICKS_TOKEN') || !Deno.env.get('DATABRICKS_WAREHOUSE_ID'))
    return json({ error: 'no Databricks secrets set (DATABRICKS_HOST, DATABRICKS_TOKEN, DATABRICKS_WAREHOUSE_ID)' }, 503);
  let rows: Record<string, string | null>[] = [];
  try { rows = ((await req.json())?.rows ?? []).slice(0, 50).map(clean).filter(Boolean); } catch { return json({ error: 'bad JSON' }, 400); }
  if (!rows.length) return json({ written: 0 });
  const table = /^[A-Za-z0-9_.]+$/.test(Deno.env.get('DATABRICKS_TABLE') ?? '') ? Deno.env.get('DATABRICKS_TABLE')! : 'workspace.default.bob_assembly_events';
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
