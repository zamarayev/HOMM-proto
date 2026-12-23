// @ts-check
import { BUILDINGS, townDailyGold } from '../data/buildings.js';
import { FACTIONS } from '../data/factions.js';
import { ROAD_COST } from '../data/terrain.js';
import { assessTownThreat } from './ai-town-defense.js';
import { getAiTownRecoveryUrgency } from './ai-town-recovery.js';

const HERO_THREAT_BONUS = Object.freeze({ high: 1, critical: 1 });

/** Build one bounded turn-local bonus per enemy hero, assessing each owned town once. */
export function getEnemyHeroThreatBonuses(state, playerId) {
  const bonuses = new Map();
  const towns = (state?.towns ?? []).filter(town => town.owner === playerId)
    .sort((a, b) => String(a.id).localeCompare(String(b.id)));
  for (const town of towns) {
    const assessment = assessTownThreat(state, town, playerId);
    for (const threat of assessment.threats) {
      if (threat.arrivalTurns > 0) continue;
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
 * @param {{state:any,candidate:any,playerId:number,pathCost:number,combatRisk?:{winRate:number,averageLossRatio:number}|null,heroThreatBonus?:number}} input
 */
export function scoreStrategicObjective({ state, candidate, playerId, pathCost, combatRisk = null, heroThreatBonus = 0 }) {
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
  } else if (candidate.objectiveType === 'town' || candidate.objectiveType === 'recapture_town'
    || candidate.id && state?.towns?.some(t => t.id === candidate.id)) {
    const income = townDailyGold(candidate);
    value = 30 + Math.min(income / 1000, 4) * 3;
    if (candidate.objectiveType === 'recapture_town') {
      const recoveryAge = getAiTownRecoveryUrgency(candidate.recoveryAgeDays ?? 0);
      const dwellingCount = Object.keys(BUILDINGS).filter(id =>
        BUILDINGS[id].creatureId && candidate.buildings?.[id]).length;
      // Lost territory is a persistent strategic liability: daily income,
      // creature production and the approaching seven-day recovery window matter.
      // This raises priority without bypassing the combat viability check.
      value += 15 + recoveryAge * 2 + Math.min(6, dwellingCount * 1.5);
    }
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
