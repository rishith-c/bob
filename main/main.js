// Electron main process: runs on macOS (the app we ship) and Windows (where we develop).
// API keys live here only, read from .env. The page in web/ never sees them.
const { app, BrowserWindow, ipcMain, nativeImage, nativeTheme, session, systemPreferences } = require('electron');
const path = require('path');
const fs = require('fs');

try {
  process.loadEnvFile(path.join(__dirname, '..', '.env'));
} catch (e) {
  if (e.code !== 'ENOENT') console.error('Could not read .env (save it as UTF-8):', e.message);
}
// VISION_API_KEY is the Google Gemini key used by main/vision.js.
const brainLive = require('./brain').available(); // Claude Code on the user's subscription sees too
const status = { vision: brainLive || !!process.env.VISION_API_KEY, voice: require('./voice').live() };
console.log(`bob: vision ${status.vision ? 'live' : 'simulated'}, voice ${status.voice ? 'live' : 'simulated'}`);

const vision = require('./vision');
const voice = require('./voice');
const twin = require('./twin');
const brain = require('./brain'); // brain lane: the user's local Claude Code
const pose = require('./pose');   // exact part position and angle from the camera pixels
const assembly = require('./assembly'); // voice lane (#17): one row per step check, for Databricks
const flash = require('./flash'); // the maker presses Upload: Bob's sketch goes onto their Arduino with arduino-cli

// Image helpers for Bob's eyes: send Claude a shrunk whole frame, then a full-resolution crop of the spot that matters.
const frames = {
  shrink(b64, max) {
    const img = nativeImage.createFromBuffer(Buffer.from(b64, 'base64'));
    const { width, height } = img.getSize();
    const s = max / Math.max(width, height);
    if (!width || s >= 1) return b64;
    return img.resize({ width: Math.round(width * s), height: Math.round(height * s), quality: 'best' }).toJPEG(85).toString('base64');
  },
  crop(b64, box, pad = 0.25) {
    const img = nativeImage.createFromBuffer(Buffer.from(b64, 'base64'));
    const { width, height } = img.getSize();
    if (!width) return null;
    // pad keeps some context around the spot
    const x0 = Math.max(0, box.x - box.w * pad), y0 = Math.max(0, box.y - box.h * pad);
    const x1 = Math.min(1, box.x + box.w * (1 + pad)), y1 = Math.min(1, box.y + box.h * (1 + pad));
    const rect = { x: Math.round(x0 * width), y: Math.round(y0 * height),
      width: Math.max(16, Math.round((x1 - x0) * width)), height: Math.max(16, Math.round((y1 - y0) * height)) };
    return frames.shrink(img.crop(rect).toJPEG(92).toString('base64'), 1568);
  },
};

// Voice lane: on a laptop without Claude Code, Bob's brain is the team's ElevenLabs Agent (main/agent.js), so he
// answers what the maker actually said instead of the demo script. Where Claude Code is signed in, nothing changes.
const agent = require('./agent');
const think = require('./connection').createThink({ brain, agent });

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 960,
    minHeight: 640,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#141414' : '#FFFFFF',
    title: 'Bob',
    ...(process.platform === 'darwin' ? { titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 20, y: 20 } } : {}),
    ...(process.platform === 'win32' ? { icon: path.join(__dirname, '..', 'build', 'icon.ico') } : {}),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, backgroundThrottling: false },
  });
  win.loadFile(path.join(__dirname, '..', 'web', 'index.html'));
}

// Bob keeps watching the bench and drawing the twin when another window covers his (a second screen, a demo with
// slides in front): without these the page stops drawing and tracking the moment it is covered.
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion,MacWebContentsOcclusion');

