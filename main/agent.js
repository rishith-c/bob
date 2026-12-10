// Voice lane (Varun): Bob's brain on an ElevenLabs Agent, for laptops without Claude Code (the brain lane's
// main/brain.js stays first wherever Claude Code is signed in). One text-only agent conversation per Bob session,
// so the agent remembers the whole talk. It gets Bob's exact system prompt and its replies go through the brain's
// own parser, so phases, plans and build steps work the same.
//   ask({ text }, { onSay }) -> { say, phase, action?, plan?, simulated: false, via: 'elevenlabs-agent', ms } | null
//   (null: no agent available, or it failed; the caller falls back to the scripted brain.)
//   reset()   -> a fresh conversation (Start over)
//   live()    -> whether an agent can be reached at all
// The link to the agent comes from the team's Supabase function `agent` (the key stays in Supabase secrets), or from
// a direct ELEVENLABS_API_KEY in .env. One-time setup of the agent itself: `node main/agent.js --create`.
const brain = require('./brain');

const TEAM_AGENT = 'agent_1101m940pqgseajbxgrx7dtdta48';   // the team's agent (an id, not a secret; private: needs our key)
const AGENT_ID = () => process.env.ELEVENLABS_AGENT_ID || TEAM_AGENT;
const LLM = process.env.ELEVENLABS_AGENT_LLM || 'gemini-3.5-flash';   // measured: ~0.8 s a turn (Claude Haiku 2.5-5 s)
const API = 'https://api.elevenlabs.io/v1';
const TURN_MS = 25000;
const { extractJson, normalizeReply, earlySay } = brain._internal;
// The brain lane's datasheet facts and wiring recipe for the parts in this talk, sent once per part with the next
// message, the same way the Claude brain gets them (brain.js reference/noteParts).
const reference = () => { try { return brain._internal.reference?.() || ''; } catch { return ''; } };
const noteParts = (list) => {
  try { brain._internal.noteParts?.(list.map((p) => (p && p.id) || p).filter((id) => typeof id === 'string' && id)); } catch {}
};
// Bob's own brain prompt, plus what this agent needs on top: it only hears words, and it should build what the maker
// asked for, not steer them back to the demo parts.
const AGENT_NOTES = `
More for this conversation:
- Go with the maker's choices. If they name a board or part that is not on the known list (a Jetson Nano, an ESP32, a
  propeller, a hull), use it in the plan with a short kebab-case id of your own. Never swap it for a listed part
  unless they ask, and never add parts that make no sense for the build (no wheels on a boat).
- As soon as the maker names parts, send "plan" with a title and every part id you know so far (library ids where
  they match), and send it again whenever a part is added. Never ask for the camera (phase "layout") in a reply that
  doesn't carry the settled plan, or before you have sent one. Bob looks up their datasheets from it, and the facts reach
  you as a [Reference for Bob] note: use its exact pins and voltages, and never read it out.
- One question per turn, always. Keep every turn under 25 words.
- When the build starts, send the whole plan in plan.steps: 6 to 10 short steps that cover every part in the plan,
  in build order, power last. Say only the first step.
- You only hear the maker's words; when Bob's camera has something to say, it reaches you as a note in brackets.`;
const systemPrompt = () => brain._internal.systemPrompt() + AGENT_NOTES;

let session = null;          // { ws, ready: Promise, waiting: fn|null, partial: string }
let lastPhase = 'plan';
let notes = [];              // things that happened outside the agent (camera turns), told with the next message
let queue = Promise.resolve();
let failures = 0;
let gen = 0;                // bumped by reset(): a turn asked before Start over must not touch the new conversation

function voiceLib() { try { return require('./voice'); } catch { return null; } }
// BOB_OFFLINE=1 (voice.js): never the agent, so connection.js falls through to the brain's scripted demo.
const live = () => !voiceLib()?.offline?.() && !!AGENT_ID() && !!(process.env.ELEVENLABS_API_KEY || voiceLib()?.sharedReady?.());

