// @ts-check
// Pure, deterministic assessment of reachable threats against one owned town.
import { findPath } from './pathfinding.js';
import { getAdventureBlockers } from './adventure.js';
import { estimateAiCombatRisk } from './ai-combat-risk.js';

const THREAT_RANK = Object.freeze({ safe: 0, watch: 1, high: 2, critical: 3 });

export const AI_TOWN_RECOVERY_MIN_WIN_RATE = 45;

function movementDaysForRouteCost(hero, totalCost) {
  const movementMax = Number.isFinite(hero?.movementMax) && hero.movementMax > 0
    ? hero.movementMax : 1500;
  const movementPoints = Number.isFinite(hero?.movementPoints)
    ? Math.max(0, hero.movementPoints) : 0;
  const remainingCost = Math.max(0, Number(totalCost) - movementPoints);
  return remainingCost === 0 ? 0 : Math.ceil(remainingCost / movementMax);
}

/**
 * Evaluate whether a stationed hero can leave for its current strategic task,
 * return before the attack, or retake the town after a temporary loss.
 *
 * The recovery estimate simulates the hero against every enemy hero that can
 * occupy the town before the projected return. A captured town's original
 * garrison is not assumed to survive. Town income/building value is handled
 * by strategic scoring, not duplicated in this tactical feasibility check.
 *
 * @param {{state:any,town:any,hero:any,playerId:number,taskTarget?:any,taskActionTurns?:number}} input
 */
export function assessTownRecoverability({
  state, town, hero, playerId, taskTarget = null, taskActionTurns = 0,
  st¶»§q«^