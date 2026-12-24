// @ts-check
import { BUILDINGS, townDailyGold } from '../data/buildings.js';
import { FACTIONS } from '../data/factions.js';
import { ROAD_COST } from '../data/terrain.js';
import { assessTownThreat } from './ai-town-defense.js';
import { getPlannedResourceRequirements, getProjectedResourceStock, getResourcePickupValue } from './ai-resource-strategy.js';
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
      // An enemy with a full movement allowance can reach the town next turn;
      // it is still a credible target for the AI's current response.
      if (threat.arrivalTurns > 1) continue;
      let bonus = HERO_THREAT_BONUS[assessment.level] ?? 0;
      if (threat.attackWinRate >= 70) bonus += 1;
      const id = String(threat.heroId);
      ¶»§q«^