-- Bob's assembly log in Databricks (#17): queries for a dashboard and a Genie space.
-- Table: workspace.default.bob_assembly_events, one row per event. kind = 'check' (a step check: ok, attempt,
-- ms_on_step, seen, ask), 'plan' (a settled plan: project, steps_total) or 'done' (a finished build: first_try).
-- Genie space: add this table, and as instructions: "Each row is one thing that happened while a maker built a
-- project with Bob. ok = false is a mistake Bob's camera caught. attempt 1 + ok = true is a step done right the first
-- time. Use step_say for the step's wording. eyes = 'simulated' or 'live-test' are not real builds: leave them out
-- unless asked. Each session is one build by one maker (a random id, no names)."
-- Good Genie questions: "Which step do people miss most?", "Are builders getting faster at the Pi wiring?",
-- "What kind of mistake is most common?" (uses bob_mistake_fingerprints).

-- 1. Steps makers get wrong most (where Bob should explain more)
SELECT step_id, any_value(step_say) AS step, count_if(NOT ok) AS mistakes, count(*) AS checks,
       round(100 * count_if(NOT ok) / count(*), 0) AS mistake_pct
FROM workspace.default.bob_assembly_events WHERE kind = 'check'
GROUP BY step_id ORDER BY mistakes DESC LIMIT 10;

-- 2. What the mistakes were (Bob's own words about what he saw)
SELECT step_id, ask AS what_bob_asked, seen AS what_bob_saw, count(*) AS times
FROM workspace.default.bob_assembly_events WHERE kind = 'check' AND NOT ok AND ask IS NOT NULL
GROUP BY step_id, ask, seen ORDER BY times DESC LIMIT 20;

-- 3. Needing Bob less over time: first-try rate per build, in order (the line should go up)
SELECT session, min(ts) AS started, any_value(project) AS project,
       round(100 * count_if(ok AND attempt = 1) / count(DISTINCT step_id), 0) AS first_try_pct,
       round(sum(ms_on_step) / 60000, 1) AS minutes_on_checks
FROM workspace.default.bob_assembly_events WHERE kind = 'check'
GROUP BY session ORDER BY started;

-- 4. Time per step (where makers slow down)
SELECT step_id, any_value(step_say) AS step, round(percentile(ms_on_step, 0.5) / 1000, 0) AS median_seconds
FROM workspace.default.bob_assembly_events WHERE kind = 'check' AND ok
GROUP BY step_id ORDER BY median_seconds DESC;

-- 5. Finished builds
SELECT ts, project, steps_total, first_try, brain FROM workspace.default.bob_assembly_events
WHERE kind = 'done' ORDER BY ts DESC;

-- 6. Mistake fingerprints: what KIND of slip each miss was, read by Databricks' own model (AI Functions) from what
--    Bob saw. One look tells you whether a step's wording or the board's silkscreen is the problem.
CREATE OR REPLACE VIEW workspace.default.bob_mistake_fingerprints AS
SELECT step_id, any_value(step_say) AS step,
       ai_classify(seen, ARRAY('off by one pin', 'wrong header or row', 'reversed or swapped', 'missing wire or part',
                               'loose or not seated', 'wrong part', 'other')) AS fingerprint,
       count(*) AS times
FROM workspace.default.bob_assembly_events
WHERE kind = 'check' AND NOT ok AND seen IS NOT NULL AND coalesce(eyes, '') NOT IN ('simulated', 'live-test')
GROUP BY step_id, fingerprint;
SELECT * FROM workspace.default.bob_mistake_fingerprints ORDER BY times DESC;

-- 7. What Bob tells the next builder (the same query main/assembly.js insights() runs before each build): per step,
--    builders who checked it, how many missed it first time, the slip seen most. 3+ builders and 40%+ missing ->
--    Bob gives a one-line heads-up at that step. A step THIS maker got right first time before -> Bob says less.
WITH firsts AS (
  SELECT step_id, session, ok FROM workspace.default.bob_assembly_events
  WHERE kind = 'check' AND attempt = 1 AND coalesce(eyes, '') NOT IN ('simulated', 'live-test')
), slips AS (
  SELECT step_id, seen, count(*) AS n FROM workspace.default.bob_assembly_events
  WHERE kind = 'check' AND NOT ok AND seen IS NOT NULL AND coalesce(eyes, '') NOT IN ('simulated', 'live-test') GROUP BY step_id, seen
), top AS (SELECT step_id, max_by(seen, n) AS slip FROM slips GROUP BY step_id)
SELECT f.step_id, count(DISTINCT f.session) AS builders, count_if(NOT f.ok) AS missed_first, any_value(t.slip) AS usual_slip,
       count(DISTINCT f.session) >= 3 AND count_if(NOT f.ok) / count(DISTINCT f.session) >= 0.4 AS bob_warns
FROM firsts f LEFT JOIN top t ON t.step_id = f.step_id GROUP BY f.step_id ORDER BY missed_first DESC;

-- 8. A three-sentence teaching note per hard step, written by Databricks' model from the real slips (paste the good
--    ones into demo/steps.json as the step's wording, so the NEXT builder needs Bob less).
SELECT step_id, ai_query('databricks-meta-llama-3-3-70b-instruct',
  concat('A beginner is wiring electronics. The step says: "', any_value(step_say), '". These are the mistakes a camera saw: ',
         array_join(collect_set(seen), ' | '), '. Write one short sentence that would have prevented most of them.')) AS better_wording
FROM workspace.default.bob_assembly_events WHERE kind = 'check' AND NOT ok AND seen IS NOT NULL
GROUP BY step_id HAVING count(*) >= 2;

-- 9. The track's question, answered with data: does each build need Bob less than the last? Per laptop, builds in
--    order, the share of steps right on the first look and how many times Bob had to ask. The line should go up.
SELECT machine, session, min(ts) AS started,
       row_number() OVER (PARTITION BY machine ORDER BY min(ts)) AS build_no,
       round(100 * count_if(ok AND attempt = 1) / nullif(count(DISTINCT step_id), 0), 0) AS first_try_pct,
       count_if(NOT ok) AS times_bob_asked
FROM workspace.default.bob_assembly_events
WHERE kind = 'check' AND coalesce(eyes, '') NOT IN ('simulated', 'live-test')
GROUP BY machine, session ORDER BY machine, started;

-- 10. Housekeeping: remove the connection check's test rows (tools/databricks-check.cjs) before a demo, if you like.
-- DELETE FROM workspace.default.bob_assembly_events WHERE project = 'bob-livetest';
