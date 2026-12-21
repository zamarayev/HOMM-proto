import test from 'node:test';
import assert from 'node:assert/strict';
import { findOwnedHero } from '../src/core/hero-selection.js';

test('selected player hero is returned when the selection is valid', () => {
  const heroes = [
    { id: 'enemy', owner: 1 },
    { id: 'player-1', owner: 0 },
    { id: 'player-2', owner: 0 }
  ];
  assert.equal(findOwnedHero(heroes, 'player-2')?.id, 'player-2');
});

test('stale selection falls back only to another hero owned by the player', () => {
  const heroes = [
    { id: 'enemy', owner: 1 },
    { id: 'player-2', owner: 0 }
  ];
  assert.equal(findOwnedHero(heroes, 'defeated-player-1')?.id, 'player-2');
  assert.equal(findOwnedHero(heroes, 'enemy')?.id, 'player-2');
});

test('no player heroes returns null instead of an enemy hero', () => {
  const heroes = [
    { id: 'enemy-1', owner: 1 },
    { id: 'enemy-2', owner: 2 }
  ];
  assert.equal(findOwnedHero(heroes, 'defeated-player-1'), null);
});

test('empty or malformed hero collections return null', () => {
  assert.equal(findOwnedHero([], 'player-1'), null);
  assert.equal(findOwnedHero(null, 'player-1'), null);
});
