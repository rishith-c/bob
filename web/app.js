// Page logic. Talks to the main process only through window.bob (see main/preload.js).
const $ = (id) => document.getElementById(id);
let steps = [], i = 0, stream = null, muted = false;
document.documentElement?.classList.toggle('mac', window.bob?.platform === 'darwin');
// Small DOM helpers that also run under web/camera.test.cjs (a minimal fake DOM without timers).
const later = (fn, ms) => (typeof setTimeout === 'function' ? setTimeout(fn, ms) : 0);
const cancel = (t) => { if (typeof clearTimeout === 'function') clearTimeout(t); };
const frameLoop = (fn) => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(fn) : 0);
const data = (el, key, value) => { (el.dataset ??= {})[key] = value; };
const cls = (el, name, on) => el.classList?.toggle(name, on);
const label = (el, text) => { const l = el.querySelector?.('.ctl-label'); if (l) l.textContent = text; };
function swapIn(el) {                                // new text rises into place
  if (el.animate && !calm()) {
    el.getAnimations().forEach((x) => x.cancel());
    el.animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }],
      { duration: 420, easing: SPRING });
  } else { cls(el, 'swap', false); void el.offsetWidth; cls(el, 'swap', true); }
}

const SPRING = 'cubic-bezier(0.34, 1.22, 0.64, 1)';
const calm = () => typeof matchMedia !== 'function' || matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---- UI lane (rishith/claude): Bob's face ---------------------------------------------------------------
// setBobState('idle'|'listening'|'thinking'|'speaking'|'looking'|'unsure'|'paused'|'happy').
// Uses the animated mascot (web/bob/bob.js via twin-view.js) when it has loaded, else the CSS mascot.
let paused = false, slow = false, playing = null, settleTimer = 0, levelLoop = 0;
const wait = (ms) => new Promise((r) => later(r, ms));
function setBobState(state) {
  const bob = $('bob');
  if (state === 'unsure') cls(bob, 'unsure', true);      // the head tilt stays while Bob asks
  else if (state !== 'speaking') cls(bob, 'unsure', false);
  data(bob, 'state', state);
  const m = window.bobMascot;
  if (!m) return;
  m.setState(state);
  if (state === 'looking') m.lookAt(phase === 'layout' ? 0.35 : 0.9, -0.75);   // toward the camera view
}
function restingState() { return paused ? 'paused' : phase === 'done' ? 'happy' : micStream ? 'listening' : 'idle'; }
function settleBob(after = 0) {
  cancel(settleTimer);
  settleTimer = later(() => { stopLevels(); setBobState(restingState()); }, after);
}
function stopLevels() { if (levelLoop) cancelAnimationFrame(levelLoop); levelLoop = 0; window.bobMascot?.speakLevel(0); }

// ---- Voice lane (Varun): captions always, audio through the page when voice is live ------------------------
// Bob's line goes in the big caption: #step during the build, #line in the other phases.
// Long lines get a smaller size so the caption stays two or three lines.
function fit(el) { cls(el, 'long', (el.textContent || '').length > 90); }
const lower = (t) => String(t).replace(/^\w/, (c) => c.toLowerCase());   // "Two-wheel rover" inside a sentence
function caption(text) {
  const el = phase === 'build' ? $('step') : $('line');
  if (el.textContent !== text) {                      // a streamed line already showing isn't re-animated
    el.textContent = text;                            // always readable with the sound off
    fit(el);
    swapIn(el);
  }
  cls($('bob'), 'unsure', false);
}
async function say(text) { caption(text); await speak(text); }
// The brain streams its first sentence (bob.onSay) before the reply is complete. Bob starts speaking it at once;
// voice() then speaks only the rest of the reply once that first sentence has finished.
let early = null;
function voice(text) {
  if (early && text?.startsWith(early)) {
    const rest = text.slice(early.length).trim();
    early = null;
    const id = talkId;                                // the first sentence now playing
    if (rest) speechDone.then(() => { if (!early && id === talkId) speak(rest); });   // not if Bob was cut off
    return;
  }
  early = null;
  speak(text);
}
let audioCtx = null, endSpeech = () => {}, speechDone = Promise.resolve(), talkId = 0, bobTalking = false;
// Streams a reply sentence by sentence: every sentence is requested at once, and Bob starts on the first one as
// soon as it arrives instead of waiting for the whole reply to be synthesized. The first piece is kept short so it
// comes back fastest; later ones are grouped (up to ~180 characters) so the voice keeps its flow.
// Keep in step with pieces() in main/voice.js, which warms the same pieces (a test checks they match).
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
async function speak(text) {
  stopSpeaking();
  if (muted || paused || !text) return;
  const id = ++talkId, live = () => id === talkId && !muted && !paused;
  bobTalking = true;                                 // hands-free doesn't listen while this is on
  speechDone = new Promise((r) => { endSpeech = () => { bobTalking = false; r(); }; });
  cancel(settleTimer);
  setBobState('speaking');
  const parts = pieces(text);
  const clips = parts.map((t) => window.bob.speak({ text: t, slow, ...(bobVoice ? { voice: bobVoice } : {}) }).then((r) => r?.audio || null, () => null));
  for (let n = 0; n < clips.length; n++) {
    const audio = await clips[n];
    if (!live()) return;
    if (!audio) {                                   // no voice: Bob mouths the rest for about as long as it takes to read
      const words = parts.slice(n).join(' ').split(/\s+/).length;
      const ms = Math.min(4500, 900 + words * (slow ? 330 : 260));
      const tick = (t) => {
        window.bobMascot?.speakLevel(0.35 + 0.3 * Math.abs(Math.sin(t / 110)) * Math.abs(Math.sin(t / 370)));
        levelLoop = frameLoop(tick);
      };
      if (window.bobMascot) levelLoop = frameLoop(tick);
      settleBob(ms);
      later(() => { if (id === talkId) endSpeech(); }, ms);
      return;
    }
    const played = await playClip(audio);
    if (!live()) return;
    if (!played) break;                             // a clip that won't play ends the line; the caption is still there
  }
  settleBob();
  endSpeech();
}
// Plays one mp3 clip with the mascot's mouth following its level. Resolves true when it played to the end.
function playClip(audio) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(new Blob([Uint8Array.from(atob(audio), (c) => c.charCodeAt(0))], { type: 'audio/mpeg' }));
    const a = new Audio(url);
    a.playbackRate = 1;                             // slow mode is done by ElevenLabs (speed 0.85), so the voice stays natural
    playing = a;
    try {                                           // speakLevel follows the real voice
      audioCtx ??= new AudioContext();
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 1024;
      audioCtx.createMediaElementSource(a).connect(analyser).connect(audioCtx.destination);
      const buf = new Float32Array(analyser.fftSize);
      const tick = () => {
        analyser.getFloatTimeDomainData(buf);
        let sum = 0;
        for (const v of buf) sum += v * v;
        window.bobMascot?.speakLevel(Math.min(1, Math.sqrt(sum / buf.length) * 4));
        levelLoop = frameLoop(tick);
      };
      if (levelLoop) cancelAnimationFrame(levelLoop);
      levelLoop = frameLoop(tick);
    } catch { /* plays without levels */ }
    const finish = (ok) => { URL.revokeObjectURL(url); if (playing === a) playing = null; a.onpause = null; resolve(ok); };
    a.onended = () => finish(true);
    a.onerror = () => finish(false);
    a.onpause = () => { if (!a.ended) finish(false); };   // stopSpeaking() pauses it
    (audioCtx ? audioCtx.resume() : Promise.resolve()).then(() => (playing === a ? a.play() : finish(false))).catch(() => finish(false));
  });
}
function stopSpeaking() {
  talkId++;
  if (playing) { playing.pause(); playing = null; }
  endSpeech();
  stopLevels();
  if ($('bob').dataset?.state === 'speaking') settleBob();
}

// ---- Before you start (varun/claude, #11) ---------------------------------------------------------------------
// Between the inventory and the first step, Bob goes over what the maker still needs: parts that are missing, the
// tools these parts take, and the safety checks. He holds the build until the maker says they're ready, and he never
// says it's safe himself: the maker checks. The brain may send plan.before = { tools: [], safety: [] }; otherwise
// the list is worked out from the plan's parts.
// Names come from the bundled library; unknown parts still have readable captions offline.
const partNames = new Map();
const PLAIN_NAMES = { 'esp32-devkit': 'ESP32 board', 'jumper-ff': 'female-to-female jumper wires', 'jumper-mf': 'male-to-female jumper wires', 'jumper-mm': 'male-to-male jumper wires',
  'm3-screw': 'M3 screws', 'm3-standoff': 'M3 standoffs', 'm2.5-standoff': 'M2.5 standoffs', 'power-supply-5v': 'a 5 volt supply' };
