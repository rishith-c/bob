// Bob, the animated mascot. ES module, no dependencies, no build step.
//
//   import { createBob } from './bob/bob.js';
//   const bob = createBob(hostElement, { size: 240 });   // size in px is optional; default fills the host
//   bob.setState('idle' | 'listening' | 'thinking' | 'speaking' | 'looking' | 'unsure' | 'happy' | 'paused' | 'celebrate');
//   bob.lookAt(x, y);        // -1..1 each; +x = Bob's screen right, +y = down. Eyes dart there; the head follows.
//   bob.speakLevel(0..1);    // every frame while Bob talks (RMS of the TTS audio). Bob looks at the maker; each
//                            // sentence starts with a small nod and lean-in; between sentences he blinks, glances
//                            // down at the bench and back. Syllables swell the body softly.
//   bob.listenLevel(0..1);   // every frame while the user talks (RMS of the mic): Bob looks at them, head a little
//                            // tilted, and nods at their pauses
//   bob.react('nod' | 'perk' | 'surprise' | 'shake' | 'aha');   // one-shot reactions on top of any state
//   bob.celebrate();         // a part seated: a small hop, the hat lifts off and settles, ^ ^ and a pleased sway
//   bob.dispose();
//
// How it moves: the body outline is deformed every frame (bottom-heavy squash, a bending spine instead of a shear,
// lobes that jiggle, a belly that breathes); the eyes saccade (fast darts, tiny fixation jitter, blinks on big
// shifts) and the head follows them late; the hat is its own body chasing the head, so it overlaps and follows
// through. All motion is springs. 60 fps on requestAnimationFrame, paused when the page or element is hidden.
// prefers-reduced-motion: nothing moves, state changes fade.
import { GEO } from './geometry.js';

const NS = 'http://www.w3.org/2000/svg';
const [BX, BY] = GEO.base;
const [PX, PY] = GEO.hatPivot;
const C = GEO.colors;
const [EL, ER] = GEO.eyes;
const EYE_MID_X = (EL.cx + ER.cx) / 2;
const EYE_HALF = (ER.cx - EL.cx) / 2;
const HEAD_TOP = 288;                 // top of the body under the hat
const BODY_H = BY - HEAD_TOP;
const DEG = Math.PI / 180;

// Pose targets per state. lids 0 open .. 1 shut; wide scales the eyes; look is the resting gaze (null = wander).
const POSES = {
  idle:      { scale: 1,     squash: 0,      tilt: 0,   top: 0,    bot: 0,    wide: 1,    hatLift: 0,  hatTilt: 0,  breath: 1,   rate: 1,    look: null,         micro: 0.035, scan: 0.13 },
  listening: { scale: 1.02,  squash: 0.01,   tilt: 3,   top: 0,    bot: 0,    wide: 1.08, hatLift: 4,  hatTilt: 0,  breath: 0.8, rate: 1.2,  look: [0, 0.05],    micro: 0.018, scan: 0.06 },
  thinking:  { scale: 1,     squash: -0.012, tilt: 3,   top: 0,    bot: 0.12, wide: 0.98, hatLift: 14, hatTilt: -4, breath: 0.7, rate: 0.75, look: [-0.6, -0.85], micro: 0.05, scan: 0 },
  speaking:  { scale: 1.012, squash: 0.006,  tilt: 0,   top: 0,    bot: 0,    wide: 1.03, hatLift: 2,  hatTilt: 0,  breath: 0.45, rate: 1.1, look: [0, 0],       micro: 0.022, scan: 0.035 },
  looking:   { scale: 1.01,  squash: 0,      tilt: 0,   top: 0.1,  bot: 0.04, wide: 1.04, hatLift: 0,  hatTilt: 0,  breath: 0.8, rate: 1,    look: [0, 0.75],    micro: 0.04, scan: 0.1 },
  unsure:    { scale: 1,     squash: -0.02,  tilt: -8,  top: 0,    bot: 0,    wide: 1,    hatLift: 8,  hatTilt: -7, breath: 0.6, rate: 0.8,  look: [0.3, 0.12],  micro: 0.03, scan: 0.1, narrowR: 0.26 },
  paused:    { scale: 0.99,  squash: -0.012, tilt: 0,   top: 0.55, bot: 0.05, wide: 1,    hatLift: -2, hatTilt: 0,  breath: 1.3, rate: 0.55, look: [0, 0.25],    micro: 0.01, scan: 0.03 },
  happy:     { scale: 1.02,  squash: 0.02,   tilt: 0,   top: 0,    bot: 0,    wide: 1.04, hatLift: 4,  hatTilt: 0,  breath: 1.4, rate: 1.6,  look: [0.05, -0.12], micro: 0.02, scan: 0.06 },
};

class Spring {
  constructor(x = 0, freq = 2, damping = 0.7) { this.x = x; this.v = 0; this.target = x; this.tune(freq, damping); }
  tune(freq, damping) { const w = 2 * Math.PI * freq; this.k = w * w; this.c = 2 * damping * w; return this; }
  step(dt) { this.v += (this.k * (this.target - this.x) - this.c * this.v) * dt; this.x += this.v * dt; }
  snap() { this.x = this.target; this.v = 0; }
}

const rand = (a, b) => a + Math.random() * (b - a);
const pick = (...xs) => xs[Math.floor(Math.random() * xs.length)];
const sign = () => (Math.random() < 0.5 ? -1 : 1);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smooth = (u) => { u = clamp(u, 0, 1); return u * u * (3 - 2 * u); };
const n2 = (v) => (Math.round(v * 100) / 100).toString();
let uid = 0;

