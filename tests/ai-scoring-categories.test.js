import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AI_STRATEGIC_CATEGORIES,
  getHeroRoleCategoryMultiplier,
  getStrategicActionCategory,
  getStrategicNeedMultiplier
} from '../src/core/ai-scoring-categories.js';

test('strategic actions map to independent scoring categories', () => {
  assert.equal(getStrategicActionCategory('capture_mine'), AI_STRATEGIC_CATEGORIES.ECONOMY);
  assert.equal(getStrategicActionCategory({ type: 'recapture_town' }), AI_STRATEGIC_CATEGORIES.EXPANSION);
  assert.equal(getStrategicActionCategory({ type: 'attack_hero' }), AI_STRATEGIC_CATEGORIES.COMBAT);
  assert.equal(getStrategicActionCategory({ type: 'build_structure' }), AI_STRATEGIC_CATEGORIES.DEVELOPMENT);
  assert.equal(getStrategicActionCategory({ type: 'recruit_creature' }), AI_STRATEGIC_CATEGORIES.RECRUITMENT);
  assert.equal(getStrategicActionCategory({ type: 'defend_town' }), AI_STRATEGIC_CATEGORIES.DEFENSE);
  assert.equal(getStrategicActionCategory({ type: 'unknown_action' }), null);
});

test('role weighting favors aligned categories without forbidding off-role actions', () => {
  assert.equal(getHeroRoleCategoryMultiplier(['main_attacker'], 'combat'), 1.2);
  assert.equal(getHeroRoleCategoryMultiplier(['main_attacker'], 'economy'), 1);
});

test('combined roles activate multiple directions but do not stack the same category', () => {
  const roles = new Set(['main_attacker', 'explorer', 'defender']);
  assert.equal(getHeroRoleCategoryMultiplier(roles, 'combat'), 1.2);
  assert.equal(getHeroRoleCategoryMultiplier(roles, 'economy'), 1.2);
  assert.equal(getHeroRoleCategoryMultiplier(roles, 'defense'), 1.2);
  assert.equal(getHeroRoleCategoryMultiplier(roles, 'development'), 1);
});

test('resource need multiplier moves from 1 toward 2 as projected deficit grows', () => {
  assert.equal(getStrategicNeedMultiplier(100, 100), 1);
  assert.equal(getStrategicNeedMultiplier(100, 50), 1.5);
  assert.equal(getStrategicNeedMultiplier(100, 0), 2);
  assert.equal(getStrategicNeedMultiplier(100, 150), 1);
  assert.equal(getStrategicNeedMultiplier(0, 0), 1);
});