function libraryPartName(id) { return partNames.get(String(id)) || PLAIN_NAMES[String(id)] || String(id).replace(/-/g, ' '); }
async function loadPartNames() {
  if (typeof fetch !== 'function') return;
  try {
    const response = await fetch('../library/manifest.json');
    if (!response.ok) return;
    const entries = await response.json();
    if (!Array.isArray(entries)) return;
    for (const entry of entries) {
      const name = entry?.label || entry?.name;
      if (typeof entry?.id === 'string' && typeof name === 'string' && name.trim()) partNames.set(entry.id, name.trim());
    }
  } catch { /* the readable id remains available if the library cannot load */ }
}
const BEFORE_TOOLS = [
  [/screw|standoff|bracket/, 'a small Phillips screwdriver'],
  [/standoff|nut/, 'small pliers to hold the nuts'],
  [/jumper|wire|l298n|driver|raspberry|arduino|esp32|breadboard/, 'your jumper wires'],
  [/battery/, 'charged batteries for the pack'],
  [/solder|header/, 'a soldering iron on its stand, and safety glasses'],
];
const BEFORE_SAFETY = [
  [/battery|l298n|motor/, 'Keep the battery unplugged until the very last step.'],
  [/raspberry|arduino|esp32|pico/, 'Keep the board\'s power cable unplugged while you wire it.'],
  [/solder|header/, 'Solder somewhere with fresh air, and put the iron back in its stand every time.'],
  [/./, 'Clear a flat space under the camera, with good light.'],
];
const READY = /^(i'?m |we'?re |i am )?(ready|all set|good to go|yes|yep|yeah|ok(ay)?|go|start|let'?s (go|start|build)|i (have|got) (it|them|everything)|got (it|them|everything)|done|checked)\b/;
let beforeFor = null, heldStart = null, beforeMissing = [];
const planKey = () => JSON.stringify([plan?.title || '', plan?.parts || []]);
const listOut = (xs) => (xs.length < 2 ? xs.join('') : xs.slice(0, -1).join(', ') + ' and ' + xs[xs.length - 1]);
function beforeList() {
  const ids = [...(plan?.parts || []), ...steps.map((s) => s.scene?.part || '')].map((p) => String(p).toLowerCase()).join(' ');
  const pick = (table) => [...new Set(table.filter(([re]) => re.test(ids)).map(([, x]) => x))];
  const given = plan?.before || {};
  const clean = (xs) => (Array.isArray(xs) ? xs.map((x) => String(x).trim()).filter(Boolean).slice(0, 5) : null);
  return {
    missing: beforeMissing.map(libraryPartName),
    tools: clean(given.tools) || pick(BEFORE_TOOLS),
    safety: clean(given.safety) || pick(BEFORE_SAFETY),
  };
}
// Called by apply() when the brain wants to start the build. Returns true while the build is held.
function holdForBefore(r) {
  if (beforeFor === planKey()) return false;            // already checked for this plan
  const again = !!heldStart;
  heldStart = r;
  render();
  if (again) { caption('Say ready when you have everything.'); voice('Say ready when you have everything.'); return true; }
  const { missing, tools, safety } = beforeList();
  const layout = layoutAdvice();
  const spoken = ['Before we start.'];
  if (missing.length) spoken.push(`You're still missing ${listOut(missing)}.`);
  spoken.push(...layout.tips);
  if (tools.length) spoken.push(`You'll need ${listOut(tools)}.`);
  spoken.push(...safety, 'Check these yourself, then say ready.');
  caption('Before we start: check these, then say ready.');
  $('seen').textContent = [
    missing.length && 'Missing: ' + missing.join(', '),
    layout.note,
    tools.length && 'Tools: ' + tools.join(', '),
    safety.length && 'Safety: ' + safety.join(' '),
  ].filter(Boolean).join('  ·  ');
  setBobState('unsure');                                // a question for the maker, not a statement
  voice(spoken.join(' '));
  return true;
}
// Layout advice (varun/claude): before step 1, Bob looks at where the parts really lie (the tracker's positions, in
// millimetres when the inventory found the scale) and suggests a move only where it helps the wiring: two parts
// touching or on top of each other, parts the wires have to join that sit too far apart for the leads, or a part at
// the edge of the camera's view. It's always the maker's call: "or keep them where they are".
const LEAD_MM = [[/mg996r|sg90|servo/, 260], [/./, 160]];   // servo leads are 300 mm, Dupont jumpers 200 mm, less slack
const partName = (s) => (s.label || String(s.id).replace(/-/g, ' ')).replace(/^(the |a |an )/i, '');
function layoutAdvice(list = steps) {
  const seen = (lastSeen || []).filter((s) => s && s.id && Number.isFinite(s.x) && Number.isFinite(s.y));
  if (!seen.length) return { tips: [], note: '' };
  const v = $('camera'), aspect = v?.videoWidth && v?.videoHeight ? v.videoHeight / v.videoWidth : 9 / 16;
  const mmW = Number(trackScale?.mmPerFrameWidth) > 0 ? Number(trackScale.mmPerFrameWidth) : null;
  const unit = mmW || 1000;                                   // no scale: shapes still compare, distances aren't spoken
  const at = (s) => ({ x: s.x * unit, y: s.y * unit * aspect });
  const half = (s, ux, uy) => {                              // how far the part reaches from its centre along (ux, uy)
    const a = ((Number(s.w) > 0 ? s.w : 0.05) * unit) / 2, b = ((Number(s.h) > 0 ? s.h : 0.03) * unit) / 2;
    const th = ((Number(s.angle) || 0) * Math.PI) / 180;    // long axis: degrees clockwise from frame-up
    return Math.abs(ux * Math.sin(th) - uy * Math.cos(th)) * a + Math.abs(ux * Math.cos(th) + uy * Math.sin(th)) * b;
  };
  const gap = (p, q) => {
    const A = at(p), B = at(q), dx = B.x - A.x, dy = B.y - A.y, d = Math.hypot(dx, dy) || 1e-6;
    return d - half(p, dx / d, dy / d) - half(q, dx / d, dy / d);
  };
  const tips = [], notes = [];
  // 1. touching or stacked: no room for fingers or a jumper's housing between them
  for (let a = 0; a < seen.length && tips.length < 2; a++) for (let b = a + 1; b < seen.length && tips.length < 2; b++) {
    if (/jumper|wire|cable/i.test(`${seen[a].id} ${seen[b].id}`)) continue;   // a loose wire lying against a part is normal
    const g = gap(seen[a], seen[b]);
    if (g > 8 * (unit / 1000)) continue;
    const [p, q] = [partName(seen[a]), partName(seen[b])];
    tips.push(g < -10 * (unit / 1000)
      ? `Your ${p} is partly on top of your ${q}. Set them side by side, a couple of centimeters apart.`
      : `Your ${p} and ${q} are touching. Slide them a little apart so your fingers fit between them.`);
    notes.push(`${p} and ${q} too close`);
  }
  // 2. parts a wire joins (scene.from / scene.target), too far apart for the lead
  if (mmW) {
    const pairs = new Map();
    for (const st of list || []) {
      const from = String(st?.scene?.from || '').split(':')[0], to = String(st?.scene?.target || '').split(':')[0];
      if (from && to && from !== to) pairs.set([from, to].sort().join('|'), [from, to]);
    }
    for (const [from, to] of pairs.values()) {
      if (tips.length >= 2) break;
      const p = seen.find((s) => s.id === from), q = seen.find((s) => s.id === to);
      if (!p || !q) continue;
      const reach = Math.max(...[from, to].map((id) => LEAD_MM.find(([re]) => re.test(id))[1])), g = gap(p, q);
      if (g <= reach) continue;
      tips.push(`Your ${partName(p)} is about ${Math.round(g / 10)} centimeters from your ${partName(q)}. Move them closer so the wires reach without pulling.`);
      notes.push(`${partName(p)} far from ${partName(q)}`);
    }
  }
  // 3. at the edge of the camera's view: Bob can lose it when hands come in
  const edge = seen.find((s) => s.x < 0.05 || s.x > 0.95 || s.y < 0.05 || s.y > 0.95);
  if (edge && tips.length < 2) { tips.push(`Your ${partName(edge)} is at the edge of what I can see. Move it in a little so I can keep an eye on it.`); notes.push(`${partName(edge)} at the edge`); }
  if (tips.length) tips.push('Or keep them where they are, if that works better for you.');
  return { tips, note: notes.length ? 'Layout: ' + notes.join(', ') + ' (or keep it as is)' : '' };
}
function confirmBefore() {
  if (!heldStart) return;
  const r = heldStart;
  heldStart = null;
  beforeFor = planKey();
  $('seen').textContent = '';
  apply(r);
}

// ---- Camera lane (Aarav). Frames stay local until Bob is asked to look -------------------------------------
let cameraBusy = false, cameraRevision = 0, lookBusy = false, lookRevision = 0, voiceSimulated = true;
let cameraIssue = null, cameraCount = null;          // UI: why the camera is off, and how many exist
let sampleBench = false, sampleBuild = false, expandedBench = false, checkingNext = false, stepOverride = null;
const cameraNotice = 'Keep the whole part in view. Bob sends a snapshot when you ask to check your bench.';
$('camera').style.objectFit = 'contain';             // preview the whole frame that vision receives
$('live').title = cameraNotice;
function fitWorkbenchPreview() {
  const guide = $('guide').getBoundingClientRect?.();
  if (guide) $('live').style.setProperty('--vision-room', Math.max(80, guide.top - 84) + 'px');
}
if (typeof ResizeObserver === 'function') new ResizeObserver(fitWorkbenchPreview).observe($('guide'));
window.addEventListener('resize', fitWorkbenchPreview);
function renderCameraPreview() {
  fitWorkbenchPreview();
  $('vision-demo-start').disabled = !demoSteps.length || paused || thinking || lookBusy;
  const interrupted = stream?.getVideoTracks().some(t => t.muted);
  const source = stream ? 'live' : sampleBench ? 'sample' : 'off';
  data($('live'), 'visionSource', source);
  data($('live'), 'visionExpanded', String(expandedBench));
  $('vision-sample').hidden = source !== 'sample';
  $('vision-source').textContent = source === 'sample' ? 'Sample bench'
    : interrupted ? 'Camera interrupted' : source === 'live' ? 'Live workbench' : 'Camera off';
  $('vision-source').setAttribute('aria-label', source === 'sample' ? 'Sample bench, camera off' : $('vision-source').textContent);
  $('vision-source').title = source === 'sample' ? 'Bundled sample photo. Your camera is off.' : cameraNotice;
  $('vision-empty').inert = source !== 'off';
  $('vision-empty').setAttribute('aria-hidden', String(source !== 'off'));
  $('vision-live').hidden = source !== 'sample';
  $('vision-live').disabled = cameraBusy;
  $('vision-expand').setAttribute('aria-expanded', String(expandedBench));
  $('vision-expand').setAttribute('aria-label', expandedBench ? 'Collapse workbench' : 'Expand workbench');
  $('vision-expand').title = expandedBench ? 'Collapse workbench (Esc)' : 'Expand workbench';
  const label = $('vision-expand').querySelector?.('.vision-expand-label');
  if (label) label.textContent = expandedBench ? 'Collapse' : 'Expand';
}
function showSampleBench() {
  if (stream) stopCamera();
  sampleBench = true;
  $('vision-sample').src = sampleBenchPath();
  cameraRevision++;
  $('camera-status').textContent = 'Sample workbench. Your camera is off.';
  render();
}
function startSampleBuild() {
  if (!demoSteps.length || paused || thinking || lookBusy) return;
  stopSpeaking();
  sampleBuild = true;
  steps = demoSteps.filter(onSampleBench);           // only steps whose parts are in the sample photo
  i = 0; rightInARow = 0;
  plan = { title: 'Sample robot chassis', parts: [...new Set(DEMO_SEEN.map(p => p.id))], steps };
  expandedBench = true;
  setPhase('layout');
  showSampleBench();
  $('mode').textContent = 'Demo mode: sample build';
  say('Explore this sample bench. Check the parts, then build one step at a time.');
}
$('vision-demo-start').onclick = startSampleBuild;
$('vision-demo').onclick = showSampleBench;
$('vision-live').onclick = () => { if (!stream) return toggleCamera(); };
$('vision-expand').onclick = () => { expandedBench = !expandedBench; renderCameraPreview(); };
document.addEventListener?.('keydown', e => {
  if (e.key === 'Escape' && expandedBench) {
    expandedBench = false;
    renderCameraPreview();
    $('vision-expand').focus?.();
  }
});
function frame() {
  const v = $('camera');
  if (!stream || !stream.getVideoTracks().some((t) => t.readyState === 'live' && !t.muted) ||
      v.readyState < 2 || !v.videoWidth || !v.videoHeight) return null;
  const c = document.createElement('canvas');
  const scale = Math.min(1, 2560 / Math.max(v.videoWidth, v.videoHeight));   // full detail for zooms; main shrinks it
  c.width = Math.max(1, Math.round(v.videoWidth * scale));
  c.height = Math.max(1, Math.round(v.videoHeight * scale));
  c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
  // Keep detail for the close-up pass, while respecting the 4 MiB vision boundary.
  let image;
  for (const quality of [0.85, 0.7, 0.5]) {
    image = c.toDataURL('image/jpeg', quality).split(',')[1];
    if (image.length <= Math.floor(4 * 1024 * 1024 / 3) * 4) return image;
  }
  return null;
}

function stopCamera(message = 'Camera off. ' + cameraNotice) {
  cameraRevision++;
  if (stream) stream.getTracks().forEach((t) => t.stop());
  stream = null;
  $('camera').srcObject = null;
  $('camera-status').textContent = message;
  render();
}

async function startCamera() {
  if (!navigator.mediaDevices?.getUserMedia) {
    cameraIssue = 'NotFoundError';
    stopCamera('Camera unavailable. You can still use Look in Demo mode.');
    return;
  }
  const request = ++cameraRevision;
  let acquired;
  try {
    // Before the first grant the picker has no ids yet: open the camera used last time (the overhead one), not the
    // laptop's own, and fall back to the default if that camera is gone.
    let id = $('cam-pick').value;
    if (!id) { try { id = localStorage.cam || ''; } catch { /* default camera */ } }
    const open = (dev) => navigator.mediaDevices.getUserMedia({ audio: false, video: {
      ...(dev ? { deviceId: { exact: dev } } : {}), width: { ideal: 3840 }, height: { ideal: 2160 },
    } });
    try { acquired = await open(id); } catch (e) { if (!id || $('cam-pick').value) throw e; acquired = await open(''); }
    if (request !== cameraRevision) {
      acquired.getTracks().forEach((t) => t.stop());
      return;
    }
    stream = acquired;
    sampleBench = false;
    cameraIssue = null;
    $('camera').srcObject = stream;
    await $('camera').play();
    if (request !== cameraRevision || stream !== acquired) return;
    const track = stream.getVideoTracks()[0];
    track.onended = () => { if (stream === acquired) stopCamera('Camera disconnected. Reconnect it and turn Camera on.'); };
    track.onmute = () => {
      if (stream === acquired) { cameraRevision++; render(); }
    };
    track.onunmute = () => { if (stream === acquired) render(); };
    await listCameras(track.getSettings().deviceId);
    render();
  } catch (e) {
    if (acquired) acquired.getTracks().forEach((t) => t.stop());
    if (request !== cameraRevision) return;
    cameraIssue = e.name;
    const message = {
      NotAllowedError: 'Camera permission denied. Allow Bob in system camera settings and try again.',
      NotFoundError: 'No camera found. Connect a webcam and try again.',
      NotReadableError: 'Camera is busy or unavailable. Close other camera apps and try again.',
      OverconstrainedError: 'The selected camera is unavailable. Choose another camera and try again.',
    }[e.name] || 'Could not start the camera. Try again.';
    stopCamera(message + ' You can still use Look in Demo mode.');
  }
}

async function toggleCamera() {
  if (cameraBusy) return;
  cameraBusy = true;
  $('cam-toggle').disabled = $('cam-pick').disabled = $('cam-start').disabled = true;
  if (!stream) $('camera-status').textContent = 'Starting the camera. If macOS asks, allow Bob to use it.';
  render();
  try { if (stream) stopCamera(); else await startCamera(); }
  finally { cameraBusy = false; $('cam-toggle').disabled = $('cam-pick').disabled = $('cam-start').disabled = false; render(); }
}

// UI: show where Bob looked. r.zoom = {x, y, w, h} (0..1 of the frame): the camera view grows a little and glides
// into that box, holds while Bob says what he saw, then eases back out.
let zoomToken = 0;
async function showZoom(z) {
  const v = $('camera'), live = $('live');
  if (!z || !stream || !v?.style || !(z.w > 0 && z.h > 0)) return;
  const token = ++zoomToken;
  const k = Math.min(4, Math.max(1.25, 0.8 / Math.max(z.w, z.h)));      // leave a little room around the box
  const lim = (k - 1) / (2 * k), clamp = (n) => Math.min(0.5 + lim, Math.max(0.5 - lim, n));
  const cx = clamp(z.x + z.w / 2), cy = clamp(z.y + z.h / 2);
  cls(live, 'zoomed', true);
  v.style.transform = `translate(${-k * (cx - 0.5) * 100}%, ${-k * (cy - 0.5) * 100}%) scale(${k})`;
  await wait(1400);                                 // the zoom lands, and Bob starts to say what he saw
  await speechDone;
  await wait(900);
  if (token !== zoomToken) return;
  v.style.transform = '';
  cls(live, 'zoomed', false);
}

// Vision lane: a stalled model (Claude Code turns can take 45 s each) must never freeze Look and Next in front of the
// maker. After the deadline Bob says he could not get a clear look and offers Continue anyway; a late answer is dropped.
const LOOK_DEADLINE_MS = 25000;
function lookWithDeadline(request) {
  return new Promise((resolve, reject) => {
    const timer = later(() => resolve({ seen: '', confident: false, simulated: true, timedOut: true,
      ask: 'I could not get a clear look in time. Press Look to try again, or choose Continue anyway.' }), LOOK_DEADLINE_MS);
    window.bob.look(request).then((r) => { cancel(timer); resolve(r); }, (err) => { cancel(timer); reject(err); });
  });
}

async function lookAtWorkbench() {
  if (paused || thinking || lookBusy || !steps[i]) return;
  if (!checkingNext) stepOverride = null;
  lookBusy = true;
  const step = steps[i], revision = cameraRevision, request = lookRevision, currentPhase = phase;
  const button = $('look'), buttonText = button.textContent;
  $('look').disabled = true;
  button.textContent = 'Checking…';
  button.setAttribute('aria-busy', 'true');
  $('seen').textContent = checkingNext ? 'Let me take a closer look.' : 'Looking…';
  render();
  try {
    const image = frame();
    if (stream && !image) {
      const ask = stream.getVideoTracks().some((t) => t.muted)
        ? 'The camera is interrupted. Wait for the preview to resume, then press Look.'
        : 'Wait for the camera preview to appear, then press Look.';
      $('seen').textContent = ask;
      return { seen: '', confident: false, ask };
    }
    const r = await lookWithDeadline({ image, step, ...(seat ? { seat } : {}) });
    if (paused || thinking) return;                 // pausing must stop late captions and speech
    if (steps[i] !== step || phase !== currentPhase || request !== lookRevision || revision !== cameraRevision) {
      $('seen').textContent = 'The step or camera changed. Press Look for a fresh observation.';
      return;
    }
    $('seen').textContent = [r.seen, r.ask].filter(Boolean).join(' ');
    // Renderer-only handoff: UI/twin can present the focus box without another API call.
    if (typeof CustomEvent === 'function') window.dispatchEvent(new CustomEvent('bob:vision-result', {
      detail: { ...r, stepId: step.id, source: image ? 'camera' : 'demo' },
    }));
    showZoom(r.zoom);                               // UI: the camera view zooms to where Claude checked
    if (!r.timedOut) $('mode').textContent = r.simulated ? 'Demo mode: simulated vision'
      : voiceSimulated ? 'Demo mode: simulated voice; vision ready' : 'Vision ready';
    return r;
  } catch {
    if (paused || thinking || request !== lookRevision || steps[i] !== step || phase !== currentPhase || revision !== cameraRevision) return;
    $('seen').textContent = 'Vision is unavailable. Try Look again or continue the guided steps.';
    $('mode').textContent = 'Demo mode: vision unavailable';
  } finally {
    lookBusy = false;
    button.textContent = buttonText;
    button.setAttribute('aria-busy', 'false');
    render();
  }
}
$('pause').addEventListener('click', () => { lookRevision++; });

async function listCameras(activeId) {
  if (!navigator.mediaDevices?.enumerateDevices) return;
  try {
    const cams = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
    cameraCount = cams.length;
    let saved;
    try { saved = localStorage.cam; } catch { /* use default */ }
    const external = cams.find((c) => c.label && !/macbook|facetime|built-in|integrated|iphone|continuity|phone|hd webcam|uvc webcam|virtual|obs/i.test(c.label));
    const savedChoice = cams.find((c) => c.deviceId === saved);
    const pick = cams.find((c) => c.deviceId === activeId) || savedChoice || external || cams[0];
    $('cam-pick').replaceChildren(...cams.map((c, index) => {
      const option = document.createElement('option');
      option.value = c.deviceId;
      option.textContent = c.label || 'Camera ' + (index + 1);
      option.selected = c === pick;
      return option;
    }));
    if (!cams.length) $('cam-pick').replaceChildren(new Option('No camera', ''));
    // Labels are hidden before permission. After the first preview, prefer the
    // external camera if the maker has not explicitly chosen another device.
    if (stream && !savedChoice && external && activeId !== external.deviceId) {
      stopCamera();
      $('cam-pick').value = external.deviceId;
      try { localStorage.cam = external.deviceId; } catch { /* storage may be disabled */ }   // next launch opens it first
      await startCamera();
    }
    render();
  } catch {
    if (!stream) $('camera-status').textContent = 'Cannot list cameras. Try Camera on, or use Look in Demo mode.';
  }
}
if (navigator.mediaDevices) navigator.mediaDevices.ondevicechange = async () => {
  const track = stream?.getVideoTracks()[0];
  if (track?.readyState === 'ended') stopCamera('Camera disconnected. Reconnect it and turn Camera on.');
  await listCameras(track?.getSettings().deviceId);
};
// Bob's voice: the maker picks one of ElevenLabs' stock voices in the dock; it is kept for next time.
const VOICES = [['', 'Bob (George)'], ['nPczCjzI2devNBz1zQrb', 'Brian'], ['IKne3meq5aSn9XLyUdCD', 'Charlie'], ['EXAVITQu4vr4xnSDxMaL', 'Sarah'], ['pFZP5JQG7iQjIQuC4Bku', 'Lily'], ['Xb7hH8MSUJpSbSDYk0k2', 'Alice']];
let bobVoice = '';
try { bobVoice = VOICES.some(([id]) => id === localStorage.voice) ? localStorage.voice : ''; } catch { /* storage may be disabled */ }
if (typeof Option === 'function' && $('voice-pick')?.replaceChildren) {
  $('voice-pick').replaceChildren(...VOICES.map(([id, name]) => new Option(name, id)));
  $('voice-pick').value = bobVoice;
  $('voice-pick').onchange = () => {
    bobVoice = $('voice-pick').value;
    try { localStorage.voice = bobVoice; } catch { /* storage may be disabled */ }
    voice("Hi, I'm Bob. This is how I sound now.");   // hear it at once
  };
}
$('cam-pick').onchange = async () => {
  try { localStorage.cam = $('cam-pick').value; } catch { /* storage may be disabled */ }
  if (!stream || cameraBusy) return;
  cameraBusy = true;
  $('cam-toggle').disabled = $('cam-pick').disabled = true;
  try { stopCamera(); await startCamera(); }
  finally { cameraBusy = false; $('cam-toggle').disabled = $('cam-pick').disabled = false; }
};
$('camera-status').setAttribute('aria-live', 'polite');
$('camera-status').textContent = 'Camera off. ' + cameraNotice;
$('mode').textContent = 'Demo mode until vision is available';
let camTurnedOff = false;                              // the maker switched it off: talking doesn't switch it back on
$('cam-toggle').onclick = () => { camTurnedOff = !!stream; return toggleCamera(); };
$('cam-start').onclick = toggleCamera;
window.addEventListener('beforeunload', () => { stopCamera(); stopMic(); });

// ---- Mic (voice lane hook): shows the real mic state. Recording for bob.listen goes here. -------------------
let micStream = null, micState = 'off', micLabel = '';
// The system default isn't always a real mic: a virtual one (Camo, a phone-as-webcam app) can be the default and send
// pure silence. So Bob picks a real mic himself: a webcam's mic first, then the computer's own, then anything that
// isn't virtual. If the one he picked still sends silence, vadTick() moves on to the next (see micSilent).
const VIRTUAL_MIC = /camo|virtual|vb-audio|cable (output|input)|voicemeeter|stereo mix|obs|blackhole|loopback|soundflower|steam streaming|iriun|droidcam|epoccam/i;
const micRank = (label) => (VIRTUAL_MIC.test(label) ? 9 : /brio|webcam|logitech|c9\d\d|camera/i.test(label) ? 0
  : /microphone array|built-?in|macbook|internal|realtek|amd audio|intel/i.test(label) ? 1 : 2);
let micSkip = new Set();
async function micCandidates() {
  try {
    const inputs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput');
    // "default" and "communications" are aliases of a real device on Windows; keep each device once, by its own id.
    const real = inputs.filter((d) => d.deviceId && !/^(default|communications)$/.test(d.deviceId));
    return real.filter((d) => !micSkip.has(d.deviceId)).sort((a, b) => micRank(a.label) - micRank(b.label));
  } catch { return []; }
}
// One open at a time: two quick presses share it instead of opening the mic twice (and leaking the first stream).
let micOpening = null, micGen = 0;
function startMic() { return micOpening ??= openMic().finally(() => { micOpening = null; }); }
async function openMic() {
  const voice = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
  const gen = micGen;
  try {
    const best = (await micCandidates())[0];
    let ms;
    try {
      ms = await navigator.mediaDevices.getUserMedia({ audio: best ? { ...voice, deviceId: { exact: best.deviceId } } : voice, video: false });
    } catch (e) {
      if (!best || e.name === 'NotAllowedError') throw e;
      ms = await navigator.mediaDevices.getUserMedia({ audio: voice, video: false });   // that one is gone: the default
    }
    if (gen !== micGen) { ms.getTracks().forEach((t) => t.stop()); return; }   // the mic was turned off while it opened
    micStream = ms;
    micState = 'on';
    const track = micStream.getAudioTracks()[0];
    micLabel = track?.label || best?.label || '';
    track.onended = () => { stopMic(); render(); };
    hearLevels(micStream);
    if (!best) {                                       // labels show only after the first permission: pick again now
      const again = (await micCandidates())[0];
      const now = track.getSettings?.().deviceId;
      if (again && now !== again.deviceId && VIRTUAL_MIC.test(micLabel)) { stopMic(); return openMic(); }
    }
  } catch (e) {
    micStream = null;
    micState = e.name === 'NotAllowedError' ? 'denied' : e.name === 'NotFoundError' ? 'none' : 'off';
  }
}
// While the mic is open Bob visibly listens: the mic's level drives his perks and nods (bob.js listenLevel).
let hearLoop = 0, hearSource = null;
function hearLevels(ms) {
  if (typeof AudioContext !== 'function') return;
  audioCtx ??= new AudioContext();
  const an = audioCtx.createAnalyser();
  an.fftSize = 1024;
  hearSource?.disconnect();
  hearSource = audioCtx.createMediaStreamSource(ms);
  hearSource.connect(an);                              // not to the speakers
  const buf = new Float32Array(an.fftSize);
  const tick = () => {
    if (micStream !== ms) { window.bobMascot?.listenLevel?.(0); $('mic').style.setProperty('--level', 0); return; }
    an.getFloatTimeDomainData(buf);
    let sum = 0;
    for (const v of buf) sum += v * v;
    const level = Math.min(1, Math.sqrt(sum / buf.length) * 4);
    window.bobMascot?.listenLevel?.(level);
    $('mic').style.setProperty('--level', level.toFixed(3));   // the mic button breathes with your voice
    hearLoop = requestAnimationFrame(tick);
  };
  audioCtx.resume?.();
  hearLoop = requestAnimationFrame(tick);
}
// Called by vadTick() when the mic has sent nothing but silence for a while: try the next mic.
async function micSilent() {
  const dead = micStream?.getAudioTracks()[0]?.getSettings?.().deviceId;
  if (!dead) return;
  micSkip.add(dead);
  const next = (await micCandidates())[0];
  if (!next) { micSkip = new Set(); $('seen').textContent = `Bob can't hear anything from ${micLabel || 'the mic'}. Check it isn't muted.`; return; }
  stopMic();
  await startMic();
  render();
  if (micStream) $('seen').textContent = `Bob is listening with ${micLabel.replace(/\s*\([0-9a-f]{4}:[0-9a-f]{4}\)$/i, '')} now. Just talk.`;
}
function stopMic() {
  micGen++;
  if (recorder) stopTalking({ discard: true });        // turning the mic off mid-sentence doesn't send the half sentence
  hearSource?.disconnect();
  hearSource = null;
  if (hearLoop) cancelAnimationFrame(hearLoop);
  hearLoop = 0;
  window.bobMascot?.listenLevel?.(0);
  if (micStream) micStream.getTracks().forEach((t) => t.stop());
  micStream = null;
  micState = micState === 'on' ? 'off' : micState;
}

// ---- Voice lane (varun/claude): push-to-talk -> bob.listen (ElevenLabs Speech to Text) -> the same path as typing.
// Hold Space anywhere (except while typing), or press and hold the mic button. A quick click on the mic still only
// turns it on or off. Starting to talk stops Bob mid-sentence (barge-in).
let recorder = null, recordStart = 0, holdTimer = 0, heldMic = false, talkWanted = false;
const typingIn = (el) => el && (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable);
async function startTalking({ handsFree = false } = {}) {
  if (recorder || paused || typeof MediaRecorder === 'undefined') return;
  talkWanted = true;
  stopSpeaking();                                      // barge-in
  if (!micStream) { await startMic(); render(); }
  if (recorder) return;                                // another press won while the mic was opening
  if (!talkWanted) return settleBob();                 // let go while the mic was opening
  if (!micStream) { $('seen').textContent = 'Bob can\'t hear you: the mic is off or blocked. You can type instead.'; return; }
  const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'].find((m) => MediaRecorder.isTypeSupported?.(m)) || '';
  const rec = new MediaRecorder(micStream, mime ? { mimeType: mime } : undefined);
  const chunks = [];
  rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  rec.onstop = () => {
    if (rec.discard) return;                           // hands-free heard a noise, not speech
    sendSpeech(new Blob(chunks, { type: rec.mimeType || mime || 'audio/webm' }), Date.now() - recordStart, handsFree);
  };
  rec.handsFree = handsFree;
  recorder = rec;
  recordStart = Date.now();
  rec.start();
  data($('mic'), 'talking', 'true');
  if (handsFree) return;                               // hands-free shows "Listening" once it's sure it's speech
  setBobState('listening');
  $('seen').textContent = 'Listening…';
}
function stopTalking({ discard = false } = {}) {
  talkWanted = false;
  if (!recorder) return;
  const rec = recorder;
  recorder = null;
  rec.discard = discard;
  data($('mic'), 'talking', 'false');
  if (rec.state !== 'inactive') rec.stop();
}
let hearing = false;                                   // a recording is being transcribed or answered
async function sendSpeech(blob, ms, handsFree = false) {
  if (ms < 300 || blob.size < 800) { $('seen').textContent = ''; return settleBob(); }   // a tap, not speech
  hearing = true;
  try { await transcribe(blob, handsFree); } finally { hearing = false; }
}
async function transcribe(blob, handsFree) {
  $('seen').textContent = 'Got it…';
  setBobState('thinking');
  const audio = await new Promise((resolve) => {
    const fr = new FileReader();
    fr.onload = () => resolve(String(fr.result).split(',')[1] || '');
    fr.onerror = () => resolve('');
    fr.readAsDataURL(blob);
  });
  let r = { text: null, simulated: true };
  try { r = await window.bob.listen({ audio, mime: blob.type }); } catch { /* falls through to the typed path */ }
  if (r.text == null) { $('seen').textContent = 'Voice input isn\'t available right now. Type it instead.'; return settleBob(); }
  if (!r.text) {                                      // hands-free: a cough or a chair, not a question, so stay quiet
    if (handsFree) vadNoise();
    $('seen').textContent = handsFree ? '' : 'I didn\'t catch that. Hold Space and try again.';
    return settleBob();
  }
  $('seen').textContent = '“' + r.text + '”';
  $('ask-input').value = r.text;                       // same route as typing: quick commands in the build, else the brain
  $('ask').requestSubmit();
}
document.addEventListener?.('keydown', (e) => {
  if (e.code !== 'Space' || e.repeat || typingIn(e.target)) return;
  e.preventDefault();
  startTalking();
});
document.addEventListener?.('keyup', (e) => { if (e.code === 'Space' && (recorder || talkWanted)) { e.preventDefault(); stopTalking(); } });
window.addEventListener?.('blur', () => stopTalking());
$('mic').addEventListener?.('pointerdown', () => { heldMic = false; holdTimer = later(() => { heldMic = true; startTalking(); }, 280); });
for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) $('mic').addEventListener?.(ev, () => { cancel(holdTimer); if (heldMic) stopTalking(); });
$('mic').addEventListener?.('click', (e) => { if (heldMic) { heldMic = false; e.stopImmediatePropagation(); } }, true);   // a hold isn't a toggle