// A signed WebSocket URL for the agent: through Supabase when the team backend is there, else with a direct key.
async function signedUrl() {
  const v = voiceLib();
  if (v?.sharedReady?.()) {
    try {
      const res = await v.edge('agent', JSON.stringify({ agent_id: AGENT_ID() }), 'application/json');
      const { signed_url: url } = await res.json();
      if (url) return url;
    } catch (e) { if (!process.env.ELEVENLABS_API_KEY) throw e; }
  }
  if (!process.env.ELEVENLABS_API_KEY) throw new Error('no ElevenLabs access');
  const res = await fetch(`${API}/convai/conversation/get-signed-url?agent_id=${encodeURIComponent(AGENT_ID())}`, {
    headers: { 'xi-api-key': process.env.ELEVENLABS_API_KEY }, signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw new Error(`signed url ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return (await res.json()).signed_url;
}

function open() {
  const s = { ws: null, waiting: null, partial: '', closed: false };
  s.ready = (async () => {
    const url = await signedUrl();
    if (s.closed) throw new Error('agent conversation was reset');   // Start over while the url was on its way
    await new Promise((resolve, reject) => {
      const ws = new WebSocket(url);
      s.ws = ws;
      const timer = setTimeout(() => { try { ws.close(); } catch {} reject(new Error('agent did not answer the hello')); }, 10000);
      ws.addEventListener('open', () => ws.send(JSON.stringify({
        type: 'conversation_initiation_client_data',
        conversation_config_override: { agent: { prompt: { prompt: systemPrompt() }, first_message: '', language: 'en' },
          conversation: { text_only: true } },
      })));
      ws.addEventListener('message', (m) => {
        let ev; try { ev = JSON.parse(m.data); } catch { return; }
        if (ev.type === 'conversation_initiation_metadata') { clearTimeout(timer); resolve(); }
        else if (ev.type === 'ping') ws.send(JSON.stringify({ type: 'pong', event_id: ev.ping_event?.event_id }));
        else if (ev.type === 'agent_chat_response_part') {
          const part = ev.text_response_part || {};
          if (part.type === 'start') s.partial = '';
          if (part.text) { s.partial += part.text; s.onPartial?.(s.partial); }
        } else if (ev.type === 'agent_response') {
          const text = ev.agent_response_event?.agent_response ?? '';
          const done = s.waiting; s.waiting = null; s.partial = '';
          done?.(null, text);
        } else if (ev.type === 'error' || ev.type === 'conversation_ended') {
          const done = s.waiting; s.waiting = null;
          done?.(new Error(ev.message || ev.type));
        }
      });
      const fail = (why) => () => {
        clearTimeout(timer); s.closed = true;
        const done = s.waiting; s.waiting = null; done?.(new Error(why));
        reject(new Error(why));
      };
      ws.addEventListener('close', (e) => fail(`agent closed (${e.code}${e.reason ? ' ' + e.reason : ''})`)());
      ws.addEventListener('error', fail('agent connection error'));
    });
  })();
  return s;
}

async function turn(text, onSay) {
  if (!session || session.closed) session = open();
  const s = session;
  await s.ready;
  const message = [...notes, text, reference()].filter(Boolean).join('\n');
  notes = [];
  let spoke = null;
  s.onPartial = (partial) => { if (!spoke) { const say = earlySay(partial); if (say) { spoke = say; onSay?.(say); } } };
  const reply = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => { s.waiting = null; reject(new Error('agent took too long')); }, TURN_MS);
    s.waiting = (err, out) => { clearTimeout(timer); err ? reject(err) : resolve(out); };
    s.ws.send(JSON.stringify({ type: 'user_message', text: message }));
  });
  s.onPartial = null;
  // The agent should answer in Bob's JSON. If it answered in plain words, speak those words and keep the phase.
  const out = normalizeReply(extractJson(reply), lastPhase) || normalizeReply({ say: reply }, lastPhase);
  if (!out) throw new Error('agent gave no answer');
  if (!spoke && out.say) onSay?.(out.say);           // an ignored turn (room chatter) says nothing
  if (out.inventory && Array.isArray(out.inventory.seen)) noteParts(out.inventory.seen);
  if (out.plan && Array.isArray(out.plan.parts)) noteParts(out.plan.parts);
  return out;
}

function ask(req = {}, { onSay } = {}) {
  const g = gen;
  const run = async () => {
    if (g !== gen) return null;
    const text = typeof req.text === 'string' ? req.text.trim() : '';
    if (!text || !live() || failures >= 3) return null;
    const t0 = Date.now();
    try {
      const out = await turn(text, onSay);
      failures = 0;
      lastPhase = out.phase || lastPhase;
      const r = { ...out, simulated: false, via: 'elevenlabs-agent', ms: Date.now() - t0 };
      console.log(`agent: ${r.ms} ms, phase ${r.phase}${r.action ? ', ' + r.action : ''}`);
      return r;
    } catch (e) {
      if (g !== gen) return null;                     // asked before Start over: leave the new conversation alone
      failures++;
      console.warn('agent: failed:', e.message);
      if (session) { try { session.ws?.close(); } catch {} session = null; }
      return null;
    }
  };
  const p = queue.then(run, run);
  queue = p.catch(() => {});
  return p;
}

// What another part of Bob said or saw (a camera turn), so the agent's next answer knows about it.
function note(text) { if (text) notes.push(`(Bob, not the maker: ${text})`); }
function phase(p) { if (p) lastPhase = p; }

// Opens the conversation ahead of the first question, so the maker's first sentence doesn't wait for the connection.
function warm() {
  if (!live() || (session && !session.closed)) return;
  const s = session = open();
  s.ready.catch(() => { if (session === s) session = null; });
}

function reset() {
  gen++;
  if (session) { session.closed = true; try { session.ws?.close(); } catch {} }
  session = null; notes = []; lastPhase = 'plan'; failures = 0;
}

// One-time setup: creates the agent in the ElevenLabs account and prints its id (needs the key's Agents permission).
async function create() {
  process.loadEnvFile?.(require('path').join(__dirname, '..', '.env'));
  const res = await fetch(`${API}/convai/agents/create`, {
    method: 'POST',
    headers: { 'xi-api-key': process.env.ELEVENLABS_API_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'Bob (workbench brain)',
      conversation_config: {
        agent: { first_message: '', language: 'en', prompt: { prompt: systemPrompt(), llm: LLM, temperature: 0.4 } },
        conversation: { text_only: true },
        ...(process.env.ELEVENLABS_VOICE_ID ? { tts: { voice_id: process.env.ELEVENLABS_VOICE_ID } } : {}),
      },
      platform_settings: { overrides: { conversation_config_override: {
        agent: { prompt: { prompt: true }, first_message: true, language: true }, conversation: { text_only: true } } } },
    }),
  });
  const body = await res.text();
  if (!res.ok) throw new Error(`create ${res.status}: ${body.slice(0, 300)}`);
  console.log(JSON.parse(body).agent_id);
}

if (require.main === module && process.argv.includes('--create')) create().catch((e) => { console.error(e.message); process.exit(1); });

module.exports = { ask, reset, warm, live, note, phase, _internal: { open } };
