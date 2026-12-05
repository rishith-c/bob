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
function swapIn(el) { cls(el, 'swap', false); void el.offsetWidth; cls(el, 'swap', true); }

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
function caption(text) {
  const el = phase === 'build' ? $('step') : $('line');
  el.textContent = text;                              // always readable with the sound off
  swapIn(el);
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
    if (rest) speechDone.then(() => { if (!early) speak(rest); });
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
  const clips = parts.map((t) => window.bob.speak({ text: t, slow }).then((r) => r?.audio || null, () => null));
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
    (audioCtx ? audioCtx.resume() : Promise.resolve()).then(() => a.play()).catch(() => finish(false));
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
    missing: beforeMissing.map((id) => String(id).replace(/-/g, ' ')),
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
  const spoken = ['Before we start.'];
  if (missing.length) spoken.push(`You're still missing ${listOut(missing)}.`);
  if (tools.length) spoken.push(`You'll need ${listOut(tools)}.`);
  spoken.push(...safety, 'Check these yourself, then say ready.');
  caption('Before we start: check these, then say ready.');
  $('seen').textContent = [
    missing.length && 'Missing: ' + missing.join(', '),
    tools.length && 'Tools: ' + tools.join(', '),
    safety.length && 'Safety: ' + safety.join(' '),
  ].filter(Boolean).join('  ·  ');
  setBobState('unsure');                                // a question for the maker, not a statement
  voice(spoken.join(' '));
  return true;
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
  steps = demoSteps;
  i = 0;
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
  const scale = Math.min(1, 2560 / Math.max(v.videoWidth, v.videoHeight));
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
  let acquired;
  try {
    const id = $('cam-pick').value;
    acquired = await navigator.mediaDevices.getUserMedia({ audio: false, video: {
      ...(id ? { deviceId: { exact: id } } : {}), width: { ideal: 3840 }, height: { ideal: 2160 },
    } });
    stream = acquired;
    sampleBench = false;
    cameraIssue = null;
    cameraRevision++;
    $('camera').srcObject = stream;
    await $('camera').play();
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
  render();
  try { if (stream) stopCamera(); else await startCamera(); }
  finally { cameraBusy = false; $('cam-toggle').disabled = $('cam-pick').disabled = $('cam-start').disabled = false; render(); }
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
    const r = await window.bob.look({ image, step });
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
    $('mode').textContent = r.simulated ? 'Demo mode: simulated vision'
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
$('cam-toggle').onclick = toggleCamera;
$('cam-start').onclick = toggleCamera;
window.addEventListener('beforeunload', () => { stopCamera(); stopMic(); });

// ---- Mic (voice lane hook): shows the real mic state. Recording for bob.listen goes here. -------------------
let micStream = null, micState = 'off';
async function startMic() {
  try {
    micStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    micState = 'on';
    micStream.getAudioTracks()[0].onended = () => { stopMic(); render(); };
  } catch (e) {
    micStream = null;
    micState = e.name === 'NotAllowedError' ? 'denied' : e.name === 'NotFoundError' ? 'none' : 'off';
  }
}
function stopMic() {
  if (micStream) micStream.getTracks().forEach((t) => t.stop());
  micStream = null;
  micState = micState === 'on' ? 'off' : micState;
}

// ---- Voice lane (varun/claude): push-to-talk -> bob.listen (ElevenLabs Speech to Text) -> the same path as typing.
// Hold Space anywhere (except while typing), or press and hold the mic button. A quick click on the mic still only
// turns it on or off. Starting to talk stops Bob mid-sentence (barge-in).
let recorder = null, recordStart = 0, holdTimer = 0, heldMic = false;
const typingIn = (el) => el && (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable);
async function startTalking({ handsFree = false } = {}) {
  if (recorder || paused || typeof MediaRecorder === 'undefined') return;
  stopSpeaking();                                      // barge-in
  if (!micStream) { await startMic(); render(); }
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
document.addEventListener?.('keyup', (e) => { if (e.code === 'Space' && recorder) { e.preventDefault(); stopTalking(); } });
window.addEventListener?.('blur', stopTalking);
$('mic').addEventListener?.('pointerdown', () => { heldMic = false; holdTimer = later(() => { heldMic = true; startTalking(); }, 280); });
for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) $('mic').addEventListener?.(ev, () => { cancel(holdTimer); if (heldMic) stopTalking(); });
$('mic').addEventListener?.('click', (e) => { if (heldMic) { heldMic = false; e.stopImmediatePropagation(); } }, true);   // a hold isn't a toggle

// ---- Voice lane (varun/claude): hands-free. With the mic on, just talk: Bob notices speech, records until you pause,
// then answers. It tracks the room's noise floor, so a fan or a hum doesn't count as talking. It doesn't listen while
// Bob is talking (his own voice would trigger it) or thinking; hold Space to cut him off instead.
const VAD = { tick: 50, minLevel: 0.012, ratio: 2.6, sure: 250, endSilence: 900, maxMs: 15000, echoMs: 450 };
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
      vad = { sum: 0, n: 0, stream: micStream, source, analyser, buf: new Float32Array(1024), floor: 0.006, loudMs: 0, quietMs: 0, quietUntil: 0 };
      audioCtx.resume?.();
      if (!$('seen').textContent) $('seen').textContent = 'Mic on. Just talk, and Bob answers when you pause.';
    } catch { return; }
  }
  const now = Date.now(), level = vadLevel();
  const busy = paused || thinking || hearing || playing || bobTalking;
  if (busy) vad.quietUntil = now + VAD.echoMs;         // and a moment after, for the room's echo of Bob's voice
  const own = recorder && recorder.handsFree;
  if (busy || now < vad.quietUntil) {
    if (own) stopTalking({ discard: true });
    return;
  }
  const threshold = Math.max(VAD.minLevel, vad.floor * VAD.ratio);
  if (!recorder) {
    if (level < threshold) { vad.floor = vad.floor * 0.97 + level * 0.03; return; }   // learn the room
    vad.loudMs = vad.quietMs = vad.sum = vad.n = 0;
    startTalking({ handsFree: true });
    return;
  }
  window.bobMascot?.listenLevel?.(Math.min(1, level * 10));   // Bob reacts while you talk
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

