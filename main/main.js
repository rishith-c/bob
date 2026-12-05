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

// Image helpers for Bob's eyes: send Claude a shrunk whole frame, then a full-resolution crop of the spot that matters.
const frames = {
  shrink(b64, max) {
    const img = nativeImage.createFromBuffer(Buffer.from(b64, 'base64'));
    const { width, height } = img.getSize();
    const s = max / Math.max(width, height);
    if (!width || s >= 1) return b64;
    return img.resize({ width: Math.round(width * s), height: Math.round(height * s), quality: 'best' }).toJPEG(85).toString('base64');
  },
  crop(b64, box) {
    const img = nativeImage.createFromBuffer(Buffer.from(b64, 'base64'));
    const { width, height } = img.getSize();
    if (!width) return null;
    const pad = 0.25; // keep some context around the spot
    const x0 = Math.max(0, box.x - box.w * pad), y0 = Math.max(0, box.y - box.h * pad);
    const x1 = Math.min(1, box.x + box.w * (1 + pad)), y1 = Math.min(1, box.y + box.h * (1 + pad));
    const rect = { x: Math.round(x0 * width), y: Math.round(y0 * height),
      width: Math.max(16, Math.round((x1 - x0) * width)), height: Math.max(16, Math.round((y1 - y0) * height)) };
    return frames.shrink(img.crop(rect).toJPEG(92).toString('base64'), 1568);
  },
};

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
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false },
  });
  win.loadFile(path.join(__dirname, '..', 'web', 'index.html'));
}

app.whenReady().then(async () => {
  // Dev runs (npm start) show the Bob icon in the Dock; the packaged .app gets it from build/icon.icns.
  if (process.platform === 'darwin' && process.env.BOB_NO_DOCK) app.dock.hide(); // agents testing: stay out of the Dock
  if (process.platform === 'darwin' && !app.isPackaged) app.dock.setIcon(path.join(__dirname, '..', 'build', 'icon.png'));
  // Let the page use the camera and mic.
  session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => cb(permission === 'media'));
  if (process.platform === 'darwin') {
    await systemPreferences.askForMediaAccess('camera');
    await systemPreferences.askForMediaAccess('microphone');
  }

  ipcMain.handle('bob:steps', () =>
    JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'demo', 'steps.json'), 'utf8')));
  ipcMain.handle('bob:status', () => status);
  ipcMain.handle('bob:look', async (_e, req) => (await brain.look(req, frames)) || vision.look(req));
  ipcMain.handle('bob:speak', (_e, req) => voice.speak(req));
  ipcMain.handle('bob:listen', (_e, req) => voice.listen(req));
  ipcMain.handle('bob:twin', (_e, req) => twin.build(req));
  ipcMain.handle('bob:ask', (e, req) => brain.ask(req, { onSay: (say) => { if (!e.sender.isDestroyed()) e.sender.send('bob:say', say); } }));
  ipcMain.handle('bob:reset', () => { brain.reset(); brain.warm(); });
  brain.warm();
  // Voice lane: have Bob's opening lines and the demo steps ready, so they play at once the first time.
  voice.warm([
    'Hi, I am Bob. What are we building today?',
    'What are we building today?',
    'That is the whole chassis. Check every screw yourself before you connect the battery.',
    ...(() => { try { return require('../demo/steps.json').map((s) => s.say); } catch { return []; } })(),
  ]).then((n) => n && console.log(`voice: ${n} lines ready`));

  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('before-quit', () => brain.reset()); // stop the Claude Code process
