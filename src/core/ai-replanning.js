// @ts-check
// Strategic commitment policy: preserve a useful expedition when new,
// merely marginally better opportunities appear, while allowing replanning
// when the route stalls or the committed objective becomes invalid.

export const AI_OBJECTIVE_REPLAN_STALL_LIMIT = 2;
export const AI_OBJECTIVE_REPLAN_MARGIN_STEP = 4;
export const AI_OBJECTIVE_REPLAN_PROGRESS_BONUS = 8;

/**
 * Evaluate whether a better objective should replace the hero's commitment.
 *
 * The switching margin grows with progress already made toward the committed
 * objective. This is a bounded commitment cost, not a sunk-cost trap:
 * repeated lack of route progress progressively removes the whole margin.
 * Invalid/missing commitments are handled by the caller by omitting the
 * committed candidate, which permits immediate replanning.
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
  const baseMargin = Math.max(0, Number(switchMargin) || 0);
  if (!commitment || !Number.isFinite(Number(commitment.lastDay))) {
    return { stalledTurns: 0, effectiveMargin: baseMargin, shouldSwitch: true };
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

  const initialDistance = Number(commitment.initialDistance);
  const remainingDistance = Number(currentDistance);
  const hasProgressHistory = Number.isFinite(initialDistance) && initialDistance > 0
    && Number.isFinite(remainingDistance);
  const progressRatio = hasProgressHistory
    ? Math.max(0, Math.min(1, (initialDistance - remainingDistance) / initialDistance))
    : 0;
  const progressBonus = progressRatio * AI_OBJECTIVE_REPLAN_PROGRESS_BONUS;

  // Stalling gradually releases both the baseline hysteresis and the
  // progress-based commitment bonus. After the stall limit there is no lock.
  const persistence = 1 - stalledTurns / AI_OBJECTIVE_REPLAN_STALL_LIMIT;
  const remainingBaseMargin = Math.max(0, baseMargin - stalledTurns * AI_OBJECTIVE_REPLAN_MARGIN_STEP);
  const effectiveMargin = Math.max(0, remainingBaseMargin + progressBonus * persistence);
  const hasComparableScores = Number.isFinite(bestScore) && Number.isFinite(committedScore);
  const shouldSwitch = hasComparableScores && (
    stalledTurns >= AI_OBJECTIVE_REPLAN_STALL_LIMIT
      || bestScore > committedScore + effectiveMargin
  );

  return { stalledTurns, effectiveMargin, shouldSwitch };
}
