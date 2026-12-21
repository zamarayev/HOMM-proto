/**
 * Returns only a hero owned by the requested player. A stale selection falls
 * back to another owned hero; when none remain, returns null (never an enemy).
 * @param {any[]} heroes
 * @param {string} selectedId
 * @param {number} ownerId
 */
export function findOwnedHero(heroes, selectedId, ownerId = 0) {
  const owned = (Array.isArray(heroes) ? heroes : []).filter(hero => hero && hero.owner === ownerId);
  return owned.find(hero => hero.id === selectedId) ?? owned[0] ?? null;
}
