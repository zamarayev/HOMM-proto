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
  fortify_town: 'de¶»§q«^