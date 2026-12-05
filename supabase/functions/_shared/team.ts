// Shared by Bob's Edge Functions. The provider keys live only in Supabase secrets (supabase secrets set ...).
// Who may call: anyone who can push to the team's GitHub repo (the app sends its `gh auth token` as x-bob-github),
// or anyone holding the team token (x-bob-token). So the public function URLs can't burn our credits.
export const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-bob-token, x-bob-github',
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

// GitHub check, cached for 10 minutes per token (by its SHA-256, never the token itself).
const checked = new Map<string, { ok: boolean; until: number }>();
async function teammate(token: string): Promise<boolean> {
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))))
    .map((b) => b.toString(16).padStart(2, '0')).join('');
  const hit = checked.get(hash);
  if (hit && hit.until > Date.now()) return hit.ok;
  const repo = Deno.env.get('BOB_REPO') || 'rishith-c/bob';
  let ok = false;
  try {
    const res = await fetch(`https://api.github.com/repos/${repo}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'bob-edge' },
    });
    ok = res.ok && (await res.json())?.permissions?.push === true;
  } catch { ok = false; }
  checked.set(hash, { ok, until: Date.now() + (ok ? 10 : 1) * 60_000 });
  return ok;
}

// Returns a Response to send back if the request isn't allowed, or null if it may go on.
export async function gate(req: Request): Promise<Response | null> {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  if (!Deno.env.get('ELEVENLABS_API_KEY')) return json({ error: 'ELEVENLABS_API_KEY secret is not set' }, 500);
  const team = Deno.env.get('BOB_TEAM_TOKEN') ?? '';
  const given = req.headers.get('x-bob-token') ?? '';
  if (team.length >= 16 && given && same(given, team)) return null;
  const gh = req.headers.get('x-bob-github') ?? '';
  if (gh && (await teammate(gh))) return null;
  return json({ error: gh ? 'this GitHub account cannot push to the team repo' : 'not allowed: sign in with gh auth login' }, 401);
}

// A model the account can't use answers 400/404/422 mentioning the model: try the next one.
export const modelProblem = (status: number, body: string) => (status === 400 || status === 404 || status === 422) && /model/i.test(body);
export const unique = (xs: (string | undefined | null)[]) => [...new Set(xs.filter(Boolean) as string[])];
