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
  if (!Number.isInteger(runs) || runs <= 0 || initialHp <= 0) {
    return { runs: 0, winRate: 0, averageLossRatio: 1 };
  }

  let wins = 0;
  let totalLossRatio = 0;
  let totalWinLossRatio = 0;
  let winSamples = 0;
  let totalDefeatLossRatio = 0;
  let defeatSamples = 0;
  const stages = (defenderStages ?? []).filter(stage => armyHp(stage.army) > 0);

  for (let sample = 0; sample < runs; sample++) {
    let survivors = cloneArmy(attackerArmy);
    let won = true;

    for (let stageIndex = 0; stageIndex < stages.length; stageIndex++) {
      const stage = stages[stageIndex];
      const seed = ((options.seed ?? 1009) + sample * 7919 + stageIndex * 104729) | 0;
      const battle = createBattle(survivors, stage.army, createSeededRng(seed), {
        attackerAttack: options.attackerAttack ?? 0,
        attackerDefense: options.attackerDefense ?? 0,
        ...(stage.options ?? {})
      });
      const result = runToEnd(battle);
      survivors = getSurvivingAttackerStacks(battle);
      if (result.winner !== 'attacker') {
        won = false;
        break;
      }
    }

    const sampleLossRatio = Math.min(1, Math.max(0, (initialHp - armyHp(survivors)) / initialHp));
    if (won) {
      wins++;
      winSamples++;
      totalWinLossRatio += sampleLossRatio;
    } else {
      defeatSamples++;
      totalDefeatLossRatio += sampleLossRatio;
    }
    totalLossRatio += sampleLossRatio;
  }

  return {
    runs,
    winRate: Math.round((wins / runs) * 100),
    averageLossRatio: totalLossRatio / runs,
    averageWinLossRatio: winSamples ? totalWinLossRatio / winSamples : 0,
    averageDefeatLossRatio: defeatSamples ? totalDefeatLossRatio / defeatSamples : 0
  };
}
