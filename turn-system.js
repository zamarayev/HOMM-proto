// @ts-check
import { addResources } from '../data/types.js';
import { CREATURES } from '../data/creatures.js';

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

/** Завершает ход текущего игрока. Новый день наступает, когда походили все. Возвращает список событий. */
export function endTurn(state) {
  const events = [];
  state.currentPlayer += 1;
  if (state.currentPlayer < state.players.length) {
    events.push({ type: 'turn', player: state.currentPlayer });
    return events;
  }
  state.currentPlayer = 0;
  state.day += 1;
  const cal = calendar(state.day);
  events.push({ type: 'day', ...cal });
  for (const h of state.heroes) h.movementPoints = h.movementMax;
  for (const t of state.towns) {
    t.builtToday = false;
    if (cal.isWeekStart) {
      for (const id of Object.keys(t.dwellings)) t.dwellings[id] += CREATURES[id].growth;
      events.push({ type: 'growth', town: t.id });
    }
  }
  const income = 1000; // временный доход за день; шахты добавим в CP-2
  const p = state.players[0];
  p.resources = addResources(p.resources, { gold: income });
  return events;
}
