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
 * Strategic objective commitments are plain data so the normal game sav¶»§q«^