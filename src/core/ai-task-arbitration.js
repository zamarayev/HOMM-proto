// Centralized force-majeure arbitration. Tactical observations may interrupt
// execution, but they do not erase a still-valid strategic task by default.
export const AI_TASK_SWITCH_BASE_COST = 15;
export const AI_TASK_SWITCH_PROGRESS_COST = 20;

const clamp01 = value => Math.max(0, Math.min(1, Number.isFinite(Number(value)) ? Number(value) : 0));

/**
 * Decide whether a tactical event justifies interrupting the active strategic task.
 * Route/combat invalidation pauses a still-valid task; only target loss invalidates it.
 * @param {{taskStatus?:string|null,reason?:string,threatLevel?:string,benefit?:number,progressRatio?:number}} input
 */
export function evaluateTaskInterruption({
  taskStatus = null,
  reason = 'none',
  threatLevel = 'safe',
  benefit = 0,
  progressRatio = 0
} = {}) {
  if (!taskStatus || !['assigned', 'active'].includes(taskStatus)) {
    return { action: 'continue', reason: 'no_active_task', switchingCost: 0, adjustedBenefit: 0 };
  }
  if (reason === 'target_completed') {
    return { action: 'complete', reason, switchingCost: 0, adjustedBenefit: 0 };
  }
  if (reason === 'target_unavailable') {
    return { action: 'invalidate', reason, switchingCost: 0, adjustedBenefit: 0 };
  }
  if (reason === 'route_blocked' || reason === 'combat_unviable') {
    return { action: 'pause', reason, switchingCost: 0, adjustedBenefit: 0 };
  }
  if (reason !== 'defense') {
    return { action: 'continue', reason: 'no_force_majeure', switchingCost: 0, adjustedBenefit: 0 };
  }

  const urgencyMultiplier = threatLevel === 'critical' ? 3
    : threatLevel === 'high' ? 1.5 : 0;
  const adjustedBenefit = Math.max(0, Number(benefit) || 0) * urgencyMultiplier;
  const switchingCost = AI_TASK_SWITCH_BASE_COST
    + AI_TASK_SWITCH_PROGRESS_COST * clamp01(progressRatio);
  const shouldPause = urgencyMultiplier > 0 && adjustedBenefit > switchingCost;
  return {
    action: shouldPause ? 'pause' : 'continue',
    reason: shouldPause ? 'defense_benefit_exceeds_commitment' : 'commitment_preserved',
    switchingCost,
    adjustedBenefit
  };
}
