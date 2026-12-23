// @ts-check
// Compatibility facade: the global per-turn planner now delegates task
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
    if (!heroKey || !targetKey || !Object.hasOwn(TASK_PRIORITIES, taskType)
      || assignments.has(heroKey)) return false;

    const reservationKey = (OBJECTIVE_TASKS.has(taskType) ? 'objective:' : taskType + ':') + targetKey;
    const task = manager.createTask({
      type: taskType,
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

    const assignment = {
      heroId: heroKey, taskType, targetId: targetKey,
      priority: task.priority,
      groupId: groupId == null ? null : String(groupId),
      metadata
    };
    assignments.set(heroKey, assignment);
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
    getReservedTargetIds(taskType) {
      const types = taskType === 'objective'
        ? new Set(['objective', 'force_concentration'])
        : taskType === 'town_defense'
          ? new Set(['town_defense', 'town_defense_fallback'])
          : new Set([taskType]);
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
