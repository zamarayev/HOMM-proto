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
    creature: CR���q�^