// @ts-check
// Strategic comparison between protecting an owned town and preserving an
// active expedition. This module is deterministic and does not mutate state.
import { findPath } from './pathfinding.js';
import { getAdventureBlockers } from './adventure.js';
import { estimateAiCombatRisk } from './ai-combat-risk.js';

function armyAlive(army) {
  return Array.isArray(army) && army.some(stack => stack && stack.count > 0);
}

function armySize(army) {
  return (army ?? []).reduce((total, stack) => total + Math.max(0, Number(stack?.count) || 0), 0);
}

function clamp(value, min = 0, max = 1) {
  return Math.max(min, Math.min(max, Number(value) || 0));
}

/**
 * Estimate whether another friendly hero could realistically retake a town
 * after its loss. This is deliberately conservative: it compares against the
 * strongest currently approaching enemy at full strength.
 * @param {any} state
 * @param {any} town
 * @param {number} ownerId
 * @param {string|number} excludedHeroId
 */
export function estimateTownRecoveryPotential(state, town, ownerId, excludedHeroId, threat = null) {
  const threatenedIds = new Set((threat?.threats ?? []).map(item => String(item.heroId)));
  const enemies = (state.heroes ?? [])
    .filter(hero => hero.owner !== ownerId && armyAlive(hero.army)
      && (!threatenedIds.size || threatenedIds.has(String(hero.id))))
    .sort((a, b) => armySize(b.army) - armySize(a.army)
      || String(a.id).localeCompare(String(b.id)))
    .slice(0, 1);
  const allies = (state.heroes ?? [])
    .filter(hero => hero.owner === ownerId && String(hero.id) !== String(excludedHeroId) && armyAlive(hero.army))
    .sort((a, b) => String(a.id).localeCompare(String(b.id)));

  let best = 0;
  for (const ally of allies) {
    const route = findPath(
      state.map,
      { x: ally.x, y: ally.y },
      town,
      getAdventureBlockers(state, ally)
    );
    if (!route?.tiles?.length) continue;
    const movement = Number(ally.movementMax) > 0 ? ally.movementMax : 1500;
    const arrivalTurns = Math.ceil(Math.max(0, route.total - Math.max(0, ally.movementPoints ?? 0)) / movement);
    if (arrivalTurns > 4) continue;

    const likelyAttackers = enemies.length ? enemies : [null];
    for (const enemy of likelyAttackers) {
      const winRate = enemy
        ? estimateAiCombatRisk(ally.army, [{ army: enemy.army }], {
          attackerAttack: ally.attack ?? 0,
          attackerDefense: ally.defense ?? 0,
          seed: ((Number(state.day ?? 1) * 65537) + String(ally.id).length * 313 + String(enemy.id).length) | 0
        }).winRate
        : 100;
      const travelFactor = Math.max(0.15, 1 - arrivalTurns * 0.2);
      best = Math.max(best, clamp(winRate / 100) * travelFactor);
    }
  }
  return Math.round(best * 100) / 100;
}

/**
 * Compare the expected cost of losing a town with the value of continuing
 * the hero's current objective.
 *
 * @param {{state:any,town:any,threat:any,objective:any,recoveryPotential?:number}} input
 */
export function evaluateTownStrategicRisk({
  state, town, threat, objective, recoveryPotential = 0
}) {
  const strongest = (threat?.threats ?? []).reduce((best, item) => {
    const urgency = item.arrivalTurns <= 0 ? 1
      : item.arrivalTurns === 1 ? 0.85
        : item.arrivalTurns === 2 ? 0.55 : 0.25;
    const score = clamp(item.attackWinRate / 100) * urgency;
    return !best || score > best.score ? { ...item, score } : best;
  }, null);
  if (!strongest || threat.level === 'safe') {
    return { action: 'continue', defenseRisk: 0, offensiveValue: Number(objective?.score) || 0, recoveryPotential };
  }

  const urgency = strongest.arrivalTurns <= 0 ? 1
    : strongest.arrivalTurns === 1 ? 0.85
      : strongest.arrivalTurns === 2 ? 0.55 : 0.25;
  const attackChance = clamp(strongest.attackWinRate / 100);
  const buildingCount = Object.values(town?.buildings ?? {}).filter(Boolean).length;
  const townValue = 1 + Math.min(8, buildingCount) * 0.055;
  const defenseRisk = attackChance * urgency * townValue;
  const recovery = clamp(recoveryPotential);
  // Recovery potential reduces the strategic cost of a temporary town loss,
  // but never makes a highly exposed town completely disposable.
  const adjustedRisk = defenseRisk * (1 - recovery * 0.55);
  const offensiveValue = clamp((Number(objective?.score) || 0) / 60);
  const defendThreshold = 0.28 + offensiveValue * 0.42;

  let action = 'continue';
  if (adjustedRisk >= defendThreshold) action = 'defend';
  else if (recovery >= 0.55 && strongest.attackWinRate >= 30) action = 'prepare_recovery';

  return {
    action,
    defenseRisk: Math.round(adjustedRisk * 100) / 100,
    rawDefenseRisk: Math.round(defenseRisk * 100) / 100,
    offensiveValue: Math.round(offensiveValue * 100) / 100,
    recoveryPotential: recovery
  };
}
