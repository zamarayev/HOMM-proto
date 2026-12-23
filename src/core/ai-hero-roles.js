// @ts-check
// Turn-local hero role labels derived from the AI's existing strategic assignments.
// Roles describe current intent; they do not override defense, target scoring or movement rules.

export const AI_HERO_ROLES = Object.freeze({
  DEFENDER: 'defender',
  MAIN_ATTACKER: 'main_attacker',
  SUPPORT: 'support',
  EXPLORER: 'explorer',
  REINFORCEMENT: 'reinforcement'
});

const VALID_ROLES = new Set(Object.values(AI_HERO_ROLES));

/**
 * Create a deterministic role map for one AI turn.
 * Defensive eligibility takes precedence; force-concentration participants
 * become main attackers; all other living heroes begin as explorers.
 *
 * @param {any[]} heroes
 * @param {Set<string>} [defenseEligibleHeroIds]
 * @param {Map<string, any>} [forceConcentrationPlan]
 * @returns {Map<string, string>}
 */
export function createHeroRoleAssignments(
  heroes,
  defenseEligibleHeroIds = new Set(),
  forceConcentrationPlan = new Map()
) {
  const roles = new Map();
  const orderedHeroes = [...(heroes ?? [])]
    .filter(hero => hero?.id != null)
    .sort((a, b) => String(a.id).localeCompare(String(b.id)));

  for (const hero of orderedHeroes) {
    const id = String(hero.id);
    const role = defenseEligibleHeroIds.has(id)
      ? AI_HERO_ROLES.DEFENDER
      : forceConcentrationPlan.has(id)
        ? AI_HERO_ROLES.MAIN_ATTACKER
        : AI_HERO_ROLES.EXPLORER;
    roles.set(id, role);
  }
  return roles;
}

/** Update one existing hero's turn-local role without mutating game state. */
export function setHeroRole(assignments, heroId, role) {
  if (!(assignments instanceof Map) || heroId == null || !VALID_ROLES.has(role)) return false;
  const id = String(heroId);
  if (!assignments.has(id)) return false;
  assignments.set(id, role);
  return true;
}
