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
    let sequenceDistance = 0;
    const actions = intermediates.map((object, index) => {
      sequenceDistance += legs[index].total;
      return object.type === 'resource'
        ? {
          type: 'collect_resource',
          normalizedValue: Math.max(0, Math.min(1,
            (getResourcePickupValue({
              state, playerId, candidate: object, etaDays: sequenceDistance / 1500
            }) - 50) / 150))
        }
        : { type: 'capture_mine', resource: object.resource };
    });
    // Compare the whole detour sequence, not isolated pickups. The primary
    // target remains unchanged; this bounded plan only values the temporary
    // economic actions and their extra travel time.
    const sequencePlan = evaluateStrategicPlan({
      actions,
      travelDays: extraCost / 1500,
      timeCostPerDay: DETOUR_PENALTY_PER_ROAD * 1500 / ROAD_COST
    });
    const sequenceEfficiency = sequencePlan.oneOffReward > 0
      ? Math.max(0, Math.min(1, sequencePlan.score / sequencePlan.oneOffReward))
      : 0;
    const bonus = value * sequenceEfficiency;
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

  const rewardValue = (intermediate, pathCost) => scoreStrategicObjective({
    state, candidate: intermediate, playerId, pathCost
  }) + Math.max(0, pathCost) / ROAD_COST;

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
      consider([firstObject], [first, onward], rewardValue(firstObject, first.total));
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
        rewardValue(firstObject, first.total) + rewardValue(secondObject, first.total + second.total)
      );
    }
  }

  return best;
}


export const AI_TOWN_EXCURSION_MAX_HOME_DISTANCE = ROAD_COST * 2;
export const AI_TOWN_EXCURSION_RETURN_MAX_DAILY_RATIO = 0.5;
export const AI_TOWN_EXCURSION_MAX_GARRISON_ATTACK_WIN_RATE = 50;

/**
 * Find a valuable resource or mine pickup near an owned town. A hero may return the
 * same day, or stay out overnight when a real garrison remains and the return
 * journey costs no more than half a full movement day.
 * @param {{state:any,hero:any,playerId:number,blocked:Set<number>}} input
 * @returns {{path:any,resource:any,town:any,score:number,twoDay:boolean,returnPath:any}|null}
 */
export function findSafeTownExcursionRoute({ state, hero, playerId, blocked, sameDayOnly = false, homeTownId = null, excludeObjectId = null }) {
  if (!state?.map || !hero || !Number.isFinite(hero.movementPoints) || hero.movementPoints <= 0) return null;
  const movementMax = Number.isFinite(hero.movementMax) && hero.movementMax > 0
    ? hero.movementMax : 1500;

  const homes = (state.towns ?? [])
    .filter(town => town.owner === playerId
      && (homeTownId == null || String(town.id) === String(homeTownId)))
    .map(town => ({ town, homePath: findPath(state.map, { x: hero.x, y: hero.y }, town, blocked) }))
    .filter(entry => entry.homePath && entry.homePath.total <= AI_TOWN_EXCURSION_MAX_HOME_DISTANCE)
    .sort((a, b) => a.homePath.total - b.homePath.total || String(a.town.id).localeCompare(String(b.town.id)));
  if (!homes.length) return null;

  const resources = (state.map.objects ?? [])
    .filter(object => {
      const isResource = object.type === 'resource'
        && Number.isFinite(Number(object.amount)) && Number(object.amount) > 0;
      const isCapturableMine = object.type === 'mine' && object.owner !== playerId
        && Number.isFinite(Number(object.dailyIncome)) && Number(object.dailyIncome) > 0;
      return (isResource || isCapturableMine)
        && (excludeObjectId == null || String(object.id) !== String(excludeObjectId))
        && !(object.x === hero.x && object.y === hero.y);
    })
    .sort((a, b) => {
      const da = Math.abs(a.x - hero.x) + Math.abs(a.y - hero.y);
      const db = Math.abs(b.x - hero.x) + Math.abs(b.y - hero.y);
      return da - db || String(a.id).localeCompare(String(b.id));
    });
  const eligibleResources = sameDayOnly
    ? resources
    : resources.slice(0, AI_ROUTE_VALUE_MAX_CANDIDATES);

  let best = null;
  for (const { town } of homes) {
    // A two-day excursion must leave at least one living stack behind.
    const hasSmallGarrison = Array.isArray(town.garrison)
      && town.garrison.some(stack => stack && stack.count > 0);
    const townThreat = hasSmallGarrison
      ? assessTownThreat(state, town, playerId, { excludeStationedHero: true })
      : null;
    const townCanHoldWithoutHero = Boolean(townThreat)
      && !townThreat.threats.some(item => item.arrivalTurns <= 1
        && item.attackWinRate >= AI_TOWN_EXCURSION_MAX_GARRISON_ATTACK_WIN_RATE);
    for (const resource of eligibleResources) {
      if (resource.x === town.x && resource.y === town.y) continue;
      const outbound = findPath(state.map, { x: hero.x, y: hero.y }, resource, blocked);
      if (!outbound?.tiles?.length || outbound.total > hero.movementPoints) continue;
      const returnPath = findPath(state.map, resource, town, blocked);
      if (!returnPath?.tiles?.length) continue;
      const sameDay = outbound.total + returnPath.total <= hero.movementPoints;
      const twoDay = !sameDay && hasSmallGarrison && townCanHoldWithoutHero
        && returnPath.total <= movementMax * AI_TOWN_EXCURSION_RETURN_MAX_DAILY_RATIO;
      if (!sameDay && (sameDayOnly || !twoDay)) continue;

      // scoreStrategicObjective already accounts for the complete round-trip
      // distance. Do not apply a second route-length penalty here: it would
      // reject otherwise valuable nearby pickups before their resource value
      // can be compared fairly.
      const score = scoreStrategicObjective({
        state, candidate: resource, playerId, pathCost: outbound.total + returnPath.total
      });
      if (!sameDayOnly && score < AI_ROUTE_VALUE_MIN_BONUS) continue;
      const candidate = {
        path: sameDay
          ? { tiles: [...outbound.tiles, ...returnPath.tiles], total: outbound.total + returnPath.total }
          : outbound,
        returnPath,
        resource,
        town,
        score,
        twoDay
      };
      if (!best || candidate.score > best.score
        || (candidate.score === best.score && Number(candidate.twoDay) < Number(best.twoDay))
        || (candidate.score === best.score && candidate.twoDay === best.twoDay
          && candidate.path.total < best.path.total)
        || (candidate.score === best.score && candidate.twoDay === best.twoDay
          && candidate.path.total === best.path.total
          && String(candidate.resource.id).localeCompare(String(best.resource.id)) < 0)) best = candidate;
    }
  }
  return best;
}
