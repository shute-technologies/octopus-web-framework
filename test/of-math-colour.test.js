// QA-11b and QA-12 (octopus 2.1.1): OFVector2.left()/right() were swapped and wrong, and OFColor.fromObject truncated 0..1 channels.
const test = require('node:test');
const assert = require('node:assert/strict');
const { OFVector2, OFColor } = require('../lib/index.js');

test('QA-11b: OFVector2.left() is (-1, 0) and right() is (1, 0)', () => {
  const left = OFVector2.left();
  const right = OFVector2.right();
  assert.deepEqual([left.x, left.y], [-1, 0]);
  assert.deepEqual([right.x, right.y], [1, 0]);
});

test('QA-12: OFColor.fromObject keeps fractional channels as numbers', () => {
  const c = OFColor.fromObject({ r: 0.1, g: 0.5, b: 0.25, a: 1 });
  assert.deepEqual([c.r, c.g, c.b, c.a], [0.1, 0.5, 0.25, 1]);
  const s = OFColor.fromObject({ r: '0.75', g: 0, b: 1, a: '1' });
  assert.deepEqual([s.r, s.g, s.b, s.a], [0.75, 0, 1, 1]);
});
