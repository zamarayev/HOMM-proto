// @ts-check
import { BUILDINGS, townDailyGold } from '../data/buildings.js';
import { FACTIONS } from '../data/factions.js';
import { ROAD_COST } from '../data/terrain.js';
import { assessTownThreat } from './ai-town-defense.js';
import { getPlannedRecruitmentResourceRequirements, getPlannedResourceRequirements, getProjectedResourceStock, getResourcePickupValue } from './ai-resource-strategy.js';
import { AI_COMBAT_BASE_REWARDS, evaluateCombatEngagement } from './ai-combat-evaluation.js';
import { getHeroLossPenalty } from './ai-strategic-scoring.js';
import { getHeroRoleCategoryMultiplier, getStrategicActionCategory } from './ai-scoring-categories.js';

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
 * @param {{state:any,candidate:any,playerId:number,pathCost:number,combatRisk?:{winRate:number,averageLossRatio:number,averageWinLossRatio?:number}|null,heroThreatBonus?:number,attackingHero?:any,heroRoles?:Set<string>|string[]|string|null}} input
 */
export function scoreStrategicObjective({
  state, candidate, playerId, pathCost, combatRisk = null, heroThreatBonus = 0, attackingHero = null,
  heroRoles = null
}) {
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
    const recruitmentRequired = getPlannedRecruitmentResourceRequirements({ state, playerId })[resource] ?? 0;
    const recruitmentDeficit = Math.max(0, recruitmentRequired - projectedStock);
    // A mine that unlocks creatures already waiting in a dwelling is more
    // urgent than a generic resource shortage: it converts idle production
    // into troops and supports the passive garrison without draining gold.
    const recruitmentBonus = recruitmentDeficit > 0
      ? Math.min(16, 6 + Math.sqrt(recruitmentDeficit) * 3)
      : 0;
    const income = Math.max(0, Number(candidate.dailyIncome) || 0);
    value = 20 + urgency * 20 + recruitmentBonus
      + Math.min(Math.log2(1 + income) * 2, 8);
  } else if (candidate.objectiveType === 'town' || candidate.objectiveType === 'recapture_town'
    || candidate.id && state?.towns?.some(t => t.id === candidate.id)) {
    const income = townDailyGold(candidate);
    const townReward = candidate.isStrategic
      ? AI_COMBAT_BASE_REWARDS.strategicTown : AI_COMBAT_BASE_REWARDS.town;
    // Keep the long-standing objective-ranking scale distinct from raw reward
    // points. A 1500-point town is strategically important, but must not make
    // every town outrank urgent economic objectives by an order of magnitude.
    value = townReward / (1000 / 30) + Math.min(income / 1000, 4) * 3;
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
    // Keep independent heroes at 800 and enemy heroes at 1000 while
    // mapping both onto the bounded objective-selection scale.
    const independent = candidate.isIndependent === true || candidate.owner === null;
    const reward = independent
      ? AI_COMBAT_BASE_REWARDS.independentHero
      : AI_COMBAT_BASE_REWARDS.enemyHero;
    value = reward / 125 + Math.max(0, Math.min(26, Number(heroThreatBonus) || 0));
  } else if (candidate.objectiveType === 'monster' || candidate.type === 'monster') {
    value = 24;
  }

  // Combat rewards are discounted by the simulated win probability.
  // For hero-vs-hero combat, losses on victories are priced separately from
  // the full hero+army asset lost when the attacker is defeated. This avoids
  // charging the same defeated army twice.
  const combatType = candidate.objectiveType === 'monster' || candidate.type === 'monster'
    ? 'monster'
    : candidate.objectiveType === 'hero' ? 'hero'
      : ['town', 'recapture_town'].includes(candidate.objectiveType) ? 'town' : null;
  const combatEvaluation = combatRisk && combatType
    ? evaluateCombatEngagement({
      targetType: combatType,
      isIndependent: candidate.isIndependent === true || candidate.owner === null,
      isStrategic: candidate.isStrategic === true,
      strategicBenefit: candidate.strategicBenefit ?? 0,
      winRate: combatRisk.winRate,
      averageLossRatio: combatRisk.averageLossRatio
    })
    : null;
  const winProbability = combatEvaluation?.winProbability ?? 1;
  const averageWinLossRatio = Number.isFinite(combatRisk?.averageWinLossRatio)
    ? Math.max(0, Math.min(1, combatRisk.averageWinLossRatio))
    : Math.max(0, Math.min(1, combatRisk?.averageLossRatio ?? 0));
  const armyLossPenalty = combatRisk
    ? (combatType === 'hero' && attackingHero
      ? winProbability * averageWinLossRatio * 10
      : Math.max(0, Math.min(1, combatRisk.averageLossRatio)) * 10)
    : 0;
  // The existing objective scale maps the +1000 hero reward to 8 score units.
  // Apply the same conversion to the dynamic -500..-2000 hero/army loss value.
  const expectedHeroLossPenalty = combatType === 'hero' && combatRisk && attackingHero
    ? (1 - winProbability) * getHeroLossPenalty(attackingHero) / 125
    : 0;

  const category = getStrategicActionCategory(candidate.objectiveType ?? candidate.type);
  const roleMultiplier = category
    ? getHeroRoleCategoryMultiplier(heroRoles, category)
    : 1;

  // Role preference weights only the positive category value. Risk, travel and
  // asset-loss costs remain unchanged so specialization cannot hide bad plans.
  return value * roleMultiplier * winProbability
    - distanceCost - armyLossPenalty - expectedHeroLossPenalty;
}
