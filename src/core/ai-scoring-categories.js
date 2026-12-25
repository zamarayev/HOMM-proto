// @ts-check
// Category and role weighting primitives. Pure functions only: no planner state or
// game mutations. Positive category value is weighted; costs are not.
export const AI_STRATEGIC_CATEGORIES = Object.freeze({
  ECONOMY: 'economy',
  EXPANSION: 'expansion',
  COMBAT: 'combat',
  EXPLORATION: 'exploration',
  DEVELOPMENT: 'development',
  RECRUITMENT: 'recruitment',
  DEFENSE: 'defense'
});

export const AI_ROLE_CATEGORY_MULTIPLIERS = Object.freeze({
  main_attacker: Object.freeze({
    expansion: 1.2,
    combat: 1.2
  }),
  explorer: Object.freeze({
    economy: 1.2,
    exploration: 1.2
  }),
  defender: Object.freeze({
    defense: 1.2,
    recruitment: 1.2
  }),
  support: Object.freeze({
    combat: 1.2,
    recruitment: 1.2
  }),
  reinforcement: Object.freeze({
    defense: 1.2,
    recruitment: 1.2
  })
});

const CATEGORY_BY_ACTION = Object.freeze({
  collect_resource: 'economy',
  resource: 'economy',
  mine: 'economy',
  capture_mine: 'economy',
  capture_object: 'economy',
  capture_town: 'expansion',
  town: 'expansion',
  recapture_town: 'expansion',
  defeat_hero: 'combat',
  hero: 'combat',
  monster: 'combat',
  attack_hero: 'combat',
  defeat_monster: 'combat',
  clear_blocker: 'combat',
  explore: 'exploration',
  discover_area: 'exploration',
  build_structure: 'development',
  upgrade_building: 'development',
  recruit_creature: 'recruitment',
  recruit: 'recruitment',
  defend_town: 'defense',
  reinforce_town: 'defense',
  fortify_town: 'defense'
});

/** Resolve an action's primary scoring category. Unknown actions stay unclassified. */
export function getStrategicActionCategory(action) {
  if (typeof action === 'string') return CATEGORY_BY_ACTION[action] ?? null;
  if (!action || typeof action !== 'object') return null;
  return CATEGORY_BY_ACTION[action.type] ?? null;
}

/**
 * Return the strongest applicable role preference for one category.
 * Multiple roles combine by maximum, never by multiplication.
 * @param {Set<string>|string[]|string|null|undefined} roles
 * @param {string} category
 */
export function getHeroRoleCategoryMultiplier(roles, category) {
  const roleList = typeof roles === 'string'
    ? [roles]
    : roles instanceof Set || Array.isArray(roles) ? [...roles] : [];
  return roleList.reduce((maximum, role) => {
    const multiplier = AI_ROLE_CATEGORY_MULTIPLIERS[role]?.[category];
    return Number.isFinite(multiplier) ? Math.max(maximum, multiplier) : maximum;
  }, 1);
}

/**
 * A bounded urgency multiplier for a concrete, actionable resource need.
 * It starts at 1 and reaches 2 only while the full projected deficit remains.
 */
export function getStrategicNeedMultiplier(required, projectedStock) {
  const requirement = Math.max(0, Number(required) || 0);
  const stock = Math.max(0, Number(projectedStock) || 0);
  if (requirement === 0) return 1;
  const shortageRatio = Math.max(0, Math.min(1, (requirement - stock) / requirement));
  return 1 + shortageRatio;
}
