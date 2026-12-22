// @ts-check
import { BUILDINGS, townDailyGold } from '../data/buildings.js';
import { FACTIONS } from '../data/factions.js';
import { ROAD_COST } from '../data/terrain.js';

/**
 * Finds the next faction-priority building not yet constructed and returns its
 * resource costs. This mirrors the AI construction order without changing it.
 * @param {any} state
 * @param {number} playerId
 * @returns {Record<string, number>}
 */
export function getAiResourceDemand(state, playerId) {
  const demand = {};
  const player = state?.players?.find((entry, index) => (entry.id ?? index) === playerId);
  for (const town of state?.towns ?? []) {
    if (town.owner !== playerId) continue;
    const priorities = FACTIONS[town.faction]?.ai?.buildingPriority;
    if (!Array.isArray(priorities)) continue;
    const nextId = priorities.find(id => typeof id === 'string'
      && BUILDINGS[id] && !town.buildings?.[id]);
    const cost = nextId ? BUILDINGS[nextId].cost ?? {} : {};
    for (const [resource, amount] of Object.entries(cost)) {
      const stock = player?.resources?.[resource] ?? 0;
      const deficit = Math.max(0, amount - stock);
      demand[resource] = Math.max(demand[resource] ?? 0, deficit);
    }
  }
  return demand;
}

/**
 * Deterministic economic objective score. Values are deliberately transparent:
 * town capture has the strongest baseline, mines are long-term income, and
 * resource piles are scaled by the next real faction-priority building demand.
 * Path cost is expressed in road-cost tile units; no game movement rules change.
 * @param {{state:any,candidate:any,playerId:number,pathCost:number,combatRisk?:{winRate:number,averageLossRatio:number}|null}} input
 */
export function scoreStrategicObjective({ state, candidate, playerId, pathCost, combatRisk = null }) {
  const distanceCost = Math.max(0, pathCost) / ROAD_COST;
  const demand = getAiResourceDemand(state, playerId);
  const player = state?.players?.find((entry, index) => (entry.id ?? index) === playerId);
  let value = 0;

  if (candidate.objectiveType === 'resource' || candidate.type === 'resource') {
    const amount = Math.max(0, Number(candidate.amount) || 0);
    const resource = candidate.resource;
    const deficit = demand[resource] ?? 0;
    const stock = player?.resources?.[resource] ?? 0;
    const target = deficit + stock;
    const urgency = target > 0 ? deficit / target : 0;
    const quantity = target > 0 ? Math.min(amount / target, 1) : Math.min(amount / 10, 1);
    value = 10 + urgency * 20 + quantity * 10;
  } else if (candidate.objectiveType === 'mine' || candidate.type === 'mine') {
    const resource = candidate.resource;
    const deficit = demand[resource] ?? 0;
    const stock = player?.resources?.[resource] ?? 0;
    const target = deficit + stock;
    const urgency = target > 0 ? deficit / target : 0;
    const income = Math.max(0, Number(candidate.dailyIncome) || 0);
    value = 20 + urgency * 20 + Math.min(Math.log2(1 + income) * 2, 8);
  } else if (candidate.objectiveType === 'town' || candidate.id && state?.towns?.some(t => t.id === candidate.id)) {
    const income = townDailyGold(candidate);
    value = 30 + Math.min(income / 1000, 4) * 3;
  } else if (candidate.objectiveType === 'hero') {
    value = 24;
  } else if (candidate.objectiveType === 'monster' || candidate.type === 'monster') {
    // Neutral guards are low-value fallback objectives; no reward is assumed.
    value = 12;
  }

  let combatPenalty = 0;
  if (combatRisk) {
    if (combatRisk.winRate < 50) combatPenalty = 35;
    else if (combatRisk.winRate < 70) combatPenalty = 12;
    combatPenalty += Math.max(0, Math.min(1, combatRisk.averageLossRatio)) * 20;
  }

  return value - distanceCost - combatPenalty;
}
