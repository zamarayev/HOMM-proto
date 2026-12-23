import test from 'node:test';
import assert from 'node:assert/strict';
import { createHero, createTown, createCreatureStack, createTileMap } from '../src/data/types.js';
import { CREATURES } from '../src/data/creatures.js';
import {
  estimateTownRecoveryPotential,
  evaluateTownStrategicRisk
} from '../src/core/ai-strategic-risk.js';

function threat({ arrivalTurns = 1, attackWinRate = 90, level = 'high' } = {}) {
  return {
    level,
    threats: [{ heroId: 'enemy', arrivalTurns, attackWinRate }]
  };
}

function objective(score = 20) {
  return { score };
}

test('strategic risk manager prioritizes a highly exposed valuable town over a weak expedition', () => {
  const result = evaluateTownStrategicRisk({
    state: {}, town: { buildings: { fort: true, citadel: true } },
    threat: threat({ arrivalTurns: 1, attackWinRate: 95 }),
    objective: objective(12), recoveryPotential: 0
  });

  assert.equal(result.action, 'defend');
  assert.ok(result.defenseRisk > result.offensiveValue);
});

test('strategic risk manager can preserve a valuable expedition when town recovery is realistic', () => {
  const result = evaluateTownStrategicRisk({
    state: {}, town: { buildings: { fort: true } },
    threat: threat({ arrivalTurns: 1, attackWinRate: 85 }),
    objective: objective(55), recoveryPotential: 0.9
  });

  assert.equal(result.action, 'prepare_recovery');
  assert.ok(result.rawDefenseRisk > result.defenseRisk);
});

test('safe town does not divert an expedition', () => {
  const result = evaluateTownStrategicRisk({
    state: {}, town: { buildings: {} },
    threat: { level: 'safe', threats: [] },
    objective: objective(40), recoveryPotential: 0
  });

  assert.equal(result.action, 'continue');
  assert.equal(result.defenseRisk, 0);
});

test('recovery potential rewards a nearby friendly hero capable of defeating the approaching enemy', () => {
  const map = createTileMap(6, 3, 0);
  const town = createTown({ id: 'lost-town', owner: 1, name: 'Lost town', x: 4, y: 1 });
  const recoveryHero = createHero({ id: 'reserve-hero', owner: 1, name: 'Reserve', x: 3, y: 1, movementPoints: 1000, movementMax: 1000 });
  recoveryHero.army[0] = createCreatureStack('spearman', 100, CREATURES.spearman.hp);
  const excludedHero = createHero({ id: 'expedition-hero', owner: 1, name: 'Expedition', x: 0, y: 0 });
  excludedHero.army[0] = createCreatureStack('spearman', 10, CREATURES.spearman.hp);
  const enemy = createHero({ id: 'enemy', owner: 0, name: 'Enemy', x: 5, y: 1 });
  enemy.army[0] = createCreatureStack('spearman', 10, CREATURES.spearman.hp);
  const state = { day: 3, map, towns: [town], heroes: [recoveryHero, excludedHero, enemy] };

  const potential = estimateTownRecoveryPotential(state, town, 1, 'expedition-hero');

  assert.ok(potential > 0.5);
  assert.ok(potential <= 1);
});
