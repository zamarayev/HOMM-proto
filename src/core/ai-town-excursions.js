// @ts-check
// Select a bounded resource excursion for a hero defending its own town.
import { findPath } from './pathfinding.js';
import { getAdventureBlockers } from './adventure.js';
import { scoreStrategicObjective } from './ai-strategy.js';

/**
 * A nearby enemy should make a stationed defender cautious, not completely idle.
 * This selector permits only a short out-and-back trip that ends on the town tile
 * during the same AI turn. It never selects combat objectives.
 *
 * @param {any} state
 * @param {any} hero
 * @param {any} town
 * @param {number} playerId
 * @returns {{target:any,path:{tiles:any[],total:number},outboundCost:number,returnCost:number}|null}
 */
export function chooseSafeTownExcursion(state, hero, town, playerId) {
  if (!state?.map || !hero || !town
    || hero.x !== town.x || hero.y !== town.y
    || !Number.isFinite(hero.movementPoints) || hero.movementPoints <= 0) return null;

  const movementBudget = Math.max(0, hero.movementPoints);
  const halfBudget = movementBudget / 2;
  const blocked = getAdventureBlockers(state, hero);
  const candidates = (state.map.objects ?? [])
    .filter(object => {
      if (!Number.isFinite(Number(object.x)) || !Number.isFinite(Number(object.y))) return false;
      if (object.x === town.x && object.y === town.y) return false;
      if (object.type === 'resource') {
        return Number.isFinite(Number(object.amount)) && Number(object.amount) > 0;
      }
      return object.type === 'mine' && object.owner == null
        && Number.isFinite(Number(object.dailyIncome)) && Number(object.dailyIncome) > 0;
    })
    .map(target => {
      const outbound = findPath(state.map, { x: hero.x, y: hero.y }, target, blocked);
      if (!outbound?.tiles?.length || outbound.total > halfBudget) return null;
      const returning = findPath(state.map, target, town, blocked);
      if (!returning?.tiles?.length) return null;
      const total = outbound.total + returning.total;
      if (total > movementBudget) return null;
      return {
        target,
        outbound,
        returning,
        total,
        score: scoreStrategicObjective({ state, candidate: target, playerId, pathCost: outbound.total })
      };
    })
    .filter(Boolean)
    .sort((a, b) =>
      b.score - a.score
      || a.total - b.total
      || String(a.target.id).localeCompare(String(b.target.id))
    );

  const selected = candidates[0];
  if (!selected) return null;
  return {
    target: selected.target,
    path: { tiles: [...selected.outbound.tiles, ...selected.returning.tiles], total: selected.total },
    outboundCost: selected.outbound.total,
    returnCost: selected.returning.total
  };
}
