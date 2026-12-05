// Run on macOS after electron-builder --mac --universal --dir.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');

if (process.platform !== 'darwin') throw Error('The Mac archive must be created on macOS to preserve app metadata.');
const app = path.resolve('dist/mac-universal/Bob.app');
const zip = path.resolve('dist/Bob-mac-universal.zip');
const executable = path.join(app, 'Contents/MacOS/Bob');
execFileSync('lipo', ['-verify_arch', 'x86_64', 'arm64', executable], { stdio: 'inherit' });
execFileSync(process.execPath, [path.join(__dirname, 'release-check.cjs'), path.join(app, 'Contents/Resources/app.asar')], { stdio: 'inherit' });
execFileSync('ditto', ['-c', '-k', '--sequesterRsrc', '--keepParent', app, zip], { stdio: 'inherit' });
const hash = crypto.createHash('sha256').update(fs.readFileSync(zip)).digest('hex');
fs.writeFileSync(zip + '.sha256', hash + '  ' + path.basename(zip) + '\n');
fs.writeFileSync(path.resolve('dist/READ-ME.txt'), [
  'Bob — unsigned Mac demo build (Apple Silicon and Intel)',
  'Unzip Bob-mac-universal.zip and move Bob.app to Applications.',
  'This hackathon build is unsigned and is not notarized. Use macOS Open / Open Anyway if prompted.',
  'Allow camera and microphone access when you choose to use them.',
  'Try sample build runs with no camera or provider keys. It is explicitly labeled Demo mode.',
  'Live Claude vision requires a working local Claude Code login. Gemini is an optional fallback.',
  'Shared voice/Agent access requires the team GitHub login; provider keys never ship in this archive.',
  'The maker confirms power isolation. Camera checks cannot establish electrical safety.',
  'CI verified tests, both executable architectures, and every packaged part model.',
  'A hosted build is not a physical camera or microphone acceptance test.',
  'Source commit: ' + (process.env.GITHUB_SHA || 'local'),
].join('\n') + '\n');
console.log('Created ' + path.basename(zip));
