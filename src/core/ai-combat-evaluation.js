// @ts-check

// 60% remains the normal comfort zone. Riskier attacks need progressively
// stronger justification; 20% is the absolute floor for ordinary decisions.
export const AI_COMBAT_STANDARD_WIN_RATE = 60;
export const AI_COMBAT_MIN_WIN_RATE = 20;
export const AI_COMBAT_RISKY_WIN_RATE = 45;
export const AI_COMBAT_STRATEGIC_WIN_RATE = 30;

export const AI_COMBAT_BASE_REWARDS = Object.freeze({
  monster: 500,
  independentHero: 800,
  enemyHero: 1000,
  town: 1500,
  strategicTown: 1500
});

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const finite = (value, fallback = 0) => Number.isFinite(Number(value)) ? Number(value) : fallback;

/**
 * Evaluate combat risk without treating 60% as an absolute gate.
 * 45-59% requires a target explicitly marked strategic or a quantified benefit
 * worth at least 25% of the target reward. 30-44% requires both an explicitly
 * strategic target and a quantified benefit worth at least 50% of its reward.
 * 20-29% is reserved for a confirmed immediate threat with positive net benefit.
 *
 * @param {{targetType:string,isIndependent?:boolean,isStrategic?:boolean,
 *   strategicBenefit?:number,winRate:number,averageLossRatio?:number,
 *   sacrificeContext?:{immediateThreat?:boolean,strategicBenefit?:number,armyLossCost?:number}|null}} input
 */
export function evaluateCombatEngagement({
  targetType,
  isIndependent = false,
  isStrategic = false,
  strategicBenefit = 0,
  winRate,
  averageLossRatio = 0,
  sacrific¶»§q«^