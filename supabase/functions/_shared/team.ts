// Shared by Bob's Edge Functions. The provider keys live only in Supabase secrets (supabase secrets set ...).
// Every call must carry the team token (x-bob-token), so the public function URLs can't burn our credits.
export const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-bob-token',
  'Access-Control-Expose-Headers': 'x-bob-model',
};

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
}

// Constant-time comparison, so the token can't be guessed byte by byte from response timing.
function same(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a), y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

// Returns a Response to send back if the request isn't allowed, or null if it may go on.
export function gate(req: Request): Response | null {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  const expected = Deno.env.get('BOB_TEAM_TOKEN') ?? '';
  if (expected.length < 16) return json({ error: 'BOB_TEAM_TOKEN secret is not set' }, 500);
  if (!same(req.headers.get('x-bob-token') ?? '', expected)) return json({ error: 'bad team token' }, 401);
  if (!Deno.env.get('ELEVENLABS_API_KEY')) return json({ error: 'ELEVENLABS_API_KEY secret is not set' }, 500);
  return null;
}

// A model the account can't use answers 400/404/422 mentioning the model: try the next one.
export const modelProblem = (status: number, body: string) => (status === 400 || status === 404 || status === 422) && /model/i.test(body);
export const unique = (xs: (string | undefined | null)[]) => [...new Set(xs.filter(Boolean) as string[])];