// ---- Voice lane (varun/claude): hands-free. With the mic on, just talk: Bob notices speech, records until you pause,
// then answers. It tracks the room's noise floor, so a fan or a hum doesn't count as talking. It doesn't listen while
// Bob is talking (his own voice would trigger it) or thinking; hold Space to cut him off instead.
const VAD = { tick: 50, minLevel: 0.012, ratio: 2.6, sure: 250, endSilence: 900, maxMs: 15000, echoMs: 450, roomTicks: 80 };
// The room's level: the quieter fifth of the last 4 s. Chatter across the room has few true gaps, so it lifts this and
// stops counting as someone talking to Bob; a person at the mic is much louder than it and still gets through.
function roomLevel() {
  const r = vad.room;
  if (r.length < 20) return 0;
  return [...r].sort((a, b) => a - b)[Math.floor(r.length * 0.2)];
}
let vad = null;
function vadLevel() {
  vad.analyser.getFloatTimeDomainData(vad.buf);
  let sum = 0;
  for (const v of vad.buf) sum += v * v;
  return Math.sqrt(sum / vad.buf.length);
}
function vadTick() {
  if (!micStream) { if (vad) { vad.source.disconnect(); vad = null; } return; }
  if (!vad || vad.stream !== micStream) {              // the mic just came on (or changed): listen to it
    try {
      audioCtx ??= new AudioContext();
      const source = audioCtx.createMediaStreamSource(micStream), analyser = audioCtx.createAnalyser();
      analyser.fftSize = 1024;
      source.connect(analyser);                         // not to the speakers
      vad?.source.disconnect();
      vad = { room: [], sum: 0, n: 0, stream: micStream, source, analyser, buf: new Float32Array(1024), floor: 0.006, loudMs: 0, quietMs: 0, quietUntil: 0 };
      audioCtx.resume?.();
      if (!$('seen').textContent) $('seen').textContent = 'Mic on. Just talk, and Bob answers when you pause.';
    } catch { return; }
  }
  const now = Date.now(), level = vadLevel();
  // A real mic always has a little hiss; exact silence for 3 s means a dead or virtual one (Camo): try the next mic.
  if (level < 1e-6) {
    vad.deadMs = (vad.deadMs || 0) + VAD.tick;
    if (vad.deadMs >= 3000 && !vad.switching) { vad.switching = true; micSilent(); }
  } else vad.deadMs = 0;
  const busy = paused || thinking || hearing || playing || bobTalking;
  if (busy) vad.quietUntil = now + VAD.echoMs;         // and a moment after, for the room's echo of Bob's voice
  const own = recorder && recorder.handsFree;
  if (busy || now < vad.quietUntil) {
    if (own) stopTalking({ discard: true });
    return;
  }
  vad.room.push(level);
  if (vad.room.length > VAD.roomTicks) vad.room.shift();
  const threshold = Math.max(VAD.minLevel, Math.max(vad.floor, roomLevel()) * VAD.ratio);
  if (!recorder) {
    if (level < threshold) { vad.floor = vad.floor * 0.97 + level * 0.03; return; }   // learn the room
    vad.loudMs = vad.quietMs = vad.sum = vad.n = 0;
    startTalking({ handsFree: true });
    return;
  }
  if (!own) return;                                    // push-to-talk is running: it ends on key up
  if (level >= threshold * 0.7) {
    vad.loudMs += VAD.tick;
    vad.sum = (vad.sum || 0) + level; vad.n = (vad.n || 0) + 1;
    vad.quietMs = 0;
    if (vad.loudMs >= VAD.sure && $('seen').textContent !== 'Listening…') { setBobState('listening'); $('seen').textContent = 'Listening…'; }
  } else vad.quietMs += VAD.tick;
  const long = now - recordStart > VAD.maxMs;
  if (vad.quietMs >= VAD.endSilence || long) {
    const speech = vad.loudMs >= VAD.sure;
    stopTalking({ discard: !speech });
    if (long) vadNoise();                              // 15 s of sound with no pause: that's the room, not a person
    if (!speech && $('seen').textContent === 'Listening…') $('seen').textContent = '';
  }
}
// Something loud that wasn't speech: raise the bar a little above it, so the same noise doesn't keep triggering.
// It drifts back down to the room's level after a few quiet seconds, so a bump never makes Bob deaf for long.
function vadNoise() { if (vad?.n) vad.floor = Math.min(0.08, Math.max(vad.floor, (vad.sum / vad.n / VAD.ratio) * 1.15)); }
if (typeof setInterval === 'function') setInterval(vadTick, VAD.tick);

