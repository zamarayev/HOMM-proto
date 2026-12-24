// @ts-check
// Compatibility facade: the global per-turn planner delegates task
// lifecycle and reservations to the central AI task manager.
import { createAiTaskManager } from './ai-task-manager.js';
import { setAiTaskSnapshot } from './ai-task-persistence.js';

const TASK_PRIORITIES = Object.freeze({
  town_defense: 100, force_concentration: 80, recapture_town: 90, objective: 60,
  regroup: 40, recruitment_fallback: 30, town_defense_fallback: 20
});
const OBJECTIVE_TASKS = new Set(['objective', 'force_concentration', 'recapture_town']);
const DEFENSE_TASKS = new Set(['town_defense', 'town_defense_fallback']);
const MANAGER_TYPES = Object.freeze({
  town_defense: 'defend_town', force_concentration: 'concentrate_force',
  recapture_town: 'capture_town', objective: 'objective', regroup: 'regroup',
  recruitment_fallback: 'recruitment_fallback',
  town_defense_fallback: 'town_defense_fallback'
});
const LEGACY_TYPES = Object.fromEntries(
  Object.entries(MANAGER_TYPES).map(([legacy, manager]) => [manager, legacy])
);

/**
 * @param {any[]} heroes
 * @param {{state?:any,playerId?:number|string,day?:number,snapshot?:any}} options
 */
export function createAiGlobalTaskPlan(heroes = [], options = {}) {
  const { state = null, playerId = null, day = 1, snapshot = null } = options;
  const manager = createAiTaskManager({ heroes, day, snapshot });
  const assignments = new Map();
  const persist = () => {
    if (state && playerId != null) setAiTaskSnapshot(state, playerId, manager.¶»§q«^