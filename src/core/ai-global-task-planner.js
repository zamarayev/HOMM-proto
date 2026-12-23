// @ts-check
// Compatibility facade: the global per-turn planner delegates task
// lifecycle and reservations to the central AI task manager.
import { createAiTaskManager } from './ai-task-manager.js';

const TASK_PRIORITIES = Object.freeze({
  town_defense: 100,
  force_concentration: 80,
  objective: 60,
  regroup: 40,
  recruitment_fallback: 30,
  town_defense_fallback: 20
});
const OBJECTIVE_TASKS = new Set(['objective', 'force_concentration']);
const DEFENSE_TASKS = new Set(['town_defense', 'town_defense_fallback']);
const MANAGER_TYPES = Object.freeze({
  town_defense: 'defend_town',
  force_concentration: 'concentrate_force',
  objective: 'objective',
  regroup: 'regroup',
  recruitment_fallback: 'recruitment_fallback',
  town_defense_fallback: 'town_defense_fallback'
});

/**
 * Create the per-turn task facade used by the existing AI execution loop.
 * Target scoring and movement remain in ai-player.js for this migration step.
 * @param {any[]} heroes
 */
export function createAiGlobalTaskPlan(heroes = []) {
  const manager = createAiTaskManager({ heroes });
  const assignments = new Map();

  const claim = ({
    heroId, taskType, targetId, priority = TASK_PRIORITIES[taskType] ?? 0,
    groupId = null, metadata = null
  }) => {
    const heroKey = heroId == null ? null : String(heroId);
    const targetKey = targetId == null ? null : String(targetId);
    const managerType = MANAGER_TYPES[taskType];
    if (!heroKey || !targetKey || !managerType || assignments.has(heroKey)) return false;

    // Defense and its fallback are two execution modes for the same town-level
    // reservation. They must never be claimed independently by different heroes.
    const reservationKey = DEFENSE_TASKS.has(taskType)
      ? 'town_defense:' + targetKey
      : (OBJECTIVE_TASKS.has(taskType) ? 'objective:' : taskType + ':') + targetKey;
    const task = manager.createTask({
      type: managerType,
      targetId: targetKey,
      reservationKey,
      priority,
      groupId,
      metadata
    });
    if (!task || !manager.assignTask(task.id, heroKey)
      || !manager.activateTask(task.id)) {
      if (task) manager.cancelTask(task.id);
      return false;
    }

    assignments.set(heroKey, {
      taskId: task.id,
      heroId: heroKey, taskType, targetId: targetKey,
      priority: task.priority,
      groupId: groupId == null ? null : String(groupId),
      metadata
    });
    return true;
  };

  return Object.freeze({
    claim,
    getAssignment(heroId) {
      return assignments.get(String(heroId)) ?? null;
    },
    getAssignments() {
      return [...assignments.values()].map(assignment => ({ ...assignment }));
    },
    getTask(heroId) {
      const assignment = assignments.get(String(heroId));
      return assignment ? manager.getTask(assignment.taskId) : null;
    },
    complete(heroId) {
      const assignment = assignments.get(String(heroId));
      return assignment ? manager.completeTask(assignment.taskId) : false;
    },
    invalidate(heroId) {
      const assignment = assignments.get(String(heroId));
      return assignment ? manager.invalidateTask(assignment.taskId) : false;
    },
    fail(heroId) {
      const assignment = assignments.get(String(heroId));
      return assignment ? manager.failTask(assignment.taskId) : false;
    },
    cancel(heroId) {
      const assignment = assignments.get(String(heroId));
      return assignment ? manager.cancelTask(assignment.taskId) : false;
    },
    getReservedTargetIds(taskType) {
      const types = taskType === 'objective'
        ? new Set(['objective', 'concentrate_force'])
        : taskType === 'town_defense'
          ? new Set(['defend_town', 'town_defense_fallback'])
          : new Set([MANAGER_TYPES[taskType] ?? taskType]);
      return new Set(manager.getTasks()
        .filter(task => types.has(task.type))
        .map(task => task.targetId));
    },
    hasAssignment(heroId) {
      return assignments.has(String(heroId));
    }
  });
}

export { TASK_PRIORITIES as AI_TASK_PRIORITIES };
