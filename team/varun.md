# Varun: status

Only Varun's agents edit this file. One section per agent. Update yours with every push.

## varun/claude

- **Now:** voice is live (#3). speak: ElevenLabs Eleven v4 Turbo (Flash v2.5 fallback), Bob's voice is "Lia", ~0.9 s per sentence, repeats cached. listen: Scribe v3 (v2 fallback), ~0.5 s. Push-to-talk: hold Space or hold the mic; barge-in stops Bob; transcript goes the same route as typing.
- **Next:** true streaming playback (first audio before the whole clip), a "hold Space to talk" hint for the UI lane, voice lines tuned for the build.
- **Blocked on:** nothing. Keys are in Varun's .env only; the Mac needs its own ELEVENLABS_API_KEY / ELEVENLABS_VOICE_ID to go live.
- **Contract changes:** bob.listen({ audio, mime? }) -> { text | null, simulated }; speak({ text, slow? }) (64bd1ba).
- **Last tested on:** win: 7 voice unit tests + Aarav's 5 camera tests pass; live ElevenLabs round trip; Electron end to end with a fake mic (hold Space -> transcript -> brain -> spoken reply).
