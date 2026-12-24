import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AI_COMBAT_BASE_REWARDS,
  AI_COMBAT_MIN_WIN_RATE,
  evaluateCombatEngagement
} from '../src/core/ai-combat-evaluation.js';

test('combat reward baselines distinguish neutral and enemy targets', () => {
  assert.equal(AI_COMBAT_BASE_REWARDS.monster, 500);
  assert.equal(AI_COMBAT_BASE_REWARDS.independentHero, 800);
  assert.equal(AI_COMBAT_BASE_REWARDS.enemyHero, 1000);
  assert.equal(AI_COMBAT_BASE_REWARDS.town, 1000);
  assert.equal(AI_COMBAT_MIN_WIN_RATE, 60);
  assert.equal(evaluateCombatEngagement({
    targetType: 'monster', winRate: 80
  }).expectedReward, 400);
  assert.equal(evaluateCombatEngagement({
    targetType: 'hero', isIndependent: true, winRate: 80
  }).expectedReward, 640);
  assert.equal(evaluateCombatEngagement({
    targetType: 'hero', winRate: 80
  }).expectedReward, 800);
  assert.equal(evaluateCombatEngagement({
    targetType: 'town', winRate: 80
  }).expectedReward, 800);
});

test('combat below 60 percent is rejected while 60 percent remains eligible', () => {
  assert.equal(evaluateCombatEngagement({
    targetType: 'monster', winRate: 59
  }).allowed, false);
  assert.equal(evaluateCombatEngagement({
    targetType: 'town', winRate: 60
  }).allowed, true);
});

test('strategic sacrifice requires a confirmed immediate threat and net defensive benefit', () => {
  const rejected = evaluateCombatEngagement({
    targetType: 'hero',
    winRate: 35,
    sacrificeContext: {
      immediateThreat: false,
      strategicBenefit: 900,
      armyLossCost: 300
    }
  });
  const insufficient = evaluateCombatEngagement({
    targetType: 'hero',
    winRate: 35,
    sacrificeContext: {
      immediateThreat: true,
      strategicBenefit: 200,
      armyLossCost: 300
    }
  });
  const accepted = evaluateCombatEngagement({
    targetType: 'hero',
    winRate: 35,
    sacrificeContext: {
      immediateThreat: true,
      strategicBenefit: 900,
      armyLossCost: 300
    }
  });
  assert.equal(rejected.allowed, false);
  assert.equal(insufficient.allowed, false);
  assert.equal(accepted.allowed, true);
  assert.equal(accepted.reason, 'strategic_sacrifice');
});
