// @ts-check
// Central lifecycle and reservation registry for AI strategic tasks.
// This first version is deliberately independent from game execution.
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
  'capture_mine',
  'capture_town',
  'collect_resource',
  'attack_hero',
  'defend_town',
  'reinforce_town',
  'concentrate_force',
  'regroup',
  'town_excursion'
]);

export const AI_TASK_PRIORITIES = Object.freeze({
  defend_town: 100,
  concentrate_force: 80,
  capture_town: 70,
  capture_mine: 65,
  attack_hero: 60,
  reinforce_town: 50,
  collect_resource: 40,
  regroup: 30,
  town_excursion: 20
});

const TERMINAL_STATUSES = new Set([
  AI_TASK_STATUS.COMPLETED,
  AI_TASK_STATUS.INVALID,
  AI_TASK_STATUS.CANCELLED,
  AI_TASK_STATUS.FAILED
]);
const ACTIVE_STATUSES = new Set([
  AI_TASK_STATUS.ASSIGNED,
  AI_TASK_STATUS.ACTIVE,
  AI_TASK_STATUS.PAUSED
]);
const VALID_STATUSES = new Set(Object.values(AI_TASK_STATUS));

function key(value) {
  return value == null ? null : String(value);
}

function copyTask(task) {
  return {
    ...task,
    progress: { ...(task.progress ?? {}) },
    execution: { ...(task.execution ?? {}) },
    metadata: task.metadata == null ? null : structuredClone(task.metadata)
  };
}

function canShareReservation(existing, candidate) {
  return existing.type === 'concentrate_force'
    && candidate.type === 'concentrate_force'
    && candidate.groupId != null
    && existing.groupId === candidate.groupId;
}

/**
 * Create a deterministic task manager for one AI player.
 *
 * @param {{
 *   heroes?:any[],
 *   day?:number,
 *   snapshot?:{version?:number,nextId?:number,tasks?:any[]}|null
 * }} options
 */