// ---- UI: the controls' real states --------------------------------------------------------------------------
function setControl(id, state, text, showLabel) {
  const b = $(id);
  data(b, 'state', state);
  b.setAttribute('aria-pressed', String(state === 'on'));
  b.setAttribute('aria-label', text);
  b.title = text;
  label(b, showLabel ? text : '');
}
function cameraState() {
  if (stream) return 'on';
  if (cameraBusy) return 'starting';
  if (cameraIssue === 'NotAllowedError') return 'denied';
  if (cameraIssue === 'NotFoundError' || cameraCount === 0) return 'none';
  if (cameraIssue === 'NotReadableError') return 'busy';
  return 'off';
}
const unusual = (s) => s === 'denied' || s === 'none' || s === 'busy' || s === 'starting';

// A live camera that sends only black (lens cover, or no permission from an agent shell) is said so plainly,
// never shown as an empty black slab.
let darkFeed = false;
function checkFeed() {
  const v = $('camera');
  let dark = false;
  if (stream !== checkFeed.s) { checkFeed.s = stream; checkFeed.t = Date.now(); }
  if (stream && !v.videoWidth) dark = Date.now() - checkFeed.t > 1500;     // no frames at all after a grace period
  else if (stream && typeof document.createElement === 'function') {
    const c = (checkFeed.c ??= document.createElement('canvas'));
    c.width = 32; c.height = 18;
    const x = c.getContext('2d', { willReadFrequently: true });
    x.drawImage(v, 0, 0, 32, 18);
    const d = x.getImageData(0, 0, 32, 18).data;
    let m = 0;
    for (let k = 0; k < d.length; k += 4) m = Math.max(m, d[k], d[k + 1], d[k + 2]);
    dark = m < 12;
  }
  if (dark !== darkFeed) { darkFeed = dark; render(); }
}
if (typeof setInterval === 'function') setInterval(checkFeed, 1200);