function render() {
  renderCameraPreview();
  const cam = cameraState();
  setControl('cam-toggle', cam, { on: 'Camera on', off: 'Camera off', starting: 'Starting camera', denied: 'Camera denied', none: 'No camera', busy: 'Camera busy' }[cam], unusual(cam));
  data($('live'), 'cam', cam);
  $('cam-start').textContent = cam === 'off' || cam === 'starting' ? 'Turn on camera' : 'Try again';
  if (stream) $('camera-status').textContent = stream.getVideoTracks().some((t) => t.muted)
    ? 'Camera interrupted. Look will use Demo mode until frames resume.' : 'Camera on. ' + cameraNotice;
  else if ($('camera-status').textContent === 'Camera on') $('camera-status').textContent = 'Camera off';
  $('hero-note').textContent = stream ? $('camera-status').textContent : '';
  setControl('mute', muted ? 'off' : 'on', muted ? 'Voice muted' : 'Voice on', false);
  setControl('mic', micState, { on: 'Mic on', off: 'Mic off', denied: 'Mic denied', none: 'No mic' }[micState], unusual(micState));
  $('pause').setAttribute('aria-pressed', String(paused));
  $('pause').title = paused ? 'Resume guidance' : 'Pause guidance';
  $('pause').setAttribute('aria-label', $('pause').title);
  label($('pause'), paused ? 'Paused' : '');
  cls($('guide'), 'paused', paused);
  for (const id of ['repeat', 'look', 'next', 'primary-action']) $(id).disabled = paused || thinking;
  if (lookBusy) $('look').disabled = $('next').disabled = true;
  $('next').textContent = checkingNext ? 'Checking…'
    : stepOverride && stepOverride.step === steps[i] && stepOverride.revision === cameraRevision ? 'Continue anyway' : 'Next';
  $('next').title = $('next').textContent === 'Continue anyway' ? 'Continue without visual confirmation'
    : stream && steps[i]?.id !== 'power' ? 'Check this step, then continue' : 'Confirm this step and continue';
  $('next').setAttribute('aria-label', checkingNext ? 'Checking the current step' : $('next').title);
  $('primary-action').textContent = { plan: plan ? 'Help me build it' : 'Build a robot chassis', layout: 'Check my parts', inventory: heldStart ? 'I’m ready' : 'Start building', done: 'Start over' }[phase] || '';
  if (steps.length) {
    $('progress-text').textContent = `${i + 1} of ${steps.length}`;
    ($('progress-fill').style ??= {}).width = `${((i + 1) / steps.length) * 100}%`;
  }
}

