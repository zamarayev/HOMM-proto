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
 * 45-59% is an ordinary risky choice; 30-44% requires an explicitly strategic
 * target; 20-29% is reserved for a confirmed, quantified strategic sacrifice.
 *
 * @param {{targetType:string,isIndependent?:boolean,isStrategic?:boolean,
 *   winRate:number,averageLossRatio?:number,
 *   sacrificeContext?:{immediateThreat?:boolean,strategicBenefit?:number,armyLossCost?:number}|null}} input
 */
export function evaluateCombatEngagement({
  targetType,
  isIndependent = false,
  isStrategic = false,
  winRate,
  averageLossRatio = 0,
  sacrificeContext = null
}) {
  const probability = clamp(finite(winRate) / 100, 0, 1);
  const winRatePercent = probability * 100;
  const lossRatio = clamp(finite(averageLossRatio), 0, 1);
  const reward = targetType === 'monster'
    ? AI_COMBAT_BASE_REWARDS.monster
    : targetType === 'hero'
      ? (isIndependent ? AI_COMBAT_BASE_REWARDS.independentHero : AI_COMBAT_BASE_REWARDS.enemyHero)
      : targetType === 'town'
        ? (isStrategic ? AI_COMBAT_BASE_REWARDS.strategicTown : AI_COMBAT_BASE_REWARDS.town)
        : 0;
  const expectedReward = reward * probability;
  const sacrificeBenefit = Math.max(0, finite(sacrificeContext?.strategicBenefit));
  const sacrificeCost = Math.max(0, finite(sacrificeContext?.armyLossCost));
  const strategicSacrifice = Boolean(sacrificeContext?.immediateThreat)
    && sacrificeBenefit > sacrificeCost;

  let allowed = false;
  let reason = 'win_probability_too_low';
  if (winRatePercent >= AI_COMBAT_STANDARD_WIN_RATE) {
    allowed = true;
    reason = 'acceptable_risk';
  } else if (winRatePercent >= AI_COMBAT_RISKY_WIN_RATE) {
    allowed = true;
    reason = 'risky_but_viable';
  } else if (winRatePercent >= AI_COMBAT_STRATEGIC_WIN_RATE && isStrategic) {
    allowed = true;
    reason = 'strategic_adventure';
  } else if (winRatePercent >= AI_COMBAT_MIN_WIN_RATE && strategicSacrifice) {
    allowed = true;
    reason = 'strategic_sacrifice';
  }

  return {
    allowed,
    reason,
    baseReward: reward,
    expectedReward: Math.round(expectedReward * 100) / 100,
    winProbability: probability,
    averageLossRatio: lossRatio,
    strategicSacrifice: allowed && strategicSacrifice
  };
}
