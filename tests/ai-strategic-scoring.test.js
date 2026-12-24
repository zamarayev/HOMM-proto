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
  assert.equal(AI_STRATEGIC_P¶»§q«^