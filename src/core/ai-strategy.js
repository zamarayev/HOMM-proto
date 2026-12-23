// @ts-check
import { BUILDINGS, townDailyGold } from '../data/buildings.js';
import { FACTIONS } from '../data/factions.js';
import { ROAD_COST } from '../data/terrain.js';
import { assessTownThreat } from './ai-town-defense.js';

const HERO_THREAT_BONUS = Object.freeze({ high: 1, critical: 1 });

/** Build one bounded turn-local bonus per enemy hero, assessing each owned town once. */
export function getEnemyHeroThreatBonuses(state, playerId) {
  const bonuses = new Map();
  const towns = (state?.towns ?? []).filter(town => town.owner === playerId)
    .sort((a, b) => String(a.id).localeCompare(String(b.id)));
  for (const town of towns) {
    const assessment = assessTownThreat(state, town, playerId);
    for (const threat of assessment.threats) {
      // An enemy with a full movement allowance can reach the town next turn;
      // it is still a credible target for the AI's current response.
      if (threat.arrivalTurns > 1) continue;
      let bonus = HERO_THREAT_BONUS[assessment.level] ?? 0;
      if (threat.attackWinRate >= 70) bonus += 1;
      const id = String(threat.heroId);
      bonuses.set(id, Math.max(bonuses.get(id) ?? 0, Math.min(2, bonus)));
    }
  }
  return bonuses;
}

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
 * Deterministic strategic objective score. Enemy heroes gain a bounded bonus
 * only when the shared town-threat model identifies them as credible threats.
 * @param {{state:any,candidate:any,playerId:number,pathCost:number,returnCost?:number,combatRisk?:{winRate:number,averageLossRatio:number}|null,heroThreatBonus?:number}} input
 */
export function scoreStrategicObjective({ state, candidate, playerId, pathCost, returnCost = 0, combatRisk = null, heroThreatBonus = 0 }) {
  const outboundCost = Math.max(0, pathCost);
  // Return distance is weighted below outbound distance so valuable remote
  // mines remain possible multi-turn expeditions rather than being forbidden.
  const distanceCost = (outboundCost + Math.max(0, returnCost) * 0.75) / ROAD_COST;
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
    // Resource piles are useful when they close a concrete building deficit,
    // but should not outrank strategic expansion merely because they are nearby.
    value = 10 + urgency * 16 + quantity * 10;
  } else if (candidate.objectiveType === 'mine' || candidate.type === 'mine') {
    const resource = candidate.resource;
    const deficit = demand[resource] ?? 0;
    const stock = player?.resources?.[resource] ?? 0;
    const target = deficit + stock;
    const urgency = target > 0 ? deficit / target : 0;
    const income = Math.max(0, Number(candidate.dailyIncome) || 0);
    // High-demand mines remain worthwhile, while already-satisfied economy
    // no longer pulls the AI away from expanding or defending its towns.
    value = 20 + urgency * 12 + Math.min(Math.log2(1 + income) * 2, 8);
  } else if (candidate.objectiveType === 'town' || candidate.id && state?.towns?.some(t => t.id === candidate.id)) {
    const income = townDailyGold(candidate);
    value = 38 + Math.min(income / 1000, 4) * 3;
  } else if (candidate.objectiveType === 'hero') {
    value = 8 + Math.max(0, Math.min(26, Number(heroThreatBonus) || 0));
  } else if (candidate.objectiveType === 'monster' || candidate.type === 'monster') {
    value = 12;
  }

  let combatPenalty = 0;
  if (combatRisk) {
    if (combatRisk.winRate < 50) combatPenalty = 35;
    else if (combatRisk.winRate < 70) combatPenalty = 12;
    combatPenalty += Math.max(0, Math.min(1, combatRisk.averageLossRatio)) * 10;
  }
  return value - distanceCost - combatPenalty;
}
