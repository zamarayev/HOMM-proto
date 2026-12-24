import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clearTownExcursionReturn,
  getTownExcursionReturn,
  setTownExcursionReturn
} from '../src/core/ai-task-persistence.js';

test('unfinished town excursions survive a JSON save/load round trip', () => {
  const state = {};
  assert.equal(setTownExcursionReturn(state, 'hero-1', {
    townId: 'home-town', resourceId: 'resource-7', createdDay: 12
  }), true);
  const restored = JSON.parse(JSON.stringify(state));
  assert.deepEqual(getTownExcursionReturn(restored, 'hero-1'), {
    townId: 'home-town', resourceId: 'resource-7', createdDay: 12
  });
  assert.equal(clearTownExcursionReturn(restored, 'hero-1'), true);
  assert.equal(getTownExcursionReturn(restored, 'hero-1'), null);
  assert.equal(Object.hasOwn(restored, 'aiTownExcursionReturns'), false);
});

test('invalid excursion records are rejected and missing heroes remain isolated', () => {
  const state = {};
  assert.equal(setTownExcursionReturn(state, 'hero-1', { townId: 'home-town' }), false);
  assert.equal(getTownExcursionReturn(state, 'hero-2'), null);
});

test('strategic objective commitments survive a JSON save/load round trip', async () => {
  const {
    getAiObjectiveCommitments,
    setAiObjectiveCommitment,
    clearAiObjectiveCommitment
  } = await import('../src/core/ai-task-persistence.js');
  const state = {};
  assert.equal(setAiObjectiveCommitment(state, 'hero-1', {
    key: 'mine:mine-7', startedDay: 6, initialDistance: 20,
¶»§q«^