function el(tag, attrs = {}, parent) {
  const e = document.createElementNS(NS, tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  if (parent) parent.appendChild(e);
  return e;
}

// The body outline as numbers ("M x y C x y x y x y ... Z"), so it can be deformed per frame.
const BODY_PTS = GEO.body.match(/-?\d+(\.\d+)?/g).map(Number);

// Envelope follower for an audio level: fast (syllables) and slow (phrases).
function follower() {
  return { raw: 0, at: -99, fast: 0, slow: 0, quiet: 0, talk: 0, lastBeat: -99 };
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

  const ground = el('ellipse', { cx: BX, cy: BY + 8, rx: 230, ry: 15, fill: '#000', opacity: 0 }, svg);
  const rig = el('g', {}, svg);                 // rigid: hop and tilt
  const bodyPath = el('path', { d: GEO.body, fill: C.body }, rig);
  const eyes = [EL, ER].map((e) => {
    const g = el('g', {}, rig);
    const rect = el('rect', { x: -e.w / 2, width: e.w, fill: C.eye }, g);
    // happy eyes: the pill closes to a dash and bends into a ^ arc
    const arc = el('path', { fill: 'none', stroke: C.eye, 'stroke-width': e.w * 0.58, 'stroke-linecap': 'round', opacity: 0 }, g);
    return { g, rect, arc, base: e };
  });
  const shadowWrap = el('g', { 'clip-path': `url(#${id}-body)` }, svg);
  const shadow = el('path', { d: GEO.dome, fill: C.shade, opacity: 0.13 }, shadowWrap);
  const hat = el('g', {}, svg);
  // the dome outline carries the two slots as notches: true cut-outs, the background shows through
  el('path', { d: GEO.dome, fill: C.hat }, hat);
  el('path', { d: GEO.brim, fill: C.hat, 'clip-path': `url(#${id}-dome)` }, hat);
  container.appendChild(svg);

  // ---------------------------------------------------------------- motion state
  const S = {
    scale: new Spring(1, 2.2, 0.6),
    squash: new Spring(0, 3.2, 0.42),   // flesh: a little under-damped
    jig: new Spring(0, 4, 0.3),         // the lower lobes settling after impacts
    bend: new Spring(0, 1.7, 0.38),     // spine lean, degrees at the top
    tilt: new Spring(0, 1.7, 0.42),
    hop: new Spring(0, 4.5, 0.5),
    eyeX: new Spring(0, 10, 0.92),      // eyes: fast darts
    eyeY: new Spring(0, 10, 0.92),
    headX: new Spring(0, 1.9, 0.72),    // head: follows the eyes late
    headY: new Spring(0, 1.9, 0.72),
    topL: new Spring(0, 9, 0.9), topR: new Spring(0, 9, 0.9),
    botL: new Spring(0, 7, 0.85), botR: new Spring(0, 7, 0.85),
    wide: new Spring(1, 5.5, 0.45),
    joy: new Spring(0, 5, 0.6),
    lift: new Spring(0, 2.3, 0.5),
    hatTilt: new Spring(0, 1.8, 0.45),
    spin: new Spring(0, 1.25, 0.62),
    hx: new Spring(PX, 3.3, 0.36), hy: new Spring(PY, 3.3, 0.36), hr: new Spring(0, 2.5, 0.33),
  };
  let state = 'idle';
  let pose = POSES.idle;
  let clock = 0, stateAt = 0;
  let breathU = 0, breathPeriod = 3.8, swayPhase = 0;
  let airborne = false, hopsLeft = 0, celebrating = 0;
  let hatFree = false, spinDir = 1, freeT = 0;   // the hat in free flight during a celebration
  let blinkT = -1, blinkKind = 'normal', nextBlink = rand(1, 2.5), doubleBlink = false;
  let ext = null, extAt = -99;            // lookAt target and when it was set (engine clock)
  let wander = [0, 0];                    // idle / thinking gaze chosen by behaviours
  let micro = [0, 0];                     // fixational jitter
  let scan = [0, 0];                      // small looks around the point of attention, every second or so
  let gLook = [0, 0], gTilt = 0, gScale = 0, gLean = 0; // temporary gesture offsets
  let squint = 0, flinch = 0, dip = 0, emph = 0, antic = 0, sleepy = 0, smile = 0;
  const tts = follower(), mic = follower();
  let speakRun = 0, nextGesture = rand(1.4, 2.4), inPause = false, pauseAt = -99;
  let fade = 1, fadeT = -1;               // reduced-motion cross-fade
  let timers = [];
  const reducedMQ = matchMedia('(prefers-reduced-motion: reduce)');
  let reduced = reducedMQ.matches;

  const after = (s, fn, tag = 'state') => timers.push({ at: clock + s, fn, tag });
  const clearTimers = (tag) => { timers = timers.filter((t) => t.tag !== tag); };
  const has = (tag) => timers.some((t) => t.tag === tag);
  // run fn every a..b seconds while the state lasts
  const every = (a, b, fn, tag = 'state') => { const go = () => { fn(); after(rand(a, b), go, tag); }; after(rand(a, b), go, tag); };

  // ---------------------------------------------------------------- eyes
  function blink(kind = 'normal', double = Math.random() < 0.15) {
    if (reduced || blinkT >= 0) return;
    blinkT = 0; blinkKind = kind; doubleBlink = double;
    S.squash.v -= 0.05;                   // the whole face takes part in a blink
  }
  const BLINKS = { normal: [0.055, 0.03, 0.12], slow: [0.12, 0.12, 0.24] };
  function blinkAmount() {               // 0 open .. 1 shut; fast close, brief hold, slower open
    if (blinkT < 0) return 0;
    const [c, h, o] = BLINKS[blinkKind], t = blinkT;
    if (t < c) return smooth(t / c);
    if (t < c + h) return 1;
    if (t < c + h + o) return 1 - smooth((t - c - h) / o);
    return 0;
  }
  function blinkDone() { const [c, h, o] = BLINKS[blinkKind]; return blinkT > c + h + o; }

  // ---------------------------------------------------------------- poses and transitions
  function applyPose() {
    pose = POSES[state];
    S.scale.target = pose.scale; S.squash.target = pose.squash;
    S.wide.target = pose.wide; S.lift.target = pose.hatLift; S.hatTilt.target = pose.hatTilt;
    // anticipation: a big tilt first leans the other way
    const dTilt = pose.tilt - S.tilt.x;
    if (!reduced && Math.abs(dTilt) > 4) {
      antic = -dTilt - Math.sign(dTilt) * 1.8;            // hold where it was, dip the other way, then go
      after(0.13, () => { antic = 0; });
    } else antic = 0;
  }

  function enterState(next) {
    const prev = state;
    clearTimers('state'); clearTimers('gesture');
    gLook = [0, 0]; gTilt = 0; gScale = 0; gLean = 0; sleepy = 0; smile = 0; squint = 0; dip = 0;
    state = next; stateAt = clock;
    if (reduced) { fadeT = 0; after(0.16, applyPose); return; }
    if (Math.random() < 0.6 && next !== 'speaking') blink();       // attention shifts come with a blink
    if (prev === 'speaking') { S.hop.v += 70; S.squash.v -= 0.2; after(0.12, () => blink()); } // done talking: settle nod
    scripts[next]?.(prev);
    if (next !== 'unsure') applyPose();
  }

  // per-state behaviour scripts, run on entry; timers are tagged 'state' and die with the state
  const scripts = {
    idle() {
      wander = [0, 0];
      every(2.6, 6.5, fidget);
    },
    listening(prev) {
      // perk: eyes pop, the hat jumps like eyebrows, a little stretch toward the user
      S.wide.v += 0.8; S.lift.v += 35; S.squash.v += 0.2; S.hop.v -= 30;
      every(2.4, 3.8, () => { if (mic.talk < 0.3 && clock - mic.at > 1) nod(0.55); });   // no mic: soft attentive nods
    },
    thinking() {
      // "hmm": eyes dart up and away with a blink, the body sinks a little
      S.squash.v -= 0.3; S.lift.v += 50;
      let side = pick(-1, 1);
      wander = [side * 0.6, -0.85];
      every(1.3, 2.6, () => {
        side = Math.random() < 0.7 ? -side : side;
        wander = [side * rand(0.4, 0.7), rand(-0.95, -0.6)];
        if (Math.random() < 0.5) blink();
        if (Math.random() < 0.3) S.hop.v += 40;      // a small "hm"
      });
    },
    speaking(prev) {
      speakRun = 0; nextGesture = rand(2, 3.5); inPause = false;
    },
    looking() {
      // inspecting: tiny scans around the target and a focusing squint now and then
      every(0.9, 1.8, () => {
        if (Math.random() < 0.35) { squint = 1; after(0.45, () => { squint = 0; }); }
      });
    },
    unsure() {
      // a small pause: everything holds, then the tilt, a shrug of the hat, one narrowed eye, a glance away and back
      S.squash.target = -0.012; pose = { ...pose, breath: 0.15 };
      after(0.34, () => {
        applyPose();
        S.squash.v -= 0.4; S.lift.v += 90;
        after(0.75, () => { gLook = [-0.55, 0.05]; });
        after(1.3, () => { gLook = [0, 0]; blink(); });
        every(3, 5, () => { S.tilt.v -= 25; S.lift.v += 40; });
        // waiting on the answer: checks the user's face, glances off, shifts its weight, a small "hm?"
        every(1.4, 2.8, () => {
          const r = Math.random();
          if (r < 0.35) { gLook = [rand(-0.6, -0.35), rand(-0.3, 0.1)]; after(rand(0.5, 0.9), () => { gLook = [0, 0]; }); }
          else if (r < 0.6) { const d = sign(); S.bend.v += d * 28; gTilt = d * 1.5; after(0.9, () => { gTilt = 0; }); }
          else if (r < 0.8) { S.hop.v -= 70; S.lift.v += 70; S.wide.v += 0.5; }
          else blink();
        });
      });
    },
    happy() {
      S.squash.v += 0.35; launch(300, false);
      // happy wiggle: side to side, settling
      [0.12, 0.3, 0.48, 0.66].forEach((t, i) => after(t + 0.3, () => { S.bend.v += (i % 2 ? -1 : 1) * 22 * (1 - i * 0.2); }));
      every(2.5, 4.5, () => { if (Math.random() < 0.5) blink('slow'); else S.squash.v += 0.3; });
    },
    paused() {
      every(4, 7, () => blink('slow', false));
    },
  };

  // idle fidgets: what a small creature does while it waits
  let idleSince = 0;
  function fidget() {
    if (state !== 'idle' || airborne || reduced) return;
    const long = clock - stateAt > 18 && clock - idleSince > 18;
    const r = Math.random();
    if (long && r < 0.35) return stretch();
    if (r < 0.45) {                       // glance somewhere, sometimes a second look, then back
      wander = [rand(-0.7, 0.7), rand(-0.45, 0.35)];
      if (Math.random() < 0.4) after(rand(0.5, 0.9), () => { wander = [rand(-0.7, 0.7), rand(-0.4, 0.3)]; }, 'state');
      after(rand(1.2, 2.2), () => { wander = [0, 0]; }, 'state');
    } else if (r < 0.6) {                 // weight shift
      const d = sign();
      S.bend.v += d * 35; after(0.5, () => { S.bend.v -= d * 30; }, 'state');
    } else if (r < 0.75) {                // the hat slips, Bob bumps it back
      S.hr.v += sign() * 70; S.hatTilt.target = sign() * 5;
      after(0.55, () => { S.hop.v -= 120; S.squash.v += 0.2; S.hatTilt.target = 0; S.lift.v += 120; }, 'state');
    } else if (r < 0.87) {                // looks up at the hat
      wander = [rand(-0.2, 0.2), -1]; S.lift.v += 60;
      after(0.9, () => { wander = [0, 0]; blink(); }, 'state');
    } else {                              // checks on the user, a quick smile
      wander = [0, 0];
      after(0.2, () => { smile = 0.8; S.squash.v += 0.25; }, 'state');
      after(0.9, () => { smile = 0; }, 'state');
    }
  }
  function stretch() {
    idleSince = clock;
    S.squash.target = 0.07; S.lift.target = 12; sleepy = 0.85; pose = { ...pose, squash: 0.07, hatLift: 12 };
    after(1.0, () => { pose = { ...POSES.idle, squash: -0.03 }; S.squash.v -= 0.2; sleepy = 0; }, 'state');
    after(1.5, () => { pose = POSES.idle; blink('slow', false); }, 'state');
  }

  // ---------------------------------------------------------------- reactions
  function nod(k = 1) {
    // the head dips (body sinks, eyes and lids drop, the hat lags and bobs) and comes back up
    S.hop.v += 110 * k; S.squash.v -= 0.22 * k; S.lift.v -= 30 * k;
    gLook = [gLook[0], 0.36 * k]; dip = 0.22 * k;
    after(0.18, () => { gLook = [gLook[0], 0]; dip = 0; S.lift.v += 40 * k; }, 'gesture');
  }
  function perk() {   // ears up: eyes pop and stay wide a moment, the hat jumps, a stretch toward the user
    S.wide.target = pose.wide * 1.1; S.wide.v += 1.1; S.lift.v += 100; S.squash.v += 0.4; S.hop.v -= 70; blinkT = -1;
    after(0.55, () => { S.wide.target = pose.wide; }, 'gesture');
  }
  function aha(k = 1) {
    S.wide.v += 1.3 * k; S.lift.v += 120 * k; S.squash.v += 0.6 * k; blinkT = -1;
    if (k >= 1) launch(260, false);
  }
  function surprise() {
    S.wide.target = 1.2; S.lift.v += 220; S.joy.target = 0;
    launch(320, false); S.squash.v += 0.5;
    after(0.75, () => { S.wide.target = pose.wide; blink(); }, 'gesture');
  }
  function shake() {
    [[0, 70], [0.16, -120], [0.32, 110], [0.48, -60]].forEach(([t, v]) => after(t, () => { S.tilt.v += v; S.bend.v -= v * 0.3; }, 'gesture'));
    S.squash.v -= 0.15;
  }
  const REACTIONS = { nod: () => nod(1), perk, aha: () => aha(1), surprise, shake };

  // ---------------------------------------------------------------- hops and the celebration
  function celebrate() {
    if (reduced) { fadeT = 0; celebrating = 1.2; return; }
    if (airborne || hopsLeft > 0 || hatFree) return;
    clearTimers('celebrate');
    celebrating = 2.2;
    hopsLeft = 1;
    // a part seated: a small gather, a little hop; the hat lifts off his head, Bob glances up at it,
    // it settles back, his eyes close to ^ ^ and he sways, pleased
    S.squash.target = -0.06; S.lift.target = -4; S.bend.target = 0;
    after(0.22, () => {
      launch(720, true);
      S.lift.target = pose.hatLift;
      hatFree = true; freeT = 0; S.hy.v = -HAT_V; S.hx.v = rand(-25, 25); spinDir = sign();
      S.wide.target = 1.1;
    }, 'celebrate');
  }
  const HAT_V = 1250, HAT_FLIGHT = 2 * HAT_V / 6200;
  function caught() {
    hatFree = false;
    S.spin.target = 0; S.spin.v = -spinDir * 30;
    S.squash.v -= 0.3; S.jig.v += 0.15; S.hop.v += airborne ? 0 : 70;
    S.hy.v *= 0.3; S.wide.target = pose.wide; flinch = 0;
    after(0.12, giggle, 'celebrate');
  }
  function giggle() {   // a contented sway
    [0, 0.42].forEach((t, j) => after(t, () => { S.bend.v += (j ? -1 : 1) * 26; S.squash.v += 0.12; }, 'celebrate'));
  }
  function launch(v, counted = true) {
    if (airborne) return;
    airborne = true; if (counted) hopsLeft--;
    S.hop.v = -v;
    S.squash.target = pose.squash; S.squash.v += 1.7 * (v / 1500);  // stretch on take-off
    S.jig.v -= 0.5 * (v / 1500);
    if (counted) S.tilt.v += sign() * 40 * (v / 1500);
  }
  function land(v) {
    airborne = false;
    S.hop.x = 0; S.hop.v = 0;
    S.squash.v -= v * 0.00085;                             // squash on landing...
    S.jig.v += v * 0.0011;                                 // ...and the lobes keep wobbling
    S.bend.v += rand(-30, 30);
    if (hatFree) S.squash.target = pose.squash;              // landed first: keep watching the hat
  }

  // ---------------------------------------------------------------- audio: Bob's voice and the user's
  function follow(f, dt, attack, release) {
    const raw = clock - f.at < 0.25 ? f.raw : 0;
    const prev = f.fast;
    f.fast += (raw - f.fast) * (1 - Math.exp(-dt / (raw > f.fast ? attack : release)));
    f.slow += (raw - f.slow) * (1 - Math.exp(-dt / 0.45));
    f.quiet = f.fast < 0.06 ? f.quiet + dt : 0;
    return f.fast - prev;
  }
  function speech(dt) {
    const rise = follow(tts, dt, 0.015, 0.09);
    if (state !== 'speaking' || reduced) return;
    const onset = tts.fast - tts.slow;
    if (rise > 0 && onset > 0.08 && tts.fast > 0.14 && clock - tts.lastBeat > 0.11) {   // a syllable: a soft swell
      tts.lastBeat = clock;
      const s = clamp(onset, 0, 0.6);
      S.squash.v += 0.06 + 0.22 * s;
      if (s > 0.3) emph = 1;                                 // a stressed word: the lower lids lift a touch
    }
    if (tts.fast > 0.08) {
      if (inPause || speakRun === 0) {                       // a sentence starts: back to you, a small nod, lean in
        gLook = [0, 0];
        if (clock - pauseAt > 0.5) blink();
        S.hop.v += 55; S.squash.v -= 0.1; dip = 0.1; after(0.15, () => { dip = 0; }, 'gesture');
        gScale = 0.014;
      }
      speakRun += dt; inPause = false;
    }
    if (tts.quiet > 0.16 && !inPause && speakRun > 0.4) {   // between sentences: a breath, a blink, a glance at the bench
      inPause = true; pauseAt = clock; gScale = 0;
      blink();                                               // the glance hides inside the blink
      gLook = [rand(-0.3, 0.3), rand(0.6, 0.8)];
      after(rand(0.65, 0.95), () => { if (state === 'speaking') gLook = [0, 0]; }, 'gesture');   // and back to you
    }
    if (speakRun > nextGesture) {                            // once in a while, a slight turn of the head for a phrase
      nextGesture = speakRun + rand(2.5, 4.5);
      gTilt = sign() * rand(1.2, 2.2);
      after(rand(1.2, 2), () => { gTilt = 0; }, 'gesture');
    }
  }
  let micTalkRun = 0, nextTilt = 1.6, lastStress = 0;
  function hearing(dt) {
    const rise = follow(mic, dt, 0.03, 0.15);
    if (reduced) return;
    const talking = mic.fast > 0.08;
    const on = state === 'listening';
    if (talking) {
      if (micTalkRun === 0 && clock - mic.lastBeat > 0.8 && on) { S.wide.v += 0.5; S.lift.v += 35; S.squash.v += 0.15; } // they start: perk
      micTalkRun += dt; mic.lastBeat = clock;
      if (on) {
        // entrainment: a faint bounce with the user's stressed syllables, eyes a touch wider on the loud ones
        const onset = mic.fast - mic.slow;
        if (rise > 0 && onset > 0.07 && clock - lastStress > 0.18) { lastStress = clock; S.squash.v += 0.05 + 0.18 * clamp(onset, 0, 0.5); S.wide.v += 0.12 * clamp(onset * 3, 0, 1); }
        // and the head turns a little now and then, taking it in
        if (micTalkRun > nextTilt) { nextTilt = micTalkRun + rand(1.4, 2.6); gTilt = clamp(gTilt + sign() * rand(1, 2), -2.5, 2.5); if (Math.random() < 0.3) blink(); }
      }
    }
    if (!talking && mic.quiet > 0.3 && micTalkRun > 0.6) {   // the user paused: "mm" or "mm-hm"
      if (on && Math.random() < 0.8) { nod(0.8); if (Math.random() < 0.45) after(0.24, () => nod(0.5), 'gesture'); }
      micTalkRun = 0; nextTilt = rand(1.2, 2); after(0.6, () => { if (mic.talk < 0.2) gTilt = 0; }, 'gesture');
    }
    mic.talk = talking ? Math.min(1, mic.talk + dt * 3) : Math.max(0, mic.talk - dt);
  }

  // ---------------------------------------------------------------- per-frame
  function gaze() {
    if (state === 'thinking') return wander;
    if (clock - extAt < 1.4 && ext && state !== 'looking') return ext;
    if (state === 'looking') return ext ? [ext[0] * 0.7, Math.max(ext[1], 0.55)] : pose.look;   // down at the bench
    if (state === 'idle') return wander;
    return pose.look || wander;
  }

  function behaviours(dt) {
    if (blinkT >= 0) {
      blinkT += dt;
      if (blinkDone()) { blinkT = -1; if (doubleBlink) { doubleBlink = false; nextBlink = clock + 0.08; } }
    }
    if (clock > nextBlink && blinkT < 0) {
      blink(state === 'paused' || state === 'happy' ? 'slow' : 'normal');
      const [a, b] = state === 'thinking' ? [1.5, 3.4] : state === 'listening' ? [2.6, 5.6] : state === 'speaking' ? [1.8, 4] : [2, 5.5];
      nextBlink = clock + rand(a, b);
    }
    if (!reduced && !has('micro')) {                       // fixational micro-saccades
      after(rand(0.3, 1.0), () => {
        const m = pose.micro * (mic.talk > 0.5 ? 0.5 : 1);
        micro = [rand(-m, m), rand(-m, m) * 0.7];
      }, 'micro');
    }
    if (!reduced && !has('scan')) {                        // saccades: small looks around whatever holds attention
      after(rand(0.55, 1.5), () => {
        const a = pose.scan || 0;
        scan = Math.random() < 0.3 ? [0, 0] : [rand(-a, a), rand(-a, a) * 0.6];
      }, 'scan');
    }
    if (!reduced && !has('settle')) {                      // the hat settles on its own now and then
      after(rand(7, 13), () => { if (!airborne) { S.hr.v += rand(-22, 22); S.hy.v -= rand(20, 45); } }, 'settle');
    }
    if (timers.length) {
      const due = timers.filter((t) => t.at <= clock);
      if (due.length) { timers = timers.filter((t) => t.at > clock); due.forEach((t) => t.fn()); }
    }
  }

  function step(dt) {
    clock += dt;
    behaviours(dt);
    speech(dt);
    hearing(dt);
    if (celebrating > 0) { celebrating -= dt; if (celebrating <= 0 && !reduced) blink(); }   // the ^ ^ opens with a blink

    // gaze: eyes dart to target (+ jitter and gestures); the head follows without the jitter
    const hatDy = S.hy.x - S.hy.target;                    // < 0 while the hat is above the head
    const g = reduced ? (pose.look || [0, 0]).map((v) => v * 0.5)
      : hatFree ? [clamp((S.hx.x - S.hx.target) / 160, -0.8, 0.8), clamp(hatDy / 140, -1.1, -0.15)] : gaze();
    const sc = hatFree || reduced ? [0, 0] : scan;
    const gx = clamp(g[0] + gLook[0] + sc[0], -1.1, 1.1), gy = clamp(g[1] + gLook[1] + sc[1], -1.1, 1.1);
    const jump = Math.hypot(gx - S.headX.target, gy - S.headY.target);
    if (jump > 0.5 && Math.random() < 0.5 && !hatFree) blink();      // animators blink on big eye turns
    S.eyeX.target = gx + (reduced ? 0 : micro[0]); S.eyeY.target = gy + (reduced ? 0 : micro[1]);
    S.headX.target = gx; S.headY.target = gy;

    // body targets layered on the pose
    const speak = state === 'speaking' && !reduced ? tts.fast : 0;
    const followLook = state === 'looking' ? 3.6 : 2.2;
    swayPhase += dt * 2 * Math.PI * (state === 'thinking' ? 0.2 : 0.09);
    const sway = reduced ? 0 : state === 'thinking' ? 2.2 * Math.sin(swayPhase) : state === 'idle' ? 0.7 * Math.sin(swayPhase) : state === 'unsure' ? 0.9 * Math.sin(swayPhase) : state === 'listening' || state === 'paused' ? 0.55 * Math.sin(swayPhase) : 0;
    S.bend.target = S.headX.x * followLook + sway + gLean;
    if (hatFree && !airborne) {                            // waiting for the hat: stretch up, then brace and flinch
      const coming = S.hy.v > 0 ? clamp(1 + hatDy / 260, 0, 1) : 0;
      S.squash.target = pose.squash + 0.05 - coming * 0.11;
      S.wide.target = 1.24 - coming * 0.3;
      flinch = clamp((coming - 0.62) / 0.3, 0, 1);
    } else if (hopsLeft === 0 && !airborne) {
      S.squash.target = pose.squash + speak * 0.02;
      S.lift.target = pose.hatLift + speak * 8 + Math.max(0, -S.headY.x) * 9;
    }
    S.scale.target = pose.scale + speak * 0.02 + gScale + mic.talk * 0.012 * (state === 'listening');
    S.tilt.target = pose.tilt + gTilt + antic;

    // eyes: lids from the pose, joy (^ ^), emphasis and focus squints
    S.joy.target = state === 'happy' || (celebrating > 0 && !hatFree) ? 1 : smile;
    emph = Math.max(0, emph - dt / 0.24);
    const sq = emph * 0.16 + squint * 0.18;
    S.topL.target = Math.max(pose.top, sleepy) + emph * 0.05 + flinch * 0.42 + dip;
    S.topR.target = Math.max(pose.top + (pose.narrowR || 0), sleepy) + emph * 0.05 + flinch * 0.42 + dip;
    S.botL.target = pose.bot + sq + flinch * 0.22;
    S.botR.target = pose.bot + (pose.narrowR ? 0.08 : 0) + sq + flinch * 0.22;

    // integrate (fixed sub-steps keep the stiff springs stable)
    const n = Math.max(1, Math.ceil(dt / (1 / 240)));
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      for (const k in S) {
        if ((k === 'hop' && airborne) || (hatFree && (k === 'hx' || k === 'hy' || k === 'spin'))) continue;
        S[k].step(h);
      }
      if (hatFree) {   // ballistic
        freeT += h; S.hy.v += 6200 * h; S.hx.x += S.hx.v * h; S.hy.x += S.hy.v * h;
        S.spin.x = spinDir * 9 * Math.sin(Math.PI * clamp(freeT / HAT_FLIGHT, 0, 1));   // a little wobble in the air
      }
      if (airborne) {
        S.hop.v += 6200 * h; S.hop.x += S.hop.v * h;
        if (S.hop.x >= 0 && S.hop.v > 0) land(S.hop.v);
      }
    }
    if (reduced) for (const k in S) S[k].snap();

    // breathing: quicker in, slower out, never quite the same length twice
    breathU += dt / breathPeriod;
    if (breathU >= 1) { breathU -= 1; breathPeriod = (3.8 / pose.rate) * rand(0.85, 1.18); }
    const bw = breathU < 0.4 ? smooth(breathU / 0.4) : 1 - smooth((breathU - 0.4) / 0.6);
    const breath = reduced ? 0 : pose.breath * (bw - 0.5) * 2;

    render(dt, breath);
  }

  // where a point of the body goes: bottom-heavy squash, a bending spine, wobbling lobes, a breathing belly
  let F = null;
  function deform(x, y) {
    const u = (BY - y) / BODY_H;                      // 0 at the ground .. 1 at the top of the head
    const uc = clamp(u, 0, 1.15);
    const spread = 1 + (F.sx - 1) * (1.3 - 0.6 * uc) + F.jig * (1 - uc) * (1 - uc) + F.belly * Math.sin(Math.PI * clamp(u, 0, 1));
    return [BX + (x - BX) * spread + F.bend * uc * uc, BY - (BY - y) * F.sy - F.jig * 14 * uc];
  }
  function deformSlope(y) { const u = clamp((BY - y) / BODY_H, 0, 1.15); return Math.atan2(2 * F.bend * u, BODY_H) / DEG; }

  function render(dt, breath) {
    // the voice drives a little stretch directly, so the body moves on the syllable, not a spring's quarter-period late
    const voiced = state === 'speaking' && !reduced ? tts.fast : 0;
    const sq = S.squash.x + breath * 0.011 + voiced * 0.018;
    const sc = S.scale.x;
    F = {
      sx: sc * (1 - sq * 0.62), sy: sc * (1 + sq),
      bend: Math.tan(S.bend.x * DEG) * BODY_H,
      jig: S.jig.x, belly: breath * 0.006,
    };
    const tilt = S.tilt.x, hop = S.hop.x;
    const rigT = `translate(0 ${n2(hop)}) rotate(${n2(tilt)} ${BX} ${BY})`;
    rig.setAttribute('transform', rigT);

    // body outline
    let d = '', i = 0;
    const P = BODY_PTS;
    const pt = () => { const [x, y] = deform(P[i], P[i + 1]); i += 2; return `${n2(x)} ${n2(y)}`; };
    d = `M${pt()}`;
    while (i < P.length) d += `C${pt()} ${pt()} ${pt()}`;
    d += 'Z';
    bodyPath.setAttribute('d', d);
    bodyClipPath.setAttribute('d', d);
    bodyClipPath.setAttribute('transform', rigT);

    // eyes ride the deformed face; they dart (eye springs) while the head turns slowly (head springs)
    const ex = S.eyeX.x, ey = S.eyeY.x, hx = S.headX.x;
    const offX = ex >= 0 ? ex * 80 : ex * 135;
    const offY = ey >= 0 ? ey * 38 : ey * 36;
    const half = EYE_HALF * (1 - 0.13 * Math.abs(hx));
    const b = blinkAmount();
    const vx = S.eyeX.v * 100, vy = S.eyeY.v * 40;               // eye speed in px/s: smear along the dart
    const smearX = 1 + Math.min(0.22, Math.abs(vx) / 2600), smearY = 1 + Math.min(0.18, Math.abs(vy) / 1400);
    const joy = clamp(S.joy.x, 0, 1.2);
    const lids = [[S.topL.x, S.botL.x, 1 - 0.08 * Math.max(-hx, 0)], [S.topR.x, S.botR.x, 1 - 0.08 * Math.max(hx, 0)]];
    eyes.forEach((e, k) => {
      const [x0, y0] = [EYE_MID_X + offX + (k ? half : -half), e.base.cy + offY + b * 4];
      const [cx, cy] = deform(x0, y0);
      const uLoc = clamp((BY - y0) / BODY_H, 0, 1.15);
      const sLocal = 1 + (F.sx - 1) * (1.3 - 0.6 * uLoc);
      const top0 = lids[k][0] + (0.47 - lids[k][0]) * Math.min(joy, 1), bot = lids[k][1] + (0.47 - lids[k][1]) * Math.min(joy, 1), far = lids[k][2];
      const w = e.base.w * S.wide.x * far * sLocal * smearX, hgt = e.base.h * S.wide.x * far * F.sy * smearY / Math.sqrt(smearX);
      const minH = w * 0.26;
      const top = clamp(top0 + b * (1 - top0 - bot), 0, 1);
      let ya = -hgt / 2 + top * hgt;
      const yb = hgt / 2 - clamp(bot, 0, 1) * hgt;
      if (yb - ya < minH) ya = yb - minH;
      e.g.setAttribute('transform', `translate(${n2(cx)} ${n2(cy)}) rotate(${n2(e.base.angle + hx * 3 + deformSlope(y0))})`);
      e.rect.setAttribute('x', n2(-w / 2));
      e.rect.setAttribute('width', n2(w));
      e.rect.setAttribute('y', n2(ya));
      e.rect.setAttribute('height', n2(yb - ya));
      e.rect.setAttribute('rx', n2(Math.min(w / 2, (yb - ya) / 2)));
      const a = clamp((joy - 0.25) / 0.35, 0, 1);
      e.rect.setAttribute('opacity', n2(1 - a));
      e.arc.setAttribute('opacity', n2(a));
      if (a > 0) {   // a symmetric ^ that keeps only part of the eye's tilt
        const aw = w * 0.56, kk = joy * w * 0.42;
        e.arc.setAttribute('d', `M${n2(-aw)} ${n2(kk * 0.6)}Q0 ${n2(-kk * 1.4)} ${n2(aw)} ${n2(kk * 0.6)}`);
        e.arc.setAttribute('transform', 'rotate(13)');
      }
    });

    // where the head carries the hat: the deformed pivot, through tilt and hop, into page space
    const [ax, ay] = deform(PX, PY);
    const tr = tilt * DEG, ct = Math.cos(tr), st = Math.sin(tr);
    const wx = BX + (ax - BX) * ct - (ay - BY) * st, wy = BY + (ax - BX) * st + (ay - BY) * ct + hop;
    const rot = tilt + deformSlope(PY) * 0.85 + S.hatTilt.x;
    const rr = rot * DEG;
    const lift = S.lift.x;
    S.hx.target = wx + Math.sin(rr) * lift + hx * 12;
    S.hy.target = wy - Math.cos(rr) * lift;
    S.hr.target = rot;
    // caught: the falling hat settles back onto the head
    if (hatFree && S.hy.v > 0 && S.hy.x >= S.hy.target - 4) caught();
    // the head is solid: the hat can sink onto it but not into the eyes; a hard landing bonks the body
    if (!hatFree && S.hy.x > wy + 16) {
      S.hy.x = wy + 16;
      if (S.hy.v > 0) { if (S.hy.v > 250 && !reduced) { S.squash.v -= S.hy.v * 0.0006; S.jig.v += S.hy.v * 0.0003; } S.hy.v *= -0.3; }
    }
    const hsx = 1 + (F.sx / sc - 1) * 0.3, hsy = 1 + (F.sy / sc - 1) * 0.3;
    const hatT = `translate(${n2(S.hx.x)} ${n2(S.hy.x)}) rotate(${n2(S.hr.x)}) translate(0 -150) rotate(${n2(S.spin.x)}) translate(0 150) scale(${n2(sc * hsx * 1000) / 1000} ${n2(sc * hsy * 1000) / 1000}) translate(${-PX} ${-PY})`;
    hat.setAttribute('transform', hatT);
    // the brim's shadow on the face follows the hat and fades as it lifts
    const gap = clamp((wy - S.hy.x) / 50, 0, 1);
    const spinning = Math.min(1, Math.abs(S.spin.x - S.spin.target) / 30);
    shadow.setAttribute('transform', `${hatT} translate(0 ${n2(12 + gap * 10)})`);
    shadow.setAttribute('opacity', n2(0.13 * (1 - gap) * (1 - spinning)));

    // contact shadow only while airborne
    const air = clamp(-hop / 30, 0, 1);
    ground.setAttribute('opacity', n2(0.1 * air));
    ground.setAttribute('rx', n2(230 * (1 + hop / 700)));

    // reduced motion: state changes and celebrations fade
    if (fadeT >= 0) {
      fadeT += dt;
      const T = celebrating > 0 && reduced ? 0.8 : 0.36;
      const u = fadeT / T;
      fade = u >= 1 ? 1 : 1 - 0.45 * Math.sin(Math.PI * u) * (celebrating > 0 && reduced ? Math.abs(Math.sin(Math.PI * u * 2)) + 0.3 : 1);
      if (u >= 1) fadeT = -1;
      rig.setAttribute('opacity', n2(fade)); hat.setAttribute('opacity', n2(fade)); shadowWrap.setAttribute('opacity', n2(fade));
    }
  }

  // ---------------------------------------------------------------- loop, visibility
  let raf = 0, last = 0, onScreen = true, disposed = false, manual = false;
  function frame(t) {
    raf = 0;
    if (disposed) return;
    const dt = last ? Math.min((t - last) / 1000, 1 / 20) : 1 / 60;
    last = t;
    step(dt);
    schedule();
  }
  function schedule() {
    if (!raf && !disposed && !manual && onScreen && !document.hidden) raf = requestAnimationFrame(frame);
  }
  function pause() { if (raf) cancelAnimationFrame(raf); raf = 0; last = 0; }
  const onVis = () => (document.hidden ? pause() : schedule());
  document.addEventListener('visibilitychange', onVis);
  const io = 'IntersectionObserver' in window ? new IntersectionObserver((entries) => {
    onScreen = entries[entries.length - 1].isIntersecting;
    onScreen ? schedule() : pause();
  }) : null;
  io?.observe(svg);
  const onMotion = () => { reduced = reducedMQ.matches; if (reduced) { airborne = false; hopsLeft = 0; hatFree = false; flinch = 0; } applyPose(); };
  reducedMQ.addEventListener('change', onMotion);

  scripts.idle();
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
    speakLevel(level) { tts.raw = clamp(+level || 0, 0, 1); tts.at = clock; },
    listenLevel(level) { mic.raw = clamp(+level || 0, 0, 1); mic.at = clock; },
    react(kind) { if (!reduced && REACTIONS[kind]) REACTIONS[kind](); },
    celebrate,
    // test hook (dev.html's frame recorder): stop the clock and advance it by hand, deterministically
    _step(dt = 1 / 60) { manual = true; pause(); step(dt); },
    dispose() {
      disposed = true; pause();
      document.removeEventListener('visibilitychange', onVis);
      reducedMQ.removeEventListener('change', onMotion);
      io?.disconnect();
      svg.remove();
    },
  };
}
