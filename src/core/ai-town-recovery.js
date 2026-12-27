// @ts-check
// Persistent recovery records for AI towns lost between the AI's turns.
import { BUILDINGS } from '../data/buildings.js';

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

  const previousOwnedTownCount = previous && typeof previous === 'object' && !Array.isArray(previous)
    ? Object.values(previous).filter(owner => String(owner) === playerKey).length
    : null;
  const currentOwnedTownCount = (state.towns ?? [])
    .filter(town => String(town?.owner) === playerKey).length;
  if (!state.aiLastTownLossDays || typeof state.aiLastTownLossDays !== 'object'
    || Array.isArray(state.aiLastTownLossDays)) state.aiLastTownLossDays = {};
  if (currentOwnedTownCount > 0) {
    delete state.aiLastTownLossDays[playerKey];
  } else if (previousOwnedTownCount > 0) {
    state.aiLastTownLossDays[playerKey] = Number.isInteger(state.day) && state.day > 0 ? state.day : 1;
  }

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

/**
 * Day on which the AI lost its final town. The explicit field survives save/load;
 * the newest lost-town record is a compatibility fallback for older saves.
 * @param {any} state
 * @param {number|string} playerId
 */
export function getAiLastTownLossDay(state, playerId) {
  const stored = Number(state?.aiLastTownLossDays?.[String(playerId)]);
  if (Number.isInteger(stored) && stored > 0) return stored;
  const records = getAiTownRecoveryRecords(state, playerId);
  const recordedDays = Object.values(records)
    .map(record => Number(record?.lostDay))
    .filter(day => Number.isInteger(day) && day > 0);
  return recordedDays.length ? Math.max(...recordedDays) : null;
}

/**
 * The loss day counts as day one: the forced breakthrough starts after six
 * further game days without regaining any town (the seventh day of the crisis).
 * @param {any} state
 * @param {number|string} playerId
 * @param {number} day
 */
export function isAiForcedTownRecoveryActive(state, playerId, day) {
  if ((state?.towns ?? []).some(town => String(town?.owner) === String(playerId))) return false;
  const lostDay = getAiLastTownLossDay(state, playerId);
  return Number.isInteger(lostDay) && Number(day) - lostDay >= 6;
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
 * Returns elapsed game days since ownership was lost. This is informational
 * only: ordinary expeditions and non-final town recovery have no day limit.
 * The separate seven-day defeat countdown for losing the last castle is a
 * future game rule and is intentionally not implemented here.
 * @param {{lostDay:number}} record
 * @param {number} day
 */
export function getAiTownRecoveryAge(record, day) {
  const lostDay = Number(record?.lostDay);
  const currentDay = Number.isFinite(day) ? day : lostDay;
  return Number.isFinite(lostDay) ? Math.max(0, currentDay - lostDay) : 0;
}
