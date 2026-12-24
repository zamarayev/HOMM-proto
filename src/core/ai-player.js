// @ts-check
// Deterministic, bounded first-pass AI turn. No DOM or rendering dependencies.
import { findPath } from './pathfinding.js';
import { applyBattleResult, applyHeroBattleResult, applyTownBattleResult, getAdventureBlockers, stepHero, visitTile } from './adventure.js';
import { createBattle, createSeededRng, getSurvivingAttackerStacks, getSurvivingDefenderStacks, runToEnd } from './combat.js';
import { CREATURES } from '../data/creatures.js';
import { BUILDINGS } from '../data/buildings.js';
import { FACTIONS } from '../data/factions.js';
import { buildStructure, canBuild, canRecruit, isBuildingAvailableToTown, maxRecruitCount, recruitCreature, transferArmyStack } from './town.js';
import { RESOURCE_IDS } from '../data/types.js';
import { assessTownRecoverability, assessTownThreat, chooseTownDefenseAssignment, chooseTownDefenseFallback } from './ai-town-defense.js';
import { getEnemyHeroThreatBonuses, scoreStrategicObjective } from './ai-strategy.js';
import { estimateAiCombatRisk } from './ai-combat-risk.js';
import { AI_COMBAT_MIN_WIN_RATE, evaluateCombatEngagement } from './ai-combat-evaluation.js';
import { findSafeTownExcursionRoute, findValuableIntermediateRoute } from './ai-route-value.js';
import { buildForceConcentrationPlan } from './ai-force-concentration.js';
import { chooseRegroupAssignment, chooseRecruitmentFallback, recruitFallbackAtTown } from './ai-fallback.js';
import { AI_HERO_ROLES, createHeroRoleAssignments, setHeroRole } from './ai-hero-roles.js¶»§q«^