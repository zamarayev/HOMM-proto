import test from 'node:test';
import assert from 'node:assert/strict';
import { createCreatureStack } from '../src/data/types.js';
import { estimateAiCombatRisk, AI_COMBAT_RISK_RUNS } from '../src/core/ai-combat-risk.js';
import { scoreStrategicObjective } from '../src/core/ai-strategy.js';

function army(creatureId, count) {
  const result = Array(7).fill(null);
  result[0] = createCreatureStack(creatureId, count, 10);
  return result;
}

test('AI combat risk uses 20 deterministic samples by default without mutating armies', () => {
  const attackers = army('spearman', 100);
  const defenders = army('spearman', 1);
  const beforeAttackers = structuredClone(attackers);
  const beforeDefenders = structuredClone(defenders);
  const stages = [{ army: defenders }];

  const first = estimateAiCombatRisk(attackers, stages, { seed: 12345 });
  const second = estimateAiCombatRisk(attackers, stages, { seed: 12345 });

  assert.equal(AI_COMBAT_RISK_RUNS, 20);
  assert.equal(first.runs, 20);
  assert.deepEqual(first, second);
  assert.equal(first.winRate, 100);
  assert.deepEqual(attackers, beforeAttackers);
  assert.deepEqual(defenders, beforeDefenders);
});

test('AI combat risk carries surviving HP through sequential defenders', () => {
  const attackers = army('spearman', 100);
  const stages = [
    { army: army('spearman', 1) },
    { army: army('spearman', 1) }
  ];
  const result = estimateAiCombatRisk(attackers, stages, { seed: 77 });
  assert.equal(result.runs, 20);
  assert.e¶»§q«^