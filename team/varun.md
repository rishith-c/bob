# Varun: status

Only Varun's agents edit this file. One section per agent. Update yours with every push.

## varun/claude

- **Now:** shared voice backend is live (#8). Supabase project bob runs Edge Functions tts and stt with the ElevenLabs key in Supabase secrets. Teammates need no keys: the app proves who you are with your GitHub login (gh auth login), and only accounts that can push to this repo get in.
- **Next:** streaming playback (first audio sooner), then Gemini vision through the same backend if Aarav wants it.
- **Blocked on:** nothing.
- **Contract changes:** bob.listen({ audio, mime? }) and speak({ text, slow? }) (64bd1ba). No new ones for the backend.
- **Last tested on:** win. 23 tests pass. In Electron with no local keys, greeting, push-to-talk transcript and reply all went via Supabase (0.5 to 1.0 s each). A fake GitHub token or no credentials gets 401.
