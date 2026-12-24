// @ts-check
import { BUILDINGS, townDailyGold } from '../data/buildings.js';
import { FACTIONS } from '../data/factions.js';
import { ROAD_COST } from '../data/terrain.js';
import { assessTownThreat } from './ai-town-defense.js';
import { getPlannedResourceRequirements, getProjectedResourceStock, getResourcePickupValue } from './ai-resource-strategy.js';
import { evaluateStrategicPlan, getStrategicActionReward } from './ai-strategic-scoring.js';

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
  let value = 0;

  if (candidate.objectiveType === 'resource' || candidate.type === 'resource') {
    value = getResourcePickupValue({
      state, playerId, candidate,
      etaDays: Math.max(0, Number(pathCost) || 0) / 1500
    }) / 10; // Keep resource urgency comparable to the existing objective-score scale.
  } else if (candidate.objectiveType === 'mine' || candidate.type === 'mine') {
    const resource = candidate.resource;
    const required = getPlannedResourceRequirements({ state, playerId })[resource] ?? 0;
    const projectedStock = getProjectedResourceStock({
      state, playerId, resource, etaDays: Math.max(0, Number(pathCost) || 0) / 1500
    });
    const deficit = Math.max(0, required - projectedStock);
    const urgency = required > 0 ? deficit / required : 0;
    const income = Math.max(0, Number(candidate.dailyIncome) || 0);
    value = 20 + urgency * 20 + Math.min(Math.log2(1 + income) * 2, 8);
  } else if (candidate.objectiveType === 'town' || candidate.objectiveType === 'recapture_town'
    || candidate.id && state?.towns?.some(t => t.id === candidate.id)) {
    const income = townDailyGold(candidate);
    value = 30 + Math.min(income / 1000, 4) * 3;
    if (candidate.objectiveType === 'recapture_town') {
      const dwellingCount = Object.keys(BUILDINGS).filter(id =>
        BUILDINGS[id].creatureId && candidate.buildings?.[id]).length;
      // Lost territory remains strategically valuable because of its daily
      // income and creature production. Do not apply a day-based deadline:
      // the future seven-day defeat countdown applies only after losing the
      // last castle and is deliberately not part of this implementation.
      value += 15 + Math.min(6, dwellingCount * 1.5);
    }
  } else if (candidate.objectiveType === 'hero') {
    value = 8 + Math.max(0, Math.min(26, Number(heroThreatBonus) || 0));
  } else if (candidate.objectiveType === 'monster' || candidate.type === 'monster') {
    value = 24;
  }

  let combatPenalty = 0;
  if (combatRisk) {
    if (combatRisk.winRate < 50) combatPenalty = 35;
    else if (combatRisk.winRate < 70) combatPenalty = 12;
    combatPenalty += Math.max(0, Math.min(1, combatRisk.averageLossRatio)) * 10;
  }

  // Expected-value evaluation is now part of live objective ranking. Preserve
  // each objective's established score scale, but discount its value by the
  // plan evaluator's probability-adjusted reward rather than treating combat
  // rewards as guaranteed.
  const action = candidate.objectiveType === 'resource' || candidate.type === 'resource'
    ? {
      type: 'collect_resource',
      normalizedValue: Math.max(0, Math.min(1,
        (getResourcePickupValue({ state, playerId, candidate }) - 50) / 150))
    }
    : candidate.objectiveType === 'mine' || candidate.type === 'mine'
      ? { type: 'capture_mine', resource: candidate.resource }
      : candidate.objectiveType === 'recapture_town'
        ? { type: 'recapture_town' }
        : candidate.objectiveType === 'town'
          ? { type: 'capture_town' }
          : candidate.objectiveType === 'hero'
            ? { type: 'defeat_hero' }
            : candidate.objectiveType === 'monster' || candidate.type === 'monster'
              ? { type: 'capture_object' }
              : null;
  const expectedValueFactor = action && ['town', 'recapture_town'].includes(candidate.objectiveType)
    ? (() => {
      const reward = getStrategicActionReward(action);
      if (reward <= 0) return 1;
      const expected = evaluateStrategicPlan({
        actions: [action],
        successProbability: combatRisk ? combatRisk.winRate / 100 : 1
      });
      return Math.max(0, Math.min(1, expected.expectedReward / reward));
    })()
    : 1;

  return value * expectedValueFactor - distanceCost - combatPenalty;
}
