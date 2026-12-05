// stt: raw audio bytes in the body (Content-Type = the recording's mime type) -> { text, model }.
// Secrets: ELEVENLABS_API_KEY, BOB_TEAM_TOKEN. Optional: ELEVENLABS_STT_MODEL, ELEVENLABS_LANGUAGE (default en).
import { gate, json, modelProblem, unique } from '../_shared/team.ts';

Deno.serve(async (req) => {
  const stop = await gate(req);
  if (stop) return stop;
  const mime = (req.headers.get('content-type') || 'audio/webm').split(';')[0];
  const bytes = new Uint8Array(await req.arrayBuffer());
  if (bytes.length < 800) return json({ text: '', error: 'too short' });
  if (bytes.length > 25 * 1024 * 1024) return json({ error: 'recording too long' }, 413);
  const ext = /ogg/.test(mime) ? 'ogg' : /mp4|m4a|aac/.test(mime) ? 'm4a' : /wav/.test(mime) ? 'wav' : /mpeg|mp3/.test(mime) ? 'mp3' : 'webm';
  const lang = Deno.env.get('ELEVENLABS_LANGUAGE') ?? 'en';
  let last = 'no model available';
  for (const model of unique([Deno.env.get('ELEVENLABS_STT_MODEL'), 'scribe_v3', 'scribe_v2'])) {
    const form = new FormData();
    form.append('model_id', model);
    form.append('file', new Blob([bytes], { type: mime }), `speech.${ext}`);
    form.append('tag_audio_events', 'false');
    if (lang) form.append('language_code', lang);
    const res = await fetch('https://api.elevenlabs.io/v1/speech-to-text', {
      method: 'POST', headers: { 'xi-api-key': Deno.env.get('ELEVENLABS_API_KEY')! }, body: form,
    });
    if (res.ok) {
      const out = await res.json();
      return json({ text: String(out.text ?? '').trim(), model });
    }
    last = `${res.status} ${(await res.text()).slice(0, 300)}`;
    if (!modelProblem(res.status, last)) return json({ error: `ElevenLabs STT ${last}` }, 502);
  }
  return json({ error: `ElevenLabs STT ${last}` }, 502);
});
