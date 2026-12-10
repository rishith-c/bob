// 3D twin lane (Rishith). One overhead frame in, a 3D model (GLB) of what's on the bench out.
// Live: TRELLIS image-to-3D (NVIDIA build API if NVIDIA_API_KEY is set, else the Hugging Face TRELLIS Space
// if HF_TOKEN is set). Simulated: a pre-built GLB from demo/assets so the demo never depends on the network.
// Any failure or timeout falls back to simulated with `error` set. Results are cached by sha1 of the image.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const SAMPLE_GLB = path.join(__dirname, '..', 'demo', 'assets', 'twin-sample.glb');
const CACHE_DIR = path.join(os.tmpdir(), 'bob-twin');
const TIMEOUT_MS = 120000;

function validGlb(bytes) {
  return bytes.length >= 12 && bytes.toString('ascii', 0, 4) === 'glTF' &&
    bytes.readUInt32LE(4) === 2 && bytes.readUInt32LE(8) === bytes.length;
}

// NVIDIA hosted TRELLIS. Request/response format from
// https://docs.api.nvidia.com/nim/reference/microsoft-trellis-infer
//   POST https://ai.api.nvidia.com/v1/genai/microsoft/trellis
//   body { mode: 'image', image: 'data:image/...', output_format: 'glb', samples: 1, seed: 0 }
//   200 -> { artifacts: [{ base64, finishReason: 'SUCCESS' | 'ERROR' | 'CONTENT_FILTERED', seed }] }
// Note: the docs say the preview API only accepts its example images (`data:image/png;example_id,N`), so an
// arbitrary frame may be rejected (422). Untested here: no NVIDIA key on the dev machine.
const NVIDIA_URL = 'https://ai.api.nvidia.com/v1/genai/microsoft/trellis';

