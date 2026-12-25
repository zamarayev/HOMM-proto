// Serializable, per-game AI excursion return state.
// Kept on the game state so the existing save() JSON snapshot includes it.
function ensureReturnStore(state) {
  if (!state || typeof state !== 'object') return null;
  if (!state.aiTownExcursionReturns || typeof state.aiTownExcursionReturns !== 'object'
    || Array.isArray(state.aiTownExcursionReturns)) {
    state.aiTownExcursionReturns = {};
  }
  return state.aiTownExcursionReturns;
}

export function getTownExcursionReturn(state, heroId) {
  const store = state?.aiTownExcursionReturns;
  const key = heroId == null ? null : String(heroId);
  return store && key ? store[key] ?? null : null;
}

export function setTownExcursionReturn(state, heroId, value) {
  const store = ensureReturnStore(state);
  const key = heroId == null ? null : String(heroId);
  if (!store || !key || !value?.townId || !value?.resourceId) return false;
  store[key] = {
    townId: String(value.townId),
    resourceId: String(value.resourceId),
    ...(value.resourceType === 'mine' ? { resourceType: 'mine' } : {}),
    createdDay: Number.isInteger(value.createdDay) ? value.createdDay : 1
  };
  return true;
}

export function clearTownExcursionReturn(state, heroId) {
  const store = state?.aiTownExcursionReturns;
  const key = heroId == null ? null : String(heroId);
  if (!store || !key || !Object.hasOwn(store, key)) return false;
  delete store[key];
  if (Object.keys(store).length === 0) delete state.aiTownExcursionReturns;
  return true;
}

/**
 * Strategic objective commitments are plain data so the normal game save
 * snapshot persists them without a save-version migration.
 */
export function getAiObjectiveCommitments(state) {
  const value = state?.aiObjectiveCommitments;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return value;
}

export function setAiObjectiveCommitment(state, heroId, commitment) {
  if (!state || typeof state !== 'object' || heroId == null
    || !commitment || typeof commitment.key !== 'string'
    || !Number.isFinite(commitment.lastDay)) return false;
  if (!state.aiObjectiveCommitments || typeof state.aiObjectiveCommitments !== 'object'
    || Array.isArray(state.aiObjectiveCommitments)) state.aiObjectiveCommitments = {};
  state.aiObjectiveCommitments[String(heroId)] = {
    key: commitment.key,
    startedDay: Number.isFinite(commitment.startedDay) ? commitment.startedDay : commitment.lastDay,
    initialDistance: Number.isFinite(commitment.initialDistance) ? commitment.initialDistance : null,
    lastDay: commitment.lastDay,
    lastX: Number.isFinite(commitment.lastX) ? commitment.lastX : null,
    lastY: Number.isFinite(commitment.lastY) ? commitment.lastY : null,
    lastDistance: Number.isFinite(commitment.lastDistance) ? commitment.lastDistance : null,
    stalledTurns: Number.isInteger(commitment.stalledTurns)
      ? Math.max(0, commitment.stalledTurns) : 0
  };
  return true;
}

export function clearAiObjectiveCommitment(state, heroId) {
  const store = state?.aiObjectiveCommitments;
  const key = heroId == null ? null : String(heroId);
  if (!store || !key || !Object.hasOwn(store, key)) return false;
  delete store[key];
  if (Object.keys(store).length === 0) delete state.aiObjectiveCommitments;
  return true;
}

/** Per-player Task Manager snapshots are included in the ordinary game save. */
export function getAiTaskSnapshot(state, playerId) {
  const snapshots = state?.aiTaskSnapshots;
  if (!snapshots || typeof snapshots !== 'object' || Array.isArray(snapshots)) return null;
  const snapshot = snapshots[String(playerId)];
  return snapshot && typeof snapshot === 'object' && !Array.isArray(snapshot) ? snapshot : null;
}

export function setAiTaskSnapshot(state, playerId, snapshot) {
  if (!state || typeof state !== 'object' || playerId == null
    || snapshot?.version !== 1 || !Array.isArray(snapshot.tasks)) return false;
  if (!state.aiTaskSnapshots || typeof state.aiTaskSnapshots !== 'object'
    || Array.isArray(state.aiTaskSnapshots)) state.aiTaskSnapshots = {};
  state.aiTaskSnapshots[String(playerId)] = structuredClone(snapshot);
  return true;
}
