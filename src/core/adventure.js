// @ts-check
// Логика режима ADVENTURE_MAP без DOM: планирование пути, шаг героя, взаимодействие с объектами и итоги боя.
import { addResources, tileIndex } from '../data/types.js';
import { RESOURCES } from '../data/resources.js';
import { findPath, reachableSteps } from './pathfinding.js';
import { onTownOwnershipChanged } from './town-recovery.js';

/** @returns {null | {tiles:any[], total:number, target:{x:number,y:number}, reach:number}} */
export function getAdventureBlockers(state, hero) {
  const map = state.map, blocked = new Set();
  const add = (x, y) => {
    if (Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < map.width && y < map.height) blocked.add(tileIndex(map, x, y));
  };
  for (const object of map.objects ?? []) add(object.x, object.y);
  for (const town of state.towns ?? []) add(town.x, town.y);
  for (const other of state.heroes ?? []) if (other.id !== hero.id) add(other.x, other.y);
  return blocked;
}

/** Планирование пути с обходом всех объектов; выбранный объект разрешён только как конечная клетка. */
export function planMove(state, hero, tx, ty) {
  const path = findPath(state.map, { x: hero.x, y: hero.y }, { x: tx, y: ty }, getAdventureBlockers(state, hero));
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

/** Находит нейтральный отряд на клетке (x, y), если он есть. */
export function findMonsterAt(state, x, y) {
  return (state.map?.objects ?? []).find(o => o.type === 'monster' && o.x === x && o.y === y) ?? null;
}

/** Отступление с клетки с отрядом: герой возвращается на предыдущий тайл, очки хода не возвращаются. */
export function retreatFromEncounter(hero, prevPos) {
  hero.x = prevPos.x;
  hero.y = prevPos.y;
}

/**
 * Применяет итоги боя к армии героя и объектам карты.
 * При победе записываются потери (пустые стеки обнуляются) и отряд убирается с карты.
 * При поражении герой возвращается на fallbackPos без армии.
 */
export function applyBattleResult(state, hero, monster, result, survivors, fallbackPos) {
  if (result.winner === 'attacker') {
    for (let i = 0; i < 7; i++) {
      const s = survivors?.[i] ?? null;
      hero.army[i] = s && s.count > 0 ? { creatureId: s.creatureId, count: s.count, topHp: s.topHp } : null;
    }
    if (state.map?.objects && monster) {
      state.map.objects = state.map.objects.filter(o => o.id !== monster.id);
    }
  } else {
    hero.army = Array(7).fill(null);
    if (fallbackPos) {
      hero.x = fallbackPos.x;
      hero.y = fallbackPos.y;
    }
  }
}

/**
 * Обрабатывает взаимодействие героя с объектами на текущей клетке (ресурсы, шахты, отряды, город).
 * @param {import('../data/types.js').GameState | any} state
 * @param {import('../data/types.js').Hero} hero
 */
export function visitTile(state, hero) {
  const events = [];
  const hostileMeeting = (state.heroes ?? []).find(other => other.id !== hero.id && other.owner !== hero.owner && other.x === hero.x && other.y === hero.y);
  if (hostileMeeting) {
    events.push({ type: 'hero_encounter', heroId: hero.id, enemyHeroId: hostileMeeting.id, x: hero.x, y: hero.y });
    return events;
  }
  const meeting = (state.heroes ?? []).find(other => other.id !== hero.id && other.owner === hero.owner && other.x === hero.x && other.y === hero.y);
  if (meeting) events.push({ type: 'hero_meeting', heroId: hero.id, otherHeroId: meeting.id, x: hero.x, y: hero.y });
  const player = state.players.find((p, i) => (p.id ?? i) === hero.owner) ?? state.players[0];
  const objs = state.map?.objects ?? [];
  // A neutral stack on the same tile protects the underlying mine/resource.
  // Do not grant or capture the object until the guard has been defeated.
  const guardingMonster = objs.find(o => o.type === 'monster' && o.x === hero.x && o.y === hero.y);
  if (guardingMonster) {
    events.push({ type: 'encounter', monster: guardingMonster, x: hero.x, y: hero.y });
    return events;
  }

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
    } else if (o.type === 'monster') {
      events.push({ type: 'encounter', monster: o, x: hero.x, y: hero.y });
    }
  }

  const town = findTownAt(state, hero.x, hero.y);
  if (town) {
    const guarded = town.owner !== hero.owner
      && Array.isArray(town.garrison)
      && town.garrison.some(stack => stack && stack.count > 0);
    if (guarded) {
      events.push({ type: 'town_encounter', townId: town.id, x: hero.x, y: hero.y });
    } else {
      if (town.owner !== hero.owner) {
        const previousOwner = town.owner;
        town.owner = hero.owner;
        onTownOwnershipChanged(state, previousOwner, hero.owner);
        events.push({ type: 'capture_town', townId: town.id, owner: hero.owner, x: hero.x, y: hero.y });
      }
      events.push({ type: 'enter_town', townId: town.id, x: hero.x, y: hero.y });
    }
  }

  return events;
}

