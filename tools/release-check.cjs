// Validate the shipped archive, not just the source checkout. Works on Mac and Windows.
const assert = require('node:assert/strict');
const path = require('node:path');
const asar = require('@electron/asar');

const archive = process.argv[2];
if (!archive) throw Error('Usage: node tools/release-check.cjs <app.asar>');
const files = asar.listPackage(archive).map(f => f.replaceAll('\\', '/'));
assert.ok(!files.some(f => /\/(?:\.env(?:\..*)?)$/.test(f)), 'Environment files must not ship');
assert.ok(!files.some(f => f.startsWith('/library/src/')), 'Library build scripts must not ship');
const read = file => asar.extractFile(archive, path.join(...file.split('/')));
const manifest = JSON.parse(read('library/manifest.json').toString('utf8'));
assert.ok(Array.isArray(manifest) && manifest.length > 0, 'Part manifest is missing');
for (const part of manifest) {
  const model = read('library/' + part.file);
  assert.equal(model.length, part.bytes, part.id + ': packaged size differs');
  assert.equal(model.toString('ascii', 0, 4), 'glTF', part.id + ': invalid GLB');
  assert.equal(model.readUInt32LE(8), model.length, part.id + ': truncated GLB');
}
console.log(JSON.stringify({ models: manifest.length, modelBytesVerified: true, environmentFilesExcluded: true, buildScriptsExcluded: true }));
