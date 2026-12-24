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
    AI_OBJECTIVE_REPLAN_STA¶»§q«^