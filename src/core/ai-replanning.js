// @ts-check
// Progress-aware objective commitment policy. It preserves stable routes while
// allowing a hero to reconsider a target after repeated turns without progress.

export const AI_OBJECTIVE_REPLAN_STALL_LIMIT = 2;
export const AI_OBJECTIVE_REPLAN_MARGIN_STEP = 4;

/**
 * Evaluate whether a better objective should replace the hero's commitment.
 * Progress resets the stall counter; repeated no-progress turns gradually
 * reduce the switching margin, but never below zero.
 *
 * @param {{commitment:any,hero:any,day:number,currentDistance?:number,bestScore:number,committedScore:number,switchMargin?:number}} input
 */
export function evaluateObjectiveReplanning({
  commitment,
  hero,
  day,
  currentDistance,
  bestScore,
  committedScore,
  switchMargin = 8
}) {
  if (!commitment || !Number.isFinite(Number(commitment.lastDay))) {
    return { stalledTurns: 0, effectiveMargin: Math.max(0, switchMargin), shouldSwitch: true };
  }

  const currentDay = Number.isFinite(Number(day)) ? Number(day) : Number(commitment.lastDay);
  let stalledTurns = Math.max(0, Math.min(
    AI_OBJECTIVE_REPLAN_STALL_LIMIT,
    Number(commitment.stalledTurns) || 0
  ));

  if (currentDay > Number(commitment.lastDay)) {
    const hasDistanceHistory = Number.isFinite(Number(commitment.lastDistance))
      && Number.isFinite(Number(currentDistance));
    const didNotProgress = hasDistanceHistory
      ? Number(currentDistance) >= Number(commitment.lastDistance)
      : !hero || (hero.x === commitment.lastX && hero.y === commitment.lastY);
    stalledTurns = didNotProgress
      ? Math.min(AI_OBJECTIVE_REPLAN_STALL_LIMIT, stalledTurns + Math.min(
        AI_OBJECTIVE_REPLAN_STALL_LIMIT,
        currentDay - Number(commitment.lastDay)
      ))
      : 0;
  }

  const margin = Math.max(0, Number(switchMargin) - stalledTurns * AI_OBJECTIVE_REPLAN_MARGIN_STEP);
  const shouldSwitch = Number.isFinite(bestScore) && Number.isFinite(committedScore)
    ? bestScore > committedScore + margin
    : false;

  return { stalledTurns, effectiveMargin: margin, shouldSwitch };
}
