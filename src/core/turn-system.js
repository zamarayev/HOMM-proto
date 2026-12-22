// @ts-check
import { RESOURCE_IDS, addResources, createResourcePool } from '../data/types.js';
import { CREATURES } from '../data/creatures.js';
import { RESOURCES } from '../data/resources.js';
import { townDailyGold } from '../data/buildings.js';
import { advanceTownRecoveryDay } from './town-recovery.js';

export const DAYS_IN_WEEK = 7, WEEKS_IN_MONTH = 4;

/** Календарь по абсолютному дню (день 1 = 1-й день 1-й недели 1-го месяца). */
export function calendar(day) {
  const d = day - 1;
  return {
    day,
    dayOfWeek: (d % DAYS_IN_WEEK) + 1,
    week: Math.floor(d / DAYS_IN_WEEK) + 1,
    month: Math.floor(d / (DAYS_IN_WEEK * WEEKS_IN_MONTH)) + 1,
    isWeekStart: d % DAYS_IN_WEEK === 0
  };
}

/**
 * Считает суммарный ежедневный доход игрока от принадлежащих ему городов и шахт.
 * @param {import('../data/types.js').GameState | any} state
 * @param {number} playerId
 * @returns {import('../data/types.js').ResourcePool}
 */
export function calcPlayerDailyIncome(state, playerId) {
  let total = createResourcePool();
  for (const t of state.towns ?? []) {
    if (t.owner !== playerId) continue;
    total = addResources(total, { gold: townDailyGold(t) });
  }
  for (const o of state.map?.objects ?? []) {
    if (o.type !== 'mine' || o.owner !== playerId) continue;
    const res = /** @type {import('../data/types.js').ResourceId} */ (o.resource);
    const amount = o.dailyIncome ?? RESOURCES[res]?.dailyIncome ?? 0;
    if (amount > 0) total = addResources(total, { [res]: amount });
  }
  return total;
}

/** Завершает ход текущего игрока. Новый день наступает, когда походили все. Возвращает список событий. */
export function endTurn(state) {
  const events = [];
  state.currentPlayer += 1;
  if (state.currentPlayer < state.players.length) {
    events.push({ type: 'turn', player: state.currentPlayer });
    return events;
  }
  state.currentPlayer = 0;
  const previousDay = state.day;
  state.day += 1;
  const cal = calendar(state.day);
  events.push({ type: 'day', ...cal });
  events.push(...advanceTownRecoveryDay(state, previousDay));
  for (const h of state.heroes) h.movementPoints = h.movementMax;
  for (const t of state.towns) {
    t.builtToday = false;
    if (cal.isWeekStart) {
      const mult = t.buildings?.citadel ? 1.5 : 1;
      for (const id of Object.keys(t.dwellings)) {
        t.dwellings[id] += Math.floor(CREATURES[id].growth * mult);
      }
      events.push({ type: 'growth', town: t.id });
    }
  }
  state.players.forEach((p, idx) => {
    const pid = p.id ?? idx;
    const income = calcPlayerDailyIncome(state, pid);
    p.resources = addResources(p.resources, income);
    if (RESOURCE_IDS.some(id => income[id] > 0)) {
      events.push({ type: 'income', player: pid, resources: income });
    }
  });
  return events;
}
