import test from 'node:test';
import assert from 'node:assert/strict';
import { buildFeatureComponents, getFeatureComponents } from '../src/render/feature-components.js';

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