// ---- UI: the guided flow (plan -> layout -> inventory -> build -> done) ------------------------------------
// The brain (window.bob.ask) drives it. Without bob.ask, or if it fails, a scripted demo from demo/steps.json runs.
let phase = 'plan', plan = null, thinking = false, demoSteps = [];
const SAMPLE = '../demo/assets/overhead-sample.jpg';
function sampleBenchPath() {
  return plan?.parts?.some(p => /raspberry|pi[- ]?5/i.test(String(p?.id || p)))
    ? '../demo/assets/overhead-sample-pi.jpg' : SAMPLE;
}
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
  if (p === 'done') window.bobMascot?.celebrate?.();
  render();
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
    try { const r = await window.bob.ask(req); if (r && typeof r.say === 'string') return r; } catch { /* fall back to the script */ }
  }
  return scripted(req);
}

async function talk(text) {
  if (paused || thinking) return;
  thinking = true;
  early = null;
  stopSpeaking();
  $('seen').textContent = '';
  setBobState('thinking');
  render();
  const r = await brain({ text });
  thinking = false;
  await apply(r);
}

async function runInventory() {
  if (thinking) return;
  thinking = true;
  early = null;
  stopSpeaking();
  render();
  setBobState('looking');
  let image = frame();
  if (stream && !image) {
    thinking = false;
    $('seen').textContent = 'Wait for the camera preview to resume, or choose the sample bench.';
    settleBob();
    render();
    return;
  }
  const sample = !image;
  if (sample) { showSampleBench(); image = await sampleFrame(); }
  window.bobTwin?.showCapture(sample ? sampleBenchPath() : 'data:image/jpeg;base64,' + image);
  $('seen').textContent = sample ? 'No camera frame, so Bob is looking at the sample bench photo.' : 'Looking at your bench…';
  const [r] = await Promise.all([brain({ image }), wait(700)]);
  thinking = false;
  await apply(r, true);
}

async function apply(r, fromImage = false) {
  if (r.plan) plan = r.plan;
  if (r.plan?.steps?.length) { steps = r.plan.steps; i = 0; }
  if (r.inventory) beforeMissing = r.inventory.missing || [];   // for Before you start (#11)
  if (r.inventory) {
    window.bobTwin?.placeParts(r.inventory.seen || []);
    const missing = r.inventory.missing || [];
    const names = missing.map((id) => String(id).replace(/-/g, ' '));
    $('seen').textContent = [names.length ? 'Missing: ' + names.join(', ') + '.' : '', r.inventory.ask || ''].filter(Boolean).join(' ');
  }
  const action = r.action;
  if ((action === 'show_step' || action === 'next_step') && phase !== 'build' && holdForBefore(r)) return;   // #11
  if (r.phase && r.phase !== phase && !(r.phase === 'build' && action === 'show_step')) setPhase(r.phase);
  if (action === 'camera_on' && !stream && !cameraBusy) toggleCamera();
  if (action === 'pause' && !paused) $('pause').click();
  if (action === 'show_step' || action === 'next_step') {
    if (phase !== 'build') { setPhase('build'); i = 0; window.bobTwin?.flyIn(); }
    else if (action === 'next_step') i = Math.min(steps.length - 1, i + 1);
    return showStep(r.say);
  }
  if (phase === 'build' && r.say) { $('seen').textContent = r.say; voice(r.say); }   // keep the step on screen
  else if (r.say) { caption(r.say); voice(r.say); } else { early = null; settleBob(); }
  if (action === 'inventory' && !fromImage) runInventory();
}

