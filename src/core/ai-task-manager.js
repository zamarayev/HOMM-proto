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
    execution: { ...(task.execution ?? {}) },
    metadata: clone(task.metadata)
  };
}

function canShareReservation(existing, candidate) {
  return existing.type === 'concentrate_force'
    && candidate.type === 'concentrate_force'
    && candidate.groupId != null
    && existing.groupId === candidate.groupId;
}

/**
 * @param {{heroes?:any[],day?:number,snapshot?:{version?:number,nextId?:number,tasks?:any[]}|null}} options
 */
export function createAiTaskManager({ heroes = [], day = 1, snapshot = null } = {}) {
  const heroIds = new Set(heroes.filter(hero => hero?.id != null).map(hero => String(hero.id)));
  const tasks = new Map();
  let nextId = Number.isInteger(snapshot?.nextId) && snapshot.nextId > 0 ? snapshot.nextId : 1;
  let currentDay = Number.isInteger(day) && day > 0 ? day : 1;

  const liveTasks = () => [...tasks.values()].filter(task => !TERMINAL.has(task.status));
  const reservedTasks = () => liveTasks().filter(task =>
    ASSIGNED.has(task.status) && task.assignedHeroId != null);
  const heroHasTask = (heroId, except = null) => liveTasks().some(task =>
    task.id !== except && task.assignedHeroId === asKey(heroId)
      && task.status !== AI_TASK_STATUS.PAUSED);
  const reservationConflict = (candidate, except = null) => reservedTasks().some(task =>
    task.id !== except && task.reservationKey === candidate.reservationKey
      && !canShareReservation(task, candidate));

  const transition = (taskId, status, allowed) => {
    const task = tasks.get(asKey(taskId));
    if (!task || !allowed.has(task.status)) return false;
    task.status = status;
    task.updatedDay = currentDay;
    return true;
  };

  for (const raw of Array.isArray(snapshot?.tasks) ? snapshot.tasks : []) {
    if (!raw || typeof raw.id !== 'string' || !AI_TASK_TYPES.includes(raw.type)
      || !VALID.has(raw.status) || raw.targetId == null) continue;
    const task = copyTask(raw);
    task.assignedHeroId = asKey(task.assignedHeroId);
    task.reservationKey = asKey(task.reservationKey) ?? asKey(task.targetId);
    task.groupId = asKey(task.groupId);
    if (ASSIGNED.has(task.status)
      && (!task.assignedHeroId || !heroIds.has(task.assignedHeroId))) continue;
    if (task.status === AI_TASK_STATUS.PROPOSED && task.assignedHeroId != null) continue;
    if (TERMINAL.has(task.status)) {
      tasks.set(task.id, task);
      continue;
    }
    if (task.assignedHeroId && heroHasTask(task.assignedHeroId)) continue;
    if (reservationConflict(task)) continue;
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
        id, type: input.type, targetId,
        targetType: input.targetType ?? null,
        reservationKey: asKey(input.reservationKey) ?? targetId,
        ownerPlayerId: input.ownerPlayerId ?? null,
        assignedHeroId: null,
        groupId: asKey(input.groupId),
        status: AI_TASK_STATUS.PROPOSED,
        priority: Number.isFinite(input.priority) ? input.priority : AI_TASK_PRIORITIES[input.type],
        createdDay: currentDay, updatedDay: currentDay,
        strategicGoalId: asKey(input.strategicGoalId),
        parentTaskId: asKey(input.parentTaskId),
        progress: {
          lastDistance: Number.isFinite(input.progress?.lastDistance) ? input.progress.lastDistance : null,
          stalledTurns: Number.isInteger(input.progress?.stalledTurns)
            ? Math.max(0, input.progress.stalledTurns) : 0
        },
        execution: {
          mode: input.execution?.mode ?? 'direct',
          temporaryTargetId: asKey(input.execution?.temporaryTargetId),
          returnTargetId: asKey(input.execution?.returnTargetId)
        },
        metadata: clone(input.metadata)
      };
      tasks.set(id, task);
      return copyTask(task);
    },

    assignTask(taskId, heroId) {
      const task = tasks.get(asKey(taskId));
      const heroKey = asKey(heroId);
      if (!task || task.status !== AI_TASK_STATUS.PROPOSED || !heroKey
        || !heroIds.has(heroKey) || heroHasTask(heroKey) || reservationConflict(task)) return false;
      task.assignedHeroId = heroKey;
      task.status = AI_TASK_STATUS.ASSIGNED;
      task.updatedDay = currentDay;
      return true;
    },

    activateTask(id) {
      return transition(id, AI_TASK_STATUS.ACTIVE, new Set([AI_TASK_STATUS.ASSIGNED]));
    },
    pauseTask(id) {
      return transition(id, AI_TASK_STATUS.PAUSED, new Set([AI_TASK_STATUS.ACTIVE]));
    },
    resumeTask(id) {
      const task = tasks.get(asKey(id));
      if (!task || task.status !== AI_TASK_STATUS.PAUSED
        || !task.assignedHeroId || !heroIds.has(task.assignedHeroId)
        || heroHasTask(task.assignedHeroId, task.id) || reservationConflict(task, task.id)) return false;
      task.status = AI_TASK_STATUS.ACTIVE;
      task.updatedDay = currentDay;
      return true;
    },
    completeTask(id) {
      return transition(id, AI_TASK_STATUS.COMPLETED, ASSIGNED);
    },
    invalidateTask(id) {
      return transition(id, AI_TASK_STATUS.INVALID, ASSIGNED);
    },
    failTask(id) {
      return transition(id, AI_TASK_STATUS.FAILED, ASSIGNED);
    },
    cancelTask(id) {
      const task = tasks.get(asKey(id));
      if (!task || TERMINAL.has(task.status)) return false;
      task.status = AI_TASK_STATUS.CANCELLED;
      task.updatedDay = currentDay;
      return true;
    },
    updateProgress(id, progress = {}) {
      const task = tasks.get(asKey(id));
      if (!task || !ASSIGNED.has(task.status)) return false;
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
    updateExecution(id, execution = {}) {
      const task = tasks.get(asKey(id));
      if (!task || !ASSIGNED.has(task.status)) return false;
      for (const field of ['mode', 'temporaryTargetId', 'returnTargetId']) {
        if (!Object.hasOwn(execution, field)) continue;
        task.execution[field] = field === 'mode'
          ? String(execution[field]) : asKey(execution[field]);
      }
      task.updatedDay = currentDay;
      return true;
    },
    setDay(nextDay) {
      if (!Number.isInteger(nextDay) || nextDay < currentDay) return false;
      currentDay = nextDay;
      return true;
    },
    getTask(id) {
      const task = tasks.get(asKey(id));
      return task ? copyTask(task) : null;
    },
    getHeroTask(heroId) {
      const matches = liveTasks().filter(item => item.assignedHeroId === asKey(heroId));
      const task = matches.find(item => item.status !== AI_TASK_STATUS.PAUSED) ?? matches[0];
      return task ? copyTask(task) : null;
    },
    getPausedHeroTask(heroId) {
      const task = liveTasks().find(item => item.assignedHeroId === asKey(heroId)
        && item.status === AI_TASK_STATUS.PAUSED);
      return task ? copyTask(task) : null;
    },
    getTasks({ includeTerminal = false } = {}) {
      return [...tasks.values()]
        .filter(task => includeTerminal || !TERMINAL.has(task.status))
        .sort((a, b) => a.createdDay - b.createdDay || a.id.localeCompare(b.id))
        .map(copyTask);
    },
    getReservedTargetIds() {
      return new Set(reservedTasks().map(task => task.reservationKey));
    },
    serialize() {
      return {
        version: 1, nextId,
        tasks: [...tasks.values()]
          .sort((a, b) => a.createdDay - b.createdDay || a.id.localeCompare(b.id))
          .map(copyTask)
      };
    }
  });
}