/**
 * Применяет исход столкновения двух героев. Побеждённый герой удаляется
 * из активного списка; армия и позиция победителя сохраняются.
 */
export function applyHeroBattleResult(state, attacker, defender, result, attackerSurvivors, defenderSurvivors, fallbackPos, targetPos = null, moveCost = 0) {
  const copyArmy = stacks => Array.from({ length: 7 }, (_, i) => {
    const stack = stacks?.[i] ?? null;
    return stack && stack.count > 0
      ? { creatureId: stack.creatureId, count: stack.count, topHp: stack.topHp }
      : null;
  });
  if (result.winner === 'attacker') {
    attacker.army = copyArmy(attackerSurvivors);
    state.heroes = (state.heroes ?? []).filter(hero => hero.id !== defender.id);
    if (targetPos) {
      attacker.x = targetPos.x;
      attacker.y = targetPos.y;
      attacker.movementPoints = Math.max(0, attacker.movementPoints - Math.max(0, moveCost));
    }
    return { winner: 'attacker', victor: attacker, defeated: defender };
  }
  attacker.army = Array(7).fill(null);
  defender.army = copyArmy(defenderSurvivors);
  state.heroes = (state.heroes ?? []).filter(hero => hero.id !== attacker.id);
  return { winner: 'defender', victor: defender, defeated: attacker };
}

/** Закончить ход игрока до наступления нового дня (ИИ пока пропускает ход). */
export function endDayCycle(state, endTurn, processPlayerTurn = null) {
  const playerCount = Array.isArray(state?.players) ? state.players.length : 0;
  if (!Number.isSafeInteger(playerCount) || playerCount < 1) {
    throw new RangeError('endDayCycle: state must contain at least one player');
  }
  if (!Number.isSafeInteger(state.currentPlayer)
    || state.currentPlayer < 0 || state.currentPlayer >= playerCount) {
    throw new RangeError('endDayCycle: currentPlayer is outside the players range');
  }

  const events = [];
  for (let turn = 0; turn < playerCount; turn++) {
    const previousPlayer = state.currentPlayer;
    const previousDay = state.day;
    const currentPlayer = state.players[previousPlayer];
    if (typeof processPlayerTurn === 'function') {
      const turnEvents = processPlayerTurn(state, currentPlayer, previousPlayer);
      if (Array.isArray(turnEvents)) events.push(...turnEvents);
    }
    events.push(...endTurn(state));
    const nextPlayer = state.currentPlayer;

    if (!Number.isSafeInteger(nextPlayer) || nextPlayer < 0 || nextPlayer >= playerCount) {
      throw new RangeError('endDayCycle: endTurn produced an invalid currentPlayer');
    }
    if (nextPlayer === 0) {
      if (playerCount > 1 && previousPlayer === 0) {
        throw new Error('endDayCycle: endTurn did not advance the current player');
      }
      if (playerCount === 1 && state.day === previousDay) {
        throw new Error('endDayCycle: endTurn did not advance the day');
      }
      return events;
    }
    if (nextPlayer === previousPlayer) {
      throw new Error('endDayCycle: endTurn did not advance the current player');
    }
  }

  throw new Error('endDayCycle: turn cycle did not return to player 0 within the player limit');
}


