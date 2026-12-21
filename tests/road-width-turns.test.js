import test from 'node:test';
import assert from 'node:assert/strict';
import { ROAD_RENDER_DEFAULTS, selectRoadTilePlan, selectBridgeTilePlan, buildConnectedLinePaths, buildRoadRenderGeometry } from '../src/render/adventure-view.js';

test('C7.3: production defaults enable accepted connected turns at 75% width', () => {
  assert.deepEqual(ROAD_RENDER_DEFAULTS, { continuousTurns: true, widthScale: 0.75 });
});

test('C7.2: road 90-degree bend uses overlapping straight strips, not a round corner tile', () => {
  const segments = [
    { x1: 0, y1: 0, x2: 1, y2: 0, length: 1 },
    { x1: 1, y1: 0, x2: 1, y2: 1, length: 1 }
  ];
  const plan = selectRoadTilePlan(segments, [], [], { continuousTurns: true, widthScale: 0.75 });
  assert.equal(plan.joints.some(j => j.key === 'road.corner_90' || j.key === 'road.corner_diag'), false);
  assert.equal(plan.spans.length, 2);
  assert.ok(plan.spans.every(s => s.drawW > 0.7), 'both spans extend through the turn after endpoint trimming');
});

test('C7.2: diagonal road bend uses the same continuous-width connection', () => {
  const segments = [
    { x1: 0, y1: 1, x2: 1, y2: 1, length: 1 },
    { x1: 1, y1: 1, x2: 2, y2: 0, length: Math.SQRT2 }
  ];
  const plan = selectRoadTilePlan(segments, [], [], { continuousTurns: true, widthScale: 0.5 });
  assert.equal(plan.joints.some(j => j.key === 'road.corner_diag'), false);
  assert.equal(plan.spans.length, 2);
  assert.ok(plan.spans[0].drawW > 0.6, 'straight span extends through the turn after endpoint trimming');
  assert.ok(plan.spans[1].drawW > Math.SQRT2, 'diagonal span extends through the turn');
});

test('C7.2: bridge bends overlap straight decks instead of drawing a circular junction tile', () => {
  const decks = [
    { kind: 'bridge', x1: 0, y1: 0, x2: 1, y2: 0, length: 1, angle: 0 },
    { kind: 'bridge', x1: 1, y1: 0, x2: 1, y2: 1, length: 1, angle: Math.PI / 2 }
  ];
  const plan = selectBridgeTilePlan(decks, { continuousTurns: true, widthScale: 0.75 });
  assert.equal(plan.junctions.length, 0);
  assert.equal(plan.spans.length, 2);
  assert.ok(plan.spans.every(s => Math.abs(s.drawW - 1.165) < 1e-9));
});

test('C7.2: bridge diagonal bend also omits its round junction tile', () => {
  const decks = [
    { kind: 'bridge', x1: 0, y1: 1, x2: 1, y2: 1, length: 1, angle: 0 },
    { kind: 'bridge', x1: 1, y1: 1, x2: 2, y2: 0, length: Math.SQRT2, angle: -Math.PI / 4 }
  ];
  const plan = selectBridgeTilePlan(decks, { continuousTurns: true, widthScale: 0.5 });
  assert.equal(plan.junctions.length, 0);
  assert.equal(plan.spans.length, 2);
  assert.ok(plan.spans.every(s => s.key === 'bridge.diagonal' || s.drawW > 1));
});

test('C7.2: legacy planner behavior remains unchanged without test options', () => {
  const segments = [
    { x1: 0, y1: 0, x2: 1, y2: 0, length: 1 },
    { x1: 1, y1: 0, x2: 1, y2: 1, length: 1 }
  ];
  const plan = selectRoadTilePlan(segments, []);
  assert.equal(plan.joints.some(j => j.key === 'road.corner_90'), true);
});

test('C7.2: 90-degree road turn is one connected polyline', () => {
  const paths = buildConnectedLinePaths([0, 0, 1, 0, 1, 0, 1, 1]);
  assert.equal(paths.length, 1);
  assert.deepEqual(paths[0], [[0, 0], [1, 0], [1, 1]]);
});

test('C7.2: 45-degree and 135-degree bends each remain a single connected path', () => {
  const bend45 = buildConnectedLinePaths([0, 0, 1, 0, 1, 0, 2, 1]);
  const bend135 = buildConnectedLinePaths([0, 0, 1, 0, 1, 0, 0, 1]);
  assert.equal(bend45.length, 1);
  assert.equal(bend45[0].length, 3);
  assert.equal(bend135.length, 1);
  assert.equal(bend135[0].length, 3);
});

test('C7.2: T junction remains three connected branches', () => {
  const paths = buildConnectedLinePaths([0, 0, 1, 0, 1, 0, 2, 0, 1, 0, 1, 1]);
  assert.equal(paths.length, 3);
  assert.ok(paths.every(path => path.length === 2));
});

test('C7.2: road surface has deterministic embedded stone detail without changing connected turns', () => {
  const segments = [
    { x1: 0, y1: 0, x2: 1, y2: 0 },
    { x1: 1, y1: 0, x2: 1, y2: 1 }
  ];
  const first = buildRoadRenderGeometry(segments);
  const second = buildRoadRenderGeometry(segments);
  assert.ok(first.stonesDark.length + first.stonesLight.length > 0);
  assert.equal(first.pebblesDark.length + first.pebblesLight.length, 0, 'subpixel pebble dots are disabled');
  const stones = [...first.stonesDark, ...first.stonesLight];
  assert.ok(stones.every(stone => Math.hypot(stone.x - 1.5, stone.y - 0.5) > 0.20), 'stone detail stays clear of the shared junction');
  assert.deepEqual(first.stonesDark, second.stonesDark);
  assert.deepEqual(first.stonesLight, second.stonesLight);
  assert.ok(first.stonesDark.every(stone => Number.isFinite(stone.x + stone.y + stone.rx + stone.ry + stone.angle)));
  assert.ok(first.stonesLight.every(stone => Number.isFinite(stone.x + stone.y + stone.rx + stone.ry + stone.angle)));
});
