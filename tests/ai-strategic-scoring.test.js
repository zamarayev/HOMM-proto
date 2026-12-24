import test from 'node:test';
import assert from 'node:assert/strict';
import { createCreatureStack } from '../src/data/types.js';
import {
  AI_STRATEGIC_REWARDS,
  AI_STRATEGIC_PENALTIES,
  evaluateStrategicPlan,
  getStrategicActionReward,
  getHeroLossPenalty,
  getStrategicTownLossPenalty,
  searchStrategicPlans
} from '../src/core/ai-strategic-scoring.js';

test('strategic rewards use the agreed baseline values', () => {
  assert.equal(getStrategicActionReward({ type: 'capture_mine', resource: 'wood' }), 700);
  assert.equal(getStrategicActionReward({ type: 'capture_mine', resource: 'gold' }), 1000);
  assert.equal(getStrategicActionReward({ type: 'capture_object' }), 500);
  assert.equal(getStrategicActionReward({ type: 'capture_town' }), 1500);
  assert.equal(getStrategicActionReward({ type: 'recapture_town' }), 1500);
  assert.equal(getStrategicActionReward({ type: 'defeat_hero' }), 1000);
  assert.equal(getStrategicActionReward({ type: 'collect_resource', normalizedValue: 0 }), 50);
  assert.equal(getStrategicActionReward({ type: 'collect_resource', normalizedValue: 1 }), 200);
  assert.equal(AI_STRATEGIC_REWARDS.capture_mine, 700);
  assert.equal(AI_STRATEGIC_REWARDS.capture_town, 1500);
});

test('ordinary town loss is penalized only when another owned castle remains', () => {
  assert.equal(getStrategicTownLossPenalty(1), -1500);
  assert.equal(getStrategicTownLossPenalty(2), -1500);
  assert.equal(getStrategicTownLossPenalty(0), 0);
  assert.equal(AI_STRATEGIC_PENALTIES.lose_non_final_town, -1500);
});

test('hero loss penalty scales with the hero and army that would be lost', () => {
  const weakHero = { army: [createCreatureStack('spearman', 5, 10)] };
  const ordinaryHero = { army: [createCreatureStack('spearman', 100, 10)], level: 5 };
  const strongHero = {
    army: [createCreatureStack('spearman', 300, 10)],
    attack: 10, defense: 10, power: 10, knowledge: 10
  };

  const weakPenalty = getHeroLossPenalty(weakHero);
  const ordinaryPenalty = getHeroLossPenalty(ordinaryHero);
  const strongPenalty = getHeroLossPenalty(strongHero);

  assert.ok(weakPenalty >= 500 && weakPenalty <= 800);
  assert.ok(ordinaryPenalty >= 900 && ordinaryPenalty <= 1300);
  assert.ok(strongPenalty > 1500);
  assert.ok(weakPenalty < ordinaryPenalty && ordinaryPenalty < strongPenalty);
});

test('plan evaluation subtracts expected hero loss separately from ordinary army losses', () => {
  const result = evaluateStrategicPlan({
    actions: [{ type: 'defeat_hero' }],
    successProbability: 0.6,
    heroLossProbability: 0.4,
    heroLossPenalty: 1500,
    expectedArmyLossRatio: 0.1,
    armyValue: 500
  });
  assert.equal(result.expectedReward, 600);
  assert.equal(result.heroLossCost, 600);
  assert.equal(result.armyLossCost, 50);
  assert.equal(result.score, -50);
});

test('plan comparison can prefer two mines before recapturing a town', () => {
  const immediate = evaluateStrategicPlan({
    actions: [{ type: 'recapture_town' }],
    successProbability: 0.95,
    travelDays: 2
  });
  const detour = evaluateStrategicPlan({
    actions: [
      { type: 'capture_mine' },
      { type: 'capture_mine' },
      { type: 'recapture_town' }
    ],
    successProbability: 0.9,
    travelDays: 4
  });
  assert.ok(detour.score > immediate.score);
  assert.equal(detour.oneOffReward, 2900);
});

test('expected value discounts uncertain rewards and includes army losses and time', () => {
  const safe = evaluateStrategicPlan({
    actions: [{ type: 'capture_town' }],
    successProbability: 1,
    travelDays: 1,
    timeCostPerDay: 50
  });
  const risky = evaluateStrategicPlan({
    actions: [{ type: 'capture_town' }],
    successProbability: 0.4,
    expectedArmyLossRatio: 0.8,
    armyValue: 1000,
    travelDays: 2,
    timeCostPerDay: 50,
    failurePenalty: 500
  });
  assert.ok(safe.score > risky.score);
  assert.equal(risky.expectedReward, 600);
  assert.equal(risky.armyLossCost, 800);
});

test('daily income is valued separately from one-off capture reward', () => {
  const result = evaluateStrategicPlan({
    actions: [{ type: 'capture_mine' }],
    dailyIncome: 100,
    incomeDays: 3,
    successProbability: 1
  });
  assert.equal(result.oneOffReward, 700);
  assert.equal(result.incomeValue, 300);
  assert.equal(result.score, 1000);
});

test('bounded plan search respects depth and beam width', () => {
  const plans = searchStrategicPlans({
    getNextActions: plan => plan.length >= 5 ? [] : [
      { type: 'capture_mine', resource: 'wood' },
      { type: 'collect_resource', normalizedValue: 0.5 }
    ],
    maxDepth: 3,
    beamWidth: 2
  });
  assert.ok(plans.length <= 1 + 2 + 4 + 4);
  assert.ok(plans.every(plan => plan.actions.length <= 3));
});