app.whenReady().then(async () => {
  assembly.init(app.getPath('userData'));
  // Dev runs (npm start) show the Bob icon in the Dock; the packaged .app gets it from build/icon.icns.
  if (process.platform === 'darwin' && process.env.BOB_NO_DOCK) app.dock.hide(); // agents testing: stay out of the Dock
  if (process.platform === 'darwin' && !app.isPackaged) app.dock.setIcon(path.join(__dirname, '..', 'build', 'icon.png'));
  // Let the page use the camera and mic.
  session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => cb(permission === 'media'));
  if (process.platform === 'darwin') {
    await systemPreferences.askForMediaAccess('camera');
    await systemPreferences.askForMediaAccess('microphone');
  }

  ipcMain.handle('bob:steps', async () => { await assembly.insights(1200);   // #17: what past builds say about each step
    return assembly.coach(JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'demo', 'steps.json'), 'utf8'))); });
  ipcMain.handle('bob:status', () => status);
  ipcMain.handle('bob:look', async (_e, req) => { const r = (await brain.look(req, frames)) || (await vision.look(req)); assembly.check(req, r); return r; });
  ipcMain.handle('bob:speak', (_e, req) => voice.speak(req));
  ipcMain.handle('bob:listen', (_e, req) => voice.listen(req));
  ipcMain.handle('bob:twin', (_e, req) => twin.build(req));
  ipcMain.handle('bob:ask', async (e, req) => {
    const r = await think(req, (say) => { if (!e.sender.isDestroyed()) e.sender.send('bob:say', say); });
    assembly.reply(r);
    if (r.plan?.steps?.length) { await assembly.insights(1200); r.plan.steps = assembly.coach(r.plan.steps); agent.note(assembly.brief(r.plan.steps)); }
    // Claude says what each part is and roughly where; the pixels say exactly where and at what angle; then Claude
    // looks at a full-resolution close-up of each part to settle which model it is, which face is up and its heading.
    if (r.inventory?.seen?.length && typeof req?.image === 'string') {
      try {
        const b64 = req.image.replace(/^data:image\/jpeg;base64,/, '');
        const img = nativeImage.createFromBuffer(Buffer.from(b64, 'base64'));
        const { width, height } = img.getSize();
        if (width) {
          const bmp = { data: img.toBitmap(), width, height };
          const first = pose.refine(bmp, r.inventory.seen);
          let seen = first.seen;
          const mm = first.scale?.mmPerFrameWidth;
          if (!r.simulated) {
            const crops = seen.map((p) => {
              const side = Math.max(p.w || 0.08, 0.05) * 1.5;            // fraction of the frame width, square in pixels
              const box = { x: p.x - side / 2, y: p.y - (side * width / height) / 2, w: side, h: side * width / height };
              return { id: p.id, ...(mm && p.measured ? { mm: [Math.round(p.w * mm), Math.round(p.h * mm)] } : {}), image: frames.crop(b64, { x: Math.max(0, box.x), y: Math.max(0, box.y), w: box.w, h: box.h }, 0) };
            });
            const more = await brain.detail(crops);
            if (more) seen = seen.map((p, i) => ({ ...p, ...more[i] }));
          }
          Object.assign(r.inventory, pose.refine(bmp, seen));
          const mat = pose.surface(bmp);                                // the real mat's outline: the twin's mat takes its size and place
          if (mat && r.inventory.scale) {
            const { c, ...outline } = mat;                              // toBitmap is BGRA: the twin gets the table's colour as RGB
            r.inventory.scale.surface = { ...outline, rgb: [c[2], c[1], c[0]] };
          }
        }
      } catch (err) { console.warn('pose: could not measure the frame:', err.message); }
    }
    return r;
  });
  // Live tracking, no AI: { data (RGBA bytes), width, height, seen } -> { seen, scale? } with fresh x, y, angle.
  ipcMain.handle('bob:track', (_e, req) => {
    const { data, width, height, seen } = req || {};
    if (!data || !Number.isInteger(width) || !Number.isInteger(height) || data.byteLength !== width * height * 4 ||
        !Array.isArray(seen) || seen.length > 40) return { seen: Array.isArray(seen) ? seen : [] };
    return pose.refine({ data, width, height }, seen);
  });
  // Something new on the bench (the tracker's watcher found it): Claude names it from a full-resolution close-up,
  // the pixels give its exact pose. { image (full frame), box { x, y, w, h } } -> { part, say } or { part: null }.
  ipcMain.handle('bob:spot', async (_e, req) => {
    try {
      const b = req?.box;
      if (typeof req?.image !== 'string' || !b || ![b.x, b.y, b.w, b.h].every(Number.isFinite)) return { part: null };
      const b64 = req.image.replace(/^data:image\/jpeg;base64,/, '');
      const img = nativeImage.createFromBuffer(Buffer.from(b64, 'base64'));
      const { width, height } = img.getSize();
      if (!width) return { part: null };
      const bmp = { data: img.toBitmap(), width, height };
      const rough = { id: 'new', x: b.x, y: b.y, w: Math.max(b.w, b.h), h: Math.min(b.w, b.h), angle: 0 };
      const m = pose.refine(bmp, [rough]).seen[0];
      const side = Math.max(m.w || 0.08, 0.05) * 1.5, tall = side * width / height;
      const mm = Number.isFinite(req.mmPerFrameWidth) && m.measured ? [Math.round(m.w * req.mmPerFrameWidth), Math.round(m.h * req.mmPerFrameWidth)] : null;
      const found = await brain.spot({ ...(mm ? { mm } : {}), image: frames.crop(b64, { x: Math.max(0, m.x - side / 2), y: Math.max(0, m.y - tall / 2), w: side, h: tall }, 0) });
      if (!found) return { part: null };
      const { say, ...what } = found;
      return { part: pose.refine(bmp, [{ ...m, ...what }]).seen[0], say };
    } catch (err) { console.warn('spot:', err.message); return { part: null }; }
  });
  // Upload the program Bob wrote for a step. Only ever called from the Upload button the maker pressed.
  ipcMain.handle('bob:boards', () => flash.boards());
  ipcMain.handle('bob:flash', (_e, req) => flash.flash(req));
  ipcMain.handle('bob:reset', () => { assembly.reset(); brain.reset(); brain.warm(); agent.reset(); if (!brain.available()) agent.warm(); });
  brain.warm();
  if (!brain.available()) agent.warm();         // voice lane: the ElevenLabs brain, connected before the first question
  // Voice lane: have Bob's opening lines and the demo steps ready, so they play at once the first time.
  voice.warm([
    'Hi, I’m Bob. What are we building today?',
    'What are we building today?',
    'That was the last step. When you’re done testing, switch off the motor power first, then the board.',
    ...(() => { try { return require('../demo/steps.json').flatMap((s) => [s.say, s.short].filter(Boolean)); } catch { return []; } })(),   // short forms too: hints shrink offline
  ]).then((n) => n && console.log(`voice: ${n} lines ready`));

  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('before-quit', () => { brain.reset(); assembly.flush(); }); // stop the Claude Code process
