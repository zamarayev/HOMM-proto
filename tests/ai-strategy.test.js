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
  const heroScore = scoreStrategicObjecti¶»§q«^