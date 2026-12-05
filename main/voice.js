// Voice lane (Varun). ElevenLabs in and out. Keys stay here; the page only gets audio and text.
//   speak({ text, slow? })      -> { audio: base64 mp3 | null, simulated, via?, model?, ms?, cached?, error? }
//   listen({ audio, mime? })    -> { text: string | null, simulated, via?, model?, ms?, error? }
// Order: the team's Supabase Edge Functions (shared keys, kept in Supabase secrets) -> a direct ElevenLabs key in
// .env -> simulated (captions and typed input), so the demo never breaks.
//
// Shared keys need no setup: the functions let in anyone who can push to the team's GitHub repo, proven with the
// laptop's GitHub login (`gh auth login`, which every teammate already has). Optional .env:
//   SUPABASE_URL          defaults to the team project (a public URL, not a secret)
//   BOB_TEAM_TOKEN        a team token instead of GitHub, for a laptop without gh
//   GITHUB_TOKEN          a GitHub token instead of running `gh auth token`
// .env, direct (fallback):
//   ELEVENLABS_API_KEY    a key on this laptop
//   ELEVENLABS_VOICE_ID   Bob's voice (a stock voice id from elevenlabs.io > Voices > Copy voice ID)
//   ELEVENLABS_TTS_MODEL  optional, default eleven_v4_turbo (~100 ms latency); falls back to eleven_flash_v2_5
//   ELEVENLABS_STT_MODEL  optional, default scribe_v3; falls back to scribe_v2
//   ELEVENLABS_LANGUAGE   optional ISO code for speech to text, default en
// BOB_OFFLINE=1 forces the simulated path (captions and typed input) even with keys or a gh login: no gh lookup, no
// Supabase, no ElevenLabs, no network calls at all. The no-network fallback for the live demo.
const API = 'https://api.elevenlabs.io/v1';
const DEFAULT_VOICE = 'JBFqnCBsd6RMkjVDRZzb';               // a premade stock voice, used only if no voice id is set
const TTS_MODELS = () => unique([process.env.ELEVENLABS_TTS_MODEL, 'eleven_v4_turbo', 'eleven_flash_v2_5']);
const STT_MODELS = () => unique([process.env.ELEVENLABS_STT_MODEL, 'scribe_v3', 'scribe_v2']);
const unique = (xs) => [...new Set(xs.filter(Boolean))];
const offline = () => /^(1|true|yes)$/i.test(process.env.BOB_OFFLINE || '');
const direct = () => !offline() && !!process.env.ELEVENLABS_API_KEY;
const TEAM_PROJECT = 'https://dqqsnrliexruoyspxmnf.supabase.co';
const supabaseUrl = () => (process.env.SUPABASE_URL ?? TEAM_PROJECT).replace(/\/+$/, '');

// The laptop's GitHub login, read once from the gh CLI. On a Mac app opened from Finder, PATH lacks Homebrew, so
// the usual install locations for this platform are tried too. Never logged; only sent to our own function over HTTPS.
function ghCandidates(platform = process.platform, env = process.env, home = require('os').homedir()) {
  const path = require('path');
  if (platform === 'win32') {
    const p = path.win32;
    return ['gh', p.join(env.ProgramFiles || 'C:\\Program Files', 'GitHub CLI', 'gh.exe'),
      ...(env.LOCALAPPDATA ? [p.join(env.LOCALAPPDATA, 'Programs', 'GitHub CLI', 'gh.exe')] : [])];
  }
  return ['gh', '/opt/homebrew/bin/gh', '/usr/local/bin/gh', path.posix.join(home, '.local', 'bin', 'gh')];   // darwin, linux
}
let ghToken;
function githubToken() {
  if (process.env.GITHUB_TOKEN !== undefined) return process.env.GITHUB_TOKEN || null;
  if (ghToken !== undefined) return ghToken;
  const { execFileSync } = require('child_process');
  ghToken = null;
  for (const gh of ghCandidates()) {
    try {
      const t = execFileSync(gh, ['auth', 'token'], { encoding: 'utf8', timeout: 4000, stdio: ['ignore', 'pipe', 'ignore'] }).trim();
      if (t) { ghToken = t; break; }
    } catch { /* not installed here, or not logged in */ }
  }
  return ghToken;
}
const shared = () => !offline() && !!(supabaseUrl() && (process.env.BOB_TEAM_TOKEN || githubToken()));
const live = () => shared() || direct();

