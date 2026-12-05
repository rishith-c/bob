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

// Rishith's desk as Bob measured it (main/pose.js), and the twincheck gate run in-page: ?desk=1
const DESK = { seen: [
  { id: 'mg996r', label: 'MG996R servo', x: 0.3851, y: 0.4526, angle: -20, w: 0.0533, h: 0.0506, face: 'side', measured: true },
  { id: 'raspberry-pi-4', label: 'Raspberry Pi 4', x: 0.5506, y: 0.4837, angle: 10, w: 0.0809, h: 0.0533, face: 'top', measured: true },
], scale: { mmPerFrameWidth: 1088 } };
window.twincheck = async () => {
  if (!window.refine) await new Promise((res, rej) => { const s = document.createElement('script'); s.src = '../../main/pose.js'; s.onload = res; s.onerror = rej; document.head.append(s); });
  window.bob ||= { track: async (q) => window.refine({ data: q.data, width: q.width, height: q.height }, q.seen) };
  window.bobTwin = scene;
  const { run } = await import('./dev-twincheck.js'); const r = await run(); if (r.error) return r;
  const mm = (p) => [(p.x - 0.5) * r.mmW, (p.y - 0.5) * r.mmW / r.frameAspect];
  return r.real.map((real, i) => { const t = r.twin[i], [rx, ry] = mm(real), [tx, ty] = mm(t), per = real.h / real.w > 0.87 ? 90 : 180;
    const da = Math.abs(((real.angle - (t.angle || 0) + per / 2) % per + per) % per - per / 2), off = Math.hypot(rx - tx, ry - ty), floor = (r.lowest || {})[real.id];
    const ds = Math.max(Math.abs(real.w - (t.w || 0)), Math.abs(real.h - (t.h || 0))) * r.mmW;
    return `${real.id}: ${t.measured ? `off ${off.toFixed(1)} mm, ${da.toFixed(1)} deg, size ${Math.round(real.w * r.mmW)}x${Math.round(real.h * r.mmW)} vs ${Math.round(t.w * r.mmW)}x${Math.round(t.h * r.mmW)}, floor ${floor} mm` : 'NOT DRAWN'} ${t.measured && off <= 5 && da <= 5 && ds <= 15 && (floor == null || Math.abs(floor) <= 1) ? 'ok' : 'NO'}`; }).join('\n');
};
if (params.get('desk')) scene.ready.then(async () => { window.bobDebug = DESK; scene.setPhase('inventory'); await scene.placeParts(DESK.seen, { scale: DESK.scale }); log.textContent = 'desk placed'; });
