// @ts-check
// Ключевые формулы. Значения сверим с FizMiG/VCMI на CP-3 (бой).
import { TERRAIN, ROAD_COST, DIAGONAL_MULT } from '../data/terrain.js';

export const ATTACK_BONUS_PER_POINT = 0.05;   // +5% за очко разницы
export const ATTACK_BONUS_CAP = 3.0;          // максимум +300%
export const DEFENSE_PENALTY_PER_POINT = 0.025; // -2.5% за очко разницы
export const DEFENSE_PENALTY_CAP = 0.7;       // максимум -70%

/** Множитель урона от разницы атаки и защиты. */
export function skillModifier(attack, defense) {
  const diff = attack - defense;
  if (diff >= 0) return 1 + Math.min(diff * ATTACK_BONUS_PER_POINT, ATTACK_BONUS_CAP);
  return 1 - Math.min(-diff * DEFENSE_PENALTY_PER_POINT, DEFENSE_PENALTY_CAP);
}

/** Базовый урон стека: до 10 бросков отдельно, остальное масштабируется. */
export function baseDamage(count, minDmg, maxDmg, rng = Math.random) {
  const rolls = Math.min(count, 10);
  let sum = 0;
  for (let i = 0; i < rolls; i++) sum += minDmg + Math.floor(rng() * (maxDmg - minDmg + 1));
  return rolls === count ? sum : Math.round(sum * count / rolls);
}

/** Итоговый урон стека по цели. */
export function calcDamage({ count, minDmg, maxDmg, attack, defense }, rng = Math.random) {
  if (count <= 0) return 0;
  return Math.max(1, Math.floor(baseDamage(count, minDmg, maxDmg, rng) * skillModifier(attack, defense)));
}

/** Применяет урон к стеку (topHp = здоровье верхнего существа). */
export function applyDamage(stack, creatureHp, damage) {
  const total = (stack.count - 1) * creatureHp + stack.topHp;
  const left = Math.max(0, total - damage);
  const count = Math.ceil(left / creatureHp);
  const topHp = count === 0 ? 0 : left - (count - 1) * creatureHp;
  return { count, topHp, killed: stack.count - count };
}

/** Очередь ходов: по скорости убыванию; при равенстве первым ходит атакующий. */
export function initiativeOrder(units) {
  return units
    .map((u, i) => ({ u, i }))
    .sort((a, b) => b.u.speed - a.u.speed
      || (a.u.side === b.u.side ? 0 : a.u.side === 'attacker' ? -1 : 1)
      || a.i - b.i)
    .map(x => x.u);
}

/** Ответный удар: 1 раз за раунд ближнего боя. */
export const resetRetaliation = units => units.forEach(u => { u.retaliationsLeft = 1; });
export const canRetaliate = u => u.count > 0 && u.retaliationsLeft > 0;

/** Стоимость шага в очках хода. */
export function stepCost(terrainId, hasRoad, isDiagonal) {
  const t = TERRAIN[terrainId];
  if (!t.passable) return Infinity;
  const base = hasRoad ? Math.min(ROAD_COST, t.cost) : t.cost;
  return Math.round(base * (isDiagonal ? DIAGONAL_MULT : 1));
}
