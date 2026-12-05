# Bob's shared keys (Supabase Edge Functions)

The provider keys (ElevenLabs now, Gemini later) live only in **Supabase secrets**. The app never downloads them: its
main process calls these Edge Functions, which call the provider and pass back audio or text.

| Function | In | Out |
|---|---|---|
| `tts` | `POST` JSON `{ text, slow? }` | `audio/mpeg`, streamed (header `x-bob-model`) |
| `stt` | `POST` raw recording, `Content-Type` = its mime type | `{ text, model }` |

Every call carries `x-bob-token: <BOB_TEAM_TOKEN>`, so random callers can't spend our credits.

## Each laptop

Put these in `.env` (ask Varun for the token, never commit it):

```
SUPABASE_URL=https://dqqsnrliexruoyspxmnf.supabase.co
SUPABASE_ANON_KEY=<the project's anon key>
BOB_TEAM_TOKEN=<team token>
```

`main/voice.js` tries the functions first, then a direct `ELEVENLABS_API_KEY` if that laptop has one, then simulated.

## Deploy and secrets (Varun)

```
npx supabase login
npx supabase secrets set --env-file supabase/.env.secrets --project-ref dqqsnrliexruoyspxmnf
npx supabase functions deploy tts stt --project-ref dqqsnrliexruoyspxmnf
```

`supabase/.env.secrets` is gitignored and holds `ELEVENLABS_API_KEY`, `ELEVENLABS_VOICE_ID` and `BOB_TEAM_TOKEN`.
