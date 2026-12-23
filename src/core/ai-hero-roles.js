// @ts-check
// Turn-local strategic role sets derived from the AI's existing assignments.
// A role is a responsibility/capability, not an exclusive current command.

export const AI_HERO_ROLES = Object.freeze({
  DEFENDER: 'defender',
  MAIN_ATTACKER: 'main_attacker',
  SUPPORT: 'support',
  EXPLORER: 'explorer',
  REINFORCEMENT: 'reinforcement'
});

const VALID_ROLES = new Set(Object.values(AI_HERO_ROLES));

/**
 * Create deterministic strategic role sets for one AI turn.
 * A sole living hero carries the faction's defensive responsibility while
 * remaining its main offensive force and explorer. With multiple heroes,
 * defensive responsibility is assigned only to heroes eligible to answer
 * an existing defense plan; force-concentration participants are attackers.
 *
 * @param {any[]} heroes
 * @param {Set<string>} [defenseEligibleHeroIds]
 * @param {Map<string, any>} [forceConcentrationPlan]
 * @returns {Map<string, Set<string>>}
 */
export function createHeroRoleAssignments(
  heroes,
  defenseEligibleHeroIds = new Set(),
  forceConcentrationPlan = new Map()
) {
  const rolesByHero = new Map();
  const orderedHeroes = [...(heroes ?? [])]
    .filter(hero => hero?.id != null && Array.isArray(hero.army)
      ? hero.army.some(stack => stack && stack.count > 0)
      : hero?.id != null)
    .sort((a, b) => String(a.id).localeCompare(String(b.id)));
  const isSoleHero = orderedHeroes.length === 1;

  for (const hero of orderedHeroes) {
    const id = String(hero.id);
    const roles = new Set();

    if (isSoleHero || defenseEligibleHeroIds.has(id)) {
      roles.add(AI_HERO_ROLES.DEFENDER);
    }
    if (isSoleHero || forceConcentrationPlan.has(id)) {
      roles.add(AI_HERO_ROLES.MAIN_ATTACKER);
    }
    if (isSoleHero || (!defenseEligibleHeroIds.has(id) && !forceConcentrationPlan.has(id))) {
      roles.add(AI_HERO_ROLES.EXPLORER);
    }

    rolesByHero.set(id, roles);
  }
  return rolesByHero;
}

/** Add a compatible role without erasing the hero's other responsibilities. */
export function setHeroRole(assignments, heroId, role) {
  if (!(assignments instanceof Map) || heroId == null || !VALID_ROLES.has(role)) return false;
  const roles = assignments.get(String(heroId));
  if (!(roles instanceof Set)) return false;
  roles.add(role);
  return true;
}

/** Check whether a hero currently carries a strategic role. */
export function hasHeroRole(assignments, heroId, role) {
  if (!(assignments instanceof Map) || heroId == null || !VALID_ROLES.has(role)) return false;
  return assignments.get(String(heroId))?.has(role) ?? false;
}
