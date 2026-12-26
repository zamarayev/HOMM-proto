// @ts-check
import { classicScenario } from './classic/scenario.js';
import { largeScenario } from './large/scenario.js';

export const SCENARIOS = Object.freeze([classicScenario, largeScenario]);
export const DEFAULT_SCENARIO_ID = 'classic';

/** @param {string} id */
export function getScenarioDefinition(id) {
  return SCENARIOS.find(scenario => scenario.id === id) ?? null;
}
