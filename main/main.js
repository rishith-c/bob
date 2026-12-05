// Electron main process: runs on macOS (the app we ship) and Windows (where we develop).
// API keys live here only, read from .env. The page in web/ never sees them.
const { app, BrowserWindow, ipcMain, session, systemPreferences } = require('electron');
const path = require('path');
const fs = require('fs');

try {
  process.loadEnvFile(path.join(__dirname, '..', '.env'));
} catch (e) {
  if (e.code !== 'ENOENT') console.error('Could not read .env (save it as UTF-8):', e.message);
}
// VISION_API_KEY is the Google Gemini key used by main/vision.js.
const status = { vision: !!process.env.VISION_API_KEY, voice: !!process.env.ELEVENLABS_API_KEY };
console.log(`bob: vision ${status.vision ? 'live' : 'simulated'}, voice ${status.voice ? 'live' : 'simulated'}`);

const vision = require('./vision');
const voice = require('./voice');
const twin = require('./twin');

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    backgroundColor: '#FFFFFF',
    title: 'Bob',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false },
  });
  win.loadFile(path.join(__dirname, '..', 'web', 'index.html'));
}

app.whenReady().then(async () => {
  // Let the page use the camera and mic.
  session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => cb(permission === 'media'));
  if (process.platform === 'darwin') {
    await systemPreferences.askForMediaAccess('camera');
    await systemPreferences.askForMediaAccess('microphone');
  }

  ipcMain.handle('bob:steps', () =>
    JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'demo', 'steps.json'), 'utf8')));
  ipcMain.handle('bob:status', () => status);
  ipcMain.handle('bob:look', (_e, req) => vision.look(req));
  ipcMain.handle('bob:speak', (_e, req) => voice.speak(req));
  ipcMain.handle('bob:twin', (_e, req) => twin.build(req));

  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
