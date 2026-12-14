// @ts-check
// Логика режима ADVENTURE_MAP без DOM: планирование пути и шаг героя.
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

/** Закончить ход игрока до наступления нового дня (ИИ пока пропускает ход). */
export function endDayCycle(state, endTurn) {
  const events = [];
  do { events.push(...endTurn(state)); } while (state.currentPlayer !== 0);
  return events;
}
