// Page logic. Talks to the main process only through window.bob (see main/preload.js).
const $ = (id) => document.getElementById(id);
let steps = [], i = 0, stream = null, muted = false;

async function say(text) {
  $('step').textContent = text;                       // always readable with the sound off
  if (muted) return;
  const { audio } = await window.bob.speak({ text });
  if (audio) new Audio('data:audio/mpeg;base64,' + audio).play();
}

function frame() {
  const v = $('camera');
  if (!stream || !v.videoWidth) return null;
  const c = document.createElement('canvas');
  c.width = v.videoWidth; c.height = v.videoHeight;
  c.getContext('2d').drawImage(v, 0, 0);
  return c.toDataURL('image/jpeg', 0.8).split(',')[1];
}

async function toggleCamera() {
  if (stream) {
    stream.getTracks().forEach((t) => t.stop()); stream = null; $('camera').srcObject = null;
  } else {
    try {
      const id = $('cam-pick').value;
      stream = await navigator.mediaDevices.getUserMedia({ video: id ? { deviceId: { exact: id } } : true });
      $('camera').srcObject = stream;
      await $('camera').play();
      stream.getVideoTracks()[0].onended = () => { stream = null; render(); };
    } catch (e) {
      $('camera-status').textContent = e.name === 'NotAllowedError' ? 'Camera permission denied'
        : e.name === 'NotFoundError' ? 'No camera found' : 'Camera error: ' + e.name;
      return;
    }
  }
  render();
}

function render() {
  $('cam-toggle').textContent = 'Camera: ' + (stream ? 'on' : 'off');
  $('cam-toggle').setAttribute('aria-pressed', String(!!stream));
  if (stream) $('camera-status').textContent = 'Camera on';
  else if ($('camera-status').textContent === 'Camera on') $('camera-status').textContent = 'Camera off';
  $('mute').textContent = 'Voice: ' + (muted ? 'muted' : 'on');
  $('mute').setAttribute('aria-pressed', String(muted));
}

$('repeat').onclick = () => say(steps[i].say);
$('next').onclick = () => { if (i < steps.length - 1) i++; say(steps[i].say); };
$('look').onclick = async () => {
  const r = await window.bob.look({ image: frame(), step: steps[i] });
  $('seen').textContent = r.ask ? `${r.seen} ${r.ask}` : r.seen;
};
$('cam-toggle').onclick = toggleCamera;
$('cam-pick').onchange = async () => { localStorage.cam = $('cam-pick').value; if (stream) { await toggleCamera(); await toggleCamera(); } };

// List cameras. Default: the saved choice, else the first external one (the overhead webcam), not the laptop or a phone.
async function listCameras() {
  const cams = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
  const external = cams.find((c) => !/macbook|facetime|built-in|integrated|iphone|hd webcam|uvc webcam|virtual|obs/i.test(c.label));
  const pick = cams.find((c) => c.deviceId === localStorage.cam) || external || cams[0];
  $('cam-pick').innerHTML = cams.map((c) =>
    `<option value="${c.deviceId}"${c === pick ? ' selected' : ''}>${c.label || 'Camera'}</option>`).join('');
}
navigator.mediaDevices.ondevicechange = listCameras;
$('mute').onclick = () => { muted = !muted; render(); };

(async () => {
  const st = await window.bob.status();
  const sim = [!st.vision && 'vision', !st.voice && 'voice'].filter(Boolean);
  if (sim.length) $('mode').textContent = 'Demo mode: simulated ' + sim.join(' and ');
  await listCameras();
  steps = await window.bob.steps();
  $('step').textContent = steps[0].say;
  render();
})();