async function viaNvidia(image, key, signal) {
  const res = await fetch(NVIDIA_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ mode: 'image', image: `data:image/jpeg;base64,${image}`, output_format: 'glb', samples: 1, seed: 0 }),
    signal,
  });
  if (!res.ok) throw new Error(`nvidia ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const art = ((await res.json()).artifacts || [])[0];
  if (!art || art.finishReason !== 'SUCCESS' || !art.base64) throw new Error(`nvidia finishReason ${art && art.finishReason}`);
  return art.base64;
}

// Hugging Face Space trellis-community/TRELLIS (the original microsoft/TRELLIS app; Gradio, API prefix
// /gradio_api). Endpoints and inputs from https://trellis-community-trellis.hf.space/config and /gradio_api/info:
// preprocess_image(image) removes the background and crops; generate_and_extract_glb(image, multiimages,
// is_multiimage (a State), seed, ss_guidance, ss_steps, slat_guidance, slat_steps, multiimage_algo, mesh_simplify,
// texture_size) -> [state, video, glb, glb]. It asks ZeroGPU for 120 s, which a free HF account may use;
// microsoft/TRELLIS.2 asks for 240 s, which ZeroGPU allows only for HF PRO, so it is not used here.
// We use Gradio's queue protocol (POST /queue/join, then the /queue/data SSE stream) rather than /call/<api>,
// because only the queue stream carries ZeroGPU's error text (quota exceeded and so on).
const HF_SPACE = 'https://trellis-community-trellis.hf.space';

async function gradioQueue(fnIndex, data, session, headers, signal) {
  const join = await fetch(`${HF_SPACE}/gradio_api/queue/join`, {
    method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, signal,
    body: JSON.stringify({ data, fn_index: fnIndex, session_hash: session, event_data: null, trigger_id: null }),
  });
  if (!join.ok) throw new Error(`hf join ${join.status}: ${(await join.text()).slice(0, 200)}`);
  const sse = await fetch(`${HF_SPACE}/gradio_api/queue/data?session_hash=${session}`, { headers, signal });
  if (!sse.ok) throw new Error(`hf stream ${sse.status}`);
  const text = await sse.text(); // the server closes the stream after process_completed
  for (const line of text.split('\n')) {
    if (!line.startsWith('data:')) continue;
    let msg;
    try { msg = JSON.parse(line.slice(5)); } catch { continue; }
    if (!msg || typeof msg !== 'object') continue;
    if (msg.msg === 'process_completed') {
      if (msg.success) return msg.output.data;
      throw new Error(`hf ${(msg.output && msg.output.error) || msg.title || 'error'}`);
    }
  }
  throw new Error('hf stream ended without a result');
}

async function viaHF(image, token, signal, opts = {}) {
  const headers = token ? { Authorization: `Bearer ${token}` } : {};
  const config = await fetch(`${HF_SPACE}/config`, { headers, signal });
  if (!config.ok) throw new Error(`hf config ${config.status}`);
  const cfg = await config.json();
  if (!Array.isArray(cfg?.dependencies)) throw new Error('hf config has no dependencies');
  const fn = (name) => {
    const i = cfg.dependencies.findIndex((d) => d?.api_name === name);
    if (i < 0) throw new Error(`hf space has no ${name} endpoint`);
    return cfg.dependencies[i].id ?? i;
  };
  const form = new FormData();
  form.append('files', new Blob([Buffer.from(image, 'base64')], { type: opts.mime || 'image/jpeg' }), opts.mime === 'image/png' ? 'frame.png' : 'frame.jpg');
  const up = await fetch(`${HF_SPACE}/gradio_api/upload`, { method: 'POST', headers, body: form, signal });
  if (!up.ok) throw new Error(`hf upload ${up.status}`);
  const [uploaded] = await up.json();
  if (typeof uploaded !== 'string' || !uploaded.trim()) throw new Error('hf upload returned no file path');
  const session = crypto.randomBytes(6).toString('hex');
  const [pre] = await gradioQueue(fn('preprocess_image'), [{ path: uploaded, meta: { _type: 'gradio.FileData' } }], session, headers, signal);
  const out = await gradioQueue(fn('generate_and_extract_glb'), [
    pre, [], false, opts.seed || 0, 7.5, 12, 3.0, 12, 'stochastic', // Space defaults
    opts.simplify ?? 0.95, opts.textureSize || 1024, // simplify 0.95 and 1024 px texture keep the GLB small
  ], session, headers, signal);
  const file = out.find((o) => o && typeof o.path === 'string' && o.path.endsWith('.glb'));
  if (!file) throw new Error('hf returned no GLB');
  const download = new URL(file.url || `${HF_SPACE}/gradio_api/file=${file.path}`, HF_SPACE);
  if (download.origin !== new URL(HF_SPACE).origin) throw new Error('hf returned an unexpected download origin');
  const glb = await fetch(download.toString(), { headers, signal, redirect: 'error' });
  if (!glb.ok) throw new Error(`hf download ${glb.status}`);
  const bytes = Buffer.from(await glb.arrayBuffer());
  if (!bytes.length) throw new Error('hf returned an empty GLB');
  return bytes.toString('base64');
}

function simulated(error) {
  let glb = null;
  try { glb = fs.readFileSync(SAMPLE_GLB).toString('base64'); } catch {}
  return { glb, source: 'sample', simulated: true, ...(error ? { error } : {}) };
}

async function build({ image } = {}) {
  const t0 = Date.now();
  const done = (r) => {
    const out = { ...r, ms: Date.now() - t0 };
    console.log(`[twin] ${out.source}${out.simulated ? ' (simulated)' : ''} ${out.ms} ms${out.error ? ` error: ${out.error}` : ''}`);
    return out;
  };
  const nvidia = process.env.NVIDIA_API_KEY;
  const hf = process.env.HF_TOKEN;
  if (!image) return done(simulated('no image'));
  if (typeof image !== 'string' || !image.trim()) return done(simulated('invalid image'));
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(image) || image.length % 4 === 1) return done(simulated('invalid base64 image'));
  if (/^(1|true|yes)$/i.test(process.env.BOB_OFFLINE || '')) return done(simulated('offline mode'));
  if (!nvidia && !hf) return done(simulated('no NVIDIA_API_KEY or HF_TOKEN set: showing the sample model'));

  const key = crypto.createHash('sha1').update(image).digest('hex');
  const cached = path.join(CACHE_DIR, `${key}.glb`);
  try {
    if (fs.existsSync(cached)) {
      const bytes = fs.readFileSync(cached);
      if (!validGlb(bytes)) throw new Error('invalid cached model');
      const glb = bytes.toString('base64');
      let meta = 'cache';
      try { if (fs.existsSync(`${cached}.src`)) meta = fs.readFileSync(`${cached}.src`, 'utf8'); } catch {}
      return done({ glb, source: `cache:${meta}`, simulated: false });
    }
  } catch { /* Cache may disappear or become unreadable; try the providers instead. */ }

  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(new Error(`timed out after ${TIMEOUT_MS / 1000} s`)), TIMEOUT_MS);
  const errors = [];
  try {
    for (const [source, run] of [['nvidia', nvidia && (() => viaNvidia(image, nvidia, ctl.signal))], ['hf', hf && (() => viaHF(image, hf, ctl.signal))]]) {
      if (!run) continue;
      try {
        const glb = await run();
        if (typeof glb !== 'string' || !validGlb(Buffer.from(glb, 'base64'))) throw new Error('invalid GLB');
        try {
          fs.mkdirSync(CACHE_DIR, { recursive: true });
          const temp = `${cached}.${crypto.randomBytes(8).toString('hex')}.tmp`;
          try {
            fs.writeFileSync(temp, Buffer.from(glb, 'base64'));
            fs.renameSync(temp, cached);
          } finally {
            try { fs.unlinkSync(temp); } catch {}
          }
          fs.writeFileSync(`${cached}.src`, source);
        } catch {}
        return done({ glb, source, simulated: false });
      } catch (e) {
        errors.push(`${source}: ${ctl.signal.aborted ? ctl.signal.reason.message : e.message}`);
        if (ctl.signal.aborted) break;
      }
    }
  } finally {
    clearTimeout(timer);
  }
  return done(simulated(errors.join('; ')));
}

module.exports = { build, viaHF };
