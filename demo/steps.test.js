const { test } = require('node:test');
const assert = require('node:assert/strict');
const steps = require('./steps.json');

test('bundled demo steps have distinct IDs, instructions, checks and scene cues', () => {
  assert.ok(steps.length > 0, 'the offline build needs at least one step');
  const ids = new Set();
  for (const step of steps) {
    for (const field of ['id', 'say', 'check']) {
      assert.equal(typeof step[field], 'string', `${field} must be text`);
      assert.ok(step[field].trim(), `${field} must not be empty`);
    }
    assert.ok(!ids.has(step.id), `duplicate step ID: ${step.id}`);
    ids.add(step.id);
    for (const field of ['part', 'action', 'shot']) {
      assert.equal(typeof step.scene?.[field], 'string', `${step.id} needs scene.${field}`);
      assert.ok(step.scene[field].trim(), `${step.id} needs scene.${field}`);
    }
    if (step.short !== undefined) {
      assert.equal(typeof step.short, 'string', `${step.id}: short must be text`);
      assert.ok(step.short.trim(), `${step.id}: short must not be empty`);
    }
  }
});

test('power steps retain full instructions and require the maker to confirm', () => {
  for (const id of ['power', 'pipower', 'motorpower']) {
    const step = steps.find(item => item.id === id);
    assert.ok(step, `missing power step: ${id}`);
    assert.match(step.check, /maker confirms/i, `${id} must rely on the maker`);
    assert.equal(step.short, undefined, `${id} must retain its full instruction`);
  }
  assert.equal(steps[0].id, 'power', 'the demo begins with power disconnected by the maker');
});
