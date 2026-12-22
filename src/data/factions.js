// @ts-check
/**
 * @typedef {Object} FactionDef
 * @property {string} id
 * @property {{name: {ru: string, uk: string, en: string}}} identity
 * @property {{town: string, panorama: string, interfaceTheme: string, flagColor: string}} visuals
 * @property {{buildingPriority: string[]}} ai
 * @property {{recruitment: 'native_roster_only', mixedArmies: true, mixedGarrisons: true}} rules
 * @property {string[]} handlers
 */
import { BUILDINGS } from './buildings.js';
import { CREATURES } from './creatures.js';

/** @type {Record<string, FactionDef>} */
export const FACTIONS = {
  castle: {
    id: 'castle',
    identity: { name: { ru: 'Замок', uk: 'Замок', en: 'Castle' } },
    visuals: { town: 'town.castle', panorama: 'panorama.castle', interfaceTheme: 'castle', flagColor: '#d9483b' },
    ai: { buildingPriority: ['town_hall', 'city_hall', 'capitol', 'fort', 'citadel', 'dwelling_spearman', 'dwelling_archer', 'dwelling_griffin', 'dwelling_swordsman'] },
    rules: { recruitment: 'native_roster_only', mixedArmies: true, mixedGarrisons: true },
    handlers: []
  },
  duskhold: {
    id: 'duskhold',
    identity: { name: { ru: 'Сумрачная крепость', uk: 'Присмеркова фортеця', en: 'Duskhold' } },
    visuals: { town: 'town.duskhold', panorama: 'panorama.duskhold', interfaceTheme: 'duskhold', flagColor: '#7e22ce' },
    ai: { buildingPriority: ['town_hall', 'city_hall', 'capitol', 'fort', 'citadel', 'dwelling_duskguard', 'dwelling_shadebow', 'dwelling_wraith', 'dwelling_nightstalker'] },
    rules: { recruitment: 'native_roster_only', mixedArmies: true, mixedGarrisons: true },
    handlers: []
  }
};

/**
 * Validate faction definitions and references without mutating registries.
 * @param {{factions?: Record<string, FactionDef>, creatures?: Record<string, import('./creatures.js').CreatureDef>, buildings?: Record<string, import('./buildings.js').BuildingDef>}} [registries]
 * @returns {string[]}
 */
export function validateFactionRegistry({ factions = FACTIONS, creatures = CREATURES, buildings = BUILDINGS } = {}) {
  /** @type {string[]} */
  const errors = [];
  if (!factions || typeof factions !== 'object' || Array.isArray(factions)) return ['Faction registry must be an object'];
  const factionIds = new Set(Object.keys(factions));

  for (const [key, faction] of Object.entries(factions)) {
    if (!faction || typeof faction !== 'object') { errors.push(`Faction "${key}" must be an object`); continue; }
    if (faction.id !== key) errors.push(`Faction key "${key}" does not match its id`);
    if (!/^[a-z0-9][a-z0-9_-]*$/.test(key)) errors.push(`Faction id "${key}" is invalid`);
    for (const locale of ['ru', 'uk', 'en']) {
      const name = faction.identity?.name?.[locale];
      if (typeof name !== 'string' || !name.trim()) errors.push(`Faction "${key}" is missing identity.name.${locale}`);
    }
    for (const field of ['town', 'panorama', 'interfaceTheme', 'flagColor']) {
      const value = faction.visuals?.[field];
      if (typeof value !== 'string' || !value.trim()) errors.push(`Faction "${key}" is missing visuals.${field}`);
    }
    if (!Array.isArray(faction.ai?.buildingPriority)) {
      errors.push(`Faction "${key}" must define ai.buildingPriority as an array`);
    } else {
      const priorityIds = new Set(faction.ai.buildingPriority);
      for (const buildingId of faction.ai.buildingPriority) {
        const building = typeof buildingId === 'string' ? buildings?.[buildingId] : null;
        if (!building) { errors.push(`Faction "${key}" references unknown AI building "${buildingId}"`); continue; }
        const creature = building.creatureId ? creatures?.[building.creatureId] : null;
        const effectiveFaction = building.faction ?? creature?.faction;
        if (building.creatureId && effectiveFaction && effectiveFaction !== key) {
          errors.push(`Faction "${key}" AI priorities include foreign dwelling "${buildingId}"`);
        }
      }
      for (const [buildingId, building] of Object.entries(buildings ?? {})) {
        if (!building?.creatureId) continue;
        const creature = creatures?.[building.creatureId];
        const effectiveFaction = building.faction ?? creature?.faction;
        if (effectiveFaction === key && !priorityIds.has(buildingId)) {
          errors.push(`Faction "${key}" AI priorities are missing native dwelling "${buildingId}"`);
        }
      }
    }
    if (faction.rules?.recruitment !== 'native_roster_only') errors.push(`Faction "${key}" must use native_roster_only recruitment`);
    if (faction.rules?.mixedArmies !== true) errors.push(`Faction "${key}" must allow mixed armies`);
    if (faction.rules?.mixedGarrisons !== true) errors.push(`Faction "${key}" must allow mixed garrisons`);
    if (!Array.isArray(faction.handlers) || faction.handlers.some(id => typeof id !== 'string' || !id.trim())) errors.push(`Faction "${key}" handlers must be an array of non-empty IDs`);
  }

  for (const [creatureId, creature] of Object.entries(creatures ?? {})) {
    if (!creature || typeof creature !== 'object') { errors.push(`Creature "${creatureId}" must be an object`); continue; }
    if (typeof creature.faction !== 'string' || !creature.faction) errors.push(`Creature "${creatureId}" is missing an explicit faction`);
    else if (!factionIds.has(creature.faction)) errors.push(`Creature "${creatureId}" references unknown faction "${creature.faction}"`);
  }

  for (const [buildingId, building] of Object.entries(buildings ?? {})) {
    if (!building || typeof building !== 'object') { errors.push(`Building "${buildingId}" must be an object`); continue; }
    if (building.faction && !factionIds.has(building.faction)) errors.push(`Building "${buildingId}" references unknown faction "${building.faction}"`);
    if (building.creatureId) {
      const creature = creatures?.[building.creatureId];
      if (!creature) errors.push(`Dwelling "${buildingId}" references unknown creature "${building.creatureId}"`);
      else if (building.faction && creature.faction && building.faction !== creature.faction) errors.push(`Dwelling "${buildingId}" faction does not match creature "${building.creatureId}"`);
    }
  }
  return errors;
}
