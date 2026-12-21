import test from 'node:test';
import assert from 'node:assert/strict';
import { computeShoreFoamMark } from '../src/render/adventure-view.js';

const horizontalCurve = {
  kind: 'C',
  p0: [-0.5, 0],
  p1: [-0.2, 0],
  p2: [0.2, 0],
  p3: [0.5, 0]
};

test('shore foam marks are deterministic for the same shoreline vertex', () => {
  const a = computeShoreFoamMark(12, 8, 0, horizontalCurve);
  const b = computeShoreFoamMark(12, 8, 0, horizontalCurve);
  assert.deepEqual(a, b);
});

test('shore foam marks are placed on the water side of land-right curves', () => {
  let mark = null;
  for (let x = 0; x < 20 && !mark; x++) {
    mark = computeShoreFoamMark(x, 8, 0, horizontalCurve);
  }
  assert.ok(mark, 'at least one deterministic mark should be produced');
  const centerY = (mark.y0 + mark.y1) / 2;
  assert.ok(centerY < 0, 'water-side offset must be above the horizontal shoreline');
  assert.ok(mark.alpha > 0 && mark.alpha < 0.3);
});

test('shore foam marks stay finite and reject invalid or degenerate curves', () => {
  const curve = {
    kind: 'C',
    p0: [-0.4, -0.2],
    p1: [-0.2, -0.1],
    p2: [0.2, 0.1],
    p3: [0.4, 0.2]
  };
  const mark = computeShoreFoamMark(4, 9, 1, curve);
  assert.ok(mark);
  for (const value of Object.values(mark)) assert.ok(Number.isFinite(value));
  assert.equal(computeShoreFoamMark(0, 0, 0, null), null);
  assert.equal(computeShoreFoamMark(0, 0, 0, {
    kind: 'C', p0: [0, 0], p1: [0, 0], p2: [0, 0], p3: [0, 0]
  }), null);
});
