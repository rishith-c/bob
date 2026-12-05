// Page logic. Talks to the main process only through window.bob (see main/preload.js).
const $ = (id) => document.getElementById(id);
let steps = [], i = 0, stream = null, muted = false;

async function say(text) {
  $('step').textContent = text;                       // always readable with the sound off
  if (muted) return;
  const { audio } = await window.bob.speak({ text });
  if (audio) new Audio('data:audio/mpeg;base64,' + audio).play();
}

// Camera lane. Frames stay local until the maker presses Look.
let cameraBusy = false, cameraRevision = 0, lookBusy = false, voiceSimulated = true;
const cameraNotice = 'Only Look sends a frame to Google Gemini when vision is configured.';
function frame() {
  const v = $('camera');
  if (!stream || !stream.getVideoTracks().some((t) => t.readyState === 'live' && !t.muted) ||
      v.readyState < 2 || !v.videoWidth || !v.videoHeight) return null;
  const c = document.createElement('canvas');
  const scale = Math.min(1, 1280 / Math.max(v.videoWidth, v.videoHeight));
  c.width = Math.max(1, Math.round(v.videoWidth * scale));
  c.height = Math.max(1, Math.round(v.videoHeight * scale));
  c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.8).split(',')[1];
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
    stopCamera('Camera unavailable. You can still use Look in Demo mode.');
    return;
  }
  let acquired;
  try {
    const id = $('cam-pick').value;
    acquired = await navigator.mediaDevices.getUserMedia({ audio: false, video: {
      ...(id ? { deviceId: { exact: id } } : {}), width: { ideal: 1280 }, height: { ideal: 720 },
    } });
    stream = acquired;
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
  $('cam-toggle').disabled = $('cam-pick').disabled = true;
  try { if (stream) stopCamera(); else await startCamera(); }
  finally { cameraBusy = false; $('cam-toggle').disabled = $('cam-pick').disabled = false; }
}

function render() {
  $('cam-toggle').textContent = 'Camera: ' + (stream ? 'on' : 'off');
  $('cam-toggle').setAttribute('aria-pressed', String(!!stream));
  if (stream) $('camera-status').textContent = stream.getVideoTracks().some((t) => t.muted)
    ? 'Camera interrupted. Look will use Demo mode until frames resume.' : 'Camera on. ' + cameraNotice;
  else if ($('camera-status').textContent === 'Camera on') $('camera-status').textContent = 'Camera off';
  $('mute').textContent = 'Voice: ' + (muted ? 'muted' : 'on');
  $('mute').setAttribute('aria-pressed', String(muted));
}

$('repeat').onclick = () => say(steps[i].say);
$('next').onclick = () => { if (i < steps.length - 1) i++; say(steps[i].say); };
async function lookAtWorkbench() {
  if (lookBusy || !steps[i]) return;
  lookBusy = true;
  const stepId = steps[i].id, revision = cameraRevision;
  $('look').disabled = true;
  $('seen').textContent = 'Looking…';
  try {
    const r = await window.bob.look({ image: frame(), step: steps[i] });
    if (steps[i]?.id !== stepId || revision !== cameraRevision) {
      $('seen').textContent = 'The step or camera changed. Press Look for a fresh observation.';
      return;
    }
    $('seen').textContent = [r.seen, r.ask].filter(Boolean).join(' ');
    $('mode').textContent = r.simulated ? 'Demo mode: simulated vision'
      : voiceSimulated ? 'Demo mode: simulated voice; vision ready' : 'Vision ready';
  } catch {
    $('seen').textContent = 'Vision is unavailable. Try Look again or continue the guided steps.';
    $('mode').textContent = 'Demo mode: vision unavailable';
  } finally { lookBusy = false; $('look').disabled = false; }
}
$('look').onclick = lookAtWorkbench;
$('next').addEventListener('click', () => { $('seen').textContent = ''; });
$('seen').setAttribute('aria-live', 'polite');
$('camera-status').setAttribute('aria-live', 'polite');
$('camera-status').textContent = 'Camera off. ' + cameraNotice;
$('mode').textContent = 'Demo mode until vision is available';
$('cam-toggle').onclick = toggleCamera;
$('cam-pick').onchange = async () => {
  try { localStorage.cam = $('cam-pick').value; } catch { /* storage may be disabled */ }
  if (!stream || cameraBusy) return;
  cameraBusy = true;
  $('cam-toggle').disabled = $('cam-pick').disabled = true;
  try { stopCamera(); await startCamera(); }
  finally { cameraBusy = false; $('cam-toggle').disabled = $('cam-pick').disabled = false; }
};

async function listCameras(activeId) {
  if (!navigator.mediaDevices?.enumerateDevices) return;
  try {
    const cams = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
    let saved;
    try { saved = localStorage.cam; } catch { /* use default */ }
    const external = cams.find((c) => c.label && !/macbook|facetime|built-in|integrated|iphone|continuity|phone|hd webcam|uvc webcam|virtual|obs/i.test(c.label));
    const pick = cams.find((c) => c.deviceId === activeId) || cams.find((c) => c.deviceId === saved) || external || cams[0];
    $('cam-pick').replaceChildren(...cams.map((c, index) => {
      const option = document.createElement('option');
      option.value = c.deviceId;
      option.textContent = c.label || 'Camera ' + (index + 1);
      option.selected = c === pick;
      return option;
    }));
    // Labels are hidden before permission. After the first preview, prefer the
    // external camera if the maker has not explicitly chosen another device.
    if (stream && !saved && external && activeId !== external.deviceId) {
      stopCamera();
      $('cam-pick').value = external.deviceId;
      await startCamera();
    }
  } catch {
    if (!stream) $('camera-status').textContent = 'Cannot list cameras. Try Camera on, or use Look in Demo mode.';
  }
}
if (navigator.mediaDevices) navigator.mediaDevices.ondevicechange = async () => {
  const track = stream?.getVideoTracks()[0];
  if (track?.readyState === 'ended') stopCamera('Camera disconnected. Reconnect it and turn Camera on.');
  await listCameras(track?.getSettings().deviceId);
};
window.addEventListener('beforeunload', () => stopCamera());
$('mute').onclick = () => { muted = !muted; render(); };

(async () => {
  const st = await window.bob.status();
  voiceSimulated = !st.voice;
  const sim = [!st.vision && 'vision', !st.voice && 'voice'].filter(Boolean);
  $('mode').textContent = sim.length ? 'Demo mode: simulated ' + sim.join(' and ') : 'Vision configured';
  await listCameras();
  steps = await window.bob.steps();
  $('step').textContent = steps[0].say;
  render();
})();