// Calls one of the team's Edge Functions. Throws on any failure so the caller can fall back.
async function edge(name, body, contentType) {
  if (offline()) throw new Error('offline (BOB_OFFLINE)');
  const headers = { 'Content-Type': contentType };
  if (process.env.BOB_TEAM_TOKEN) headers['x-bob-token'] = process.env.BOB_TEAM_TOKEN;
  else headers['x-bob-github'] = githubToken();
  const anon = process.env.SUPABASE_ANON_KEY;
  if (anon) Object.assign(headers, { Authorization: `Bearer ${anon}`, apikey: anon });
  const res = await fetch(`${supabaseUrl()}/functions/v1/${name}`, {
    method: 'POST',
    headers,
    body,
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`Supabase ${name} ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return res;
}

// Repeat and replayed lines come back instantly instead of costing another request.
const cache = new Map();
const CACHE_MAX = 80;
function remember(key, value) {
  cache.delete(key);
  cache.set(key, value);
  if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
}

// A model the account can't use (or that doesn't exist) is skipped for the rest of the session.
const dead = new Set();
const modelProblem = (status, body) => (status === 400 || status === 404 || status === 422) && /model/i.test(body);

async function speakDirect(text, slow, picked) {
  const voice = picked || process.env.ELEVENLABS_VOICE_ID || DEFAULT_VOICE;
  let lastError = 'no text to speech model available';
  for (const model of TTS_MODELS().filter((m) => !dead.has('tts:' + m))) {
    const key = `${voice}|${model}|${slow ? 's' : 'n'}|${text}`;
    if (cache.has(key)) return { audio: cache.get(key), simulated: false, model, ms: 0, cached: true };
    const t0 = Date.now();
    try {
      const res = await fetch(`${API}/text-to-speech/${encodeURIComponent(voice)}/stream?output_format=mp3_44100_128`, {
        method: 'POST',
        headers: { 'xi-api-key': process.env.ELEVENLABS_API_KEY, 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
        body: JSON.stringify({
          text, model_id: model,
          voice_settings: { stability: 0.5, similarity_boost: 0.75, speed: slow ? 0.85 : 1 },
        }),
        signal: AbortSignal.timeout(20000),
      });
      if (!res.ok) {
        const body = (await res.text()).slice(0, 300);
        if (modelProblem(res.status, body)) { dead.add('tts:' + model); lastError = `${model}: ${body}`; continue; }
        throw new Error(`ElevenLabs TTS ${res.status}: ${body}`);
      }
      const audio = Buffer.from(await res.arrayBuffer()).toString('base64');
      if (!audio) throw new Error('ElevenLabs TTS returned no audio');
      remember(key, audio);
      return { audio, simulated: false, via: 'direct', model, ms: Date.now() - t0 };
    } catch (e) {
      console.error('voice: speak failed:', e.message);
      return { audio: null, simulated: true, error: e.message };
    }
  }
  console.error('voice: speak failed:', lastError);
  return { audio: null, simulated: true, error: lastError };
}

async function listenDirect(bytes, mime) {
  const ext = /ogg/.test(mime) ? 'ogg' : /mp4|m4a|aac/.test(mime) ? 'm4a' : /wav/.test(mime) ? 'wav' : 'webm';
  let lastError = 'no speech to text model available';
  for (const model of STT_MODELS().filter((m) => !dead.has('stt:' + m))) {
    const form = new FormData();
    form.append('model_id', model);
    form.append('file', new Blob([bytes], { type: mime }), `speech.${ext}`);
    form.append('tag_audio_events', 'false');
    const lang = process.env.ELEVENLABS_LANGUAGE ?? 'en';             // set ELEVENLABS_LANGUAGE= (empty) to auto-detect
    if (lang) form.append('language_code', lang);
    const t0 = Date.now();
    try {
      const res = await fetch(`${API}/speech-to-text`, {
        method: 'POST', headers: { 'xi-api-key': process.env.ELEVENLABS_API_KEY }, body: form,
        signal: AbortSignal.timeout(20000),
      });
      if (!res.ok) {
        const body = (await res.text()).slice(0, 300);
        if (modelProblem(res.status, body)) { dead.add('stt:' + model); lastError = `${model}: ${body}`; continue; }
        throw new Error(`ElevenLabs STT ${res.status}: ${body}`);
      }
      const json = await res.json();
      return { text: String(json.text || '').trim(), simulated: false, via: 'direct', model, ms: Date.now() - t0 };
    } catch (e) {
      console.error('voice: listen failed:', e.message);
      return { text: null, simulated: true, error: e.message };
    }
  }
  console.error('voice: listen failed:', lastError);
  return { text: null, simulated: true, error: lastError };
}

// What the brain writes for the screen isn't always good to say aloud: markdown marks, links, code ticks and emoji
// get read out or mangled. This turns a reply into plain speech and keeps it under the TTS limit (2000 characters),
// cutting at a sentence end. The caption on screen keeps the original text.
const MAX_SPOKEN = 1800;
function spoken(text) {
  let t = String(text ?? '')
    .replace(/```[\s\S]*?```/g, ' ')                          // code blocks are for the screen
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')                   // [label](url) -> label
    .replace(/https?:\/\/\S+/g, ' ')                           // bare links
    .replace(/[*_`#>~|]+/g, ' ')                               // markdown marks
    .replace(/^\s*(?:[-+•]|\d+[.)])\s+/gm, '')                 // list bullets and numbers
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}]/gu, '')   // emoji
    .replace(/\s+/g, ' ')
    .trim();
  if (t.length > MAX_SPOKEN) {
    const cut = t.slice(0, MAX_SPOKEN);
    const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('? '), cut.lastIndexOf('! '));
    t = end > MAX_SPOKEN / 2 ? cut.slice(0, end + 1) : cut;
  }
  return t;
}

