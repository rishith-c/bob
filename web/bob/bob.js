// Bob, the animated mascot. ES module, no dependencies, no build step.
//
//   import { createBob } from './bob/bob.js';
//   const bob = createBob(hostElement, { size: 240 });   // size in px is optional; default fills the host
//   bob.setState('idle' | 'listening' | 'thinking' | 'speaking' | 'looking' | 'unsure' | 'happy' | 'paused' | 'celebrate');
//   bob.lookAt(x, y);        // -1..1 each; +x = Bob's screen right, +y = down. Eyes track; the body follows a little.
//   bob.speakLevel(0..1);    // call every frame while Bob talks (RMS of the TTS audio, see dev.html)
//   bob.celebrate();         // anticipation, hop-hop, squash on landing, hat lifts and settles late
//   bob.dispose();
//
// Everything moves on springs (under-damped for flesh and the hat, near-critical for eyes); the hat is a separate
// body that chases the head, so it overlaps and follows through. 60 fps on requestAnimationFrame, paused when the
// page or the element is hidden. prefers-reduced-motion: no movement, state changes fade.
import { GEO } from './geometry.js';

const NS = 'http://www.w3.org/2000/svg';
const [BX, BY] = GEO.base;
const [PX, PY] = GEO.hatPivot;
const C = GEO.colors;
const [EL, ER] = GEO.eyes;
const EYE_MID_X = (EL.cx + ER.cx) / 2;
const EYE_HALF = (ER.cx - EL.cx) / 2;
const REST_H = BY - PY; // base to hat pivot

// Pose targets per state. lids are 0 (open) .. 1 (shut); wide scales the eyes; look is a gaze target or null.
const POSES = {
  idle:      { scale: 1,     squash: 0,      lean: 0, tilt: 0,  top: 0,    bot: 0,    wide: 1,    hatLift: 0,  hatTilt: 0,  breath: 1,   rate: 1,    look: null },
  listening: { scale: 1.035, squash: 0.02,   lean: 0, tilt: 0,  top: 0,    bot: 0,    wide: 1.08, hatLift: 4,  hatTilt: 0,  breath: 0.8, rate: 1.25, look: [0, 0.06] },
  thinking:  { scale: 1,     squash: -0.006, lean: 0, tilt: 2.5, top: 0,    bot: 0.1,  wide: 1,    hatLift: 14, hatTilt: -4, breath: 0.7, rate: 0.75, look: [-0.6, -0.85] },
  speaking:  { scale: 1.012, squash: 0.006,  lean: 0, tilt: 0,  top: 0,    bot: 0,    wide: 1.02, hatLift: 2,  hatTilt: 0,  breath: 0.5, rate: 1.1,  look: [0, 0] },
  looking:   { scale: 1.02,  squash: 0.01,   lean: 0, tilt: 0,  top: 0,    bot: 0,    wide: 1.08, hatLift: 3,  hatTilt: 0,  breath: 0.8, rate: 1,    look: [0, 0] },
  unsure:    { scale: 1,     squash: -0.02,  lean: 0, tilt: -8, top: 0,    bot: 0,    wide: 1,    hatLift: 7,  hatTilt: -6, breath: 0.6, rate: 0.8,  look: [0.3, 0.12], narrowR: 0.26 },
  paused:    { scale: 0.99,  squash: -0.01,  lean: 0, tilt: 0,  top: 0.55, bot: 0.05, wide: 1,    hatLift: -2, hatTilt: 0,  breath: 1.2, rate: 0.55, look: [0, 0.25] },
  happy:     { scale: 1.02,  squash: 0.02,   lean: 0, tilt: 0,  top: 0,    bot: 0,    wide: 1.04, hatLift: 4,  hatTilt: 0,  breath: 1.5, rate: 1.7,  look: [0.05, -0.12] },
};

