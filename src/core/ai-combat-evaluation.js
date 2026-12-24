// @ts-check

export const AI_COMBAT_MIN_WIN_RATE = 60;

export const AI_COMBAT_BASE_REWARDS = Object.freeze({
  monster: 500,
  independentHero: 800,
  enemyHero: 1000,
  town: 1000,
  strategicTown: 1200
});

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const finite = (value, fallback = 0) => Number.isFinite(Number(value)) ? Number(value) : fallback;

/**
 * Shared expected-value gate for optional combat objectives.
 * A losing attack is only admitted as a sacrifice when a confirmed immediate
 * defensive benefit exceeds the value of the army knowingly put at risk.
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

  return {
    allowed: probability * 100 >= AI_COMBAT_MIN_WIN_RATE || strategicSacrifice,
    reason: strategicSacrifice && probability * 100 < AI_COMBAT_MIN_WIN_RATE
      ? 'strategic_sacrifice'
      : probability * 100 >= AI_COMBAT_MIN_WIN_RATE ? 'acceptable_risk' : 'win_probability_too_low',
    baseReward: reward,
    expectedReward: Math.round(expectedReward * 100) / 100,
    winProbability: probability,
    averageLossRatio: lossRatio,
    strategicSacrifice
  };
}