// The same line asked for twice at once (say, the greeting while warm() is fetching it) shares one request.
const inflight = new Map();
// voice: a stock ElevenLabs voice id the maker picked in the dock (optional; Bob's own voice otherwise).
function speak({ text, slow = false, voice } = {}) {
  text = spoken(text);
  if (!live() || !text) return Promise.resolve({ audio: null, simulated: true });
  voice = typeof voice === 'string' && /^[A-Za-z0-9]{16,32}$/.test(voice) ? voice : '';
  const key = `${voice}|${slow ? 's|' : 'n|'}${text}`;
  if (!inflight.has(key)) inflight.set(key, speakOnce(text, slow, voice).finally(() => inflight.delete(key)));
  return inflight.get(key);
}

async function speakOnce(text, slow, voice) {
  let sharedError;
  if (shared()) {
    const key = `shared|${voice}|${slow ? 's' : 'n'}|${text}`;
    if (cache.has(key)) return { audio: cache.get(key), simulated: false, via: 'supabase', ms: 0, cached: true };
    const t0 = Date.now();
    try {
      const res = await edge('tts', JSON.stringify({ text, slow, ...(voice ? { voice } : {}) }), 'application/json');
      const audio = Buffer.from(await res.arrayBuffer()).toString('base64');
      if (!audio) throw new Error('Supabase tts returned no audio');
      remember(key, audio);
      return { audio, simulated: false, via: 'supabase', model: res.headers.get('x-bob-model') || undefined, ms: Date.now() - t0 };
    } catch (e) {
      sharedError = e.message;
      console.error('voice: shared tts failed:', e.message);
    }
  }
  if (direct()) return speakDirect(text, slow, voice);
  return { audio: null, simulated: true, error: sharedError };
}

async function listen({ audio, mime = 'audio/webm' } = {}) {
  if (!live() || !audio) return { text: null, simulated: true };
  const bytes = Buffer.from(audio, 'base64');
  if (bytes.length < 800) return { text: '', simulated: false, error: 'too short' };   // a tap, not speech
  let sharedError;
  if (shared()) {
    const t0 = Date.now();
    try {
      const out = await (await edge('stt', bytes, mime)).json();
      return { text: String(out.text ?? '').trim(), simulated: false, via: 'supabase', model: out.model, ms: Date.now() - t0 };
    } catch (e) {
      sharedError = e.message;
      console.error('voice: shared stt failed:', e.message);
    }
  }
  if (direct()) return listenDirect(bytes, mime);
  return { text: null, simulated: true, error: sharedError };
}

// The page speaks a reply in pieces (first sentence alone, then groups up to ~180 characters) so Bob starts talking
// sooner. Same function as pieces() in web/app.js, so warmed clips are exactly the pieces the page asks for.
function pieces(text) {
  const sentences = text.split(/(?<=[.!?]["')\]]*)\s+/).map((s) => s.trim()).filter(Boolean);   // never inside 3.3
  const out = [];
  for (const s of sentences) {
    const last = out[out.length - 1];
    if (last && (last.length < 24 || (out.length > 1 && last.length + s.length < 180))) out[out.length - 1] = last + ' ' + s;
    else out.push(s);
  }
  return out;
}

// Says lines ahead of time into the clip cache, two at a time, so the first time Bob reads a known line it plays at
// once. Quiet: a failure only means that line is fetched when it's needed. Returns how many clips are ready.
async function warm(lines = [], { slow = false } = {}) {
  if (!live()) return 0;
  const todo = unique(lines.flatMap((l) => pieces(String(l ?? ''))).map(spoken));
  let ready = 0;
  const worker = async () => {
    for (let line; (line = todo.shift()) !== undefined;) {
      const r = await speak({ text: line, slow }).catch(() => null);
      if (r?.audio) ready++;
    }
  };
  await Promise.all([worker(), worker()]);
  return ready;
}

module.exports = { speak, listen, live, warm, spoken, pieces, edge, sharedReady: shared, offline, _ghCandidates: ghCandidates, _reset: () => { cache.clear(); dead.clear(); inflight.clear(); } };
