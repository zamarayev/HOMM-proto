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
export function getPlannedResourceRequirements({ state, playerId }) {
  const required = Object.fromEntries(RESOURCE_IDS.map(id => [id, 0]));
  for (const town of state?.towns ?? []) {
 ¶»§q«^