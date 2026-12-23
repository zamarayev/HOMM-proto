// @ts-check
// Bounded, read-only route valuation: one safe pickup/capture before the chosen objective.
import { findPath } from './pathfinding.js';
import { tileIndex } from '../data/types.js';
import { ROAD_COST } from '../data/terrain.js';
import { scoreStrategicObjective } from './ai-strategy.js';

export const AI_ROUTE_VALUE_MAX_DETOUR = ROAD_COST * 2;
export const AI_ROUTE_VALUE_MIN_BONUS = 5;
export const AI_ROUTE_VALUE_MAX_CANDIDATES = 12;
const DETOUR_PENALTY_PER_ROAD = 4.5;

/**
 * Find a route through at most one non-combat reward without changing A* movement rules.
 * Only map resources and neutral mines qualify; monsters, heroes and enemy-owned mines
 * are deliberately excluded from this first version.
 *
 * @param {{state:any,hero:any,target:any,playerId:number,blocked:Set<number>,directPath:any,isForceConcentrationParticipant?:boolean}} input
 * @returns {{path:{tiles:any[],total:number},intermediate:any,bonus:number,extraCost:number}|null}
 */
export function findValuableIntermediateRoute({ state, hero, target, playerId, blocked, directPath, isForceConcentrationParticipant = false }) {
  if (!state?.map || !hero || !target || !directPath?.tiles?.length) return null;
  // Coordinated attackers must preserve the shared assault route instead of
  // independently diverting through economic rewards.
  if (isForceConcentrationParticipant) return null;
  if (!['town', 'mine'].includes(target.objectiveType)) return null;

  const objects = (state.map.objects ?? [])
    .filter(object => {
      if (!Number.isFinite(Number(object.x)) || !Number.isFinite(Number(object.y))) return false;
      if (object.type === 'resource') {
        return Number.isFinite(Number(object.amount)) && Number(object.amount) > 0;
      }
      return object.type === 'mine' && object.owner == null
        && Number.isFinite(Number(object.dailyIncome)) && Number(object.dailyIncome) > 0;
    })
    // Cheap lower-bound ordering keeps the expensive path searches bounded and
    // prioritizes nearby candidates; id provides deterministic tie-breaking.
    .sort((a, b) => {
      const distanceA = Math.abs(a.x - hero.x) + Math.abs(a.y - hero.y);
      const distanceB = Math.abs(b.x - hero.x) + Math.abs(b.y - hero.y);
      return distanceA - distanceB || String(a.id).localeCompare(String(b.id));
    })
    .slice(0, AI_ROUTE_VALUE_MAX_CANDIDATES);
  let best = null;

  for (const intermediate of objects) {
    if (intermediate.x === hero.x && intermediate.y === hero.y) continue;
    if (intermediate.x === target.x && intermediate.y === target.y) continue;
    if (target.id != null && intermediate.id != null
      && String(target.id) === String(intermediate.id)) continue;

    const first = findPath(state.map, { x: hero.x, y: hero.y }, intermediate, blocked);
    if (!first?.tiles?.length) continue;

    // Prevent the second leg from walking back over the first leg or through the
    // hero's original tile. The intermediate tile remains a legal start tile.
    const onwardBlocked = new Set(blocked);
    onwardBlocked.add(tileIndex(state.map, hero.x, hero.y));
    for (const tile of first.tiles.slice(0, -1)) {
      onwardBlocked.add(tileIndex(state.map, tile.x, tile.y));
    }
    const onward = findPath(state.map, intermediate, target, onwardBlocked);
    if (!onward?.tiles?.length) continue;

    const total = first.total + onward.total;
    const extraCost = Math.max(0, total - directPath.total);
    if (extraCost > AI_ROUTE_VALUE_MAX_DETOUR) continue;

    const value = scoreStrategicObjective({
      state, candidate: intermediate, playerId, pathCost: 0
    });
    const bonus = value - (extraCost / ROAD_COST) * DETOUR_PENALTY_PER_ROAD;
    if (bonus < AI_ROUTE_VALUE_MIN_BONUS) continue;

    const candidate = {
      path: { tiles: [...first.tiles, ...onward.tiles], total },
      intermediate,
      bonus,
      extraCost
    };
    if (!best || candidate.bonus > best.bonus
      || (candidate.bonus === best.bonus && candidate.extraCost < best.extraCost)
      || (candidate.bonus === best.bonus && candidate.extraCost === best.extraCost
        && String(intermediate.id).localeCompare(String(best.intermediate.id)) < 0)) {
      best = candidate;
    }
  }

  return best;
}
