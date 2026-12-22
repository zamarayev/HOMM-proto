import test from 'node:test';
import assert from 'node:assert/strict';
import { getCreatureStackTotalHp, mergeCreatureStacks, splitCreatureStack } from '../src/core/army.js';

const hp = 10;
const stack = (count, topHp = hp) => ({ creatureId: 'spearman', count, topHp });

test('merge preserves two full stacks', () => {
  const merged = mergeCreatureStacks(stack(4), stack(3), hp);
  assert.deepEqual(merged, stack(7));
  assert.equal(getCreatureStackTotalHp(merged, hp), 70);
});

test('merge preserves two damaged stacks', () => {
  const merged = mergeCreatureStacks(stack(2, 5), stack(2, 5), hp);
  assert.deepEqual(merged, stack(3, 10));
  assert.equal(getCreatureStackTotalHp(merged, hp), 30);
});

test('merge preserves damaged and healthy stacks', () => {
  const merged = mergeCreatureStacks(stack(2, 4), stack(3, 10), hp);
  assert.deepEqual(merged, stack(5, 4));
  assert.equal(getCreatureStackTotalHp(merged, hp), 44);
});

test('merge can reduce creature count when combined HP cannot sustain all units', () => {
  const merged = mergeCreatureStacks(stack(1, 1), stack(1, 1), hp);
  assert.deepEqual(merged, stack(1, 2));
  assert.equal(getCreatureStackTotalHp(merged, hp), 2);
});

test('merge accepts different stack counts and keeps source objects immutable', () => {
  const target = stack(7, 2);
  const source = stack(2, 9);
  const merged = mergeCreatureStacks(target, source, hp);
  assert.deepEqual(merged, stack(9, 1));
  assert.deepEqual(target, stack(7, 2));
  assert.deepEqual(source, stack(2, 9));
  assert.equal(getCreatureStackTotalHp(merged, hp), 81);
});

test('split preserves damaged last creature in remaining stack', () => {
  const original = stack(5, 3);
  const result = splitCreatureStack(original, hp, 2);
  assert.deepEqual(result, { remaining: stack(3, 3), split: stack(2, 10) });
  assert.equal(getCreatureStackTotalHp(result.remaining, hp) + getCreatureStackTotalHp(result.split, hp), 43);
  assert.equal(getCreatureStackTotalHp(original, hp), 43);
});

test('split handles odd counts without losing HP', () => {
  const original = stack(5, 7);
  const result = splitCreatureStack(original, hp, 2);
  assert.equal(getCreatureStackTotalHp(result.remaining, hp) + getCreatureStackTotalHp(result.split, hp), 47);
});

test('split then merge restores original aggregate HP for a range of values', () => {
  for (let count = 2; count <= 25; count++) {
    for (let topHp = 1; topHp <= hp; topHp++) {
      const original = stack(count, topHp);
      const split = splitCreatureStack(original, hp, Math.floor(count / 2));
      const merged = mergeCreatureStacks(split.remaining, split.split, hp);
      assert.equal(getCreatureStackTotalHp(merged, hp), getCreatureStackTotalHp(original, hp));
    }
  }
});

test('multiple merge/split operations preserve aggregate HP', () => {
  const parts = [stack(3, 2), stack(4, 7), stack(1, 1)];
  const before = parts.reduce((sum, part) => sum + getCreatureStackTotalHp(part, hp), 0);
  let merged = mergeCreatureStacks(parts[0], parts[1], hp);
  merged = mergeCreatureStacks(merged, parts[2], hp);
  const split = splitCreatureStack(merged, hp, Math.floor(merged.count / 2));
  assert.equal(getCreatureStackTotalHp(split.remaining, hp) + getCreatureStackTotalHp(split.split, hp), before);
});

test('invalid values and different creature IDs are rejected without mutation', () => {
  const a = stack(2, 5);
  const b = { creatureId: 'archer', count: 2, topHp: 5 };
  assert.equal(mergeCreatureStacks(a, b, hp), null);
  assert.equal(mergeCreatureStacks(a, stack(2, 0), hp), null);
  assert.equal(mergeCreatureStacks(a, stack(2, 11), hp), null);
  assert.equal(mergeCreatureStacks(a, stack(0), hp), null);
  assert.equal(mergeCreatureStacks(a, stack(2), 0), null);
  assert.equal(mergeCreatureStacks(a, stack(2), Number.NaN), null);
  assert.deepEqual(a, stack(2, 5));
  assert.equal(splitCreatureStack(a, hp, 0), null);
  assert.equal(splitCreatureStack(a, hp, 2), null);
});

test('missing topHp is treated as full health for legacy compatibility', () => {
  const legacy = { creatureId: 'spearman', count: 2 };
  assert.equal(getCreatureStackTotalHp(legacy, hp), 20);
  assert.deepEqual(mergeCreatureStacks(legacy, stack(1, 4), hp), stack(3, 4));
});

test('every valid split point preserves aggregate HP and round-trips through merge', () => {
  for (let count = 2; count <= 25; count++) {
    for (let topHp = 1; topHp <= hp; topHp++) {
      const original = stack(count, topHp);
      const originalTotal = getCreatureStackTotalHp(original, hp);
      for (let splitCount = 1; splitCount < count; splitCount++) {
        const split = splitCreatureStack(original, hp, splitCount);
        assert.ok(split, `split should succeed for count=${count}, splitCount=${splitCount}`);
        const remainingHp = getCreatureStackTotalHp(split.remaining, hp);
        const separatedHp = getCreatureStackTotalHp(split.split, hp);
        assert.equal(remainingHp + separatedHp, originalTotal);
        const merged = mergeCreatureStacks(split.remaining, split.split, hp);
        assert.deepEqual(merged, original);
      }
    }
  }
});

test('three-way merge order does not change aggregate HP or normalized stack', () => {
  const parts = [stack(3, 2), stack(4, 7), stack(2, 1)];
  const left = mergeCreatureStacks(mergeCreatureStacks(parts[0], parts[1], hp), parts[2], hp);
  const right = mergeCreatureStacks(parts[0], mergeCreatureStacks(parts[1], parts[2], hp), hp);
  assert.deepEqual(left, right);
  assert.equal(
    getCreatureStackTotalHp(left, hp),
    parts.reduce((sum, part) => sum + getCreatureStackTotalHp(part, hp), 0)
  );
});