function render() {
  renderCameraPreview();
  const cam = cameraState();
  const camText = { on: 'Camera on', off: 'Camera off', starting: 'Starting camera', denied: 'Camera denied', none: 'No camera', busy: 'Camera busy' }[cam];
  setControl('cam-toggle', cam, camText, unusual(cam));
  $('cam-short').textContent = camText;
  data($('live'), 'cam', cam);
  data($('live'), 'signal', stream && darkFeed ? 'dark' : 'ok');
  $('cam-start').textContent = cam === 'off' ? 'Turn on camera' : 'Try again';
  $('cam-start').hidden = cam === 'starting';
  if (stream) $('camera-status').textContent = stream.getVideoTracks().some((t) => t.muted)
    ? 'Camera interrupted. Look will use Demo mode until frames resume.'
    : darkFeed ? 'The camera is on but its picture is black. Check the lens, or pick another camera.' : 'Camera on. ' + cameraNotice;
  if (stream && darkFeed) $('cam-short').textContent = 'No picture';
  else if (cam === 'off' && /^Camera (on|off)|^Starting/.test($('camera-status').textContent)) $('camera-status').textContent = 'Camera off';
  $('hero-note').textContent = stream && !darkFeed ? $('camera-status').textContent : '';
  setControl('mute', muted ? 'off' : 'on', muted ? 'Voice muted' : 'Voice on', false);
  setControl('mic', micState, { on: 'Mic on', off: 'Mic off', denied: 'Mic denied', none: 'No mic' }[micState], unusual(micState));
  $('pause').setAttribute('aria-pressed', String(paused));
  $('pause').title = paused ? 'Resume guidance' : 'Pause guidance';
  $('pause').setAttribute('aria-label', $('pause').title);
  label($('pause'), paused ? 'Paused' : '');
  cls($('guide'), 'paused', paused);
  cls($('guide'), 'thinking', thinking);
  for (const id of ['repeat', 'look', 'next', 'primary-action']) $(id).disabled = paused || thinking;
  if (lookBusy) $('look').disabled = $('next').disabled = true;
  renderCode();
  $('next').textContent = checkingNext ? 'Checking…'
    : stepOverride && stepOverride.step === steps[i] && stepOverride.revision === cameraRevision ? 'Continue anyway' : 'Next';
  $('next').title = $('next').textContent === 'Continue anyway' ? 'Continue without visual confirmation'
    : stream && steps[i]?.id !== 'power' ? 'Check this step, then continue' : 'Confirm this step and continue';
  $('next').setAttribute('aria-label', checkingNext ? 'Checking the current step' : $('next').title);
  $('primary-action').textContent = { plan: plan ? `Build the ${lower(plan.title)}` : spoke ? '' : 'Build a robot chassis', layout: 'Check my parts', inventory: heldStart ? 'I’m ready' : 'Start building', done: 'Start over' }[phase] || '';
  if (steps.length) {
    $('progress-text').textContent = `${i + 1} of ${steps.length}`;
    ($('progress-fill').style ??= {}).width = `${((i + 1) / steps.length) * 100}%`;
  }
}

// ---- UI: the guided flow (plan -> layout -> inventory -> build -> done) ------------------------------------
// The brain (window.bob.ask) drives it. Without bob.ask, or if it fails, a scripted demo from demo/steps.json runs.
let phase = 'plan', plan = null, thinking = false, demoSteps = [], spoke = false;   // spoke: the maker has asked for something
const SAMPLE = '../demo/assets/overhead-sample.jpg';
function sampleBenchPath() {
  return plan?.parts?.some(p => /raspberry|pi[- ]?5/i.test(String(p?.id || p)))
    ? '../demo/assets/overhead-sample-pi.jpg' : SAMPLE;
}
// The sample photo has the chassis parts but no Pi, jumpers or battery: the sample build stops at the motor wires
// instead of zooming into a Pi that isn't there. The safety step always stays.
const SAMPLE_PARTS = new Set(['plate', 'bracket', 'motor', 'screw', 'wheel', 'driver', 'cable']);
function onSampleBench(step) { return step.id === 'power' || SAMPLE_PARTS.has(step.scene?.part); }
const DEMO_SEEN = [                                    // matches demo/assets/overhead-sample.jpg and the scene's part ids
  ['chassis-plate', 'Chassis plate', 0.23, 0.5], ['tt-motor', 'Motor', 0.53, 0.12], ['tt-motor', 'Motor', 0.53, 0.31],
  ['motor-bracket', 'Motor bracket', 0.49, 0.51], ['motor-bracket', 'Motor bracket', 0.62, 0.51],
  ['wheel-65mm', 'Wheel', 0.84, 0.17], ['wheel-65mm', 'Wheel', 0.84, 0.5], ['l298n', 'Motor driver', 0.53, 0.8],
  ['m3-screw', 'M3 screw', 0.72, 0.82], ['m3-screw', 'M3 screw', 0.77, 0.82], ['m3-screw', 'M3 screw', 0.82, 0.82], ['m3-screw', 'M3 screw', 0.87, 0.82],
].map(([id, label, x, y]) => ({ id, label, x, y, angle: 0, confidence: 0.9 }));

// Demo mode without a camera: the sample bench photo, as base64 JPEG like frame().
function sampleFrame() {
  return new Promise((done) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      const scale = Math.min(1, 1280 / Math.max(img.naturalWidth, img.naturalHeight));
      c.width = Math.round(img.naturalWidth * scale);
      c.height = Math.round(img.naturalHeight * scale);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      try { done(c.toDataURL('image/jpeg', 0.8).split(',')[1]); } catch { done(null); }
    };
    img.onerror = () => done(null);
    img.src = sampleBenchPath();
  });
}

function setPhase(p) {
  if (p === phase) return;
  phase = p;
  if (p === 'plan') sampleBuild = false;
  data(document.body, 'phase', p);
  window.bobTwin?.setPhase(p);
  if (p === 'done') { window.bobMascot?.celebrate?.(); $('seen').textContent = ''; recap(); } else { recapFor++; $('recap').hidden = true; }
  render();
}
// At the end Bob gives a short recap: what the maker got right alone, and what to try alone next time.
let recapFor = 0, recapBusy = false, recapAsking = 0;   // recapBusy: its streamed line isn't an answer to the maker
async function recap() {
  const el = $('recap'), id = ++recapFor;
  el.hidden = true;
  if (sampleBuild || !window.bob.ask) return;
  recapBusy = true; recapAsking = id;
  try {
    const r = await window.bob.ask({ text: 'The build is finished. Give the recap: in two short sentences, what I got right on my own, and one thing to try on my own next time.' });
    if (id !== recapFor || phase !== 'done' || !r?.say || r.simulated) return;
    el.textContent = r.say;
    el.hidden = false;
    swapIn(el);
    await speechDone;                                   // after his done line
    if (id === recapFor && phase === 'done' && !paused) speak(r.say);
  } catch { /* no recap, the done line stands */ } finally { if (recapAsking === id) recapBusy = false; }
}

function scripted({ text, image }) {
  if (image !== undefined) return {
    say: 'I can see the chassis plate, two motors, two brackets, two wheels, the motor driver and four screws. Say start when you are ready.',
    phase: 'inventory', inventory: { seen: DEMO_SEEN, missing: [] }, simulated: true,
  };
  if (phase === 'plan') return {
    say: `Let's build a small robot chassis. It takes ${demoSteps.length} steps. Turn on the camera and lay your parts out on the bench.`,
    phase: 'layout', action: 'camera_on', simulated: true,
    plan: { title: 'Robot chassis', parts: [...new Set(DEMO_SEEN.map((p) => p.label))], steps: demoSteps },
  };
  if (phase === 'layout') return { say: 'Let me look at your parts.', phase: 'layout', action: 'inventory', simulated: true };
  if (phase === 'inventory') return { say: '', phase: 'build', action: 'show_step', simulated: true };
  if (phase === 'done') return { say: 'What should we build next?', phase: 'plan', simulated: true };
  return { say: 'For now I can repeat, go to the next step, look, or slow down.', phase, simulated: true };
}

async function brain(req) {
  if (sampleBuild) return scripted(req);             // an explicit demo never waits for a model login
  if (window.bob.ask) {
    if (benchNotes.length && req.text) { req = { ...req, text: `${benchNotes.join(' ')} ${req.text}` }; benchNotes = []; }
    if (seat && !seatTold && req.text) { req = { ...req, text: `${seatNote()} ${req.text}` }; seatTold = true; }
    try { const r = await window.bob.ask(req); if (r && typeof r.say === 'string') { if (r.simulated) $('mode').textContent = 'Demo mode: scripted Bob'; return r; } } catch { /* fall back to the script */ }
  }
  $('mode').textContent = 'Demo mode: scripted Bob';   // never say Live while Bob reads the script
  return scripted(req);
}

