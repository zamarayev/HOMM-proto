import { CREATURES } from '../data/creatures.js';
import {
  createBattle,
  createSeededRng,
  getSurvivingAttackerStacks,
  runToEnd
} from './combat.js';

export const AI_COMBAT_RISK_RUNS = 20;

function cloneArmy(army) {
  return Array.from({ length: 7 }, (_, index) => {
    const stack = army?.[index];
    return stack && stack.count > 0
      ? { creatureId: stack.creatureId, count: stack.count, topHp: stack.topHp }
      : null;
  });
}

function armyHp(army) {
  return (army ?? []).reduce((total, stack) => {
    if (!stack || stack.count <= 0) return total;
    const creature = CREATURES[stack.creatureId];
    if (!creature) return total;
    const topHp = Number.isFinite(stack.topHp) && stack.topHp > 0
      ? Math.min(stack.topHp, creature.hp)
      : creature.hp;
    return total + Math.max(0, stack.count - 1) * creature.hp + topHp;
  }, 0);
}

/**
 * Estimates an attack through one or more sequential defenders without mutating
 * source armies or game state. Each sample carries surviving attacker HP forward.
 * @param {(import('../data/types.js').CreatureStack|null)[]} attackerArmy
 * @param {{army:(import('../data/types.js').CreatureStack|null)[], options?:any}[]} defenderStages
 * @param {{attackerAttack?:number,attackerDefense?:number,seed?:number,runs?:number}} [options]
 */
export function estimateAiCombatRisk(attackerArmy, defenderStages, options = {}) {
  const runs = options.runs ?? AI_COMBAT_RISK_RUNS;
  const initialHp = armyHp(attackerArmy);
  if (!Numb¶»§q«^