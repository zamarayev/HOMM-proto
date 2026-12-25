// @ts-check
import { BUILDINGS } from '../data/buildings.js';
import { CREATURES } from '../data/creatures.js';
import { FACTIONS } from '../data/factions.js';
import { RESOURCE_IDS } from '../data/types.js';

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

/**
 * Estimate the resource stock available when a hero reaches a pickup.
 * Only mines already owned by this player contribute before arrival.
 * @param {{state:any,playerId:number,resource:string,etaDays?:number}} input
 */
export function getProjectedResourceStock({ state, playerId, resource, etaDays = 0 }) {
  const player = state?.players?.find((entry, index) => (entry.id ?? index) === playerId);
  const stock = Math.max(0, Number(player?.resources?.[resource]) || 0);
  const horizon = Math.max(0, Number(etaDays) || 0);
  const production = (state?.map?.objects ?? []).reduce((sum, object) => {
    if (object.type !== 'mine' || object.owner !== playerId || object.resource !== resource) return sum;
    return sum + Math.max(0, Number(object.dailyIncome) || 0);
  }, 0);
  return stock + production * horizon;
}

/**
 * Aggregate only actionable near-term expenditure: each town's next faction-
 * priority building and creatures currently available for recruitment.
 * @param {{state:any,playerId:number}} input
 */
export function getPlannedRecruitmentResourceRequirements({ state, playerId }) {
  const required = Object.fromEntries(RESOURCE_IDS.map(id => [id, 0]));
  for (const town of state?.towns ?? []) {
    if (town.owner !== playerId) continue;
    for (const [creatureId, availableRaw] of Object.entries(town.dwellings ?? {})) {
      const creature = CREATURES[creatureId];
      if (!creature) continue;
      const available = Math.max(0, Number(availableRaw) || 0);
      for (const [resource, perUnit] of Object.entries(creature.cost ?? {})) {
        required[resource] = (required[resource] ?? 0)
          + Math.max(0, Number(perUnit) || 0) * available;
      }
    }
  }
  return required;
}

/**
 * Aggregate only actionable near-term expenditure: each town's next faction-
 * priority building and creatures currently available for recruitment.
 * @param {{state:any,playerId:number}} input
 */
export function getPlannedResourceRequirements({ state, playerId }) {
  const required = Object.fromEntries(RESOURCE_IDS.map(id => [id, 0]));
  for (const town of state?.towns ?? []) {
    if (town.owner !== playerId) continue;
    const priorities = FACTIONS[town.faction]?.ai?.buildingPriority;
    if (Array.isArray(priorities)) {
      const nextId = priorities.find(id => BUILDINGS[id] && !town.buildings?.[id]);
      for (const [resource, amount] of Object.entries(BUILDINGS[nextId]?.cost ?? {})) {
        required[resource] = (required[resource] ?? 0) + Math.max(0, Number(amount) || 0);
      }
    }
    for (const [creatureId, availableRaw] of Object.entries(town.dwellings ?? {})) {
      const creature = CREATURES[creatureId];
      if (!creature) continue;
      const available = Math.max(0, Number(availableRaw) || 0);
      for (const [resource, perUnit] of Object.entries(creature.cost ?? {})) {
        required[resource] = (required[resource] ?? 0)
          + Math.max(0, Number(perUnit) || 0) * available;
      }
    }
  }
  return required;
}
/**
 * Value a resource pickup by useful quantity and projected scarcity.
 * Base tiers: small 50, useful 100, large/rare 200; scarcity can at most double
 * the base value. This is an objective score, not a player-facing reward.
 * @param {{state:any,playerId:number,candidate:any,etaDays?:number}} input
 */
export function getResourcePickupValue({ state, playerId, candidate, etaDays = 0 }) {
  const amount = Math.max(0, Number(candidate?.amount) || 0);
  if (!amount || !RESOURCE_IDS.includes(candidate?.resource)) return 0;
  const base = amount >= 10 ? 200 : amount >= 4 ? 100 : 50;
  const resource = candidate.resource;
  const required = getPlannedResourceRequirements({ state, playerId })[resource] ?? 0;
  const projectedStock = getProjectedResourceStock({ state, playerId, resource, etaDays });
  const deficit = Math.max(0, required - projectedStock);
  const usefulQuantity = Math.min(amount, deficit);
  const usefulFraction = amount > 0 ? clamp(usefulQuantity / amount, 0, 1) : 0;
  const scarcity = required > 0 ? clamp(deficit / required, 0, 1) : 0;
  // Weight the scarcity premium by the share of the pickup that is actually
  // useful; any surplus remains valued at the base tier.
  return Math.round(base * (1 + scarcity * usefulFraction));
}
