-- Bob's assembly log in Databricks (#17): queries for a dashboard and a Genie space.
-- Table: workspace.default.bob_assembly_events, one row per event. kind = 'check' (a step check: ok, attempt,
-- ms_on_step, seen, ask), 'plan' (a settled plan: project, steps_total) or 'done' (a finished build: first_try).
-- Genie space: add this table, and as instructions: "Each row is one thing that happened while a maker built a
-- project with Bob. ok = false is a mistake Bob's camera caught. attempt 1 + ok = true is a step done right the first
-- time. Use step_say for the step's wording."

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
