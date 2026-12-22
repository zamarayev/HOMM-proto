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
import { RESOURCE_IDS } from './types.js';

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

const ID_PATTERN = /^[a-z0-9][a-z0-9_-]*$/;
const isRecord = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const isNonNegativeNumber = value => typeof value === 'number' && Number.isFinite(value) && value >= 0;
const isNonNegativeInteger = value => Number.isInteger(value) && value >= 0;

/**
 * Validate faction definitions and their creature/building references without mutation.
 * @param {{factions?: Record<string, FactionDef>, creatures?: Record<string, import('./creatures.js').CreatureDef>, buildings?: Record<string, import('./buildings.js').BuildingDef>}} [registries]
 * @returns {string[]}
 */
export function validateFactionRegistry({ factions = FACTIONS, creatures = CREATURES, buildings = BUILDINGS } = {}) {
  /** @type {string[]} */
  const errors = [];
  if (!isRecord(factions)) return ['Faction registry must be an object'];
  if (!isRecord(creatures)) return ['Creature registry must be an object'];
  if (!isRecord(buildings)) return ['Building registry must be an object'];

  const factionIds = new Set(Object.keys(factions));
  const creatureIds = new Set(Object.keys(creatures));
  const buildingIds = new Set(Object.keys(buildings));
  const resourceIds = new Set(RESOURCE_IDS);

  for (const [key, faction] of Object.entries(factions)) {
    if (!ID_PATTERN.test(key)) errors.push(`Faction id "${key}" is invalid`);
    if (!isRecord(faction)) { errors.push(`Faction "${key}" must be an object`); continue; }
    if (faction.id !== key) errors.push(`Faction key "${key}" does not match its id`);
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
      const priorityIds = new Set();
      for (const buildingId of faction.ai.buildingPriority) {
        if (typeof buildingId !== 'string' || !buildingId.trim()) {
          errors.push(`Faction "${key}" has an invalid AI building priority ID`);
          continue;
        }
        if (priorityIds.has(buildingId)) errors.push(`Faction "${key}" has duplicate AI building priority "${buildingId}"`);
        priorityIds.add(buildingId);
        const building = buildings[buildingId];
        if (!building) { errors.push(`Faction "${key}" references unknown AI building "${buildingId}"`); continue; }
        const creature = building.creatureId ? creatures[building.creatureId] : null;
        const effectiveFaction = building.faction ?? creature?.faction;
        if (building.creatureId && effectiveFaction && effectiveFaction !== key) {
          errors.push(`Faction "${key}" AI priorities include foreign dwelling "${buildingId}"`);
        }
      }
      for (const [buildingId, building] of Object.entries(buildings)) {
        if (!isRecord(building) || !building.creatureId) continue;
        const creature = creatures[building.creatureId];
        const effectiveFaction = building.faction ?? creature?.faction;
        if (effectiveFaction === key && !priorityIds.has(buildingId)) {
          errors.push(`Faction "${key}" AI priorities are missing native dwelling "${buildingId}"`);
        }
      }
    }
    if (faction.rules?.recruitment !== 'native_roster_only') errors.push(`Faction "${key}" must use native_roster_only recruitment`);
    if (faction.rules?.mixedArmies !== true) errors.push(`Faction "${key}" must allow mixed armies`);
    if (faction.rules?.mixedGarrisons !== true) errors.push(`Faction "${key}" must allow mixed garrisons`);
    if (!Array.isArray(faction.handlers) || faction.handlers.some(id => typeof id !== 'string' || !id.trim())) {
      errors.push(`Faction "${key}" handlers must be an array of non-empty IDs`);
    }
  }

  for (const [creatureId, creature] of Object.entries(creatures)) {
    if (!ID_PATTERN.test(creatureId)) errors.push(`Creature id "${creatureId}" is invalid`);
    if (!isRecord(creature)) { errors.push(`Creature "${creatureId}" must be an object`); continue; }
    if (creature.id !== creatureId) errors.push(`Creature key "${creatureId}" does not match its id`);
    if (typeof creature.faction !== 'string' || !creature.faction) errors.push(`Creature "${creatureId}" is missing an explicit faction`);
    else if (!factionIds.has(creature.faction)) errors.push(`Creature "${creatureId}" references unknown faction "${creature.faction}"`);
    for (const field of ['attack', 'defense', 'minDmg', 'maxDmg', 'hp', 'speed', 'growth']) {
      if (!isNonNegativeNumber(creature[field])) errors.push(`Creature "${creatureId}" has invalid ${field}`);
    }
    if (isNonNegativeNumber(creature.minDmg) && isNonNegativeNumber(creature.maxDmg) && creature.minDmg > creature.maxDmg) {
      errors.push(`Creature "${creatureId}" minDmg exceeds maxDmg`);
    }
    if (!Number.isInteger(creature.size) || ![1, 2].includes(creature.size)) errors.push(`Creature "${creatureId}" has invalid size`);
    if (typeof creature.ranged !== 'boolean') errors.push(`Creature "${creatureId}" has invalid ranged flag`);
    if (!isNonNegativeInteger(creature.growth)) errors.push(`Creature "${creatureId}" growth must be a non-negative integer`);
    if (!isRecord(creature.cost)) errors.push(`Creature "${creatureId}" cost must be an object`);
    else for (const [resource, amount] of Object.entries(creature.cost)) {
      if (!resourceIds.has(resource)) errors.push(`Creature "${creatureId}" has unknown cost resource "${resource}"`);
      if (!isNonNegativeNumber(amount)) errors.push(`Creature "${creatureId}" has invalid cost for "${resource}"`);
    }
  }

  for (const [buildingId, building] of Object.entries(buildings)) {
    if (!ID_PATTERN.test(buildingId)) errors.push(`Building id "${buildingId}" is invalid`);
    if (!isRecord(building)) { errors.push(`Building "${buildingId}" must be an object`); continue; }
    if (building.id !== buildingId) errors.push(`Building key "${buildingId}" does not match its id`);
    if (typeof building.name !== 'string' || !building.name.trim()) errors.push(`Building "${buildingId}" is missing name`);
    if (typeof building.desc !== 'string') errors.push(`Building "${buildingId}" has invalid desc`);
    if (!Array.isArray(building.requires)) errors.push(`Building "${buildingId}" requires must be an array`);
    else {
      const seen = new Set();
      for (const requiredId of building.requires) {
        if (typeof requiredId !== 'string' || !requiredId.trim()) {
          errors.push(`Building "${buildingId}" has an invalid requirement ID`);
          continue;
        }
        if (seen.has(requiredId)) errors.push(`Building "${buildingId}" has duplicate requirement "${requiredId}"`);
        seen.add(requiredId);
        if (!buildingIds.has(requiredId)) errors.push(`Building "${buildingId}" requires unknown building "${requiredId}"`);
      }
    }
    if (!isRecord(building.cost)) errors.push(`Building "${buildingId}" cost must be an object`);
    else for (const [resource, amount] of Object.entries(building.cost)) {
      if (!resourceIds.has(resource)) errors.push(`Building "${buildingId}" has unknown cost resource "${resource}"`);
      if (!isNonNegativeNumber(amount)) errors.push(`Building "${buildingId}" has invalid cost for "${resource}"`);
    }
    if (building.goldIncome !== undefined && !isNonNegativeNumber(building.goldIncome)) {
      errors.push(`Building "${buildingId}" has invalid goldIncome`);
    }
    if (building.initialStock !== undefined && !isNonNegativeInteger(building.initialStock)) {
      errors.push(`Building "${buildingId}" initialStock must be a non-negative integer`);
    }
    if (building.faction !== undefined && (typeof building.faction !== 'string' || !factionIds.has(building.faction))) {
      errors.push(`Building "${buildingId}" references unknown faction "${building.faction}"`);
    }
    if (building.creatureId !== undefined) {
      if (typeof building.creatureId !== 'string' || !creatureIds.has(building.creatureId)) {
        errors.push(`Dwelling "${buildingId}" references unknown creature "${building.creatureId}"`);
      } else {
        const creature = creatures[building.creatureId];
        if (building.faction && creature?.faction && building.faction !== creature.faction) {
          errors.push(`Dwelling "${buildingId}" faction does not match creature "${building.creatureId}"`);
        }
      }
    }
  }

  // A three-colour DFS detects dependency cycles while tolerating already-reported missing refs.
  const visitState = new Map();
  const visit = (id, trail) => {
    if (visitState.get(id) === 2) return;
    if (visitState.get(id) === 1) {
      errors.push(`Building dependency cycle: ${[...trail, id].join(' -> ')}`);
      return;
    }
    visitState.set(id, 1);
    const building = buildings[id];
    for (const dependency of Array.isArray(building?.requires) ? building.requires : []) {
      if (typeof dependency === 'string' && buildingIds.has(dependency)) visit(dependency, [...trail, id]);
    }
    visitState.set(id, 2);
  };
  for (const id of buildingIds) visit(id, []);

  return errors;
}
