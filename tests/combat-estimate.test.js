import test from 'node:test';
import assert from 'node:assert/strict';
import { estimateWinChance } from '../src/core/combat.js';

const attackers = Array(7).fill(null);
const defenders = Array(7).fill(null);
attackers[0] = { creatureId: 'spearman', count: 18, topHp: 10 };
defenders[0] = { creatureId: 'archer', count: 14, topHp: 7 };

test('battle forecast defaults to 20 deterministic simulations', () => {
  const implicit = estimateWinChance(attackers, defenders);
  const explicit = estimateWinChance(attackers, defenders, {}, 20);
  assert.equal(implicit, explicit);
  assert.equal(implicit % 5, 0);
});

test('battle forecast remains within 0–100 percent', () => {
  const result = estimateWinChance(attackers, defenders);
  assert.ok(result >= 0 && result <= 100);
});
