import test from 'node:test';
import assert from 'node:assert/strict';
import { assessMineThreat, chooseMineDefenseAssignment } from '../src/core/ai-mine-defense.js';
import { createHero, createResourcePool, createCreatureStack, createTileMap } from '../src/data/types.js';
import { CREATURES } from '../src/data/creatures.js';

function hero(id, owner, x, y, count = 20) {
  const value = createHero({ id, name: id, owner, x, y, attack: 2, defense: 2 });
  value.army[0] = createCreatureStack('spearman', count, CREATURES.spearman.hp);
  return value;
}

function stateWithMine({ mineX = 4, enemyX = 1, enemyCount = 100, enemyMovement = 1500, defenderX = null } = {}) {
  const map = createTileMap(8, 3, 0);
  const mine = { type: 'mine', id: 'owned-ore', x: mineX, y: 1, resource: 'ore', owner: 1, dailyIncome: 2 };
  map.objects.push(mine);
  const enemy = hero('enemy', 0, enemyX, 1, enemyCount);
  enemy.movementPoints = enemyMovement;
  const heroes = [enemy];
  if (defenderX !== null) heroes.push(hero('friendly-stationed', 1, mineX, 1, 10));
  const defender = hero('available-defender', 1, defenderX ?? 1, 0, 100);
  return {
    day: 3,
    map,
    heroes: [...heroes, defender],
    towns: [],
    players: [
      { id: 0, resources: createResourcePool() },
      { id: 1, resources: createResourcePool({ gold: 1000 }) }
    ],
    mine,
    enemy,
    defender
  };
}

test('undefended owned mine is critical when a reachable enemy can arrive this turn', () => {
  const fixture = stateWithMine({ enemyX: 3, enemyMovement: 1500 });
  const result = assessMineThreat(fixture, fixture.mine, 1);
  assert.equal(result.level, 'high');
  assert.equal(result.threats[0].arrivalTurns, 1);
  assert.equal(result.threats[0].attackWinRate, 100);
  assert.deepEqual(result.stationedHeroIds, []);
});

test('undefended mine threat bands distinguish next turn and two turns', () => {
  const high = stateWithMine({ mineX: 6, enemyX: 5, enemyMovement: 0 });
  assert.equal(assessMineThreat(high, high.mine, 1).level, 'high');

  const watch = stateWithMine({ mineX: 6, enemyX: 4, enemyMovement: 0 });
  watch.enemy.movementMax = 100;
  assert.equal(assessMineThreat(watch, watch.mine, 1).level, 'watch');
});

test('unreachable enemy does not create a mine threat', () => {
  const map = createTileMap(5, 1, 0);
  const mine = { type: 'mine', id: 'blocked-mine', x: 4, y: 0, resource: 'ore', owner: 1 };
  map.objects.push(mine);
  const blocker = { type: 'mine', id: 'blocking-mine', x: 2, y: 0, resource: 'gold', owner: 1 };
  map.objects.push(blocker);
  const enemy = hero('blocked-enemy', 0, 0, 0, 100);
  const state = { map, heroes: [enemy], towns: [] };
  const result = assessMineThreat(state, mine, 1);
  assert.equal(result.level, 'safe');
  assert.deepEqual(result.threats, []);
});

test('mine defense assessment uses only heroes stationed on the mine tile', () => {
  const fixture = stateWithMine({ enemyX: 2, enemyMovement: 0, defenderX: 4 });
  const result = assessMineThreat(fixture, fixture.mine, 1);
  assert.deepEqual(result.stationedHeroIds, ['friendly-stationed']);
  assert.equal(result.threats.length, 1);
  assert.ok(result.threats[0].attackWinRate >= 0 && result.threats[0].attackWinRate <= 100);
});

test('mine threat assessment is deterministic and does not mutate game state', () => {
  const fixture = stateWithMine({ enemyX: 2, enemyMovement: 0 });
  const before = structuredClone({ map: fixture.map, heroes: fixture.heroes, towns: fixture.towns });
  const first = assessMineThreat(fixture, fixture.mine, 1);
  const second = assessMineThreat(fixture, fixture.mine, 1);
  assert.deepEqual(first, second);
  assert.deepEqual({ map: fixture.map, heroes: fixture.heroes, towns: fixture.towns }, before);
});

test('hero is assigned only when it can arrive strictly before the enemy and improve defense', () => {
  const fixture = stateWithMine({ mineX: 4, enemyX: 3, enemyMovement: 0 });
  fixture.defender.x = 3;
  fixture.defender.y = 0;
  fixture.defender.army[0].count = 300;
  fixture.defender.movementPoints = 1500;

  const assignment = chooseMineDefenseAssignment(fixture, fixture.defender, 1);
  assert.ok(assignment);
  assert.equal(assignment.mine.id, fixture.mine.id);
  assert.equal(assignment.arrivalTurns, 0);
  assert.ok(assignment.improvement >= 15);
});

test('hero can reinforce a mine before the enemy next turn when it has finished moving', () => {
  const fixture = stateWithMine({ mineX: 4, enemyX: 3, enemyMovement: 1500 });
  fixture.defender.x = 1;
  fixture.defender.y = 0;
  const assignment = chooseMineDefenseAssignment(fixture, fixture.defender, 1);
  assert.ok(assignment);
  assert.equal(assignment.mine.id, fixture.mine.id);
  assert.equal(assignment.arrivalTurns, 0);
});

test('mine assignment respects turn-local reservations', () => {
  const fixture = stateWithMine({ mineX: 4, enemyX: 3, enemyMovement: 0 });
  fixture.defender.x = 3;
  fixture.defender.y = 0;
  const first = chooseMineDefenseAssignment(fixture, fixture.defender, 1);
  assert.ok(first);
  const second = chooseMineDefenseAssignment(fixture, fixture.defender, 1, new Set(['owned-ore']));
  assert.equal(second, null);
});

test('safe owned mine is not selected as a defensive assignment', () => {
  const fixture = stateWithMine({ enemyX: 1, enemyMovement: 0 });
  fixture.enemy.movementMax = 1;
  fixture.defender.x = 3;
  fixture.defender.y = 0;
  assert.equal(chooseMineDefenseAssignment(fixture, fixture.defender, 1), null);
});


test('mine threat forecast ignores already-spent movement points after the enemy turn', () => {
  const fixture = stateWithMine({ mineX: 6, enemyX: 1, enemyMovement: 100 });
  fixture.enemy.movementMax = 100;
  fixture.enemy.movementPoints = 100;
  const result = assessMineThreat(fixture, fixture.mine, 1);
  assert.equal(result.threats[0].arrivalTurns, Math.ceil(result.threats[0].routeCost / 100));
  assert.ok(result.threats[0].arrivalTurns >= 3);
});