class Spring {
  constructor(x = 0, freq = 2, damping = 0.7) { this.x = x; this.v = 0; this.target = x; this.tune(freq, damping); }
  tune(freq, damping) { const w = 2 * Math.PI * freq; this.k = w * w; this.c = 2 * damping * w; return this; }
  step(dt) { this.v += (this.k * (this.target - this.x) - this.c * this.v) * dt; this.x += this.v * dt; }
  snap() { this.x = this.target; this.v = 0; }
}

const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const n2 = (v) => (Math.round(v * 100) / 100).toString();
let uid = 0;

function el(tag, attrs = {}, parent) {
  const e = document.createElementNS(NS, tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  if (parent) parent.appendChild(e);
  return e;
}

export function createBob(container, { size } = {}) {
  const id = `bob${++uid}`;
  // ---------------------------------------------------------------- the layered vector
  const svg = el('svg', {
    viewBox: '-12 -12 760 850', preserveAspectRatio: 'xMidYMax meet', role: 'img', 'aria-label': 'Bob',
    style: 'overflow:visible;display:block;user-select:none;pointer-events:none',
    width: size ? size : '100%', height: size ? Math.round(size * 850 / 760) : '100%',
  });
  const defs = el('defs', {}, svg);
  const bodyClip = el('clipPath', { id: `${id}-body`, clipPathUnits: 'userSpaceOnUse' }, defs);
  const bodyClipPath = el('path', { d: GEO.body }, bodyClip);
  el('path', { d: GEO.dome }, el('clipPath', { id: `${id}-dome` }, defs));
  const grad = el('radialGradient', { id: `${id}-glint`, cx: 0.5, cy: 0.5, r: 0.5 }, defs);
  el('stop', { offset: 0, 'stop-color': C.glint, 'stop-opacity': 0.85 }, grad);
  el('stop', { offset: 1, 'stop-color': C.glint, 'stop-opacity': 0 }, grad);

  const rig = el('g', {}, svg);
  const ground = el('ellipse', { cx: BX, cy: BY + 8, rx: 230, ry: 15, fill: '#000', opacity: 0 }, rig);
  const body = el('g', {}, rig);
  el('path', { d: GEO.body, fill: C.body }, body);
  const eyes = [EL, ER].map((e) => {
    const g = el('g', {}, body);
    const rect = el('rect', { x: -e.w / 2, width: e.w, fill: C.eye }, g);
    // happy eyes: the pill closes to a dash and bends into a ^ arc
    const arc = el('path', { fill: 'none', stroke: C.eye, 'stroke-width': e.w * 0.58, 'stroke-linecap': 'round', opacity: 0 }, g);
    return { g, rect, arc, base: e };
  });
  const shadowWrap = el('g', { 'clip-path': `url(#${id}-body)` }, rig);
  const shadow = el('path', { d: GEO.dome, fill: C.shade, opacity: 0.16 }, shadowWrap);
  const hat = el('g', {}, rig);
  const slots = el('g', { fill: 'none', stroke: C.slot, 'stroke-width': 30, 'stroke-linecap': 'round' }, hat);
  for (const d of GEO.slots) el('path', { d }, slots);
  el('path', { d: GEO.dome, fill: C.hat }, hat);
  el('ellipse', { cx: 292, cy: 178, rx: 120, ry: 64, transform: 'rotate(-38 292 178)', fill: `url(#${id}-glint)`, opacity: 0.6 },
    el('g', { 'clip-path': `url(#${id}-dome)` }, hat));
  el('path', { d: GEO.brim, fill: C.hat, 'clip-path': `url(#${id}-dome)` }, hat);
  container.appendChild(svg);

  // ---------------------------------------------------------------- motion state
  const S = {
    scale: new Spring(1, 2.2, 0.62),
    squash: new Spring(0, 3.6, 0.32),   // jelly: under-damped
    lean: new Spring(0, 1.5, 0.55),
    tilt: new Spring(0, 1.7, 0.42),
    hop: new Spring(0, 4.5, 0.5),
    lookX: new Spring(0, 5.5, 0.82),
    lookY: new Spring(0, 5.5, 0.82),
    topL: new Spring(0, 9, 0.9), topR: new Spring(0, 9, 0.9),
    botL: new Spring(0, 7, 0.85), botR: new Spring(0, 7, 0.85),
    wide: new Spring(1, 6, 0.55),
    joy: new Spring(0, 5, 0.6),
    lift: new Spring(0, 2.2, 0.5),
    hatTilt: new Spring(0, 1.8, 0.45),
    // the hat is its own body chasing the head: overlap and follow-through
    hx: new Spring(PX, 3.3, 0.36), hy: new Spring(PY, 3.3, 0.36), hr: new Spring(0, 2.5, 0.33),
  };
  let state = 'idle';
  let pose = POSES.idle;
  let clock = 0, breathPhase = 0, swayPhase = 0;
  let airborne = false, hopsLeft = 0, celebrating = 0;
  let blinkT = -1, nextBlink = rand(1.2, 3), doubleBlink = false;
  let ext = null, extAt = -99;            // lookAt target and when it was set (engine clock)
  let glance = [0, 0], idleLook = [0, 0];
  let lvlIn = 0, lvlAt = -99, lvlFast = 0, lvlSlow = 0, lastEmph = -99, emph = 0;
  let fade = 1, fadeT = -1;               // reduced-motion cross-fade
  let thinkSide = -1;
  let timers = [];
  const reducedMQ = matchMedia('(prefers-reduced-motion: reduce)');
  let reduced = reducedMQ.matches;

  const after = (s, fn, tag = 'state') => timers.push({ at: clock + s, fn, tag });
  const clearTimers = (tag) => { timers = timers.filter((t) => t.tag !== tag); };

  function blink(double = Math.random() < 0.18) {
    if (reduced || blinkT >= 0) return;
    blinkT = 0; doubleBlink = double;
  }
  function blinkAmount() {               // 0 open .. 1 shut; fast close, brief hold, slower open
    if (blinkT < 0) return 0;
    const c = 0.07, h = 0.035, o = 0.13, t = blinkT;
    if (t < c) return t / c;
    if (t < c + h) return 1;
    if (t < c + h + o) { const u = (t - c - h) / o; return 1 - u * u * (3 - 2 * u); }
    return 0;
  }

  function setLookTarget(x, y) {
    const dx = x - S.lookX.target, dy = y - S.lookY.target;
    if (Math.hypot(dx, dy) > 0.45 && Math.random() < 0.4) blink(false); // animators blink on big eye turns
    S.lookX.target = x; S.lookY.target = y;
  }

  function applyPose() {
    pose = POSES[state];
    S.scale.target = pose.scale; S.squash.target = pose.squash; S.lean.target = pose.lean;
    S.wide.target = pose.wide; S.lift.target = pose.hatLift; S.hatTilt.target = pose.hatTilt;
    // anticipation: a big tilt first leans the other way
    const dTilt = pose.tilt - S.tilt.target;
    if (!reduced && Math.abs(dTilt) > 4) {
      S.tilt.target = S.tilt.x - Math.sign(dTilt) * 1.8;
      after(0.13, () => { S.tilt.target = pose.tilt; });
    } else S.tilt.target = pose.tilt;
  }

  function enterState(next) {
    clearTimers('state');
    state = next;
    if (reduced) { fadeT = 0; after(0.16, applyPose); return; }
    if (next === 'unsure') {
      // a small pause: everything holds still, then the tilt and one narrowed eye
      S.squash.target = -0.012; pose = { ...pose, breath: 0.15 };
      after(0.32, () => {
        applyPose();
        after(0.75, () => setLookTarget(-0.25, 0.1));
        after(1.35, () => setLookTarget(0.3, 0.12));
      });
      return;
    }
    if (next === 'listening') { S.hop.v += 90; S.squash.v -= 0.25; } // a little "mm?" perk
    if (next === 'thinking') { thinkSide = -1; blink(false); }
    if (next === 'happy') { S.squash.v += 0.6; }
    applyPose();
  }

  function celebrate() {
    if (reduced) { fadeT = 0; celebrating = 1.2; return; }
    if (airborne || hopsLeft > 0) return;
    clearTimers('celebrate');
    celebrating = 2.4;
    hopsLeft = 2;
    // anticipation: crouch, hat gets pressed down
    S.squash.target = -0.11; S.lift.target = -6; S.lean.target = 0;
    after(0.2, () => launch(1500), 'celebrate');
  }
  function launch(v) {
    airborne = true; hopsLeft--;
    S.hop.v = -v;
    S.squash.target = 0; S.squash.v += 1.7 * (v / 1500);   // stretch on take-off
    S.lift.target = 10 * (v / 1500);                         // the hat floats off a little
    S.tilt.v += (Math.random() < 0.5 ? -1 : 1) * 55 * (v / 1500); // a little twist of joy in the air
  }
  function land(v) {
    airborne = false;
    S.hop.x = 0; S.hop.v = 0;
    S.squash.v -= v * 0.0008;                                // squash on landing, then wobble
    S.lean.v += rand(-30, 30);
    S.lift.target = -4;                                       // hat thumps down late, then settles
    after(0.16, () => { S.lift.target = pose.hatLift; S.squash.target = pose.squash; }, 'celebrate');
    if (hopsLeft > 0) after(0.12, () => launch(780), 'celebrate');
  }

  // ---------------------------------------------------------------- per-frame
  function gazeTarget() {
    const recent = clock - extAt < 1.4;
    if (state === 'thinking') return null;
    if (state === 'looking') return ext || [0, 0];
    if (recent && ext) return ext;
    if (state === 'idle') return idleLook;
    return pose.look ? [pose.look[0] + glance[0], pose.look[1] + glance[1]] : idleLook;
  }

  function behaviours(dt) {
    // blinks
    if (blinkT >= 0) {
      blinkT += dt;
      if (blinkT > 0.24) { blinkT = -1; if (doubleBlink) { doubleBlink = false; blinkT = -1; nextBlink = clock + 0.09; } }
    }
    if (clock > nextBlink && blinkT < 0) {
      blink();
      const [a, b] = state === 'thinking' ? [1.6, 3.6] : state === 'listening' ? [2.8, 6] : [2.2, 5.6];
      nextBlink = clock + rand(a, b);
    }
    // idle glances: small, irregular, with returns to centre
    if (state === 'idle' && !timers.some((t) => t.tag === 'glance')) {
      after(rand(1.6, 4.8), () => {
        idleLook = Math.random() < 0.35 ? [0, 0] : [rand(-0.45, 0.45), rand(-0.25, 0.2)];
        if (Math.random() < 0.3) after(rand(0.35, 0.6), () => { idleLook = [-idleLook[0] * 0.6, idleLook[1]]; }, 'glance');
      }, 'glance');
    }
    // listening: soft attentive nods and micro-saccades
    if (state === 'listening' && !timers.some((t) => t.tag === 'nod')) {
      after(rand(1.7, 2.6), () => {
        if (state !== 'listening') return;
        S.hop.v += 70; S.squash.v -= 0.12;
        glance = [rand(-0.07, 0.07), rand(-0.05, 0.05)];
      }, 'nod');
    }
    // thinking: eyes drift up-left, up-right
    if (state === 'thinking' && !timers.some((t) => t.tag === 'think')) {
      after(rand(2.2, 3.6), () => {
        if (state !== 'thinking') return;
        thinkSide = -thinkSide; blink(false);
      }, 'think');
    }
    // the hat settles on its own now and then
    if (!timers.some((t) => t.tag === 'settle')) {
      after(rand(6, 12), () => {
        if (airborne) return;
        S.hr.v += rand(-22, 22); S.hy.v -= rand(20, 45);
      }, 'settle');
    }
    // timers
    if (timers.length) {
      const due = timers.filter((t) => t.at <= clock);
      if (due.length) { timers = timers.filter((t) => t.at > clock); due.forEach((t) => t.fn()); }
    }
  }

  function speech(dt) {
    const raw = clock - lvlAt < 0.25 ? lvlIn : 0;
    const tauF = raw > lvlFast ? 0.03 : 0.12;
    lvlFast += (raw - lvlFast) * (1 - Math.exp(-dt / tauF));
    lvlSlow += (raw - lvlSlow) * (1 - Math.exp(-dt / 0.5));
    if (lvlFast - lvlSlow > 0.14 && lvlFast > 0.28 && clock - lastEmph > 0.28) {   // emphasis
      lastEmph = clock; emph = 1;
      S.squash.v += 0.5; S.hop.v += 55;
    }
    emph = Math.max(0, emph - dt / 0.24);
  }

  function step(dt) {
    clock += dt;
    behaviours(dt);
    speech(dt);
    if (celebrating > 0) celebrating -= dt;

    // gaze
    if (!reduced) {
      if (state === 'thinking') {
        const want = thinkSide < 0 ? [-0.6, -0.85] : [0.45, -0.8];
        if (S.lookX.target !== want[0]) setLookTarget(want[0], want[1]);
      } else {
        const g = gazeTarget();
        if (g && (Math.abs(g[0] - S.lookX.target) > 1e-3 || Math.abs(g[1] - S.lookY.target) > 1e-3)) setLookTarget(g[0], g[1]);
      }
    } else { S.lookX.target = pose.look ? pose.look[0] * 0.5 : 0; S.lookY.target = pose.look ? pose.look[1] * 0.5 : 0; }
    const lx = S.lookX.x, ly = S.lookY.x;

    // body targets layered on the pose
    const speak = state === 'speaking' && !reduced ? lvlFast : 0;
    const followLook = state === 'looking' ? 3.4 : 1.8;
    const sway = reduced ? 0 : state === 'thinking' ? 2.2 * Math.sin(swayPhase) : state === 'idle' ? 0.6 * Math.sin(swayPhase) : 0;
    swayPhase += dt * 2 * Math.PI * (state === 'thinking' ? 0.2 : 0.11);
    if (hopsLeft === 0 && !airborne) {
      S.lean.target = pose.lean + S.lookX.target * followLook + sway;
      S.squash.target = (celebrating > 0 && !reduced ? 0.01 : pose.squash) + speak * 0.075;
      S.scale.target = pose.scale + speak * 0.022;
      S.lift.target = pose.hatLift + speak * 7 + Math.max(0, -S.lookY.target) * 8;
    }

    // eyes: lids from the pose, joy (happy ^ ^) while happy or celebrating, emphasis squint while talking
    S.joy.target = state === 'happy' || celebrating > 0 ? 1 : 0;
    S.botL.target = pose.bot + emph * 0.16;
    S.botR.target = pose.bot + (pose.narrowR ? 0.08 : 0) + emph * 0.16;
    S.topL.target = pose.top + emph * 0.05;
    S.topR.target = pose.top + (pose.narrowR || 0) + emph * 0.05;

    // integrate (fixed sub-steps keep the stiff springs stable)
    const n = Math.max(1, Math.ceil(dt / (1 / 240)));
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      for (const k in S) if (k !== 'hop' || !airborne) S[k].step(h);
      if (airborne) {
        S.hop.v += 6200 * h; S.hop.x += S.hop.v * h;
        if (S.hop.x >= 0 && S.hop.v > 0) land(S.hop.v);
      }
    }
    if (reduced) for (const k in S) S[k].snap();

    // breathing (added on top so it never fights the springs)
    breathPhase += dt * 2 * Math.PI / (3.8 / pose.rate);
    const breath = reduced ? 0 : pose.breath * 0.013 * Math.sin(breathPhase);

    render(dt, breath, lx, ly);
  }

  function render(dt, breath, lx, ly) {
    const sq = S.squash.x + breath;
    const sc = S.scale.x;
    const sx = sc * (1 - sq * 0.65), sy = sc * (1 + sq);
    const lean = S.lean.x, tilt = S.tilt.x, hop = S.hop.x;
    const bodyT = `translate(0 ${n2(hop)}) rotate(${n2(tilt)} ${BX} ${BY}) translate(${BX} ${BY}) skewX(${n2(-lean)}) scale(${n2(sx * 1000) / 1000} ${n2(sy * 1000) / 1000}) translate(${-BX} ${-BY})`;
    body.setAttribute('transform', bodyT);
    bodyClipPath.setAttribute('transform', bodyT);

    // eyes: shift with gaze, compress spacing as the head turns, far eye a touch smaller
    const ex = lx >= 0 ? lx * 80 : lx * 135;
    const ey = ly >= 0 ? ly * 38 : ly * 36;
    const half = EYE_HALF * (1 - 0.12 * Math.abs(lx));
    const b = blinkAmount();
    const lids = [[S.topL.x, S.botL.x, 1 - 0.07 * Math.max(-lx, 0)], [S.topR.x, S.botR.x, 1 - 0.07 * Math.max(lx, 0)]];
    eyes.forEach((e, i) => {
      const joy = clamp(S.joy.x, 0, 1.2);
      const top0 = lids[i][0] + (0.47 - lids[i][0]) * Math.min(joy, 1), bot = lids[i][1] + (0.47 - lids[i][1]) * Math.min(joy, 1), far = lids[i][2];
      const w = e.base.w * S.wide.x * far, hgt = e.base.h * S.wide.x * far;
      const minH = w * 0.26;
      const top = clamp(top0 + b * (1 - top0 - bot), 0, 1);
      let y0 = -hgt / 2 + top * hgt;
      const y1 = hgt / 2 - clamp(bot, 0, 1) * hgt;
      if (y1 - y0 < minH) y0 = y1 - minH;
      const cx = EYE_MID_X + ex + (i ? half : -half);
      e.g.setAttribute('transform', `translate(${n2(cx)} ${n2(e.base.cy + ey)}) rotate(${n2(e.base.angle + lx * 3)})`);
      e.rect.setAttribute('x', n2(-w / 2));
      e.rect.setAttribute('width', n2(w));
      e.rect.setAttribute('y', n2(y0));
      e.rect.setAttribute('height', n2(y1 - y0));
      e.rect.setAttribute('rx', n2(Math.min(w / 2, (y1 - y0) / 2)));
      const a = clamp((joy - 0.25) / 0.35, 0, 1);
      e.rect.setAttribute('opacity', n2(1 - a));
      e.arc.setAttribute('opacity', n2(a));
      if (a > 0) {   // a symmetric ^ that keeps only part of the eye's tilt
        const aw = w * 0.56, k = joy * w * 0.42;
        e.arc.setAttribute('d', `M${n2(-aw)} ${n2(k * 0.6)}Q0 ${n2(-k * 1.4)} ${n2(aw)} ${n2(k * 0.6)}`);
        e.arc.setAttribute('transform', 'rotate(13)');
      }
    });

    // where the head carries the hat (pivot through squash, skew, tilt, hop)
    let ax = (PX - BX) * sx, ay = -REST_H * sy;
    ax += Math.tan(lean * Math.PI / 180) * REST_H * sy;
    const tr = tilt * Math.PI / 180, ct = Math.cos(tr), st = Math.sin(tr);
    const wx = BX + ax * ct - ay * st, wy = BY + ax * st + ay * ct + hop;
    const rot = tilt + lean * 0.45 + S.hatTilt.x;
    const rr = rot * Math.PI / 180;
    const lift = S.lift.x;
    S.hx.target = wx + Math.sin(rr) * lift + lx * 12;
    S.hy.target = wy - Math.cos(rr) * lift;
    S.hr.target = rot;
    // the head is solid: the hat can sink onto it but not into the eyes
    if (S.hy.x > wy + 16) { S.hy.x = wy + 16; if (S.hy.v > 0) S.hy.v *= -0.3; }
    const hsx = 1 + (sx / sc - 1) * 0.35, hsy = 1 + (sy / sc - 1) * 0.35;
    const hatT = `translate(${n2(S.hx.x)} ${n2(S.hy.x)}) rotate(${n2(S.hr.x)}) scale(${n2(sc * hsx * 1000) / 1000} ${n2(sc * hsy * 1000) / 1000}) translate(${-PX} ${-PY})`;
    hat.setAttribute('transform', hatT);
    // the brim's shadow on the face follows the hat and fades as it lifts
    const gap = clamp((wy - S.hy.x) / 50, 0, 1);
    shadow.setAttribute('transform', `${hatT} translate(0 ${n2(15 + gap * 10)})`);
    shadow.setAttribute('opacity', n2(0.16 * (1 - gap)));

    // contact shadow only while airborne
    const air = clamp(-hop / 30, 0, 1);
    ground.setAttribute('opacity', n2(0.1 * air));
    ground.setAttribute('rx', n2(230 * (1 + hop / 700)));
    ground.setAttribute('cy', n2(BY + 8));

    // reduced motion: state changes and celebrations fade
    if (fadeT >= 0) {
      fadeT += dt;
      const T = celebrating > 0 && reduced ? 0.8 : 0.36;
      const u = fadeT / T;
      fade = u >= 1 ? 1 : 1 - 0.45 * Math.sin(Math.PI * u) * (celebrating > 0 && reduced ? Math.abs(Math.sin(Math.PI * u * 2)) + 0.3 : 1);
      if (u >= 1) fadeT = -1;
      rig.setAttribute('opacity', n2(fade));
    }
  }

  // ---------------------------------------------------------------- loop, visibility
  let raf = 0, last = 0, onScreen = true, disposed = false;
  function frame(t) {
    raf = 0;
    if (disposed) return;
    const dt = last ? Math.min((t - last) / 1000, 1 / 20) : 1 / 60;
    last = t;
    step(dt);
    schedule();
  }
  function schedule() {
    if (!raf && !disposed && onScreen && !document.hidden) raf = requestAnimationFrame(frame);
  }
  function pause() { if (raf) cancelAnimationFrame(raf); raf = 0; last = 0; }
  const onVis = () => (document.hidden ? pause() : schedule());
  document.addEventListener('visibilitychange', onVis);
  const io = 'IntersectionObserver' in window ? new IntersectionObserver((entries) => {
    onScreen = entries[entries.length - 1].isIntersecting;
    onScreen ? schedule() : pause();
  }) : null;
  io?.observe(svg);
  const onMotion = () => { reduced = reducedMQ.matches; if (reduced) { airborne = false; hopsLeft = 0; } applyPose(); };
  reducedMQ.addEventListener('change', onMotion);

  applyPose();
  step(1 / 60);
  schedule();

  return {
    el: svg,
    get state() { return state; },
    setState(s) {
      if (s === 'celebrate') return celebrate();
      if (!POSES[s] || s === state) return;
      enterState(s);
    },
    lookAt(x, y) {
      ext = [clamp(+x || 0, -1, 1), clamp(+y || 0, -1, 1)];
      extAt = clock;
    },
    speakLevel(level) { lvlIn = clamp(+level || 0, 0, 1); lvlAt = clock; },
    celebrate,
    dispose() {
      disposed = true; pause();
      document.removeEventListener('visibilitychange', onVis);
      reducedMQ.removeEventListener('change', onMotion);
      io?.disconnect();
      svg.remove();
    },
  };
}
