import test from 'node:test';
import assert from 'node:assert/strict';
import { buildFeatureComponents, getFeatureComponents, getMountainFrameIndex, MOUNTAIN_FRAME_FAMILIES, buildForestPlacements, getVisibleFeatureCells, getForestCanvasCache } from '../src/render/feature-components.js';

test('groups orthogonally adjacent features into one component', () => {
  const features = [1, 1, 0, 1, 1, 0];
  const groups = buildFeatureComponents(features, 3, 2);
  assert.equal(groups.length, 1);
  assert.deepEqual(groups[0].cells, [0, 1, 3, 4]);
  assert.deepEqual([groups[0].minX, groups[0].minY, groups[0].maxX, groups[0].maxY], [0, 0, 1, 1]);
});

test('does not connect diagonal cells or mix snowy and normal features', () => {
  const groups = buildFeatureComponents([1, 0, 2, 0, 1, 0, 0, 0, 2], 3, 3);
  assert.deepEqual(groups.map(group => [group.feature, group.cells]), [[1, [0]], [2, [2]], [1, [4]], [2, [8]]]);
});

test('keeps different feature families and disconnected islands separate', () => {
  const groups = buildFeatureComponents([3, 3, 0, 4, 4, 0, 3, 0, 4], 3, 3);
  assert.deepEqual(groups.map(group => group.feature), [3, 4, 3, 4]);
});

test('caches topology for an unchanged feature array and dimensions', () => {
  const features = [1, 1, 0, 0];
  const first = getFeatureComponents(features, 2, 2);
  const second = getFeatureComponents(features, 2, 2);
  assert.equal(first, second);
  assert.notEqual(first, getFeatureComponents(features, 1, 4));
});


test('mountain atlas declares all 16 frames exactly once in explicit visual families', () => {
  const frames = Object.values(MOUNTAIN_FRAME_FAMILIES).flat();
  assert.equal(frames.length, 16);
  assert.deepEqual([...frames].sort((a, b) => a - b), Array.from({ length: 16 }, (_, i) => i));
});

test('mountain frame selection covers every 4-way neighborhood mask deterministically', () => {
  const coords = [[1, 0], [2, 1], [1, 2], [0, 1]];
  const features = new Array(9).fill(0);
  features[4] = 3;
  for (let mask = 0; mask < 16; mask++) {
    features.fill(0);
    features[4] = 3;
    for (let bit = 0; bit < 4; bit++) {
      if (mask & (1 << bit)) {
        const [x, y] = coords[bit];
        features[y * 3 + x] = 3;
      }
    }
    const frame = getMountainFrameIndex(features, 3, 3, 4);
    assert.ok(Number.isInteger(frame) && frame >= 0 && frame < 16, `mask=${mask} frame=${frame}`);
    assert.equal(getMountainFrameIndex(features, 3, 3, 4), frame);
    const degree = mask.toString(2).replace(/0/g, '').length;
    if (degree === 1) {
      const family = (mask & 10) ? MOUNTAIN_FRAME_FAMILIES.horizontal : MOUNTAIN_FRAME_FAMILIES.vertical;
      assert.ok(family.includes(frame));
    } else if (degree === 2 && mask === 10) {
      assert.ok(MOUNTAIN_FRAME_FAMILIES.horizontal.includes(frame));
    } else if (degree === 2 && mask === 5) {
      assert.ok(MOUNTAIN_FRAME_FAMILIES.vertical.includes(frame));
    } else if (degree === 2) {
      assert.ok(MOUNTAIN_FRAME_FAMILIES.corner.includes(frame));
    } else {
      assert.ok(MOUNTAIN_FRAME_FAMILIES.core.includes(frame));
    }
  }
});

