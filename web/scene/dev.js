import { createTwinScene } from './twin-scene.js';
const stage = document.getElementById('stage'), bar = document.getElementById('bar'), log = document.getElementById('log');
const params = new URLSearchParams(location.search);
let theme = params.get('theme') === 'dark' ? 'dark' : 'light';
document.body.classList.toggle('dark', theme === 'dark');
const scene = createTwinScene(stage, { theme });
window.twin = scene;
// stand-in for Bob's caption: "I see your servo, building its twin" until the HD model lands
stage.addEventListener('twin:pending', (e) => { log.textContent = `building twins: ${e.detail.ids.join(', ')}`; });
stage.addEventListener('twin:library', (e) => { log.textContent = `HD models: ${e.detail.ids.join(', ') || 'none'}`; });
const SAMPLE = '../../demo/assets/overhead-sample.jpg';
const SEEN = [ // what is on Rishith's desk: inventory shows only these, and only once each has an HD model
  { id: 'raspberry-pi-5', label: 'Raspberry Pi 5', x: 0.3, y: 0.48, angle: 8, confidence: 0.96 },
  { id: 'mg996r', label: 'MG996R servo', x: 0.62, y: 0.42, angle: -12, confidence: 0.93 },
  { id: 'arduino-uno', label: 'Arduino Uno', x: 0.62, y: 0.78, angle: 0, confidence: 0.9 },
  { id: 'jumper-mm', label: 'jumper wire', x: 0.42, y: 0.84, angle: 20, confidence: 0.8 },
];
let steps = [];
fetch('../../demo/steps.json').then((r) => r.json()).then((s) => { steps = s; build(); }).catch(build);
const btn = (label, fn) => { const b = document.createElement('button'); b.textContent = label; b.onclick = async () => { log.textContent = label + '…'; const t = performance.now(); await fn(); log.textContent = `${label} done in ${((performance.now() - t) / 1000).toFixed(1)} s`; }; bar.append(b); return b; };
function build() {
  btn('plan', () => scene.setPhase('plan'));
  btn('layout + capture', async () => { scene.setPhase('layout'); await scene.showCapture(SAMPLE); });
  btn('inventory + placeParts', async () => { scene.setPhase('inventory'); await scene.placeParts(SEEN); });
  btn('flyIn', () => scene.flyIn());
  btn('build', () => scene.setPhase('build'));
  for (const s of steps) btn(s.id, () => scene.playStep(s));
  btn('all steps', async () => { for (const s of steps) await scene.playStep(s); });
  btn('done', () => scene.setPhase('done'));
  btn('theme', () => { theme = theme === 'dark' ? 'light' : 'dark'; document.body.classList.toggle('dark', theme === 'dark'); scene.setTheme(theme); });
  scene.ready.then(() => { log.textContent = 'ready'; scene.setPhase('plan'); });
}