/**
 * Асинхронный вариант цикла дня: позволяет показать действия ИИ до перехода к следующему дню.
 * Синхронный endDayCycle сохранён для совместимости и существующих тестов.
 */
export async function endDayCycleAnimated(state, endTurn, processPlayerTurn = null, persistCompletedCycle = null) {
  const playerCount = Array.isArray(state?.players) ? state.players.length : 0;
  if (!Number.isSafeInteger(playerCount) || playerCount < 1) {
    throw new RangeError('endDayCycleAnimated: state must contain at least one player');
  }
  if (!Number.isSafeInteger(state.currentPlayer)
    || state.currentPlayer < 0 || state.currentPlayer >= playerCount) {
    throw new RangeError('endDayCycleAnimated: currentPlayer is outside the players range');
  }
  const events = [];
  for (let turn = 0; turn < playerCount; turn++) {
    const previousPlayer = state.currentPlayer;
    const previousDay = state.day;
    const currentPlayer = state.players[previousPlayer];
    if (typeof processPlayerTurn === 'function') {
      const turnEvents = await processPlayerTurn(state, currentPlayer, previousPlayer);
      if (Array.isArray(turnEvents)) events.push(...turnEvents);
    }
    events.push(...endTurn(state));
    const nextPlayer = state.currentPlayer;
    if (!Number.isSafeInteger(nextPlayer) || nextPlayer < 0 || nextPlayer >= playerCount) {
      throw new RangeError('endDayCycleAnimated: endTurn produced an invalid currentPlayer');
    }
    if (nextPlayer === 0) {
      if (playerCount > 1 && previousPlayer === 0) {
        throw new Error('endDayCycleAnimated: endTurn did not advance the current player');
      }
      if (playerCount === 1 && state.day === previousDay) {
        throw new Error('endDayCycleAnimated: endTurn did not advance the day');
      }
      // Commit only after every player has completed the cycle and control returns to player 0.
      if (typeof persistCompletedCycle === 'function') persistCompletedCycle(state);
      return events;
    }
    if (nextPlayer === previousPlayer) {
      throw new Error('endDayCycleAnimated: endTurn did not advance the current player');
    }
  }
  throw new Error('endDayCycleAnimated: turn cycle did not return to player 0 within the player limit');
}


/**
 * Применяет исход боя за город. Победа атакующего захватывает город;
 * победа защитника сохраняет владельца и выживший гарнизон.
 * @param {any} state
 * @param {import('../data/types.js').Hero} hero
 * @param {import('../data/types.js').Town} town
 * @param {{winner:'attacker'|'defender'}} result
 * @param {(import('../data/types.js').CreatureStack|null)[]} attackerSurvivors
 * @param {(import('../data/types.js').CreatureStack|null)[]} defenderSurvivors
 * @param {{x:number,y:number}} fallbackPos
 */
export function applyTownBattleResult(state, hero, town, result, attackerSurvivors, defenderSurvivors, fallbackPos) {
  if (result.winner === 'attacker') {
    hero.army = Array.from({ length: 7 }, (_, i) => attackerSurvivors?.[i] ?? null);
    const previousOwner = town.owner;
    town.owner = hero.owner;
    town.garrison = Array(7).fill(null);
    onTownOwnershipChanged(state, previousOwner, hero.owner);
    return { captured: true, owner: town.owner };
  }
  hero.army = Array(7).fill(null);
  hero.x = fallbackPos.x;
  hero.y = fallbackPos.y;
  town.garrison = Array.from({ length: 7 }, (_, i) => defenderSurvivors?.[i] ?? null);
  return { captured: false, owner: town.owner };
}
