// @ts-check
// Persistent observation of enemy heroes loitering near AI-owned towns.
export const AI_TOWN_SURVEILLANCE_RADIUS = 4;
export const AI_TOWN_SURVEILLANCE_DAYS = 3;
export const AI_TOWN_COUNTERATTACK_BONUS = 22;
export const AI_TOWN_LOST_COUNTERATTACK_BONUS = 28;

function isAlive(army) {
  return Array.isArray(army) && army.some(stack => stack && stack.count > 0);
}

/**
 * Count consecutive game days an enemy hero remains within four map cells
 * of an owned town. Repeated AI evaluations on the same day never increment it.
 * @param {any} state
 * @param {number|string} playerId
 */
export function updateAiTownSurveillance(state, playerId) {
  if (!state || typeof state !== 'object' || playerId == null) return {};
  if (!state.aiTownSurveillance || typeof state.aiTownSurveillance !== 'object'
    || Array.isArray(state.aiTownSurveillance)) state.aiTownSurveillance = {};
  const key = String(playerId);
  const previous = state.aiTownSurveillance[key]
    && typeof state.aiTownSurveillance[key] === 'object'
    ? state.aiTownSurveillance[key] : {};
  const day = Number.isInteger(state.day) && state.day > 0 ? state.day : 1;
  const next = {};

  for (const town of (state.towns ?? [])
    .filter(entry => entry?.owner === playerId)
    .sort((a, b) => String(a.id).localeCompare(String(b.id)))) {
    const townId = String(town.id);
    const oldTown = previous[townId] && typeof previous[townId] === 'object'
      ? previous[townId] : {};
    const observations = {};
    for (const enemy of (state.heroes ?? [])
      .filter(hero => hero.owner !== playerId && isAlive(hero.army))
      .sort((a, b) => String(a.id).localeCompare(String(b.id)))) {
      const distance = Math.max(Math.abs(Number(enemy.x) - Number(town.x)),
        Math.abs(Number(enemy.y) - Number(town.y)));
      if (!Number.isFinite(distance) || distance > AI_TOWN_SURVEILLANCE_RADIUS) continue;
      const prior = oldTown[String(enemy.id)];
      const consecutiveDays = prior?.lastSeenDay === day ? Math.max(1, prior.consecutiveDays || 1)
        : prior?.lastSeenDay === day - 1 ? Math.max(1, prior.consecutiveDays || 1) + 1 : 1;
      observations[String(enemy.id)] = {
        lastSeenDay: day,
        consecutiveDays,
        x: enemy.x,
        y: enemy.y
      };
    }
    if (Object.keys(observations).length) next[townId] = observations;
  }

  if (Object.keys(next).length) state.aiTownSurveillance[key] = next;
  else delete state.aiTownSurveillance[key];
  if (!Object.keys(state.aiTownSurveillance).length) delete state.aiTownSurveillance;
  return next;
}

/**
 * Strategic counter-pressure: when an enemy has persistently hovered near an
 * AI town, or has just captured one, prefer a viable assault on that enemy's
 * other town over a reflexive march back to the lost town.
 * @param {any} state
 * @param {number|string} playerId
 * @param {any} candidate
 */
export function getStrategicCounterattackBonus(state, playerId, candidate, combatRisk = null) {
  if (!candidate || candidate.owner == null || candidate.owner === playerId) return 0;
  const enemyOwnerId = candidate.owner;

  // A persistent nearby hero can itself be the best counter-pressure target.
  // Only reward a direct strike when the combat forecast supports a normal,
  // favorable engagement; this bonus must never make a bad battle look viable.
  if (candidate.objectiveType === 'hero') {
    const winRate = Number(combatRisk?.winRate);
    if (!Number.isFinite(winRate) || winRate < 60) return 0;
    const day = Number.isInteger(state?.day) ? state.day : 1;
    const enemy = (state.heroes ?? []).find(hero =>
      String(hero.id) === String(candidate.id)
      && String(hero.owner) === String(enemyOwnerId) && isAlive(hero.army));
    if (!enemy) return 0;

    const surveillance = state?.aiTownSurveillance?.[String(playerId)] ?? {};
    for (const townObservations of Object.values(surveillance)) {
      const observation = townObservations?.[String(candidate.id)];
      if (observation?.lastSeenDay !== day
        || observation.consecutiveDays < AI_TOWN_SURVEILLANCE_DAYS) continue;
      const lossRatio = Math.max(0, Math.min(1, Number(combatRisk?.averageLossRatio) || 0));
      const favorableFactor = Math.max(0, Math.min(1, winRate / 70));
      return Math.round(14 * favorableFactor * (1 - lossRatio * 0.35));
    }
    return 0;
  }

  if (candidate.objectiveType !== 'town') return 0;
  const recovery = state?.aiTownRecoveryRecords?.[String(playerId)] ?? {};
  const lostToThisEnemy = Object.values(recovery).some(record =>
    String(record?.currentOwnerId) === String(enemyOwnerId));
  if (lostToThisEnemy) return AI_TOWN_LOST_COUNTERATTACK_BONUS;

  const day = Number.isInteger(state?.day) ? state.day : 1;
  const surveillance = state?.aiTownSurveillance?.[String(playerId)] ?? {};
  for (const townObservations of Object.values(surveillance)) {
    for (const [heroId, observation] of Object.entries(townObservations ?? {})) {
      if (observation?.lastSeenDay !== day
        || observation.consecutiveDays < AI_TOWN_SURVEILLANCE_DAYS) continue;
      const enemy = (state.heroes ?? []).find(hero =>
        String(hero.id) === String(heroId) && String(hero.owner) === String(enemyOwnerId));
      if (enemy && isAlive(enemy.army)) return AI_TOWN_COUNTERATTACK_BONUS;
    }
  }
  return 0;
}
