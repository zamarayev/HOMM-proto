// @ts-check
// Persistent recovery records for AI towns lost between the AI's turns.
import { BUILDINGS } from '../data/buildings.js';
import { FACTIONS } from '../data/factions.js';

export const AI_TOWN_RECOVERY_WINDOW_DAYS = 7;

/**
 * Detect ownership changes since this player's previous AI turn. The snapshot
 * and recovery records live on game state and therefore survive JSON saves.
 * @param {any} state
 * @param {number|string} playerId
 */
export function updateAiTownRecoveryState(state, playerId) {
  if (!state || typeof state !== 'object' || playerId == null) return {};
  const playerKey = String(playerId);
  if (!state.aiTownOwnershipSnapshots || typeof state.aiTownOwnershipSnapshots !== 'object'
    || Array.isArray(state.aiTownOwnershipSnapshots)) state.aiTownOwnershipSnapshots = {};
  if (!state.aiTownRecoveryRecords || typeof state.aiTownRecoveryRecords !== 'object'
    || Array.isArray(state.aiTownRecoveryRecords)) state.aiTownRecoveryRecords = {};

  const previous = state.aiTownOwnershipSnapshots[playerKey];
  const current = Object.fromEntries((state.towns ?? [])
    .filter(town => town?.id != null)
    .map(town => [String(town.id), town.owner]));
  const records = state.aiTownRecoveryRecords[playerKey]
    && typeof state.aiTownRecoveryRecords[playerKey] === 'object'
    && !Array.isArray(state.aiTownRecoveryRecords[playerKey])
    ? state.aiTownRecoveryRecords[playerKey] : {};

  if (previous && typeof previous === 'object' && !Array.isArray(previous)) {
    for (const town of state.towns ?? []) {
      const id = town?.id == null ? null : String(town.id);
      if (!id) continue;
      if (previous[id] === playerId && town.owner !== playerId) {
        records[id] = {
          townId: id,
          lostDay: Number.isInteger(state.day) && state.day > 0 ? state.day : 1,
          currentOwnerId: town.owner ?? null
        };
      } else if (town.owner === playerId) {
        delete records[id];
      }
    }
  }

  for (const id of Object.keys(records)) {
    if (!Object.hasOwn(current, id)) delete records[id];
  }
  state.aiTownOwnershipSnapshots[playerKey] = current;
  if (Object.keys(records).length) state.aiTownRecoveryRecords[playerKey] = records;
  else delete state.aiTownRecoveryRecords[playerKey];
  if (!Object.keys(state.aiTownOwnershipSnapshots).length) delete state.aiTownOwnershipSnapshots;
  return { ...records };
}

/** @param {any} state @param {number|string} playerId */
export function getAiTownRecoveryRecords(state, playerId) {
  const records = state?.aiTownRecoveryRecords?.[String(playerId)];
  return records && typeof records === 'object' && !Array.isArray(records)
    ? records : {};
}

/**
 * Prioritize immediately buildable native creature dwellings while recovering
 * a lost town, then buildings that unlock the remaining native dwellings.
 * The caller still uses buildStructure as the legality/affordability authority.
 * @param {any} town
 * @param {string[]} basePriority
 */
export function getAiTownRecoveryBuildingPriority(town, basePriority) {
  if (!Array.isArray(basePriority)) return [];
  const priorities = basePriority.filter(id => typeof id === 'string' && BUILDINGS[id]);
  const readyDwellings = priorities.filter(id => {
    const building = BUILDINGS[id];
    return Boolean(building.creatureId && !town?.buildings?.[id]
      && building.requires.every(required => town?.buildings?.[required]));
  });
  const unlockers = new Set();
  for (const id of priorities) {
    const building = BUILDINGS[id];
    if (!building.creatureId || town?.buildings?.[id]) continue;
    for (const required of building.requires) {
      if (!town?.buildings?.[required] && priorities.includes(required)) unlockers.add(required);
    }
  }
  const unlockPriority = priorities.filter(id => unlockers.has(id));
  return [...new Set([...readyDwellings, ...unlockPriority, ...priorities])];
}

/**
 * Recovery urgency rises toward the seven-day planning window but never
 * expires: inability to win now means prepare and try again, not abandon town.
 * @param {{lostDay:number}} record
 * @param {number} day
 */
export function getAiTownRecoveryAge(record, day) {
  const lostDay = Number(record?.lostDay);
  const currentDay = Number.isFinite(day) ? day : lostDay;
  return Number.isFinite(lostDay) ? Math.max(0, currentDay - lostDay) : 0;
}

/** @param {number} ageDays */
export function getAiTownRecoveryUrgency(ageDays) {
  return Math.min(AI_TOWN_RECOVERY_WINDOW_DAYS, Math.max(0, Number(ageDays) || 0));
}
