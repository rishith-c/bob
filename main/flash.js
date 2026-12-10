// Bob puts a program on the maker's board: the maker presses Upload, this compiles the sketch Bob wrote and sends
// it over USB with arduino-cli. Nothing here runs on its own: every call comes from a button the maker pressed.
// The program text only ever goes into a file; it never reaches a command line.
const { execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const BOARDS = ['esp32:esp32:esp32', 'arduino:avr:uno', 'arduino:avr:mega', 'arduino:renesas_uno:minima', 'arduino:renesas_uno:unor4wifi'];
const AVR = ['arduino:avr:mega', 'arduino:avr:uno'];  // a clone with a plain USB serial chip does not say which it is
const USB_PORT = /usbmodem|usbserial|wchusbserial|SLAB_USBtoUART|ttyACM|ttyUSB|^COM\d+$/i;

// arduino-cli is looked up on PATH, then where each platform's installers put it (an app started from the Dock
// or Finder gets a short PATH without Homebrew).
function findCli(env = process.env, platform = process.platform, exists = fs.existsSync) {
  const win = platform === 'win32';
  const name = win ? 'arduino-cli.exe' : 'arduino-cli';
  const join = win ? path.win32.join : path.posix.join;
  const dirs = String(env.PATH || env.Path || '').split(win ? ';' : ':').filter(Boolean);
  if (win) dirs.push(...[env.LOCALAPPDATA && join(env.LOCALAPPDATA, 'Programs', 'Arduino CLI'), env.ProgramFiles && join(env.ProgramFiles, 'Arduino CLI')].filter(Boolean));
  else if (platform === 'darwin') dirs.push('/opt/homebrew/bin', '/usr/local/bin');
  else dirs.push('/usr/local/bin', '/usr/bin', env.HOME ? join(env.HOME, '.local', 'bin') : '', env.HOME ? join(env.HOME, 'bin') : '');
  for (const d of dirs) { if (d && exists(join(d, name))) return join(d, name); }
  return null;
}

function run(file, args, timeout, exec = execFile) {
  return new Promise((done) => {
    exec(file, args, { timeout, maxBuffer: 4 * 1024 * 1024, windowsHide: true }, (err, stdout, stderr) =>
      done({ code: err ? (typeof err.code === 'number' ? err.code : 1) : 0, timedOut: !!err?.killed, out: String(stdout || ''), err: String(stderr || '') }));
  });
}

// -> [{ port, fqbn, name }]: every serial port, with the board arduino-cli recognised on it (fqbn null when unknown).
async function boards({ exec, cli = findCli() } = {}) {
  if (!cli) return [];
  const r = await run(cli, ['board', 'list', '--format', 'json'], 15000, exec);
  let list;
  try { list = JSON.parse(r.out); } catch { return []; }
  list = Array.isArray(list) ? list : list?.detected_ports;                 // arduino-cli 0.x: a list; 1.x: { detected_ports }
  if (!Array.isArray(list)) return [];
  return list.map((d) => {
    const b = (d.matching_boards || d.boards || [])[0] || {};
    return { port: d.port?.address || d.address || null, fqbn: b.fqbn || b.FQBN || null, name: b.name || null };
  }).filter((d) => typeof d.port === 'string' && d.port);
}

// The port to upload to: the one whose board matches, else a single recognised Arduino of another kind (compiled for
// what is really plugged in), else the only USB serial port. Two unknown ports: no guess.
function pick(list, board) {
  const same = list.find((d) => d.fqbn === board);
  if (same) return { port: same.port, board };
  const known = list.filter((d) => BOARDS.includes(d.fqbn));
  if (known.length === 1) return { port: known[0].port, board: known[0].fqbn };
  const usb = list.filter((d) => USB_PORT.test(d.port.split(/[\\/]/).pop()));
  return usb.length === 1 ? { port: usb[0].port, board, guessed: true } : null;
}

// The one line of a failed build worth saying out loud: "line 5: 'pos' was not declared in this scope".
function errorLine(log) {
  const lines = String(log).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const hit = lines.find((l) => /\berror:/i.test(l)) || lines.find((l) => /not responding|not in sync|can't open device|permission denied|no device found|timed? ?out|not found/i.test(l));
  if (!hit) return '';
  const m = /:(\d+):\d+:\s*(?:fatal )?error:\s*(.+)$/i.exec(hit);
  return (m ? `Line ${m[1]}: ${m[2]}` : hit.replace(/^.*?error:\s*/i, '')).slice(0, 200);
}

// flash({ board, file, source }) -> { ok, port?, board?, reason?, line?, log }
// reason: 'copy' (not an Arduino: the maker copies it), 'bad-request', 'no-cli', 'no-board', 'compile', 'upload', 'timeout'.
async function flash(req, { exec, cli = findCli(), tmp = os.tmpdir() } = {}) {
  const { board, file, source } = req || {};
  if (board === 'raspberry-pi') return { ok: false, reason: 'copy', log: '' };
  if (!BOARDS.includes(board) || typeof file !== 'string' || !/^[\w.-]{1,40}$/.test(file) ||
      typeof source !== 'string' || !source.trim() || source.length > 6000) return { ok: false, reason: 'bad-request', log: '' };
  if (!cli) return { ok: false, reason: 'no-cli', log: '' };
  const found = pick(await boards({ exec, cli }), board);
  if (!found) return { ok: false, reason: 'no-board', log: '' };
  const target = { port: found.port, board: found.board };
  // arduino-cli wants the sketch in a folder of the same name
  const name = file.replace(/\.[^.]*$/, '').replace(/[^\w-]/g, '_').replace(/^[^A-Za-z0-9]+/, '') || 'sketch';
  const root = fs.mkdtempSync(path.join(tmp, 'bob-sketch-'));
  try { return await upload(root); } finally { fs.rmSync(root, { recursive: true, force: true }); }

  async function upload(root) {
  const dir = path.join(root, name);
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, `${name}.ino`), source);
  const limit = target.board.startsWith('esp32') ? 240000 : 90000;   // an ESP32 build is much bigger than an AVR one
  let r = await run(cli, ['compile', '--fqbn', target.board, '--upload', '-p', target.port, dir], limit, exec);
  let built = /Sketch uses|bytes of program storage/i.test(r.out + r.err);     // it compiled: the USB link is what failed
  // An unnamed USB serial port that refused the upload may be the other AVR board (a Mega clone planned as an Uno, or
  // the reverse): try that once before giving up.
  const other = AVR.find((b) => b !== target.board);
  if (r.code !== 0 && built && !r.timedOut && found.guessed && AVR.includes(target.board)) {
    const again = await run(cli, ['compile', '--fqbn', other, '--upload', '-p', target.port, dir], 90000, exec);
    if (again.code === 0) { r = again; target.board = other; }
  }
  const log = (r.out + '\n' + r.err).trim().slice(-1200);
  if (r.code === 0) return { ok: true, ...target, log };
  return { ok: false, ...target, reason: r.timedOut ? 'timeout' : built ? 'upload' : 'compile', line: errorLine(r.err + '\n' + r.out), log };
  }
}

module.exports = { boards, flash, _internal: { findCli, pick, errorLine, BOARDS } };
