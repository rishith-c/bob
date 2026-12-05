// tts: { text, slow?, voice?, model? } -> audio/mpeg, streamed straight through from ElevenLabs.
// Secrets: ELEVENLABS_API_KEY, ELEVENLABS_VOICE_ID (Bob's voice), BOB_TEAM_TOKEN. Optional: ELEVENLABS_TTS_MODEL.
import { cors, gate, json, modelProblem, unique } from '../_shared/team.ts';

Deno.serve(async (req) => {
  const stop = await gate(req);
  if (stop) return stop;
  let body: { text?: string; slow?: boolean; voice?: string; model?: string };
  try { body = await req.json(); } catch { return json({ error: 'send JSON' }, 400); }
  const text = typeof body.text === 'string' ? body.text.trim() : '';
  if (!text) return json({ error: 'no text' }, 400);
  if (text.length > 2000) return json({ error: 'text too long (max 2000 characters)' }, 413);
  const voice = body.voice || Deno.env.get('ELEVENLABS_VOICE_ID') || 'JBFqnCBsd6RMkjVDRZzb';
  const models = unique([body.model, Deno.env.get('ELEVENLABS_TTS_MODEL'), 'eleven_v4_turbo', 'eleven_flash_v2_5']);
  let last = 'no model available';
  for (const model of models) {
    const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voice)}/stream?output_format=mp3_44100_128`, {
      method: 'POST',
      headers: { 'xi-api-key': Deno.env.get('ELEVENLABS_API_KEY')!, 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
      body: JSON.stringify({ text, model_id: model, voice_settings: { stability: 0.5, similarity_boost: 0.75, speed: body.slow ? 0.85 : 1 } }),
    });
    if (res.ok && res.body) {
      return new Response(res.body, { headers: { ...cors, 'Content-Type': 'audio/mpeg', 'x-bob-model': model } });
    }
    last = `${res.status} ${(await res.text()).slice(0, 300)}`;
    if (!modelProblem(res.status, last)) return json({ error: `ElevenLabs TTS ${last}` }, 502);
  }
  return json({ error: `ElevenLabs TTS ${last}` }, 502);
});
