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
    targetType: 'town', winR¶»§q«^