let talkingNext = false, offlineBrain = false;     // offlineBrain: the last reply came from the offline script
// Seat calibration: "my hand is on the top left of the table". Bob finds the hand in the camera picture; the corner
// the maker named against the corner the camera sees it in gives the side of the table the maker sits at. From then
// on the twin is seen from that seat and Bob's directions are the maker's left, right, near and far.
let seat = null, seatTold = true, calibrating = false;
const SEATS = ['bottom', 'left', 'top', 'right'];       // quarter turns clockwise: the picture edge the maker sits at
function cornerIn(t) {                                  // 0 top-left, 1 top-right, 2 bottom-right, 3 bottom-left; -1 none
  const m = /\b(top|upper|far|back|bottom|lower|near|front)[\s-]*(left|right)\b/i.exec(t || '');
  if (!m) return -1;
  const top = /top|upper|far|back/i.test(m[1]), left = /left/i.test(m[2]);
  return top ? (left ? 0 : 1) : (left ? 3 : 2);
}
// A part the tracker already follows works as well as a hand: "the Pi is at the top left". No look needed.
const PART_WORDS = [[/\b(raspberry|pi)\b/i, /raspberry-pi/], [/\bservo\b/i, /mg996r|sg90|servo/], [/\b(driver|pca)\b/i, /pca9685|l298n/],
  [/\b(lcd|screen|display)\b/i, /lcd/], [/\b(arduino|uno)\b/i, /arduino/], [/\bbreadboard\b/i, /breadboard/]];
function partNamed(text) {
  const hit = PART_WORDS.find(([word]) => word.test(text || ''));
  return hit ? (lastSeen || []).find((p) => hit[1].test(p.id) && p.measured && !(p.lost > 0)) || null : null;
}
function cornerOf(p) {                                  // which quarter of the table (the mat's outline, else the picture) a point is in
  const m = trackScale?.surface, cx = m ? (m.x0 + m.x1) / 2 : 0.5, cy = m ? (m.y0 + m.y1) / 2 : 0.5;
  return p.y < cy ? (p.x < cx ? 0 : 1) : (p.x < cx ? 3 : 2);
}
const wantsCalibration = (text) => cornerIn(text) >= 0 && (/\bhand\b/i.test(text || '') || !!partNamed(text));
function seatFrom(at, mine) {
  const turns = (at - mine + 4) % 4;
  seat = SEATS[turns]; seatTold = false;
  window.bobTwin?.setViewer?.(turns * 90);             // the twin is seen from the maker's seat
  return 'Got it. I\u2019m looking at the bench from your side now.';
}
async function calibrateSeat(text) {
  if (calibrating || lookBusy || paused) return;
  const mine = cornerIn(text);
  $('seen').textContent = `\u201C${text}\u201D`;
  const part = !/\bhand\b/i.test(text) && partNamed(text);
  if (part) { const say = seatFrom(cornerOf(part), mine); $('seen').textContent = say; voice(say); render(); return; }
  if (!stream) { voice('Turn the camera on first, then tell me again.'); return; }
  calibrating = lookBusy = true;
  stopSpeaking();
  setBobState('looking');
  voice('Okay. Hold your hand still there.');
  render();
  const source = stream;
  let say = 'I can\u2019t see your hand. Lay it flat on the corner and tell me again.';
  try {
    await new Promise((done) => setTimeout(done, 2600));
    const image = source === stream && frame();
    const r = image && await lookWithDeadline({ image, step: { id: 'calibrate', say: 'The maker laid one hand flat on a corner of the table.',
      check: 'Find the hand. In "seen" write only the corner of the picture nearest its fingertips: top-left, top-right, bottom-left or bottom-right. Confident if a hand is in the picture. No question.' } });
    const at = r && !r.simulated ? cornerIn(r.seen) : -1;
    if (at >= 0 && source === stream) say = seatFrom(at, mine);
  } catch { /* the line below asks again */ } finally {
    calibrating = lookBusy = false;
    $('seen').textContent = say;
    setBobState(seat ? 'idle' : 'unsure');
    voice(say);
    render();
  }
}
const seatNote = () => `(Bob's eyes: the maker sits at the ${seat} edge of the camera picture. Give every direction from the maker's seat: their left, their right, toward them, away from them. Never mention the camera or the picture.)`;

async function talk(text, next = false) {
  if (!next && wantsCalibration(text)) return calibrateSeat(text);
  // "show me the whole table", "zoom out", "go back": the twin's camera returns at once; Bob still answers.
  if (/\b(zoom|pull|go) (back )?out\b|\b(whole|entire|full) (table|bench|desk|thing)\b|\bshow (me )?everything\b|\bback to (the )?(table|bench|desk|start|normal)\b/i.test(text)) window.bobTwin?.resetView?.();
  if (paused || thinking) return;
  thinking = true;
  talkingNext = next;
  spoke = true;
  early = null;
  stopSpeaking();
  $('seen').textContent = next ? '' : `\u201C${text}\u201D`;   // the maker's words stay on screen while Bob thinks
  setBobState('thinking');
  render();
  // Before there is a plan Bob starts from the bench itself: with the camera on, his first look goes with the words.
  let bench = null;
  if (!next && phase === 'plan' && !sampleBench) {
    if (!stream && !cameraBusy && !camTurnedOff && !/^Not(Allowed|Found)Error$/.test(cameraIssue || '')) { try { await toggleCamera(); } catch { /* no camera: Bob plans from the words alone */ } }
    for (let k = 0; stream && k < 12 && !(bench = frame()); k++) await new Promise((res) => setTimeout(res, 250));   // up to 3 s for the first picture
  }
  const r = await brain(bench ? { text, image: bench } : { text });
  thinking = false;
  offlineBrain = !!r.simulated;
  if (paused) { render(); return; }                   // paused while Bob thought: drop the late reply
  if (phase !== 'build' || !r.say) $('seen').textContent = '';
  if (next && (r.simulated || !r.say)) { render(); return advanceStep(true); }   // no brain: follow the plan
  render();                                            // buttons come back the moment the reply lands
  await apply(r);
  render();
}

async function runInventory() {
  if (paused || thinking || lookBusy) return;
  thinking = true;
  early = null;
  stopSpeaking();
  render();
  setBobState('looking');
  const currentPhase = phase, request = lookRevision;
  let source = stream, revision = cameraRevision;
  const current = () => !paused && phase === currentPhase && request === lookRevision && source === stream && revision === cameraRevision;
  try {
    let image = frame();
    if (stream && !image) {
      $('seen').textContent = 'Wait for the camera preview to resume, or choose the sample bench.';
      return;
    }
    const sample = !image;
    if (sample) {
      showSampleBench();
      source = stream; revision = cameraRevision;
      image = await sampleFrame();
    }
    if (!current()) return;
    if (!image) { $('seen').textContent = 'The sample photo could not load. Try again or turn on the camera.'; return; }
    window.bobTwin?.showCapture(sample ? sampleBenchPath() : 'data:image/jpeg;base64,' + image);
    document.body.dataset.checking = '';              // the camera card steps aside: the photo on the mat turns into the twin
    if (!sample) caption('Let me look at what you have.');
    $('seen').textContent = sample ? 'No camera frame, so Bob is looking at the sample bench photo.' : 'Looking at your bench…';
    const [r] = await Promise.all([brain({ image }), wait(700)]);
    if (!current()) return;
    await apply(r, true);
  } catch {
    if (current()) $('seen').textContent = 'The bench check could not finish. Try again; your current plan is unchanged.';
  } finally {
    delete document.body.dataset.checking;
    thinking = false;
    render();
    if ($('bob').dataset?.state === 'looking') settleBob();
  }
}

// Live tracking: once inventory has run and the camera is live, about 8 times a second the frame goes to
// bob.track (exact x, y, angle; no AI) and the twin follows the real parts. A tick is skipped while the last call
// is still out, nothing runs while the window is hidden, and it idles whenever the camera is off.
let trackAt = 0, trackMs = 1000 / 15;
let lastSeen = null, trackScale, trackBusy = false, trackWorker = null, trackStream = null, trackingRevision = 0;
function grab(v, width, seen) {                       // poses refined in track-worker.js (main/pose.js), off the main thread
  trackWorker ??= new Worker('track-worker.js');
  const frame = new VideoFrame(v, { timestamp: 0 });  // wraps the current picture: no pixel read on the page
  return new Promise((done, reject) => {
    const worker = trackWorker;
    let settled = false;
    const finish = (error, result) => {
      if (settled) return;
      settled = true;
      cancel(timer);
      worker.onmessage = worker.onerror = worker.onmessageerror = null;
      if (error) {
        try { frame.close?.(); } catch { /* already transferred or closed */ }
        try { worker.terminate(); } catch { /* already terminated */ }
        if (trackWorker === worker) trackWorker = null;
        reject(error);
      } else done(result);
    };
    const timer = later(() => finish(new Error('Tracking worker timed out')), 3000);
    worker.onmessage = e => finish(null, e.data);
    worker.onerror = () => finish(new Error('Tracking worker failed'));
    worker.onmessageerror = () => finish(new Error('Unreadable tracking result'));
    try { worker.postMessage({ frame, width, seen }, [frame]); }
    catch { finish(new Error('Could not transfer the camera frame')); }
  });
}
async function trackTick() {
  const v = $('camera');
  if (trackBusy || paused || !lastSeen || !stream || document.hidden || !v.videoWidth || !['inventory', 'build'].includes(phase)) return;
  trackBusy = true;
  try {
    if (trackStream !== stream) { trackStream = stream; trackReset(); }   // the camera restarted
    const source = stream, revision = cameraRevision, inventory = trackingRevision;
    const current = () => source === stream && revision === cameraRevision && inventory === trackingRevision && !paused && !document.hidden && ['inventory', 'build'].includes(phase);
    let r = await grab(v, 1280, lastSeen);
    if (!current()) return;
    if (r?.data && window.bob.track) {               // pose.js didn't load in the worker: measure in main over IPC
      r = await window.bob.track({ data: new Uint8ClampedArray(r.data), width: r.width, height: r.height, seen: lastSeen });
    }
    if (r?.seen && current()) {
      // A part lost for 2 s while another of the same kind is in plain view is that same part, moved: drop the stale copy.
      // A part never jumps off the bench (onto a hand, a sleeve, the laptop beside it): such a find keeps the last pose.
      const before = lastSeen, t = Date.now();
      if (trackAt) trackMs += (Math.min(t - trackAt, 500) - trackMs) * 0.1;   // ticks now come per camera frame
      trackAt = t;
      const gone = Math.max(30, Math.round(2000 / trackMs));               // 2 s, in ticks
      r.seen = r.seen.map((p, k) => (before[k] && before[k].id === p.id && offBench(p) && !offBench(before[k])
        ? { ...before[k], measured: false, lost: (before[k].lost || 0) + 1 } : p));
      lastSeen = r.seen.filter((p) => !(p.lost >= gone && r.seen.some((q) => q !== p && q.id === p.id && q.measured)));
      if (r.scale !== undefined && !trackScale) trackScale = r.scale;   // the camera is fixed: the inventory's scale holds
      window.bobTwin?.placeParts(lastSeen, { live: true, scale: trackScale });
      if (r.fresh && !calibrating && !offBench(r.fresh)) spot(r.fresh);
      if (r.settled && !calibrating) autoCheck();
    }
  } catch { /* the next tick tries again */ } finally { trackBusy = false; }
}
function trackReset() { trackingRevision++; trackWorker?.postMessage({ reset: true }); }
// Hands-free checking: when the maker's hands leave the bench during a build step, Bob looks by himself. A clear
// check and he moves on by himself (the maker did the work, Bob only checked it); when something is off he says
// so once and stays on the step. Safety steps never pass this way: they are the maker's word (makerConfirms).
let autoBusy = false, autoAsked = null;
async function autoCheck() {
  const step = steps[i];
  if (phase !== 'build' || !step || makerConfirms(step) || sampleBuild || paused || thinking || lookBusy || checkingNext || autoBusy || bobTalking) return;
  autoBusy = true;
  const revision = cameraRevision, request = lookRevision;
  const current = () => phase === 'build' && steps[i] === step && !paused && !thinking && revision === cameraRevision && request === lookRevision;
  let pass = false;
  try {
    const r = await lookAtWorkbench();
    if (r && !r.timedOut && current()) autoSeen = { step, revision, r };   // Next uses this look instead of taking another (a timed-out one gets a fresh look)
    if (!current() || !r || r.simulated) return;
    if (r.confident && !r.ask) {
      $('seen').textContent = r.seen || '';
      pass = true;
    } else if (r.ask && !(autoAsked?.step === step && autoAsked.ask === r.ask)) {
      autoAsked = { step, ask: r.ask };                // said once: the same remark is not repeated every time the hands leave
      $('seen').textContent = [r.seen, r.ask].filter(Boolean).join(' ');
      setBobState('unsure');
      speak(r.ask);                                    // keep the instruction in the main caption
    }
  } catch { /* the maker can still press Next */ } finally {
    autoBusy = false;
    const advance = (pass || nextAfterAuto) && current();
    nextAfterAuto = false;
    if (advance) nextStep();   // clear, or Next was pressed mid-look
  }
}
// The camera can never prove power is off: these steps are the maker's word only (id "power", "(maker confirms)" in
// the check, or a check about unplugging or disconnecting).
function makerConfirms(step) { return !!step.code || step.id === 'power' || /maker confirms|unplug|disconnect/i.test(step.check || ''); }
let autoSeen = null, nextAfterAuto = false;
// Off the bench: more than 6% of the frame outside the table the tracker found (a part may hang over its edge a little).
function offBench(p) {
  const s = trackScale?.surface, m = 0.06;
  return !!s && Number.isFinite(p?.x) && Number.isFinite(p?.y) && (p.x < s.x0 - m || p.x > s.x1 + m || p.y < s.y0 - m || p.y > s.y1 + m);
}
// Something new sat still on the bench: one Claude close-up says what it is, and it appears in the twin.
let spotBusy = false, benchNotes = [];
async function spot(box) {
  if (paused || thinking || spotBusy || !window.bob.spot || !lastSeen) return;   // one at a time; a fresh box during a spot is dropped
  const image = frame();
  if (!image) return;
  spotBusy = true;
  const source = stream, revision = cameraRevision, inventory = trackingRevision, request = lookRevision, currentPhase = phase;
  try {
    const r = await window.bob.spot({ image, box });
    const p = r?.part;
    if (!p || offBench(p) || !lastSeen || !stream || paused || request !== lookRevision || source !== stream || revision !== cameraRevision || inventory !== trackingRevision || phase !== currentPhase) return;
    const known = lastSeen.some((s) => s.id === p.id);                       // already on the bench: not news, Bob stays quiet
    const lost = lastSeen.findIndex((s) => s.id === p.id && !s.measured);   // moved faster than the tracker
    if (lost >= 0) lastSeen = lastSeen.map((s, k) => (k === lost ? { ...s, ...p, key: s.key } : s));
    else {
      const taken = new Set(lastSeen.map((s) => s.key || s.id));
      let key = p.id;
      for (let n = 2; taken.has(key); n++) key = `${p.id}#${n}`;
      lastSeen = [...lastSeen, { ...p, key }];
    }
    window.bobTwin?.placeParts(lastSeen, { live: true, scale: trackScale });
    benchNotes.push(`(Bob's eyes: the maker added ${p.label || p.id} to the bench.)`);
    if (r.say && !known) {
      caption(r.say);
      if (phase === 'build' && steps[i]) $('seen').textContent = steps[i].say;   // the step stays readable below
      if (!bobTalking && !thinking) speak(r.say);
    }
  } catch { /* the next fresh box tries again */ } finally { spotBusy = false; }
}
if (typeof setInterval === 'function') setInterval(trackTick, 1000 / 15);   // backstop: runs even when no frame is drawn
// Track every new camera frame as soon as the last one is done, instead of waiting for the 15 Hz timer: the twin
// follows a moved part a frame or two after it moves. trackBusy keeps one in flight.
(function trackEveryFrame() {
  const v = typeof document === 'object' && $('camera');
  if (!v?.requestVideoFrameCallback) return;
  const next = () => { trackTick(); v.requestVideoFrameCallback(next); };
  v.requestVideoFrameCallback(next);
})();
window.bobDebug = { get seen() { return lastSeen; }, get scale() { return trackScale; } }; // read by tools/twincheck.py

