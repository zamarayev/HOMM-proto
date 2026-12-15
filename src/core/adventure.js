// @ts-check
// Логика режима ADVENTURE_MAP без DOM: планирование пути, шаг героя и взаимодействие с объектами.
import { addResources } from '../data/types.js';
import { RESOURCES } from '../data/resources.js';
import { findPath, reachableSteps } from './pathfinding.js';

/** @returns {null | {tiles:any[], total:number, target:{x:number,y:number}, reach:number}} */
export function planMove(state, hero, tx, ty) {
  const path = findPath(state.map, { x: hero.x, y: hero.y }, { x: tx, y: ty });
  if (!path) return null;
  return { ...path, target: { x: tx, y: ty }, reach: reachableSteps(path.tiles, hero.movementPoints) };
}

/** Один шаг героя по тайлу пути: списывает очки хода. */
export function stepHero(hero, tile) {
  if (tile.cost > hero.movementPoints) return false;
  hero.movementPoints -= tile.cost;
  hero.x = tile.x; hero.y = tile.y;
  return true;
}

/** Находит город на клетке (x, y), если он есть. */
export function findTownAt(state, x, y) {
  return (state.towns ?? []).find(t => t.x === x && t.y === y) ?? null;
}

/**
 * Обрабатывает взаимодействие героя с объектами на текущей клетке (ресурсы, шахты, город).
 * @param {import('../data/types.js').GameState | any} state
 * @param {import('../data/types.js').Hero} hero
 */
export function visitTile(state, hero) {
  const events = [];
  const player = state.players.find((p, i) => (p.id ?? i) === hero.owner) ?? state.players[0];
  const objs = state.map?.objects ?? [];

  for (let i = objs.length - 1; i >= 0; i--) {
    const o = objs[i];
    if (o.x !== hero.x || o.y !== hero.y) continue;
    if (o.type === 'resource') {
      const res = /** @type {import('../data/types.js').ResourceId} */ (o.resource);
      const amount = o.amount ?? 0;
      if (player && amount > 0) {
        player.resources = addResources(player.resources, { [res]: amount });
      }
      objs.splice(i, 1);
      events.push({ type: 'pickup', resource: res, amount, x: hero.x, y: hero.y });
    } else if (o.type === 'mine') {
      if (o.owner !== hero.owner) {
        o.owner = hero.owner;
        const res = /** @type {import('../data/types.js').ResourceId} */ (o.resource);
        const dailyIncome = o.dailyIncome ?? RESOURCES[res]?.dailyIncome ?? 0;
        events.push({ type: 'capture_mine', id: o.id, resource: res, dailyIncome, owner: hero.owner, x: hero.x, y: hero.y });
      }
    }
  }

  const town = findTownAt(state, hero.x, hero.y);
  if (town) {
    if (town.owner !== hero.owner) {
      town.owner = hero.owner;
      events.push({ type: 'capture_town', townId: town.id, owner: hero.owner, x: hero.x, y: hero.y });
    }
    events.push({ type: 'enter_town', townId: town.id, x: hero.x, y: hero.y });
  }

  return events;
}

/** Закончить ход игрока до наступления нового дня (ИИ пока пропускает ход). */
export function endDayCycle(state, endTurn) {
  const events = [];
  do { events.push(...endTurn(state)); } while (state.currentPlayer !== 0);
  return events;
}