test('mountain frame selection does not connect normal and snowy feature IDs or cross map edges', () => {
  const features = [0, 4, 0, 3, 3, 4, 0, 3, 0];
  const normalCenter = getMountainFrameIndex(features, 3, 3, 4);
  assert.ok(MOUNTAIN_FRAME_FAMILIES.corner.includes(normalCenter));
  const isolatedSnow = getMountainFrameIndex(features, 3, 3, 1);
  assert.ok(MOUNTAIN_FRAME_FAMILIES.core.includes(isolatedSnow));
  assert.equal(getMountainFrameIndex(features, 3, 3, -1), 0);
  assert.equal(getMountainFrameIndex(features, 3, 3, 99), 0);
});

test('forest placements are deterministic, varied, and sorted by ground anchor', () => {
  const features = [1, 1, 1, 0, 1, 1, 0, 0, 1];
  const group = buildFeatureComponents(features, 3, 3)[0];
  const first = buildForestPlacements(features, 3, group);
  const second = buildForestPlacements(features, 3, group);
  assert.deepEqual(first, second);
  assert.ok(first.length >= group.cells.length);
  assert.ok(first.some(item => item.frame === 7), 'some cells add low undergrowth');
  for (const item of first) {
    assert.ok(Number.isInteger(item.frame) && item.frame >= 0 && item.frame < 8);
    assert.ok(Number.isFinite(item.x) && Number.isFinite(item.y) && item.size > 0);
  }
  for (let i = 1; i < first.length; i++) {
    assert.ok(first[i - 1].anchorY <= first[i].anchorY);
  }
});

test('forest placements do not mutate map feature data', () => {
  const features = [1, 1, 0, 1];
  const before = [...features];
  const group = buildFeatureComponents(features, 2, 2)[0];
  buildForestPlacements(features, 2, group);
  assert.deepEqual(features, before);
});

test('viewport culling checks only the expanded visible rectangle of a large component', () => {
  const features = new Array(100).fill(1);
  const group = buildFeatureComponents(features, 10, 10)[0];

  const visible = getVisibleFeatureCells(group, 10, 3, 2, 6, 5);
  assert.deepEqual(visible, [
    23, 24, 25, 26,
    33, 34, 35, 36,
    43, 44, 45, 46,
    53, 54, 55, 56
  ]);
  assert.equal(visible.length, 16);
  assert.equal(getVisibleFeatureCells(group, 10, 10, 0, 12, 4).length, 0);
});


test('forest canvas cache rasterizes visible trees once and reuses the image while panning within the same cells', () => {
  const savedDocument = globalThis.document;
  const created = [];
  let frameDraws = 0;
  globalThis.document = {
    createElement(tag) {
      assert.equal(tag, 'canvas');
      const ctx = {
        drawImage() {}, fill() {}, beginPath() {}, ellipse() {},
        set fillStyle(value) {}
      };
      const canvas = { width: 0, height: 0, getContext: () => ctx };
      created.push(canvas);
      return canvas;
    }
  };
  try {
    const features = new Array(100).fill(0);
    [22, 23, 32, 33].forEach(index => { features[index] = 1; });
    const group = buildFeatureComponents(features, 10, 10)[0];
    const atlas = { ready: true, drawFrame() { frameDraws++; return true; } };
    const map = { width: 10, height: 10, features };
    const first = getForestCanvasCache(group, [22, 23, 32, 33], map, 48, false, atlas);
    assert.ok(first);
    assert.equal(created.length, 1);
    assert.ok(frameDraws >= 4);

    const drawsAfterBuild = frameDraws;
    const reused = getForestCanvasCache(group, [22, 23, 32, 33], map, 48, false, atlas);
    assert.equal(reused, first);
    assert.equal(created.length, 1);
    assert.equal(frameDraws, drawsAfterBuild);

    const changedCells = getForestCanvasCache(group, [22, 23, 32], map, 48, false, atlas);
    assert.ok(changedCells);
    assert.notEqual(changedCells, first);
    assert.equal(created.length, 2);

    const changedZoom = getForestCanvasCache(group, [22, 23, 32], map, 52, false, atlas);
    assert.ok(changedZoom);
    assert.notEqual(changedZoom, changedCells);
    assert.equal(created.length, 3);
  } finally {
    globalThis.document = savedDocument;
  }
});