async function apply(r, fromImage = false) {
  if (r.plan && !plan) window.bobMascot?.react?.('aha');
  if (r.plan) plan = r.plan;
  if (r.plan?.steps?.length) { steps = r.plan.steps; i = 0; }
  if (r.inventory) beforeMissing = r.inventory.missing || [];   // for Before you start (#11)
  if (r.inventory) {
    lastSeen = r.inventory.seen || [];                   // w, h, face, measured pass through untouched
    trackScale = r.inventory.scale;
    trackReset();                                        // a fresh inventory: the watcher starts over
    window.bobTwin?.placeParts(lastSeen, trackScale === undefined ? undefined : { scale: trackScale });
    const missing = r.inventory.missing || [];
    window.bobMascot?.react?.(missing.length ? 'shake' : 'nod');
    const names = missing.map(libraryPartName);
    $('seen').textContent = [names.length ? 'Missing: ' + names.join(', ') + '.' : '', r.inventory.ask || ''].filter(Boolean).join(' ');
  }
  if (SEATS.includes(r.seat)) {                        // the maker said where they sit: the twin turns to their side
    seat = r.seat; seatTold = true;
    window.bobTwin?.setViewer?.(SEATS.indexOf(seat) * 90);
  }
  if (r.view) {                                        // "zoom in on the SDA pin": the twin's camera moves, the build stays where it is
    if (r.view === 'reset') window.bobTwin?.resetView?.(); else window.bobTwin?.focus?.(r.view);
    if (r.say) { caption(r.say); voice(r.say); } else { early = null; settleBob(); }
    if (phase === 'build' && r.say && steps[i]) $('seen').textContent = steps[i].say;
    return;
  }
  const action = r.action;
  if ((action === 'show_step' || action === 'next_step') && phase !== 'build' && holdForBefore(r)) return;   // #11
  if (r.phase && r.phase !== phase && !(r.phase === 'build' && action === 'show_step')) setPhase(r.phase);
  if (action === 'camera_on' && !stream && !cameraBusy) toggleCamera();
  if (action === 'pause' && !paused) $('pause').click();
  if ((action === 'show_step' || action === 'next_step') && r.phase !== 'done') {
    if (phase !== 'build') { setPhase('build'); i = 0; rightInARow = 0; window.bobTwin?.flyIn(); }
    else if (action === 'next_step') i = Math.min(steps.length - 1, i + 1);
    return showStep(r.say);
  }
  if (r.say) { caption(r.say); voice(r.say); } else { early = null; settleBob(); }
  if (phase === 'build' && r.say && steps[i]) $('seen').textContent = steps[i].say;   // Bob's words big, the step below
  if (action === 'inventory' && !fromImage && !r.inventory) runInventory();   // the reply already looked: no second look
}

function showStep(line) {
  if (!steps[i]) return;
  stepOverride = null;
  render();
  $('seen').textContent = '';
  window.bobTwin?.playStep(steps[i]);
  const text = line || hintFor(steps[i]);           // the brain's hint, or the plan's, shorter as the maker improves
  if ($('step').textContent !== text) { $('step').textContent = text; fit($('step')); swapIn($('step')); }
  cls($('bob'), 'unsure', false);
  const explain = steps[i].code?.explain;             // a program step: Bob says what the program does, the card shows it
  if (explain) $('seen').textContent = explain;
  voice(explain ? `${text} ${explain}` : text);
}

