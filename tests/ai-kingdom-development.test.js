import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createKingdomDevelopmentContext,
  getArmyCombatStrengthByCategory,
  getCreatureCombatCategory,
  getRecruitmentCompositionMultiplier,
  getKingdomBuildingCategory,
  rankKingdomBuildingCandidates,
  scoreKingdomDevelopmentBuilding,
  scoreKingdomRecruitment
} from '../src/core/ai-kingdom-development.js';
import { CREATURES } from '../src/data/creatures.js';

const buildings = {
  town_hall: { id: 'town_hall', goldIncome: 1000, cost: { gold: 2500 } },
  fort: { id: 'fort', cost: { gold: 2000 } },
  dwelling_archer: { id: 'dwelling_archer', creatureId: 'archer', cost: { gold: 1000 } },
  marketplace: { id: 'marketplace', cost: { gold: 500 } }
};


test('all current creatures resolve into only ranged or melee combat categories', () => {
  for (const creature of Object.values(CREATURES)) {
    assert.ok(['ranged', 'melee'].includes(getCreatureCombatCategory(creature)));
    assert.equal(getCreatureCombatCategory(creature), creature.ranged ? 'ranged' : 'melee');
  }
  assert.equal(getCreatureCombatCategory({ ranged: true, name: 'Пращник' }), 'ranged');
  assert.equal(getCreatureCombatCategory({ ranged: false, name: 'Штурмовик' }), 'melee');
});

test('recruitment composition targets a 1:1 balance by combat strength, not creature count', () => {
  const meleeOnly = [{ creatureId: 'spearman', count: 20 }];
  const rangedPriority = getRecruitmentCompositionMultiplier({
    creature: CREATURES.archer, count: 2, army: meleeOnly
  });
  const meleePriority = getRecruitmentCompositionMultiplier({
    creature: CREATURES.spearman, count: 2, army: meleeOnly
  });
  assert.ok(rangedPriority > meleePriority);
  assert.equal(getArmyCombatStrengthByCategory(meleeOnly).ranged, 0);
  assert.ok(getArmyCombatStrengthByCategory(meleeOnly).melee > 0);

  const balancedArmy = [
    { creatureId: 'spearman', count: 14 },
    { creatureId: 'archer', count: 13 }
  ];
  const balanced = getArmyCombatStrengthByCategory(balancedArmy);
  assert.ok(Math.abs(balanced.ranged - balanced.melee) < 20);
  const balancedRangedMultiplier = getRecruitmentCompositionMultiplier({
    creature: CREATURES.archer, count: 1, army: balancedArmy
  });
  const balancedMeleeMultiplier = getRecruitmentCompositionMultiplier({
    creature: CREATURES.spearman, count: 1, army: balancedArmy
  });
  assert.ok(Math.abs(balancedRangedMultiplier - balancedMeleeMultiplier) < 0.1);
});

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


test('recruitment shifts toward garrisons under threat and expedition support during campaigns', () => {
  const creature = {
    attack: 5, defense: 4, minDmg: 2, maxDmg: 4, speed: 5,
    cost: { gold: 100, wood: 1 }
  };
  const safe = createKingdomDevelopmentContext({ ownTownCount: 1 });
  const expedition = createKingdomDevelopmentContext({
    expeditionActive: true, ownTownCount: 1
  });
  const threatened = createKingdomDevelopmentContext({
    townThreats: { capital: { level: 'critical' } }, ownTownCount: 1
  });
  const safeGarrison = scoreKingdomRecruitment({
    creature, count: 5, context: safe, townId: 'capital', destination: 'garrison'
  });
  const expeditionHero = scoreKingdomRecruitment({
    creature, count: 5, context: expedition, townId: 'capital', destination: 'hero'
  });
  const threatenedGarrison = scoreKingdomRecruitment({
    creature, count: 5, context: threatened, townId: 'capital', destination: 'garrison'
  });
  assert.ok(expeditionHero > safeGarrison);
  assert.ok(threatenedGarrison > expeditionHero);
});

