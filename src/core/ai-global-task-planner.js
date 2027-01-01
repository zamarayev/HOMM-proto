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
    if (state && playerId != null) setAiTaskSnapshot(state, playerId, manager.serialize());
  };
  for (const task of manager.getTasks()) {
    if (!task.assignedHeroId || task.status === 'paused' || !LEGACY_TYPES[task.type]) continue;
    assignments.set(task.assignedHeroId, {
      taskId: task.id, heroId: task.assignedHeroId,
      taskType: LEGACY_TYPES[task.type], targetId: task.targetId,
      priority: task.priority, groupId: task.groupId, metadata: task.metadata
    });
  }
  persist();

  const claim = ({ heroId, taskType, targetId,
    priority = TASK_PRIORITIES[taskType] ?? 0, groupId = null, metadata = null }) => {
    const heroKey = heroId == null ? null : String(heroId);
    const targetKey = targetId == null ? null : String(targetId);
    const managerType = MANAGER_TYPES[taskType];
    if (!heroKey || !targetKey || !managerType) return false;
    const existingAssignment = assignments.get(heroKey);
    if (existingAssignment) {
      const existingTask = manager.getTask(existingAssignment.taskId);
      if (existingTask?.type === managerType && existingTask.targetId === targetKey
        && existingTask.groupId === (groupId == null ? null : String(groupId))) return true;
      if (!existingTask || priority < existingTask.priority) return false;
    }
    const reservationKey = DEFENSE_TASKS.has(taskType)
      ? 'town_defense:' + targetKey
      : (OBJECTIVE_TASKS.has(taskType) ? 'objective:' : taskType + ':') + targetKey;
    // Check the new reservation before cancelling the hero's current task.
    // A rejected replacement must not discard a still-valid assignment.
    const reservationConflict = manager.getTasks().some(task =>
      task.id !== existingAssignment?.taskId
      && task.assignedHeroId != null
      && task.reservationKey === reservationKey
      && !(managerType === 'concentrate_force'
        && task.type === 'concentrate_force'
        && groupId != null
        && task.groupId === String(groupId))
    );
    if (reservationConflict) return false;
    if (existingAssignment) {
      const existingTask = manager.getTask(existingAssignment.taskId);
      if (existingTask
        && ['proposed', 'assigned', 'active', 'paused'].includes(existingTask.status)
        && !manager.cancelTask(existingTask.id)) return false;
      assignments.delete(heroKey);
    }
    const task = manager.createTask({
      type: managerType, targetId: targetKey, reservationKey, priority, groupId, metadata
    });
    if (!task || !manager.assignTask(task.id, heroKey) || !manager.activateTask(task.id)) {
      if (task) manager.cancelTask(task.id);
      persist();
      return false;
    }
    assignments.set(heroKey, {
      taskId: task.id, heroId: heroKey, taskType, targetId: targetKey,
      priority: task.priority, groupId: groupId == null ? null : String(groupId), metadata
    });
    persist();
    return true;
  };
  const transition = (heroId, method) => {
    const assignment = assignments.get(String(heroId));
    const changed = assignment ? manager[method](assignment.taskId) : false;
    if (changed) persist();
    return changed;
  };

  return Object.freeze({
    claim,
    getAssignment(heroId) { return assignments.get(String(heroId)) ?? null; },
    getAssignments() { return [...assignments.values()].map(value => ({ ...value })); },
    getTask(heroId) {
      const assignment = assignments.get(String(heroId));
      return assignment ? manager.getTask(assignment.taskId) : null;
    },
    complete(heroId) { return transition(heroId, 'completeTask'); },
    pause(heroId) {
      const assignment = assignments.get(String(heroId));
      const changed = assignment ? manager.pauseTask(assignment.taskId) : false;
      if (changed) {
        assignments.delete(String(heroId));
        persist();
      }
      return changed;
    },
    resumePaused(heroId) {
      const heroKey = String(heroId);
      const currentAssignment = assignments.get(heroKey);
      if (currentAssignment) {
        const currentTask = manager.getTask(currentAssignment.taskId);
        if (!currentTask || !['completed', 'invalid', 'cancelled', 'failed'].includes(currentTask.status)) return false;
        assignments.delete(heroKey);
      }
      const paused = manager.getPausedHeroTask(heroKey);
      if (!paused || !manager.resumeTask(paused.id)) return false;
      assignments.set(heroKey, {
        taskId: paused.id, heroId: heroKey,
        taskType: LEGACY_TYPES[paused.type] ?? paused.type,
        targetId: paused.targetId, priority: paused.priority,
        groupId: paused.groupId, metadata: paused.metadata
      });
      persist();
      return true;
    },
    invalidate(heroId) { return transition(heroId, 'invalidateTask'); },
    fail(heroId) { return transition(heroId, 'failTask'); },
    cancel(heroId) { return transition(heroId, 'cancelTask'); },
    updateExecution(heroId, execution) {
      const assignment = assignments.get(String(heroId));
      const changed = assignment
        ? manager.updateExecution(assignment.taskId, execution)
        : false;
      if (changed) persist();
      return changed;
    },
    getReservedTargetIds(taskType) {
      const types = taskType === 'objective'
        ? new Set(['objective', 'concentrate_force', 'capture_town'])
        : taskType === 'town_defense'
          ? new Set(['defend_town', 'town_defense_fallback'])
          : new Set([MANAGER_TYPES[taskType] ?? taskType]);
      return new Set(manager.getTasks().filter(task => types.has(task.type)).map(task => task.targetId));
    },
    hasAssignment(heroId) { return assignments.has(String(heroId)); },
    hasAssignmentForTarget(heroId, targetId) {
      const assignment = assignments.get(String(heroId));
      const task = assignment ? manager.getTask(assignment.taskId) : null;
      return Boolean(task && targetId != null && task.targetId === String(targetId));
    },
    reconcile(isTargetValid) {
      let changed = false;
      // Inspect every live task, not only active facade assignments: paused tasks
      // are absent from that map but survive save/load and retain reservations.
      for (const task of manager.getTasks()) {
        if (typeof isTargetValid !== 'function' || isTargetValid(task)) continue;
        if (!manager.invalidateTask(task.id)) continue;
        changed = true;
        const heroId = task.assignedHeroId;
        if (heroId != null && assignments.get(heroId)?.taskId === task.id) {
          assignments.delete(heroId);
        }
      }
      if (changed) persist();
      return changed;
    }
  });
}
export { TASK_PRIORITIES as AI_TASK_PRIORITIES };
