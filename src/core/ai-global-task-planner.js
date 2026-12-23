// @ts-check
// Turn-local global task ledger shared by every hero in one AI turn.
// It coordinates reservations without changing target scoring or execution order.

const TASK_PRIORITIES = Object.freeze({
  town_defense: 100,
  mine_defense: 90,
  force_concentration: 80,
  objective: 60,
  regroup: 40,
  recruitment_fallback: 30,
  town_defense_fallback: 20
});

const OBJECTIVE_TASKS = new Set(['objective', 'force_concentration']);

/**
 * Create a deterministic task ledger for one AI turn.
 * Each hero receives at most one active task. Exclusive targets are reserved
 * globally; a force-concentration group may share one target intentionally.
 *
 * @param {any[]} heroes
 */
export function createAiGlobalTaskPlan(heroes = []) {
  const heroIds = new Set((heroes ?? [])
    .filter(hero => hero?.id != null)
    .map(hero => String(hero.id)));
  const assignments = new Map();
  const reservations = new Map();
  const reservedByType = new Map();

  const getTypeSet = type => {
    if (!reservedByType.has(type)) reservedByType.set(type, new Set());
    return reservedByType.get(type);
  };

  const claim = ({
    heroId, taskType, targetId, priority = TASK_PRIORITIES[taskType] ?? 0,
    groupId = null, metadata = null
  }) => {
    const heroKey = heroId == null ? null : String(heroId);
    const targetKey = targetId == null ? null : String(targetId);
    if (!heroKey || !heroIds.has(heroKey) || !targetKey
      || !Object.hasOwn(TASK_PRIORITIES, taskType) || assignments.has(heroKey)) return false;

    const reservationKey = (OBJECTIVE_TASKS.has(taskType) ? 'objective:' : taskType + ':') + targetKey;
    const existing = reservations.get(reservationKey);
    if (existing && (!groupId || existing.groupId !== String(groupId))) return false;

    const assignment = {
      heroId: heroKey,
      taskType,
      targetId: targetKey,
      priority: Number.isFinite(priority) ? priority : TASK_PRIORITIES[taskType] ?? 0,
      groupId: groupId == null ? null : String(groupId),
      metadata
    };
    assignments.set(heroKey, assignment);

    if (existing) {
      existing.heroIds.add(heroKey);
    } else {
      reservations.set(reservationKey, {
        groupId: assignment.groupId,
        heroIds: new Set([heroKey])
      });
    }
    getTypeSet(taskType).add(targetKey);
    if (taskType === 'town_defense_fallback') getTypeSet('town_defense').add(targetKey);
    if (OBJECTIVE_TASKS.has(taskType)) getTypeSet('objective').add(targetKey);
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
      return getTypeSet(taskType);
    },
    hasAssignment(heroId) {
      return assignments.has(String(heroId));
    }
  });
}

export { TASK_PRIORITIES as AI_TASK_PRIORITIES };
