// @ts-check
// Bounded, read-only route valuation: up to two safe rewards before the chosen objective.
import { findPath } from './pathfinding.js';
import { tileIndex } from '../data/types.js';
import { ROAD_COST } from '../data/terrain.js';
import { scoreStrategicObjective } from './ai-strategy.js';

export const AI_ROUTE_VALUE_MAX_DETOUR = ROAD_COST * 2;
export const AI_ROUTE_VALUE_MIN_BONUS = 5;
export const AI_ROUTE_VALUE_MAX_CANDIDATES = 12;
export const AI_ROUTE_VALUE_MAX_INTERMEDIATES = 2;
export const AI_ROUTE_VALUE_MAX_SEQUENCE_PAIRS = 24;
const DETOUR_PENALTY_PER_ROAD = 4.5;

/**
 * Find a route through at most two non-combat rewards without changing A* movement rules.
 * Only map resources and neutral mines qualify; monsters, heroes and enemy-owned mines
 * are deliberately excluded.
 *
 * @param {{state:any,hero:any,target:any,playerId:number,blocked:Set<number>,directPath:any,isForceConcentrationParticipant?:boolean}} input
 * @returns {{path:{tiles:any[],total:number},intermediate:any,intermediates:any[],bonus:number,extraCost:number}|null}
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
    .sort((a, b) => {
      const distanceA = Math.abs(a.x - hero.x) + Math.abs(a.y - hero.y);
      const distanceB = Math.abs(b.x - hero.x) + Math.abs(b.y - hero.y);
      return distanceA - distanceB || String(a.id).localeCompare(String(b.id));
    })
    .slice(0, AI_ROUTE_VALUE_MAX_CANDIDATES);

  const eligible = objects.filter(object =>
    !(object.x === hero.x && object.y === hero.y)
    && !(object.x === target.x && object.y === target.y)
    && !(target.id != null && object.id != null && String(target.id) === String(object.id))
  );
  let best = null;

  const consider = (intermediates, legs, value) => {
    const total = legs.reduce((sum, leg) => sum + leg.total, 0);
    const extraCost = Math.max(0, total - directPath.total);
    if (extraCost > AI_ROUTE_VALUE_MAX_DETOUR) return;
    const bonus = value - (extraCost / ROAD_COST) * DETOUR_PENALTY_PER_ROAD;
    if (bonus < AI_ROUTE_VALUE_MIN_BONUS) return;

    const tiles = legs.flatMap(leg => leg.tiles);
    // A route is executable only when every tile is visited at most once.
    const visited = new Set();
    for (const tile of tiles) {
      const index = tileIndex(state.map, tile.x, tile.y);
      if (visited.has(index)) return;
      visited.add(index);
    }

    const candidate = {
      path: { tiles, total },
      intermediate: intermediates[0],
      intermediates,
      bonus,
      extraCost
    };
    if (!best || candidate.bonus > best.bonus
      || (candidate.bonus === best.bonus && candidate.intermediates.length < best.intermediates.length)
      || (candidate.bonus === best.bonus && candidate.intermediates.length === best.intermediates.length
        && candidate.extraCost < best.extraCost)
      || (candidate.bonus === best.bonus && candidate.intermediates.length === best.intermediates.length
        && candidate.extraCost === best.extraCost
        && intermediates.map(item => String(item.id)).join(':')
          .localeCompare(best.intermediates.map(item => String(item.id)).join(':')) < 0)) {
      best = candidate;
    }
  };

  const rewardValue = intermediate => scoreStrategicObjective({
    state, candidate: intermediate, playerId, pathCost: 0
  });

  // Preserve the original one-reward option as a candidate in the same ranking.
  let sequencePairsEvaluated = 0;
  for (const firstObject of eligible) {
    const first = findPath(state.map, { x: hero.x, y: hero.y }, firstObject, blocked);
    if (!first?.tiles?.length) continue;

    const blockedAfterFirst = new Set(blocked);
    blockedAfterFirst.add(tileIndex(state.map, hero.x, hero.y));
    for (const tile of first.tiles.slice(0, -1)) {
      blockedAfterFirst.add(tileIndex(state.map, tile.x, tile.y));
    }
    const onward = findPath(state.map, firstObject, target, blockedAfterFirst);
    if (onward?.tiles?.length) {
      consider([firstObject], [first, onward], rewardValue(firstObject));
    }

    // A second distinct reward may be visited before the unchanged final objective.
    for (const secondObject of eligible) {
      if (sequencePairsEvaluated >= AI_ROUTE_VALUE_MAX_SEQUENCE_PAIRS) break;
      if (secondObject === firstObject
        || (secondObject.x === firstObject.x && secondObject.y === firstObject.y)
        || (firstObject.id != null && secondObject.id != null
          && String(firstObject.id) === String(secondObject.id))) continue;
      sequencePairsEvaluated++;

      const second = findPath(state.map, firstObject, secondObject, blockedAfterFirst);
      if (!second?.tiles?.length) continue;

      const blockedAfterSecond = new Set(blockedAfterFirst);
      blockedAfterSecond.add(tileIndex(state.map, firstObject.x, firstObject.y));
      for (const tile of second.tiles.slice(0, -1)) {
        blockedAfterSecond.add(tileIndex(state.map, tile.x, tile.y));
      }
      const finalLeg = findPath(state.map, secondObject, target, blockedAfterSecond);
      if (!finalLeg?.tiles?.length) continue;

      consider(
        [firstObject, secondObject],
        [first, second, finalLeg],
        rewardValue(firstObject) + rewardValue(secondObject)
      );
    }
  }

  return best;
}


export const AI_TOWN_EXCURSION_MAX_HOME_DISTANCE = ROAD_COST * 2;

/**
 * Find a one-turn resource pickup excursion for a hero already at or near an
 * owned town. The route must collect the resource and finish back in that town
 * within the hero's current movement budget. It never routes through mines:
 * mine ownership remains an ordinary strategic objective.
 *
 * @param {{state:any,hero:any,playerId:number,blocked:Set<number>}} input
 * @returns {{path:{tiles:any[],total:number},resource:any,town:any,score:number}|null}
 */
