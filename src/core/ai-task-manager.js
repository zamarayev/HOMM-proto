// @ts-check
// Central lifecycle and reservation registry for AI strategic tasks.
// Execution and strategic target selection are intentionally owned by callers.
export const AI_TASK_STATUS = Object.freeze({
  PROPOSED: 'proposed',
  ASSIGNED: 'assigned',
  ACTIVE: 'active',
  PAUSED: 'paused',
  COMPLETED: 'completed',
  INVALID: 'invalid',
  CANCELLED: 'cancelled',
  FAILED: 'failed'
});

export const AI_TASK_TYPES = Object.freeze([
  'capture_mine', 'capture_town', 'collect_resource', 'attack_hero',
  'defend_town', 'reinforce_town', 'concentrate_force', 'regroup',
  'town_excursion', 'objective', 'town_defense_fallback', 'recruitment_fallback'
]);

export const AI_TASK_PRIORITIES = Object.freeze({
  defend_town: 100,
  town_defense_fallback: 20,
  concentrate_force: 80,
  capture_town: 70,
  capture_mine: 65,
  attack_hero: 60,
  reinforce_town: 50,
  collect_resource: 40,
  objective: 60,
  regroup: 40,
  recruitment_fallback: 30,
  town_excursion: 20
});

const TERMINAL = new Set([
  AI_TASK_STATUS.COMPLETED, AI_TASK_STATUS.INVALID,
  AI_TASK_STATUS.CANCELLED, AI_TASK_STATUS.FAILED
]);
const ASSIGNED = new Set([
  AI_TASK_STATUS.ASSIGNED, AI_TASK_STATUS.ACTIVE, AI_TASK_STATUS.PAUSED
]);
const VALID = new Set(Object.values(AI_TASK_STATUS));

const asKey = value => value == null ? null : String(value);
const clone = value => value == null ? null : structuredClone(value);

function copyTask(task) {
  return {
    ...task,
    progress: { ...(task.progress ?? {}) },
    ex¶»§q«^