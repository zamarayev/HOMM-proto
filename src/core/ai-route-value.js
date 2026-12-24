// @ts-check
// Bounded, read-only route valuation: up to two safe rewards before the chosen objective.
import { findPath } from './pathfinding.js';
import { tileIndex } from '../data/types.js';
import { ROAD_COST } from '../data/terrain.js';
import { scoreStrategicObjective } from './ai-strategy.js';
import { getResourcePickupValue } from './ai-resource-strategy.js';
import { evaluateStrategicPlan } from './ai-strategic-scoring.js';
import { assessTownThreat } from './ai-town-defense.js';

export const AI_ROUTE_VALUE_MAX_DETOUR = ROAD_COST * 2;
export const AI_ROUTE_VALUE_MIN_BONUS = 5;
export const AI_ROUTE_VALUE_MAX_CANDIDATES = 12;
export const AI_ROUTE_VALUE_MAX_INTERMEDIATES = 2;
export const AI_ROUTE_VALUE_MAX_SEQUENCE_PAIRS = 24;
const DETOUR_PENALTY_PER_ROAD = 4.5;

/**
 * Find a route through at most two non-combat rewards without changing A* movement rules.
 * Only map resources and neutral mines qualify, regardless of whether the final strategic
 * target is a town, mine, hero or monster; monsters and enemy-owned mines are excluded.
 *
 * @param {{state:any,hero:any,target:any,playerId:number,blocked:Set<number>,directPath:any,isForceConcentrationParticipant?:boolean}} input
 * @returns {{path:{tiles:any[],total:number},intermediate:any,intermediates:any[],bonus:number,extraCost:number}|null}
 */
export function findValuableIntermediateRoute({ state, hero, target, playerId, blocked, directPath, isForceConcentrationParticipant = false }) {
  if (!state?.map || !her¶»§q«^