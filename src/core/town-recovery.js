// @ts-check
// Shared seven-day recovery lifecycle for human and AI players.

/**
 * Reconcile one player's recovery state with current town ownership.
 * The loss day is counted inclusively as day 1; defeat is due at start of
 * the day after the seventh full day has elapsed.
 * @param {any} state
 * @param {number} playerId
 * @param {number} [day]
 */
export function syncTownRecoveryState(state, playerId, day = state?.day) {
  const player = state?.players?.find((entry, index) => (entry.id ?? index) === playerId);
  if (!player || player.defeated) return null;

  const ownsTown = (state.towns ?? []).some(town => town.owner === playerId);
  if (ownsTown) {
    player.everOwnedTown = true;
    delete player.townRecovery;
    return null;
  }

  if (!player.everOwnedTown) return null;

  if (!player.townRecovery
    || !Number.isSafeInteger(player.townRecovery.startedDay)
    || !Number.isSafeInteger(player.townRecovery.deadlineDay)) {
    player.townRecovery = { startedDay: day, deadlineDay: day + 7 };
  }
  return player.townRecovery;
}

/**
 * Process the canonical global day boundary exactly once, after day increments.
 * @param {any} state
 * @param {number} previousDay
 * @returns {{type:'player_defeated', player:number, day:number}[]}
 */
export function advanceTownRecoveryDay(state, previousDay) {
  const events = [];
  for (let index = 0; index < (state.players ?? []).length; index++) {
    const player = state.players[index];
    const playerId = player.id ?? index;
    if (player.defeated) continue;

    const recovery = syncTownRecoveryState(state, playerId, previousDay);
    if (!recovery || state.day < recovery.deadlineDay) continue;

    // The player had the whole of day 7 to capture any town.
    if (!(state.towns ?? []).some(town => town.owner === playerId)) {
      player.defeated = true;
      delete player.townRecovery;
      events.push({ type: 'player_defeated', player: playerId, day: state.day });
    } else {
      delete player.townRecovery;
    }
  }
  return events;
}

/**
 * Record an ownership transfer and reconcile both affected players immediately.
 * @param {any} state
 * @param {number} previousOwner
 * @param {number} nextOwner
 */
export function onTownOwnershipChanged(state, previousOwner, nextOwner) {
  const previousPlayer = state?.players?.find((entry, index) => (entry.id ?? index) === previousOwner);
  if (previousPlayer) previousPlayer.everOwnedTown = true;
  const nextPlayer = state?.players?.find((entry, index) => (entry.id ?? index) === nextOwner);
  if (nextPlayer) nextPlayer.everOwnedTown = true;
  syncTownRecoveryState(state, previousOwner);
  syncTownRecoveryState(state, nextOwner);
}

/**
 * Backfill ownership history for existing saves without changing SAVE_VERSION.
 * @param {any} state
 */
export function initializeTownRecoveryState(state) {
  for (let index = 0; index < (state?.players ?? []).length; index++) {
    const player = state.players[index];
    const playerId = player.id ?? index;
    if ((state.towns ?? []).some(town => town.owner === playerId)) {
      player.everOwnedTown = true;
    }
  }
  return state;
}
