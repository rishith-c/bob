# Bob's shared keys (Supabase Edge Functions)

The provider keys (ElevenLabs now, Gemini later) live only in **Supabase secrets** in project `bob`
(`dqqsnrliexruoyspxmnf`). The app never downloads a key: its main process calls these Edge Functions, which call the
provider and pass back audio or text.

| Function | In | Out |
|---|---|---|
| `tts` | `POST` JSON `{ text, slow? }` | `audio/mpeg`, streamed (header `x-bob-model`) |
| `stt` | `POST` raw recording, `Content-Type` = its mime type | `{ text, model }` |

## Who can use them: anyone who can push to this repo

The app sends the laptop's GitHub login (`gh auth token`) as `x-bob-github`. The function asks GitHub whether that
account can push to `rishith-c/bob` (cached 10 minutes) and refuses everyone else with 401. **Teammates need no setup:**
`gh auth login` (already required by AGENTS.md), then `npm start`. A laptop without gh can use `BOB_TEAM_TOKEN` in
`.env` instead (ask Varun).

`main/voice.js` tries the functions first, then a direct `ELEVENLABS_API_KEY` if that laptop has one, then simulated.

## Deploy and secrets (Varun)

On Windows PowerShell use `npx.cmd` (script execution blocks `npx`).

```
npx.cmd supabase login
npx.cmd supabase secrets set ELEVENLABS_VOICE_ID=... --remote=dqqsnrliexruoyspxmnf
npx.cmd supabase functions deploy tts stt --remote=dqqsnrliexruoyspxmnf --use-api
```

Secrets set: `ELEVENLABS_API_KEY`, `ELEVENLABS_VOICE_ID`, `BOB_TEAM_TOKEN`. Optional: `BOB_REPO` (default
`rishith-c/bob`), `ELEVENLABS_TTS_MODEL`, `ELEVENLABS_STT_MODEL`, `ELEVENLABS_LANGUAGE`.

## agent

`agent` returns a short-lived signed link to the team's ElevenLabs Agent (Bob's brain on laptops without Claude Code,
`main/agent.js`). Same gate as `tts`/`stt`. Deploy: `npx.cmd supabase functions deploy agent --remote=dqqsnrliexruoyspxmnf --use-api --yes`.
The key needs the ElevenLabs Agents (convai) write permission.

## log (Databricks assembly log, #17)

`log` writes Bob's assembly rows (`main/assembly.js`: one per step check, plus plan and done) to the team's Databricks
table with the SQL Statement Execution API. Same gate as the others. The SQL is built in the function from a fixed
column list, with every value bound as a parameter. Without the secrets it answers 503, and the app keeps the rows in
its local log only (`assembly-log.jsonl` in Bob's user-data folder).

One-time setup (whoever owns the Databricks workspace; the token goes into Supabase only, never into the repo or chat):
1. In Databricks: SQL Warehouses -> your warehouse -> Connection details: copy the server hostname and the warehouse
   id (the last part of the HTTP path). Settings -> Developer -> Access tokens: make a token.
2. `npx.cmd supabase secrets set --project-ref dqqsnrliexruoyspxmnf DATABRICKS_HOST=https://<hostname> DATABRICKS_WAREHOUSE_ID=<id> DATABRICKS_TOKEN=<token>`
   Optional: `DATABRICKS_TABLE=<catalog>.<schema>.<table>` (default `workspace.default.bob_assembly_events`, created on
   the first row).
3. Deploy: `npx.cmd supabase functions deploy log --remote=dqqsnrliexruoyspxmnf --use-api --yes`.

The token needs **full SQL access**. A token made with the read-only SQL level reads fine but every write fails with
`OP_NOT_SUPPORTED_READ_ONLY`; the app then turns the log off for the run and says so.

Read side: `POST {"insights": {"project": "<plan title>"}}` returns, per step, `{ makers, missedFirst, slip }`: how many
builders checked it, how many missed it on the first look, and the slip Bob saw most. Simulated eyes and the check
tool's rows (`eyes = 'live-test'`) are left out. `main/assembly.js` asks it before each build; at a step 3+ builders and
40%+ miss, Bob gives a one-line heads-up. The SQL is the same in both files (a test keeps them equal).

The app only talks to `log` when the laptop opts in with `BOB_ASSEMBLY_LOG=1`. Check the pipe:
`node tools/databricks-check.cjs` (writes 4 labelled test builds and reads them back; `--read` to only read).

Dashboard and Genie queries: `docs/databricks.sql`.
