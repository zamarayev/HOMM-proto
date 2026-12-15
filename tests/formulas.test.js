import test from 'node:test';
import assert from 'node:assert/strict';
import {
  skillModifier,
  baseDamage,
  calcDamage,
  applyDamage,
  defendDefense,
  initiativeOrder,
  waitOrder,
  stepCost,
  resetRetaliation,
  canRetaliate
} from '../src/rules/formulas.js';
import { calendar, endTurn } from '../src/core/turn-system.js';
import { createResourcePool, createTown, createHero, canAfford, spend } from '../src/data/types.js';

test('модификатор атаки/защиты', () => {
  assert.equal(skillModifier(10, 5), 1.25);
  assert.equal(skillModifier(5, 10), 0.875);
  assert.equal(skillModifier(100, 0), 4);       // кап +300%
  assert.ok(Math.abs(skillModifier(0, 100) - 0.3) < 1e-9); // кап -70%
});
test('урон и потери (FizMiG/VCMI: округление вниз, штраф стрельбы и защита)', () => {
  assert.equal(calcDamage({ count: 20, minDmg: 1, maxDmg: 3, attack: 10, defense: 5 }, () => 0.5), 50);
  // Для >10 существ масштабирование округляется вниз: 11 * (10 + 1) / 10 = 12.1 -> 12
  let toggle = 0;
  const rngAlt = () => (toggle++ === 0 ? 0.99 : 0.0);
  assert.equal(baseDamage(11, 1, 2, rngAlt), 12);
  // Штраф -50% (penalty = 0.5)
  assert.equal(calcDamage({ count: 20, minDmg: 1, maxDmg: 3, attack: 10, defense: 5, penalty: 0.5 }, () => 0.5), 25);
  // Действие Защита: +20% (вниз, мин. +1)
  assert.equal(defendDefense(3), 4);
  assert.equal(defendDefense(10), 12);
  assert.deepEqual(applyDamage({ count: 5, topHp: 10 }, 10, 25), { count: 3, topHp: 5, killed: 2 });
  assert.equal(applyDamage({ count: 1, topHp: 4 }, 10, 99).count, 0);
});
test('очередь ходов и фаза ожидания', () => {
  const o = initiativeOrder([{ id: 'a', speed: 4, side: 'defender' }, { id: 'b', speed: 6, side: 'defender' }, { id: 'c', speed: 4, side: 'attacker' }]);
  assert.deepEqual(o.map(u => u.id), ['b', 'c', 'a']);
  const w = waitOrder([{ id: 'fast', speed: 6, side: 'attacker' }, { id: 'slow', speed: 4, side: 'defender' }]);
  assert.deepEqual(w.map(u => u.id), ['slow', 'fast']);
});
test('ответный удар раз за раунд', () => {
  const u = { count: 3, retaliationsLeft: 0 }; assert.equal(canRetaliate(u), false);
  resetRetaliation([u]); assert.equal(canRetaliate(u), true);
});
test('стоимость шага', () => {
  assert.equal(stepCost(0, false, false), 100);
  assert.equal(stepCost(4, false, true), 247);
  assert.equal(stepCost(2, true, false), 75);
  assert.equal(stepCost(6, false, false), Infinity);
});
test('календарь', () => {
  assert.deepEqual(calendar(1), { day: 1, dayOfWeek: 1, week: 1, month: 1, isWeekStart: true });
  assert.equal(calendar(8).week, 2); assert.equal(calendar(8).isWeekStart, true);
  assert.equal(calendar(29).month, 2);
});
test('прирост в 1-й день недели и сброс постройки', () => {
  const state = { day: 7, currentPlayer: 0, players: [{ resources: createResourcePool() }],
    heroes: [createHero({ id: 'h', name: 'H', movementPoints: 0 })],
    towns: [createTown({ id: 't', name: 'T', builtToday: true, dwellings: { spearman: 1 } })] };
  endTurn(state);
  assert.equal(state.day, 8);
  assert.equal(state.towns[0].dwellings.spearman, 15);
  assert.equal(state.towns[0].builtToday, false);
  assert.equal(state.heroes[0].movementPoints, 1500);
});
test('ресурсы', () => {
  const p = createResourcePool({ gold: 100 });
  assert.equal(canAfford(p, { gold: 101 }), false);
  assert.equal(spend(p, { gold: 40 }).gold, 60);
});