export function findSafeTownExcursionRoute({ state, hero, playerId, blocked }) {
  if (!state?.map || !hero || !Number.isFinite(hero.movementPoints) || hero.movementPoints <= 0) return null;

  const homes = (state.towns ?? [])
    .filter(town => town.owner === playerId)
    .map(town => ({
      town,
      path: findPath(state.map, { x: hero.x, y: hero.y }, town, blocked)
    }))
    .filter(entry => entry.path && entry.path.total <= AI_TOWN_EXCURSION_MAX_HOME_DISTANCE)
    .sort((a, b) => a.path.total - b.path.total || String(a.town.id).localeCompare(String(b.town.id)));

  if (!homes.length) return null;

  const resources = (state.map.objects ?? [])
    .filter(object => object.type === 'resource'
      && Number.isFinite(Number(object.amount)) && Number(object.amount) > 0
      && !(object.x === hero.x && object.y === hero.y))
    .sort((a, b) => {
      const da = Math.abs(a.x - hero.x) + Math.abs(a.y - hero.y);
      const db = Math.abs(b.x - hero.x) + Math.abs(b.y - hero.y);
      return da - db || String(a.id).localeCompare(String(b.id));
    })
    .slice(0, AI_ROUTE_VALUE_MAX_CANDIDATES);

  let best = null;
  for (const { town } of homes) {
    for (const resource of resources) {
      if (resource.x === town.x && resource.y === town.y) continue;
      const outbound = findPath(state.map, { x: hero.x, y: hero.y }, resource, blocked);
      if (!outbound?.tiles?.length) continue;
      const inbound = findPath(state.map, resource, town, blocked);
      if (!inbound) continue;

      const total = outbound.total + inbound.total;
      if (total > hero.movementPoints) continue;
      const score = scoreStrategicObjective({
        state, candidate: resource, playerId, pathCost: total
      }) - (total / ROAD_COST) * 2;
      if (score < AI_ROUTE_VALUE_MIN_BONUS) continue;

      const candidate = {
        path: { tiles: [...outbound.tiles, ...inbound.tiles], total },
        resource,
        town,
        score
      };
      if (!best || candidate.score > best.score
        || (candidate.score === best.score && candidate.path.total < best.path.total)
        || (candidate.score === best.score && candidate.path.total === best.path.total
          && String(candidate.resource.id).localeCompare(String(best.resource.id)) < 0)) {
        best = candidate;
      }
    }
  }
  return best;
}
