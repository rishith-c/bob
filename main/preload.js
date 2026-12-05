// The only bridge between the page and the main process. This is the shared contract: change it only with a heads-up.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('bob', {
  platform: process.platform,
  status: () => ipcRenderer.invoke('bob:status'),               // -> { vision: bool, voice: bool } (false = simulated)
  steps: () => ipcRenderer.invoke('bob:steps'),                 // -> [{ id, say, check }]
  look: (req) => ipcRenderer.invoke('bob:look', req),           // { image: base64 jpeg | null, step: { id, say, check } } -> { seen, confident, ask?, simulated }
  twin: (req) => ipcRenderer.invoke('bob:twin', req),           // { image: base64 jpeg } -> { glb: base64 | null, source, simulated, ms }
  speak: (req) => ipcRenderer.invoke('bob:speak', req),         // { text, slow? } -> { audio: base64 mp3 | null, simulated }
  listen: (req) => ipcRenderer.invoke('bob:listen', req),       // { audio: base64 recording, mime? } -> { text: string | null, simulated }
  ask: (req) => ipcRenderer.invoke('bob:ask', req),             // { text?, image?: base64 jpeg } -> { say, phase, action?, plan?, inventory?, simulated, ms }
  track: (req) => ipcRenderer.invoke('bob:track', req),         // { data: RGBA bytes, width, height, seen } -> { seen, scale? } exact x, y, angle; no AI, call it a few times a second
  spot: (req) => ipcRenderer.invoke('bob:spot', req),           // { image, box, mmPerFrameWidth? } -> { part, say } | { part: null }: name a new thing on the bench
  boards: () => ipcRenderer.invoke('bob:boards'),               // -> [{ port, fqbn, name }]: boards on USB, as arduino-cli sees them
  flash: (req) => ipcRenderer.invoke('bob:flash', req),         // { board, file, source } -> { ok, port?, board?, reason?, line?, log }: compile and upload a step's program
  onSay: (cb) => ipcRenderer.on('bob:say', (_e, say) => cb(say)), // fires with the reply's "say" as soon as it streams in, before ask() resolves
  reset: () => ipcRenderer.invoke('bob:reset'),                 // new conversation with Bob's brain
});
