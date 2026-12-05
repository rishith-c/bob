// A fresh clone must contain every self-contained model advertised to the renderer.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('the part library contains complete GLBs with accurate manifest sizes', () => {
  const root = path.resolve(__dirname, '../library');
  const manifest = require('../library/manifest.json');
  const ids = new Set();
  assert.ok(manifest.length > 0);
  for (const entry of manifest) {
    assert.ok(!ids.has(entry.id), `Duplicate part: ${entry.id}`);
    ids.add(entry.id);
    const file = path.resolve(root, entry.file);
    assert.ok(file.startsWith(root + path.sep), entry.id);
    const bytes = fs.readFileSync(file);
    assert.equal(bytes.length, entry.bytes, entry.id + ' manifest size');
    assert.ok(bytes.length < 5 * 1024 * 1024, entry.id + ' asset size limit');
    assert.equal(bytes.toString('ascii', 0, 4), 'glTF', entry.id);
    assert.equal(bytes.readUInt32LE(4), 2, entry.id + ' GLB version');
    assert.equal(bytes.readUInt32LE(8), bytes.length, entry.id + ' truncated GLB');
    let json, binarySize = 0, offset = 12;
    while (offset < bytes.length) {
      assert.ok(offset + 8 <= bytes.length, entry.id + ' chunk header');
      const size = bytes.readUInt32LE(offset), type = bytes.readUInt32LE(offset + 4);
      assert.equal(size % 4, 0, entry.id + ' chunk alignment');
      assert.ok(offset + 8 + size <= bytes.length, entry.id + ' truncated chunk');
      if (type === 0x4e4f534a) json = JSON.parse(bytes.toString('utf8', offset + 8, offset + 8 + size).trim());
      if (type === 0x004e4942) binarySize += size;
      offset += 8 + size;
    }
    assert.ok(json?.meshes?.length > 0, entry.id + ' missing geometry');
    assert.ok(json?.scenes?.length > 0, entry.id + ' missing scene');
    assert.ok(json.buffers?.length > 0, entry.id + ' missing buffers');
    for (const buffer of json.buffers) {
      assert.equal(buffer.uri, undefined, entry.id + ' external buffer');
      assert.ok(buffer.byteLength <= binarySize, entry.id + ' missing binary data');
    }
    for (const image of json.images || []) assert.equal(image.uri, undefined, entry.id + ' external texture');
  }
});
