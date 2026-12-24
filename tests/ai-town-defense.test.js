import test from 'node:test';
import assert from 'node:assert/strict';
import { assessTownRecoverability, assessTownThreat, chooseTownDefenseAssignment, chooseTownDefenseFallback } from '../src/core/ai-town-defense.js';
import { createHero, createTown, createCreatureStack, createTileMap } from '../src/data/types.js';
import { CREATURES } from '../src/data/creatures.js';
import { findPath } from '../src/core/pathfinding.js';
import { getAdventureBlockers } from '../src/core/adventure.js';

function hero(id, owner, x, y, count = 20) {
  const value = createHero({ id, name: id, owner, x, y, attack: 2, defense: 2 });
  value.army[0] = createCreatureStack('spearman', count, CREATURES.spearman.hp);
  return value;
}

test('owned town without defenders is critical when a reachable enemy can attack this turn', () => {
  const map = createTileMap(5, 3, 0);
  const town = createTown({ id: 'weak-town', owner: 1, name: 'Weak town', x: 3, y: 1 });
  const enemy = hero('enemy-near', 0, 1, 1, 100);
  const state = { day: 4, map, towns: [town], heroes: [enemy] };

  const result = assessTownThreat(state, town, 1);

  assert.equal(result.level, 'critical');
  assert.deepEqual(result.reachableEnemyHeroIds, ['enemy-near']);
  assert.equal(result.threats[0].arrivalTurns, 0);
  assert.equal(result.threats[0].attackWinRate, 100);
  assert.equal(result.stationedHeroId, null);
});

test('safe town has no threat and does not invent a distance-only enemy', () => {
  const map = createTileMap(5, 3, 0);¶»§q«^