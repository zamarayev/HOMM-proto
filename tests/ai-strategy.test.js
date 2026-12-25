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
  assert.equal(monsterScore, 24, 'neutral blockers must remain worth clearing before nearby pickups');
});

test('independent heroes retain a lower baseline reward than enemy heroes', () => {
  const state = threatFixture({ x: 7, y: 4 }, 0);
  const independentScore = scoreStrategicObjective({
    state, candidate: { id: 'independent', owner: null, objectiveType: 'hero' },
    playerId: 1, pathCost: 0
  });
  const enemyScore = scoreStrategicObjective({
    state, candidate: { id: 'enemy', owner: 0, objectiveType: 'hero' },
    playerId: 1, pathCost: 0
  });
  assert.equal(independentScore, 6.4);
  assert.equal(enemyScore, 8);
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

test('a scarce mine that unlocks idle creature stock outranks an undefended town', () => {
  const state = threatFixture({ x: 7, y: 4 }, 0);
  state.players[1].resources = createResourcePool({ gold: 15000, wood: 8 });
  state.towns = [createTown({
    id: 'duskhold-town', owner: 1, name: 'Duskhold', faction: 'duskhold',
    x: 1, y: 2, buildings: { village_hall: true, town_hall: true },
    dwellings: { duskguard: 12 }
  })];
  const enemyTown = createTown({
    id: 'enemy-town', owner: 0, name: 'Enemy town', faction: 'castle', x: 4, y: 2
  });
  const oreMine = {
    id: 'ore-mine', type: 'mine', objectiveType: 'mine', resource: 'ore',
    dailyIncome: 1, owner: null, x: 3, y: 2
  };

  const townScore = scoreStrategicObjective({
    state, candidate: { ...enemyTown, objectiveType: 'town', isStrategic: true },
    playerId: 1, pathCost: 0
  });
  const blockedRecruitmentMineScore = scoreStrategicObjective({
    state, candidate: oreMine, playerId: 1, pathCost: 0
  });

  assert.ok(blockedRecruitmentMineScore > townScore,
    'ore should become a strategic target while twelve available duskguards are blocked by the ore shortage');

  state.players[1].resources.ore = 12;
  const affordableMineScore = scoreStrategicObjective({
    state, candidate: oreMine, playerId: 1, pathCost: 0
  });
  assert.ok(affordableMineScore < townScore,
    'once the waiting troops are affordable, the recruitment-specific mine bonus should disappear');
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


test('live objective scoring discounts uncertain combat rewards through expected value', () => {
  const state = threatFixture({ x: 7, y: 4 }, 0);
  const town = createTown({ id: 'target-town', owner: 0, name: 'Target', faction: 'castle', x: 4, y: 2 });
  const certain = scoreStrategicObjective({
    state, candidate: { ...town, objectiveType: 'town' }, playerId: 1, pathCost: 0
  });
  const uncertain = scoreStrategicObjective({
    state, candidate: { ...town, objectiveType: 'town' }, playerId: 1, pathCost: 0,
    combatRisk: { winRate: 60, averageLossRatio: 0 }
  });
  assert.ok(uncertain < certain);
  assert.ok(Math.abs(uncertain - certain * 0.6) < 0.001, 'expected reward should scale smoothly with win probability; army losses are separate');
});

test('hero target value accounts for the expected loss of the attacking hero and army', () => {
  const state = threatFixture({ x: 7, y: 4 }, 0);
  const candidate = { id: 'enemy-target', owner: 0, objectiveType: 'hero' };
  const weakHero = createHero({ id: 'weak-ai', owner: 1, name: 'Weak AI' });
  weakHero.army[0] = createCreatureStack('spearman', 5, CREATURES.spearman.hp);
  const strongHero = createHero({
    id: 'strong-ai', owner: 1, name: 'Strong AI',
    attack: 10, defense: 10, power: 10, knowledge: 10
  });
  strongHero.army[0] = createCreatureStack('spearman', 300, CREATURES.spearman.hp);
  const combatRisk = { winRate: 60, averageLossRatio: 0, averageWinLossRatio: 0 };

  const weakScore = scoreStrategicObjective({
    state, candidate, playerId: 1, pathCost: 0, combatRisk, attackingHero: weakHero
  });
  const strongScore = scoreStrategicObjective({
    state, candidate, playerId: 1, pathCost: 0, combatRisk, attackingHero: strongHero
  });

  assert.ok(weakScore < 4.8, 'even a weak hero has a meaningful replacement cost');
  assert.ok(strongScore < weakScore, 'risking a developed hero and army must be less attractive');
});

test('hero role multipliers favor matching objective categories without blocking other roles', () => {
  const state = threatFixture({ x: 7, y: 4 }, 0);
  const mine = {
    id: 'wood-mine', type: 'mine', objectiveType: 'mine',
    resource: 'wood', dailyIncome: 4, owner: null, x: 3, y: 2
  };
  const base = scoreStrategicObjective({
    state, candidate: mine, playerId: 1, pathCost: 0
  });
  const explorer = scoreStrategicObjective({
    state, candidate: mine, playerId: 1, pathCost: 0,
    heroRoles: new Set(['explorer'])
  });
  const attacker = scoreStrategicObjective({
    state, candidate: mine, playerId: 1, pathCost: 0,
    heroRoles: new Set(['main_attacker'])
  });

  assert.ok(base > 0);
  assert.equal(explorer, base * 1.2);
  assert.equal(attacker, base, 'off-role actions remain available at their ordinary value');
});

test('combined hero roles weight several categories without multiplying role bonuses together', () => {
  const state = threatFixture({ x: 7, y: 4 }, 0);
  const roles = new Set(['main_attacker', 'explorer', 'defender']);
  const mine = {
    id: 'wood-mine', type: 'mine', objectiveType: 'mine',
    resource: 'wood', dailyIncome: 4, owner: null, x: 3, y: 2
  };
  const mineBase = scoreStrategicObjective({
    state, candidate: mine, playerId: 1, pathCost: 0
  });
  const mineCombined = scoreStrategicObjective({
    state, candidate: mine, playerId: 1, pathCost: 0, heroRoles: roles
  });
  const monster = { id: 'neutral', type: 'monster', objectiveType: 'monster' };
  const combatBase = scoreStrategicObjective({
    state, candidate: monster, playerId: 1, pathCost: 0
  });
  const combatCombined = scoreStrategicObjective({
    state, candidate: monster, playerId: 1, pathCost: 0, heroRoles: roles
  });

  assert.equal(mineCombined, mineBase * 1.2);
  assert.equal(combatCombined, combatBase * 1.2);
});
