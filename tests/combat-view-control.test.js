import test from 'node:test';
import assert from 'node:assert/strict';
import { isManualPlayerTurn } from '../src/render/combat-view.js';

test('manual attacker turn remains controlled by the player', () => {
  assert.equal(isManualPlayerTurn('attacker', 'attacker', false, false), true);
  assert.equal(isManualPlayerTurn('defender', 'attacker', false, false), false);
});

test('manual defender turn remains controlled by the player in both defense battles', () => {
  assert.equal(isManualPlayerTurn('defender', 'defender', false, false), true);
  assert.equal(isManualPlayerTurn('attacker', 'defender', false, false), false);
});

test('auto mode yields every side to the automatic controller until stopped', () => {
  assert.equal(isManualPlayerTurn('attacker', 'attacker', false, true), false);
  assert.equal(isManualPlayerTurn('defender', 'defender', false, true), false);
});

test('finished battles never expose a manual player turn', () => {
  assert.equal(isManualPlayerTurn('defender', 'defender', true, false), false);
});