test('recovery recruitment supports both garrison and hero force preparation', () => {
  const creature = {
    attack: 5, defense: 4, minDmg: 2, maxDmg: 4, speed: 5,
    cost: { gold: 100 }
  };
  const context = createKingdomDevelopmentContext({
    recoveryTownIds: ['capital'], ownTownCount: 1
  });
  const heroScore = scoreKingdomRecruitment({
    creature, count: 5, context, townId: 'capital', destination: 'hero'
  });
  const garrisonScore = scoreKingdomRecruitment({
    creature, count: 5, context, townId: 'capital', destination: 'garrison'
  });
  assert.ok(heroScore > 0);
  assert.ok(garrisonScore > 0);
});


test('military dwelling production outranks another safe income upgrade', async () => {
  const { rankKingdomDevelopmentActions } = await import('../src/core/ai-kingdom-development.js');
  const town = {
    id: 'capital',
    buildings: { village_hall: true, town_hall: true }
  };
  const context = createKingdomDevelopmentContext({
    expeditionActive: true, ownTownCount: 1, ownHeroCount: 1
  });
  const cityHall = {
    town, buildingId: 'city_hall',
    building: { id: 'city_hall', goldIncome: 2000, cost: { gold: 5000, wood: 5, ore: 5 } },
    score: scoreKingdomDevelopmentBuilding({
      town, building: { id: 'city_hall', goldIncome: 2000 },
      priorityIndex: 0, context
    }),
    priorityIndex: 0
  };
  const dwelling = {
    town, buildingId: 'dwelling_duskguard',
    building: { id: 'dwelling_duskguard', creatureId: 'duskguard', cost: { gold: 500, ore: 5 } },
    score: scoreKingdomDevelopmentBuilding({
      town, building: { id: 'dwelling_duskguard', creatureId: 'duskguard' },
      priorityIndex: 5, context
    }),
    priorityIndex: 5
  };

  const ranked = rankKingdomDevelopmentActions({ buildingCandidates: [cityHall, dwelling] });

  assert.equal(ranked[0].buildingId, 'dwelling_duskguard',
    'a safe military production building should beat a further income upgrade on shared resource efficiency');
});

test('shared action ranking compares construction and recruitment by normalized utility', async () => {
  const { rankKingdomDevelopmentActions } = await import('../src/core/ai-kingdom-development.js');
  const town = { id: 'capital' };
  const ranked = rankKingdomDevelopmentActions({
    buildingCandidates: [
      { town, buildingId: 'town_hall', building: { cost: { gold: 2500 } }, score: 100, priorityIndex: 0 },
      { town, buildingId: 'fort', building: { cost: { gold: 2000, wood: 10, ore: 10 } }, score: 180, priorityIndex: 1 }
    ],
    recruitmentCandidates: [
      { town, creatureId: 'spearman', creature: { cost: { gold: 60 } }, count: 10, score: 28 }
    ]
  });
  assert.equal(ranked[0].buildingId, 'town_hall');
  assert.equal(ranked[1].creatureId, 'spearman');
  assert.equal(ranked[2].buildingId, 'fort');
});

test('shared action ranking prices rare resources and uses deterministic tie-breaking', async () => {
  const { rankKingdomDevelopmentActions } = await import('../src/core/ai-kingdom-development.js');
  const ranked = rankKingdomDevelopmentActions({
    buildingCandidates: [
      { town: { id: 'b' }, buildingId: 'rare', building: { cost: { crystal: 1 } }, score: 1, priorityIndex: 0 },
      { town: { id: 'a' }, buildingId: 'common', building: { cost: { gold: 2000 } }, score: 1, priorityIndex: 0 }
    ]
  });
  assert.equal(ranked[0].buildingId, 'rare');
  assert.equal(ranked[1].buildingId, 'common');
});

test('shared action ranking keeps recruitment competitive when its strategic efficiency is higher', async () => {
  const { rankKingdomDevelopmentActions } = await import('../src/core/ai-kingdom-development.js');
  const ranked = rankKingdomDevelopmentActions({
    buildingCandidates: [
      { town: { id: 'capital' }, buildingId: 'marketplace', building: { cost: { gold: 500, wood: 5 } }, score: 50 }
    ],
    recruitmentCandidates: [
      { town: { id: 'capital' }, creatureId: 'archer', creature: { cost: { gold: 100 } }, count: 5, score: 120 }
    ]
  });
  assert.equal(ranked[0].kind, 'recruitment');
});
