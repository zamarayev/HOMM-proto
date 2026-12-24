import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createKingdomDevelopmentContext,
  getKingdomBuildingCategory,
  rankKingdomBuildingCandidates,
  scoreKingdomDevelopmentBuilding
} from '../src/core/ai-kingdom-development.js';

const buildings = {
  town_hall: { id: 'town_hall', goldIncome: 1000, cost: { gold: 2500 } },
  fort: { id: 'fort', cost: { gold: 2000 } },
  dwelling_archer: { id: 'dwelling_archer', creatureId: 'archer', cost: { gold: 1000 } },
  marketplace: { id: 'marketplace', cost: { gold: 500 } }
};

test('kingdom building categories separate income, military production and fortification', () => {
  assert.equal(getKingdomBuildingCategory(buildings.town_hall), 'economy');
  assert.equal(getKingdomBuildingCategory(buildings.dwelling_archer), 'recruitment');
  assert.equal(getKingdomBuildingCategory(buildings.fort), 'defense');
  assert.equal(getKingdomBuildingCategory(buildings.marketplace), 'development');
});

test('critical threats move fortification and military production ahead of income', () => {
  const town = { id: 'capital', buildings: {} };
  const context = createKingdomDevelopmentContext({
    townThreats: { capital: { level: 'critical' } }, ownTownCount: 1, ownHeroCount: 1
  });
  const ranked = rankKingdomBuildingCandidates({
    towns: [town],
    prioritiesByTown: { capital: ['town_hall', 'marketplace', 'fort', 'dwelling_archer'] },
    buildings, context
  });
  assert.equal(ranked[0].buildingId, 'fort');
  assert.equal(ranked[1].buildingId, 'dwelling_archer');
});

test('town recovery prioritizes creature dwellings while preserving prerequisites order', () => {
  const town = { id: 'lost-town', buildings: {} };
  const context = createKingdomDevelopmentContext({
    recoveryTownIds: ['lost-town'], ownTownCount: 1, ownHeroCount: 1
  });
  const dwelling = scoreKingdomDevelopmentBuilding({
    town, building: buildings.dwelling_archer, priorityIndex: 3, context
  });
  const income = scoreKingdomDevelopmentBuilding({
    town, building: buildings.town_hall, priorityIndex: 0, context
  });
  assert.ok(dwelling > income);
});

test('an expedition supports parallel military development without overriding urgent defense', () => {
  const town = { id: 'capital', buildings: {} };
  const context = createKingdomDevelopmentContext({
    expeditionActive: true, ownTownCount: 1, ownHeroCount: 1
  });
  const dwelling = scoreKingdomDevelopmentBuilding({
    town, building: buildings.dwelling_archer, priorityIndex: 4, context
  });
  const income = scoreKingdomDevelopmentBuilding({
    town, building: buildings.town_hall, priorityIndex: 0, context
  });
  assert.ok(dwelling > 0);
  assert.ok(income > 0);
  const threatened = createKingdomDevelopmentContext({
    expeditionActive: true,
    townThreats: { capital: { level: 'critical' } },
    ownTownCount: 1, ownHeroCount: 1
  });
  assert.ok(scoreKingdomDevelopmentBuilding({
    town, building: buildings.fort, priorityIndex: 4, context: threatened
  }) > dwelling);
});

test('global candidate ranking is deterministic and respects town build availability', () => {
  const towns = [
    { id: 'b-town', buildings: {}, builtToday: false },
    { id: 'a-town', buildings: {}, builtToday: true }
  ];
  const context = createKingdomDevelopmentContext({ ownTownCount: 2 });
  const ranked = rankKingdomBuildingCandidates({
    towns,
    prioritiesByTown: { 'a-town': ['fort'], 'b-town': ['town_hall', 'fort'] },
    buildings, context
  });
  assert.ok(ranked.every(candidate => candidate.town.id === 'b-town'));
  assert.equal(ranked[0].buildingId, 'town_hall');
});
