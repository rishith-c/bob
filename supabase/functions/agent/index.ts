// Bob's brain on an ElevenLabs Agent (main/agent.js): returns a short-lived signed WebSocket URL for one conversation
// with the team's agent. Same gate as tts/stt; the ElevenLabs key never leaves Supabase.
import { gate, json } from '../_shared/team.ts';

Deno.serve(async (req) => {
  const stop = await gate(req);
  if (stop) return stop;
  let agentId = Deno.env.get('ELEVENLABS_AGENT_ID') ?? '';
  try { agentId = (await req.json())?.agent_id || agentId; } catch { /* no body: use the secret */ }
  if (!/^agent_[a-z0-9]{8,64}$/i.test(agentId)) return json({ error: 'no agent id' }, 400);
  const res = await fetch(`https://api.elevenlabs.io/v1/convai/conversation/get-signed-url?agent_id=${agentId}`, {
    headers: { 'xi-api-key': Deno.env.get('ELEVENLABS_API_KEY')! },
  });
  const body = await res.text();
  if (!res.ok) return json({ error: `ElevenLabs ${res.status}: ${body.slice(0, 200)}` }, 502);
  return json({ signed_url: JSON.parse(body).signed_url });
});
