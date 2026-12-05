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
