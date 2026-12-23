import test from 'node:test';
import assert from 'node:assert/strict';
import { getEnemyHeroThreatBonuses, scoreStrategicObjective } from '../src/core/ai-strategy.js';
import { createHero, createTown, createResourcePool, createCreatureStack, createTileMap } from '../src/data/types.js';
import { CREATURES } from '../src/data/creatures.js';

function threatFixture(enemyPosition, movementPoints = 1500) {
  const map = createTileMap(8, 5, 0);
  const enemy = createHero({
    id: 'enemy-hero', owner: 0, name: 'Enemy', x: enemyPosition.x, y: enemyPosition.y,
    attack: 3, defense: 3
  });
  enemy.army[0] = createCreatureStack('spearman', 20, CREATURES.spearman.hp);
  enemy.movementPoints = movementPoints;
  enemy.movementMax = 500;
  const town = createTown({
    id: 'owned-town', owner: 1, name: 'Owned town', faction: 'castle', x: 2, y: 2,
    garrison: Array(7).fill(null), buildings: { village_hall: true }
  });
  return {
    day: 1,
    map,
    heroes: [enemy],
    towns: [town],
    players: [
      { id: 0, isAI: false, resources: createResourcePool({ gold: 100 }) },
      { id: 1, isAI: true, resources: createResourcePool({ gold: 1000 }) }
    ]
  };
}

test('enemy hero threatening an undefended owned town receives a bounded strategic bonus', () => {
  const state = threatFixture({ x: 3, y: 2 });
  const bonuses = getEnemyHeroThreatBonuses(state, 1);
  const bonus = bonuses.get('enemy-hero');

  assert.ok(bonus >= 1 && bonus <= 2);
  const heroScore = scoreStrategicObjective({
    state, candidate: { id: 'enemy-hero', objectiveType: 'hero' }, playerId: 1, pathCost: 0,
    heroThreatBonus: bonus
  });
  const monsterScore = scoreStrategicObjective({
    state, candidate: { id: 'neutral-monster', objectiveType: 'monster' }, playerId: 1, pathCost: 0
  });
  assert.ok(heroScore > 8);
  assert.ok(heroScore <= monsterScore);
});

test('remote enemy hero does not receive a town-threat bonus', () => {
  const state = threatFixture({ x: 7, y: 4 }, 0);
  const bonuses = getEnemyHeroThreatBonuses(state, 1);
  assert.equal(bonuses.has('enemy-hero'), false);

  const heroScore = scoreStrategicObjective({
    state, candidate: { id: 'enemy-hero', objectiveType: 'hero' }, playerId: 1, pathCost: 0,
    heroThreatBonus: bonuses.get('enemy-hero') ?? 0
  });
  const monsterScore = scoreStrategicObjective({
    state, candidate: { id: 'neutral-monster', objectiveType: 'monster' }, playerId: 1, pathCost: 0
  });
  assert.equal(heroScore, 8);
  assert.ok(heroScore < monsterScore);
});

test('enemy hero threat bonus is deterministic and uses the strongest owned-town threat', () => {
  const state = threatFixture({ x: 3, y: 2 });
  state.towns.push(createTown({
    id: 'second-town', owner: 1, name: 'Second town', faction: 'castle', x: 5, y: 2,
    garrison: Array(7).fill(null), buildings: { village_hall: true }
  }));
  const first = getEnemyHeroThreatBonuses(state, 1);
  const second = getEnemyHeroThreatBonuses(state, 1);
  assert.equal(first.get('enemy-hero'), second.get('enemy-hero'));
  assert.ok(first.get('enemy-hero') <= 26);
});


test('a high-demand high-income mine can outrank an undefended town', () => {
  const state = threatFixture({ x: 7, y: 4 }, 0);
  state.players[1].resources.wood = 0;
  state.towns[0].buildings.town_hall = true;
  const town = createTown({ id: 'empty-town', owner: 0, name: 'Empty', faction: 'castle', x: 4, y: 2 });
  const mine = { id: 'wood-mine', type: 'mine', resource: 'wood', dailyIncome: 64, owner: null, x: 3, y: 2, objectiveType: 'mine' };
  const townScore = scoreStrategicObjective({ state, candidate: { ...town, objectiveType: 'town' }, playerId: 1, pathCost: 0 });
  const mineScore = scoreStrategicObjective({ state, candidate: mine, playerId: 1, pathCost: 0 });
  assert.ok(mineScore > townScore, 'economic value must be able to outrank an empty town');
});

test('surplus resources and low-income mines do not outrank strategic town expansion', () => {
  const state = threatFixture({ x: 7, y: 4 }, 0);
  state.towns[0].buildings.town_hall = true;
  const town = createTown({ id: 'strategic-town', owner: 0, name: 'Strategic town', faction: 'castle', x: 4, y: 2 });
  const resource = { id: 'surplus-gold', type: 'resource', resource: 'gold', amount: 5, x: 3, y: 2 };
  const mine = { id: 'low-income-ore', type: 'mine', resource: 'ore', dailyIncome: 1, owner: null, x: 3, y: 3, objectiveType: 'mine' };
  const townScore = scoreStrategicObjective({
    state, candidate: { ...town, objectiveType: 'town' }, playerId: 1, pathCost: 0
  });
  const resourceScore = scoreStrategicObjective({
    state, candidate: resource, playerId: 1, pathCost: 0
  });
  const mineScore = scoreStrategicObjective({
    state, candidate: mine, playerId: 1, pathCost: 0
  });
  assert.ok(townScore > resourceScore);
  assert.ok(townScore > mineScore);
});

test('empty towns receive no extra score over otherwise identical guarded towns', () => {
  const state = threatFixture({ x: 7, y: 4 }, 0);
  const town = createTown({ id: 'empty-town', owner: 0, name: 'Empty', faction: 'castle', x: 4, y: 2 });
  const guarded = {
    ...town,
    garrison: [createCreatureStack('spearman', 1, CREATURES.spearman.hp)]
  };
  const emptyScore = scoreStrategicObjective({
    state, candidate: { ...town, objectiveType: 'town' }, playerId: 1, pathCost: 0
  });
  const guardedScore = scoreStrategicObjective({
    state, candidate: { ...guarded, objectiveType: 'town' }, playerId: 1, pathCost: 0
  });
  assert.equal(emptyScore, guardedScore);
});


test('mine objective score accounts for the distance needed to return to friendly territory', () => {
  const state = threatFixture({ x: 7, y: 4 }, 0);
  state.players[1].resources.wood = 0;
  const mine = {
    id: 'remote-wood-mine', type: 'mine', resource: 'wood',
    dailyIncome: 8, owner: null, objectiveType: 'mine'
  };
  const nearbyScore = scoreStrategicObjective({
    state, candidate: mine, playerId: 1, pathCost: 500, returnCost: 500
  });
  const remoteScore = scoreStrategicObjective({
    state, candidate: mine, playerId: 1, pathCost: 500, returnCost: 2500
  });
  assert.ok(nearbyScore > remoteScore,
    'a mine with a long return route should be less attractive than an otherwise identical nearby mine');
  assert.ok(Number.isFinite(remoteScore),
    'return distance is a soft penalty, not a hard ban on multi-turn expeditions');
});