function showStep(line) {
  if (!steps[i]) return;
  stepOverride = null;
  render();
  $('seen').textContent = '';
  window.bobTwin?.playStep(steps[i]);
  $('step').textContent = line || steps[i].say;      // the brain's hint, which gets shorter as the maker improves
  swapIn($('step'));
  cls($('bob'), 'unsure', false);
  voice(line || steps[i].say);
}
async function nextStep({ skip = false } = {}) {
  if (paused || thinking || lookBusy || checkingNext || phase !== 'build' || !steps[i]) return;
  const step = steps[i], revision = cameraRevision, request = lookRevision;
  const override = stepOverride?.step === step && stepOverride.revision === revision;
  // Pressing Next is the maker's confirmation; the camera can never check power isolation.
  if (!skip && !override && step.id !== 'power' && stream) {
    checkingNext = true;
    stopSpeaking();
    setBobState('looking');
    voice('Let me take a closer look.');
    speechDone.then(() => { if (checkingNext && !paused && steps[i] === step) setBobState('looking'); });
    try {
      const r = await lookAtWorkbench();
      if (paused || thinking || phase !== 'build' || steps[i] !== step || revision !== cameraRevision || request !== lookRevision) return;
      if (!r || r.simulated || !r.confident || r.ask) {
        stepOverride = { step, revision };
        const ask = r?.ask || 'I cannot confirm this view. Adjust the part and press Look, or choose Continue anyway.';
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
  return advanceStep(skip || override);
}
function advanceStep(local = false) {
  // An explicit override follows the known plan immediately; it must not ask the
  // same model to confirm the maker's override again.
  if (!sampleBuild && !local && window.bob.ask) return talk('Done with this step.');   // the brain shortens the next hint
  if (i < steps.length - 1) { i++; return showStep(); }
  setPhase('done');
  say('That is the whole chassis. Check every screw yourself before you connect the battery.');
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
$('next').onclick = nextStep;
$('look').onclick = look;
$('primary-action').onclick = () => {
  if (phase === 'plan') talk(plan ? 'Help me build it.' : 'I want to build a small robot chassis.');
  else if (phase === 'layout') runInventory();
  else if (phase === 'inventory') heldStart ? confirmBefore() : talk('The parts are ready. Start the build.');
  else if (phase === 'done') { plan = null; window.bob.reset?.(); setPhase('plan'); say('What are we building today?'); }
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
  [/^(next|next step|done)\b/, () => nextStep()],
  [/^(look|look at (this|it)|check|what do you see)\b/, () => look()],
  [/^(slow down|slower|too fast)\b/, () => { slow = true; $('seen').textContent = 'Okay, I will speak more slowly.'; say(steps[i].say); }],
];
$('ask-input').oninput = () => { $('ask-send').disabled = !$('ask-input').value.trim(); };
$('ask').onsubmit = (e) => {
  e.preventDefault();
  const raw = $('ask-input').value.trim();
  const text = raw.toLowerCase().replace(/[.!?]+$/, '');
  if (!text) return;
  $('ask-input').value = '';
  $('ask-send').disabled = true;
  if (paused) { $('seen').textContent = 'Guidance is paused. Press the pause button again to continue.'; return; }
  if (heldStart && READY.test(text)) return confirmBefore();   // Before you start (#11)
  if (phase === 'build') {
    const hit = commands.find(([re]) => re.test(text));
    if (hit) return hit[1]();
  }
  talk(raw);
};
$('ask-send').disabled = true;
// The brain streams its line before ask() resolves: show it as soon as it arrives.
window.bob.onSay?.((line) => {
  if (!thinking || !line) return;
  if ((phase === 'inventory' && beforeFor !== planKey()) || heldStart) return;   // #11: this may be step 1, which waits for Before you start
  if (phase === 'build') $('seen').textContent = line; else caption(line);
  early = line;
  speak(line);
});

(async () => {
  render();
  const st = await window.bob.status();
  voiceSimulated = !st.voice;
  const sim = [!st.vision && 'vision', !st.voice && 'voice'].filter(Boolean);
  $('mode').textContent = sim.length ? 'Demo mode: simulated ' + sim.join(' and ') : 'Vision configured';
  await listCameras();
  demoSteps = steps = await window.bob.steps();
  $('step').textContent = steps[0].say;
  render();
  say('Hi, I am Bob. What are we building today?');
})();
