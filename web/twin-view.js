// UI lane: mounts the 3D twin world (web/scene/twin-scene.js) behind the whole window, and the animated
// mascot (web/bob/bob.js) into #bob. If either module is missing or fails, every call resolves quietly:
// the world stays a calm plain background and Bob stays the CSS mascot.
const stage = document.getElementById('twin-stage');
const dark = matchMedia('(prefers-color-scheme: dark)');
const theme = () => (dark.matches ? 'dark' : 'light');
let scene = null;

const loading = import('./scene/twin-scene.js')
  .then(async ({ createTwinScene }) => {
    scene = await createTwinScene(stage, { theme: theme() });
    scene.setPhase?.(document.body.dataset.phase || 'plan');
    document.body.classList.add('dusk');               // the world is lamp-lit at dusk: chrome takes the dark set
    return scene;
  })
  .catch(() => null);

// Run a scene call if the scene exists; never throw into the page.
async function call(name, ...args) {
  const s = await loading;
  if (!s || typeof s[name] !== 'function') return false;
  try { await s[name](...args); return true; } catch { return false; }
}

function toBuffer(b64) {
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)).buffer;
}

dark.addEventListener('change', () => scene?.setTheme?.(theme()));
window.bobTwin = {
  ready: () => loading.then(Boolean),
  setPhase: (phase) => call('setPhase', phase),
  showCapture: (imageUrl) => call('showCapture', imageUrl),
  placeParts: (seen, opts) => call('placeParts', seen, opts),
  flyIn: () => call('flyIn'),
  loadModel: (glb) => call('loadModel', typeof glb === 'string' ? toBuffer(glb) : glb),
  playStep: (step) => call('playStep', step),
  focus: (target, opts) => call('focus', target, opts),   // "part-id" or "part-id:anchor": fly to a close-up of it
  resetView: () => call('resetView'),                    // back to the step's own shot
  setViewer: (deg) => call('setViewer', deg),            // 0/90/180/270: see the bench from the maker's seat
  get debug() { return scene?.debug; },                 // tools/twincheck.py reads the live scene through this
};

// The animated mascot replaces the PNG once it loads; #bob keeps its place and phase positioning.
import('./bob/bob.js')
  .then(({ createBob }) => {
    const host = document.getElementById('bob');
    const state = host.dataset.state;
    host.replaceChildren();
    host.classList.add('live-mascot');
    const mascot = createBob(host);
    mascot.setState(state || 'idle');
    window.bobMascot = mascot;
  })
  .catch(() => { /* keep the CSS mascot */ });