// ---- Code steps: Bob wrote the program for this step (step.code). The card shows it and the maker presses the
// button: Upload sends it to an Arduino on USB (main/flash.js), a Pi's program is copied. Bob also sends it himself as
// soon as the board is on USB (watchBoard), and never says it is on the board before the upload has really finished.
let flashing = null;                                   // the step whose program is uploading right now
const BOARD_NAMES = { 'esp32:esp32:esp32': 'ESP32', 'arduino:avr:uno': 'Arduino Uno', 'arduino:avr:mega': 'Arduino Mega', 'arduino:renesas_uno:minima': 'Arduino Uno R4 Minima', 'arduino:renesas_uno:unor4wifi': 'Arduino Uno R4 WiFi', 'raspberry-pi': 'Raspberry Pi' };
const FLASH_SAY = {
  'no-board': 'Plug the Arduino into this computer with its USB cable and I will send it.',
  'no-cli': 'This computer needs the Arduino command line tool before I can upload. Install arduino-cli, then press Upload again.',
  upload: 'It compiled, but it did not reach the board. Unplug the USB cable and plug it back in, and I will send it again.',
  timeout: 'The upload took too long. Check the USB cable, then press Upload again.',
};
function codeOf(step = steps[i]) { return phase === 'build' && step?.code?.source ? step.code : null; }
function renderCode() {
  const c = codeOf(), card = $('code-card'), btn = $('code-run');
  if (!card || !btn) return;
  card.hidden = btn.hidden = !c;
  cls($('next'), 'primary', !c);                       // on a program step the one dark button is Upload
  if (!c) return;
  if ($('code-source').textContent !== c.source) { $('code-source').textContent = c.source; $('code-source').scrollTop = 0; }
  $('code-file').textContent = c.file;
  $('code-board').textContent = BOARD_NAMES[c.board] || '';
  btn.textContent = flashing === steps[i] ? 'Uploading…' : c.board === 'raspberry-pi' ? 'Copy code' : c.board.startsWith('esp32') ? 'Upload to ESP32' : 'Upload to Arduino';
  btn.disabled = paused || thinking || !!flashing;
}
async function runCode() {
  const step = steps[i], c = codeOf(step);
  if (!c || flashing || paused || thinking) return;
  const still = () => steps[i] === step && phase === 'build' && !paused;
  const tell = (line, state) => { $('seen').textContent = line; if (state) setBobState(state); speak(line); };
  if (c.board === 'raspberry-pi') {                    // nothing to upload to: the maker pastes it on the Pi
    let copied = false;
    try { await navigator.clipboard.writeText(c.source); copied = true; } catch { /* say so below */ }
    if (still()) tell(copied ? `Copied. On the Pi, paste it into a file called ${c.file}, then run python3 ${c.file}.`
      : 'I could not copy it. Select the program in the card and copy it yourself.', copied ? null : 'unsure');
    return;
  }
  flashing = step;
  stopSpeaking();
  setBobState('thinking');
  $('seen').textContent = 'Compiling and uploading…';
  speak('Sending the program to the board.');
  render();
  let r = null;
  try { r = await window.bob.flash?.({ board: c.board, file: c.file, source: c.source }); } catch { /* told below */ }
  flashing = null;
  render();
  if (!still()) return;                                // the maker moved on or paused while it uploaded
  if (r?.ok) {
    window.bobMascot?.react?.('nod');
    tell(`It’s on the board.`);
    await Promise.race([speechDone, wait(3500)]);
    if (still() && !thinking) advanceStep(false);      // the upload is the check: the step passes by itself
    return;
  }
  tell(r?.reason === 'compile' ? `It did not compile. ${r.line || 'Tell me and I will look at the program again.'}`
    : (FLASH_SAY[r?.reason] || 'The upload did not work. Check the USB cable, then press Upload again.').replace(/the Arduino/g, c.board.startsWith('esp32') ? 'the ESP32' : 'the Arduino'), 'unsure');
}
// Bob sends the program himself: on a program step for an Arduino he watches the USB ports, and the moment the board
// is there he compiles and uploads it. A failed try is not repeated until the board is unplugged and plugged back in
// (the Upload button still retries at once).
let autoFlash = null;                                  // { step, tried, busy }: the program step Bob is watching a port for
async function watchBoard() {
  if (phase !== 'build' || flashing || paused || thinking || !window.bob?.boards) return;
  const now = steps[i];
  if (now?.uploaded && codeOf(now)) {                  // it went on while the maker was still wiring: this step is done
    now.uploaded = false;
    $('seen').textContent = 'The program is already on the board.';
    speak('The program is already on the board.');
    await Promise.race([speechDone, wait(3500)]);
    if (steps[i] === now && !thinking && !paused) advanceStep(false);
    return;
  }
  // the board may be plugged in before the program step: the program for the next such step goes on at once
  const step = steps.slice(i).find((x) => x?.code?.source && x.code.board !== 'raspberry-pi' && !x.uploaded);
  if (!step) return;
  if (autoFlash?.step !== step) autoFlash = { step, tried: false, busy: false };
  const a = autoFlash;
  if (a.busy) return;
  a.busy = true;
  let list = [];
  try { list = await window.bob.boards(); } catch { /* no port seen */ }
  a.busy = false;
  const usb = Array.isArray(list) && list.some((d) => d.fqbn || /usbmodem|usbserial|wchusbserial|SLAB_USBtoUART|ttyACM|ttyUSB|^COM\d+$/i.test(String(d.port).split(/[\\/]/).pop()));
  if (!usb) { a.tried = false; return; }               // unplugged: the next plug-in gets a fresh try
  if (a.tried || flashing || paused || thinking || phase !== 'build') return;
  a.tried = true;
  if (steps[i] === step) {                             // on the program step itself: the same path as the Upload button
    await Promise.race([speechDone, wait(8000)]);      // let Bob finish saying what the program does
    if (steps[i] === step && codeOf(step) && !flashing && !paused && !thinking) await runCode();
    return;
  }
  flashing = step;
  speak('I see the board. Sending the program now.');
  let r = null;
  try { r = await window.bob.flash?.({ board: step.code.board, file: step.code.file, source: step.code.source }); } catch { /* told below */ }
  flashing = null;
  render();
  if (r?.ok) { step.uploaded = true; window.bobMascot?.react?.('nod'); speak('The program is on the board.'); }
  else speak(r?.reason === 'compile' ? `The program did not compile. ${r.line || ''}` : 'The program did not reach the board. Unplug the USB cable and plug it back in, and I will send it again.');
}
if (typeof setInterval === 'function') setInterval(watchBoard, 2000);
async function nextStep({ skip = false } = {}) {
  // skip: the maker's own word (Next, "yes", "continue", "done"). It passes the step at once, with no second look,
  // even while Bob is mid-look: that look's answer is for a step that is no longer current and is dropped.
  if (!skip && autoBusy && lookBusy && !paused && phase === 'build') { nextAfterAuto = true; setBobState('looking'); return; }   // Bob is already looking
  if (paused || thinking || (!skip && (lookBusy || checkingNext)) || phase !== 'build' || !steps[i]) return;
  if (skip) { nextAfterAuto = false; stopSpeaking(); }
  const step = steps[i], revision = cameraRevision, request = lookRevision;
  const override = stepOverride?.step === step && stepOverride.revision === revision;
  const seen = autoSeen?.step === step && autoSeen.revision === revision ? autoSeen.r : null;
  autoSeen = null;
  // Pressing Next is the maker's confirmation; the camera can never check power isolation.
  if (!skip && !override && !makerConfirms(step) && stream && !(seen && !seen.simulated && seen.confident && !seen.ask)) {
    checkingNext = true;
    stopSpeaking();
    setBobState('looking');
    if (!seen) voice('Let me take a closer look.');
    speechDone.then(() => { if (checkingNext && !paused && steps[i] === step) setBobState('looking'); });
    try {
      const r = seen || await lookAtWorkbench();     // a fresh look from autoCheck is not repeated
      if (paused || thinking || phase !== 'build' || steps[i] !== step || revision !== cameraRevision || request !== lookRevision) return;
      if (!r || r.simulated || !r.confident || r.ask) {
        stepOverride = { step, revision };
        const ask = r?.ask || 'I can’t see that clearly. Show me again, or say skip if you’ve checked it yourself.';
        $('seen').textContent = [r?.seen, ask].filter(Boolean).join(' ');
        setBobState('unsure');
        voice(ask);
        return;
      }
    } finally {
      checkingNext = false;
      render();
    }
  }
  stepOverride = null;
  if (skip || override) rightInARow = 0;             // the maker went past a check Bob couldn't confirm
  return advanceStep(skip || override, !(skip || override));
}
// Demo lane (mario): with no brain to shorten hints, the plan does it. After three steps in a row confirmed with
// Next, Bob says a step's short form when it has one (demo/steps.json "short"); safety steps have none.
let rightInARow = 0;
// #17 (varun): across builds too. A step this maker got right first time before (`known`) gets its short form at once;
// where most builders slip, or this maker did, the step carries a one-line heads-up (`heads`) from the assembly log.
function hintFor(step) {
  const line = ((rightInARow >= 3 || step.known) && step.short) || step.say;
  return step.heads ? `${line} ${step.heads}` : line;
}
function advanceStep(local = false, countSuccess = true) {
  // An explicit override follows the known plan immediately; it must not ask the
  // same model to confirm the maker's override again.
  window.bobMascot?.react?.('nod');                    // Bob acknowledges the step you just finished
  if (!sampleBuild && !local && window.bob.ask) return talk('done, next step', true);   // Bob's brain says the next step
  if (i < steps.length - 1) { i++; if (countSuccess) rightInARow++; return showStep(); }
  setPhase('done');
  say('That was the last step. When you’re done testing, switch off the motor power first, then the board.');
}

// Bob looks while vision works, then tilts his head and asks when he is not sure.
async function look() {
  if (paused || lookBusy) return;
  const request = lookRevision, revision = cameraRevision, step = steps[i], currentPhase = phase;
  cancel(settleTimer);
  stopSpeaking();
  setBobState('looking');
  const [r] = await Promise.all([lookAtWorkbench(), wait(700)]);
  if (paused || thinking || request !== lookRevision || revision !== cameraRevision || steps[i] !== step || phase !== currentPhase) {
    if ($('bob').dataset?.state === 'looking') settleBob();
    return;
  }
  if (r && (!r.confident || r.ask)) {
    setBobState('unsure');
    if (muted) settleBob(4000); else speak(r.ask);
  } else settleBob();
}

$('repeat').onclick = () => { if (!paused && steps[i]) say(steps[i].say); };
$('next').onclick = () => nextStep({ skip: true });   // the maker's Next is the confirmation: no second look
if ($('code-run')) $('code-run').onclick = runCode;
$('look').onclick = look;
$('primary-action').onclick = () => {
  if (phase === 'plan') talk(plan ? 'Help me build it.' : 'I want to build a small robot chassis.');
  else if (phase === 'layout') runInventory();
  else if (phase === 'inventory') heldStart ? confirmBefore() : talk('The parts are ready. Start the build.');
  else if (phase === 'done') { plan = null; spoke = false; lastSeen = null; window.bob.reset?.(); seatTold = !seat; setPhase('plan'); say('What are we building today?'); }
};
$('seen').setAttribute('aria-live', 'polite');
$('mute').onclick = () => { muted = !muted; if (muted) stopSpeaking(); render(); };
$('mic').onclick = async () => {
  $('mic').disabled = true;
  if (micStream) stopMic(); else await startMic();
  $('mic').disabled = false;
  render();
  if ($('bob').dataset?.state !== 'speaking') setBobState(restingState());
};
$('pause').onclick = () => {
  paused = !paused;
  if (paused) stopSpeaking(); else $('seen').textContent = '';
  render();
  setBobState(restingState());
};

// Typed input works without the mic or the sound. In the build, the quick commands run locally.
const commands = [
  [/^(skip|continue anyway)\b/, () => nextStep({ skip: true })],
  [/^(repeat|again|say (that|it) again)\b/, () => $('repeat').click()],
  [/^(next|next step|done)\b/, () => nextStep({ skip: true })],
  // a plain yes is the maker's confirmation too (a longer sentence that starts with yes still goes to Bob's brain)
  [/^(?:(?:yes|yeah|yep|yup|ok|okay|sure|alright|continue|go on|keep going|go ahead|move on|got it|did it|i did it|i did|it'?s done|all done|finished|confirmed|next|done)[\s,.!]*)+$/, () => nextStep({ skip: true })],
  [/^(upload|push|flash|send|copy)\b( (it|that|this|the (code|program|sketch)))?( (now|up|to (the |my )?(arduino|board|uno|pi)))?$/, () => runCode(), () => !!codeOf()],
  [/^(look|look at (this|it)|check|what do you see)\b/, () => look()],
  [/^(slow down|slower|too fast)\b/, () => { slow = true; $('seen').textContent = 'Okay, I will speak more slowly.'; say(steps[i].say); }],
];
$('ask-input').oninput = () => {
  const empty = !$('ask-input').value.trim();
  if ($('ask-send').disabled && !empty) window.bobMascot?.react?.('perk');   // Bob notices you started typing
  $('ask-send').disabled = empty;
};
$('ask').onsubmit = (e) => {
  e.preventDefault();
  const raw = $('ask-input').value.trim();
  const text = raw.toLowerCase().replace(/[.!?]+$/, '');
  if (!text) return;
  if (thinking && !paused) {                           // talk() would drop it: keep the words in the box to send after
    $('ask-send').disabled = false;
    $('seen').textContent = 'Bob is still thinking. Your words are in the box; send them when he answers.';
    return;
  }
  $('ask-input').value = '';
  $('ask-send').disabled = true;
  window.bobMascot?.react?.('nod');
  if (paused) { $('seen').textContent = 'Guidance is paused. Press the pause button again to continue.'; return; }
  if (heldStart && READY.test(text)) return confirmBefore();   // Before you start (#11)
  if (phase === 'build') {
    const hit = commands.find(([re, , when]) => re.test(text) && (!when || when()));
    if (hit) return hit[1]();
  }
  talk(raw);
};
$('ask-send').disabled = true;
// The brain streams its line before ask() resolves: show it as soon as it arrives.
window.bob.onSay?.((line) => {
  if (!thinking || !line || recapBusy) return;
  if (talkingNext && offlineBrain && phase === 'build') return;   // offline, the plan says the step (maybe its short form): don't speak the full line first
  if ((phase === 'inventory' && beforeFor !== planKey()) || heldStart) return;   // #11: this may be step 1, which waits for Before you start
  caption(line);
  early = line;
  speak(line);
});

// The status pill stays short ("Demo mode", "Live"); the full detail is its tooltip. Other lanes still write
// their full text to #mode, so shorten whatever lands there.
if (typeof MutationObserver === 'function') {
  const pill = $('mode');
  new MutationObserver(() => {
    const full = pill.textContent;
    const short = /demo mode/i.test(full) ? 'Demo mode' : full ? 'Live' : '';
    if (full === short) return;
    pill.title = full;
    pill.textContent = short;
  }).observe(pill, { childList: true, characterData: true, subtree: true });
}

(async () => {
  render();
  let st = {};
  try { st = (await window.bob.status()) || {}; } catch { /* shows Demo mode */ }
  voiceSimulated = !st.voice;
  const sim = [!st.vision && 'vision', !st.voice && 'voice'].filter(Boolean);
  $('mode').textContent = sim.length ? 'Demo mode: simulated ' + sim.join(' and ') : 'Vision configured';
  await listCameras();
  const [loadedSteps] = await Promise.all([window.bob.steps().catch(() => []), loadPartNames().catch(() => {})]);
  demoSteps = steps = Array.isArray(loadedSteps) ? loadedSteps : [];
  if (steps[0]) $('step').textContent = steps[0].say;
  render();
  say('Hi, I’m Bob. Put your parts on the table and say “let’s make something”.');
})();
