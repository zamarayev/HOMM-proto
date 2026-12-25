import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AI_COMBAT_BASE_REWARDS,
  AI_COMBAT_MIN_WIN_RATE,
  AI_COMBAT_STANDARD_WIN_RATE,
  evaluateCombatEngagement
} from '../src/core/ai-combat-evaluation.js';

test('combat reward baselines distinguish neutral and enemy targets', () => {
  assert.equal(AI_COMBAT_BASE_REWARDS.monster, 500);
  assert.equal(AI_COMBAT_BASE_REWARDS.independentHero, 800);
  assert.equal(AI_COMBAT_BASE_REWARDS.enemyHero, 1000);
  assert.equal(AI_COMBAT_BASE_REWARDS.town, 1500);
  assert.equal(AI_COMBAT_STANDARD_WIN_RATE, 60);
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
  }).expectedReward, 1200);
});

test('60 percent is the normal comfort zone, not an absolute gate', () => {
  assert.equal(evaluateCombatEngagement({
    targetType: 'monster', winRate: 59
  }).allowed, false, 'a merely possible victory is not enough without strategic justification');
  assert.equal(evaluateCombatEngagement({
    targetType: 'monster', winRate: 45, strategicBenefit: 130
  }).reason, 'risky_but_justified');
  assert.equal(evaluateCombatEngagement({
    targetType: 'town', winRate: 60
  }).allowed, true);
});

test('30-44 percent requires an explicitly strategic target', () => {
  assert.equal(evaluateCombatEngagement({
    targetType: 'monster', winRate: 35
  }).allowed, false);
  const adventure = evaluateCombatEngagement({
    targetType: 'town', isStrategic: true, strategicBenefit: 800, winRate: 35
  });
  assert.equal(adventure.allowed, true);
  assert.equal(adventure.reason, 'strategic_adventure');
});

test('20-29 percent requires confirmed immediate threat and net strategic benefit', () => {
  const rejected = evaluateCombatEngagement({
    targetType: 'hero',
    winRate: 25,
    sacrificeContext: {
      immediateThreat: false,
      strategicBenefit: 900,
      armyLossCost: 300
    }
  });
  const insufficient = evaluateCombatEngagement({
    targetType: 'hero',
    winRate: 25,
    sacrificeContext: {
      immediateThreat: true,
      strategicBenefit: 200,
      armyLossCost: 300
    }
  });
  const accepted = evaluateCombatEngagement({
    targetType: 'hero',
    winRate: 25,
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

test('combat below the absolute 20 percent floor is rejected', () => {
  assert.equal(AI_COMBAT_MIN_WIN_RATE, 20);
  assert.equal(evaluateCombatEngagement({
    targetType: 'town',
    isStrategic: true,
    winRate: 19,
    sacrificeContext: {
      immediateThreat: true,
      strategicBenefit: 5000,
      armyLossCost: 1
    }
  }).allowed, false);
});