export function createAiTaskManager({ heroes = [], day = 1, snapshot = null } = {}) {
  const heroIds = new Set((heroes ?? [])
    .filter(hero => hero?.id != null)
    .map(hero => String(hero.id)));
  const tasks = new Map();
  let nextId = Number.isInteger(snapshot?.nextId) && snapshot.nextId > 0
    ? snapshot.nextId : 1;
  let currentDay = Number.isInteger(day) && day > 0 ? day : 1;

  const getLiveTasks = () => [...tasks.values()]
    .filter(task => !TERMINAL_STATUSES.has(task.status));
  const getReservedTasks = () => getLiveTasks()
    .filter(task => ACTIVE_STATUSES.has(task.status) && task.assignedHeroId != null);

  const heroHasTask = (heroId, exceptTaskId = null) => getLiveTasks()
    .some(task => task.id !== exceptTaskId && task.assignedHeroId === key(heroId));

  const targetReservationConflict = (candidate, exceptTaskId = null) => getReservedTasks()
    .some(task => task.id !== exceptTaskId
      && task.reservationKey === candidate.reservationKey
      && !canShareReservation(task, candidate));

  const updateStatus = (taskId, status, allowedStatuses) => {
    const task = tasks.get(key(taskId));
    if (!task || !allowedStatuses.has(task.status)) return false;
    task.status = status;
    task.updatedDay = currentDay;
    return true;
  };

  // Restore only structurally valid, non-conflicting assignments. Invalid or
  // stale records are skipped rather than blocking new work after a reload.
  for (const raw of Array.isArray(snapshot?.tasks) ? snapshot.tasks : []) {
    if (!raw || typeof raw.id !== 'string' || !AI_TASK_TYPES.includes(raw.type)
      || !VALID_STATUSES.has(raw.status) || raw.targetId == null) continue;
    const task = copyTask(raw);
    task.assignedHeroId = key(task.assignedHeroId);
    task.reservationKey = key(task.reservationKey) ?? key(task.targetId);
    task.groupId = key(task.groupId);
    if (ACTIVE_STATUSES.has(task.status)
      && (!task.assignedHeroId || !heroIds.has(task.assignedHeroId))) continue;
    if (task.status === AI_TASK_STATUS.PROPOSED && task.assignedHeroId != null) continue;
    if (TERMINAL_STATUSES.has(task.status)) {
      tasks.set(task.id, task);
      continue;
    }
    if (task.assignedHeroId && heroHasTask(task.assignedHeroId)) continue;
    if (targetReservationConflict(task)) continue;
    tasks.set(task.id, task);
    const match = /^ai-task-(\d+)$/.exec(task.id);
    if (match) nextId = Math.max(nextId, Number(match[1]) + 1);
  }

  return Object.freeze({
    createTask(input = {}) {
      if (!AI_TASK_TYPES.includes(input.type) || input.targetId == null) return null;
      const id = input.id == null ? 'ai-task-' + nextId++ : String(input.id);
      if (!id || tasks.has(id)) return null;
      const targetId = String(input.targetId);
      const task = {
        id,
        type: input.type,
        targetId,
        targetType: input.targetType ?? null,
        reservationKey: key(input.reservationKey) ?? targetId,
        ownerPlayerId: input.ownerPlayerId ?? null,
        assignedHeroId: null,
        groupId: key(input.groupId),
        status: AI_TASK_STATUS.PROPOSED,
        priority: Number.isFinite(input.priority)
          ? input.priority : AI_TASK_PRIORITIES[input.type],
        createdDay: currentDay,
        updatedDay: currentDay,
        strategicGoalId: key(input.strategicGoalId),
        parentTaskId: key(input.parentTaskId),
        progress: {
          lastDistance: Number.isFinite(input.progress?.lastDistance)
            ? input.progress.lastDistance : null,
          stalledTurns: Number.isInteger(input.progress?.stalledTurns)
            ? Math.max(0, input.progress.stalledTurns) : 0
        },
        execution: {
          mode: input.execution?.mode ?? 'direct',
          temporaryTargetId: key(input.execution?.temporaryTargetId),
          returnTargetId: key(input.execution?.returnTargetId)
        },
        metadata: input.metadata == null ? null : structuredClone(input.metadata)
      };
      tasks.set(id, task);
      return copyTask(task);
    },

    assignTask(taskId, heroId) {
      const task = tasks.get(key(taskId));
      const heroKey = key(heroId);
      if (!task || task.status !== AI_TASK_STATUS.PROPOSED
        || !heroKey || !heroIds.has(heroKey) || heroHasTask(heroKey)
        || targetReservationConflict(task)) return false;
      task.assignedHeroId = heroKey;
      task.status = AI_TASK_STATUS.ASSIGNED;
      task.updatedDay = currentDay;
      return true;
    },

    activateTask(taskId) {
      return updateStatus(taskId, AI_TASK_STATUS.ACTIVE,
        new Set([AI_TASK_STATUS.ASSIGNED]));
    },

    pauseTask(taskId) {
      return updateStatus(taskId, AI_TASK_STATUS.PAUSED,
        new Set([AI_TASK_STATUS.ACTIVE]));
    },

    resumeTask(taskId) {
      return updateStatus(taskId, AI_TASK_STATUS.ACTIVE,
        new Set([AI_TASK_STATUS.PAUSED]));
    },

    updateProgress(taskId, progress = {}) {
      const task = tasks.get(key(taskId));
      if (!task || !ACTIVE_STATUSES.has(task.status)) return false;
      if (Object.hasOwn(progress, 'lastDistance')) {
        if (progress.lastDistance != null && !Number.isFinite(progress.lastDistance)) return false;
        task.progress.lastDistance = progress.lastDistance;
      }
      if (Object.hasOwn(progress, 'stalledTurns')) {
        if (!Number.isInteger(progress.stalledTurns) || progress.stalledTurns < 0) return false;
        task.progress.stalledTurns = progress.stalledTurns;
      }
      task.updatedDay = currentDay;
      return true;
    },

    updateExecution(taskId, execution = {}) {
      const task = tasks.get(key(taskId));
      if (!task || !ACTIVE_STATUSES.has(task.status)) return false;
      if (Object.hasOwn(execution, 'mode')) task.execution.mode = String(execution.mode);
      if (Object.hasOwn(execution, 'temporaryTargetId')) {
        task.execution.temporaryTargetId = key(execution.temporaryTargetId);
      }
      if (Object.hasOwn(execution, 'returnTargetId')) {
        task.execution.returnTargetId = key(execution.returnTargetId);
      }
      task.updatedDay = currentDay;
      return true;
    },

    completeTask(taskId) {
      return updateStatus(taskId, AI_TASK_STATUS.COMPLETED, ACTIVE_STATUSES);
    },

    invalidateTask(taskId) {
      return updateStatus(taskId, AI_TASK_STATUS.INVALID, ACTIVE_STATUSES);
    },

    cancelTask(taskId) {
      const task = tasks.get(key(taskId));
      if (!task || TERMINAL_STATUSES.has(task.status)) return false;
      task.status = AI_TASK_STATUS.CANCELLED;
      task.updatedDay = currentDay;
      return true;
    },

    failTask(taskId) {
      return updateStatus(taskId, AI_TASK_STATUS.FAILED, ACTIVE_STATUSES);
    },

    setDay(nextDay) {
      if (!Number.isInteger(nextDay) || nextDay < currentDay) return false;
      currentDay = nextDay;
      return true;
    },

    getTask(taskId) {
      const task = tasks.get(key(taskId));
      return task ? copyTask(task) : null;
    },

    getHeroTask(heroId) {
      const task = getLiveTasks().find(item => item.assignedHeroId === key(heroId));
      return task ? copyTask(task) : null;
    },

    getTasks({ includeTerminal = false } = {}) {
      return [...tasks.values()]
        .filter(task => includeTerminal || !TERMINAL_STATUSES.has(task.status))
        .sort((a, b) => a.createdDay - b.createdDay || a.id.localeCompare(b.id))
        .map(copyTask);
    },

    getReservedTargetIds() {
      return new Set(getReservedTasks().map(task => task.reservationKey));
    },

    serialize() {
      return {
        version: 1,
        nextId,
        tasks: [...tasks.values()]
          .sort((a, b) => a.createdDay - b.createdDay || a.id.localeCompare(b.id))
          .map(copyTask)
      };
    }
  });
}
