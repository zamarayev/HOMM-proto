import test from 'node:test';
import assert from 'node:assert/strict';
import { assessTownThreat } from '../src/core/ai-town-defense.js';
import { createHero, createTown, createCreatureStack, createTileMap } from '../src/data/types.js';
import { CREATURES } from '../src/data/creatures.js';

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
  const map = createTileMap(5, 3, 0);
  const town = createTown({ id: 'safe-town', owner: 1, name: 'Safe town', x: 4, y: 1 });
  const state = { day: 4, map, towns: [town], heroes: [] };

  const result = assessTownThreat(state, town, 1);

  assert.equal(result.level, 'safe');
  assert.deepEqual(result.reachableEnemyHeroIds, []);
  assert.equal(result.strongestAttackWinRate, 0);
});

test('enemy with no reachable route is not counted as a town threat', () => {
  const map = createTileMap(5, 1, 0);
  const town = createTown({ id: 'blocked-town', owner: 1, name: 'Blocked town', x: 4, y: 0 });
  const blocker = createTown({ id: 'blocking-town', owner: 1, name: 'Blocking town', x: 2, y: 0 });
  const enemy = hero('enemy-blocked', 0, 0, 0, 100);
  const state = { day: 4, map, towns: [town, blocker], heroes: [enemy] };

  const result = assessTownThreat(state, town, 1);

  assert.equal(result.level, 'safe');
  assert.deepEqual(result.reachableEnemyHeroIds, []);
});

test('defense assessment includes a friendly hero on the town tile before its garrison', () => {
  const map = createTileMap(5, 3, 0);
  const town = createTown({ id: 'guarded-town', owner: 1, name: 'Guarded town', x: 3, y: 1 });
  town.garrison[0] = createCreatureStack('spearman', 10, CREATURES.spearman.hp);
  const stationed = hero('town-hero', 1, 3, 1, 10);
  const enemy = hero('enemy', 0, 1, 1, 20);
  const state = { day: 4, map, towns: [town], heroes: [enemy, stationed] };

  const result = assessTownThreat(state, town, 1);

  assert.equal(result.stationedHeroId, 'town-hero');
  assert.equal(result.threats.length, 1);
  assert.ok(result.threats[0].defenderWinRate >= 0 && result.threats[0].defenderWinRate <= 100);
  assert.equal(result.threats[0].attackWinRate + result.threats[0].defenderWinRate, 100);
});

test('threat assessment is deterministic and does not mutate game state', () => {
  const map = createTileMap(6, 4, 0);
  const town = createTown({ id: 'deterministic-town', owner: 1, name: 'Town', x: 4, y: 2 });
  town.garrison[0] = createCreatureStack('spearman', 5, CREATURES.spearman.hp);
  const enemy = hero('enemy-z', 0, 1, 2, 25);
  const state = { day: 9, map, towns: [town], heroes: [enemy] };
  const before = structuredClone(state);

  const first = assessTownThreat(state, town, 1);
  const second = assessTownThreat(state, town, 1);

  assert.deepEqual(first, second);
  assert.deepEqual(state, before);
});

test('reachable but not imminent enemy is classified as watch rather than emergency', () => {
  const map = createTileMap(8, 1, 0);
  const town = createTown({ id: 'distant-town', owner: 1, name: 'Distant town', x: 7, y: 0 });
  const enemy = hero('enemy-distant', 0, 0, 0, 100);
  enemy.movementPoints = 0;
  enemy.movementMax = 200;
  const state = { day: 4, map, towns: [town], heroes: [enemy] };

  const result = assessTownThreat(state, town, 1);

  assert.equal(result.level, 'watch');
  assert.equal(result.threats[0].arrivalTurns, 4);
});

test('approaching enemy with no movement remaining is high threat when attack is projected to succeed', () => {
  const map = createTileMap(5, 3, 0);
  const town = createTown({ id: 'approached-town', owner: 1, name: 'Approached town', x: 3, y: 1 });
  const enemy = hero('enemy-approaching', 0, 1, 1, 100);
  enemy.movementPoints = 0;
  const state = { day: 4, map, towns: [town], heroes: [enemy] };

  const result = assessTownThreat(state, town, 1);

  assert.equal(result.level, 'high');
  assert.equal(result.threats[0].arrivalTurns, 1);
});
