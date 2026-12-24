// @ts-check
import { CREATURES } from '../data/creatures.js';
/**
 * Strategic utility model.
 *
 * Scores compare complete, feasible action sequences; they are not player-facing
 * points. The seven-day last-castle defeat rule is intentionally not implemented
 * here and must remain a separate future game rule.
 */
export const AI_STRATEGIC_REWARDS = Object.freeze({
  capture_mine: 700,
  capture_gold_mine: 1000,
  capture_object: 500,
  capture_town: 1500,
  recapture_town: 1500,
  defeat_hero: 1000,
  collect_resource_min: 50,
  collect_resource_max: 200
});

export const AI_STRATEGIC_PENALTIES = Object.freeze({
  lose_non_final_town: -1500
});

export const AI_STRATEGIC_PLAN_LIMITS = Object.freeze({
  maxDepth: 4,
  beamWidth: 8
});

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const finite = (value, fallback = 0) => Number.isFinite(Number(value)) ? Number(value) : fallback;

/**
 * Return the one-off reward for a completed action. Resource collection uses
 * the caller's normalized value (0..1) because resource types have different
 * exchange values in the game economy.
 * @param {any} action
 */
export function getStrategicActionReward(action) {
  if (!action || typeof action !== 'object') return 0;
  if (action.type === 'collect_resource') {
    const value = clamp(finite(action.normalizedValue), 0, 1);
    return AI_STRATEGIC_REWARDS.collect_resource_min
      + value * (AI_STRATEGIC_REWARDS.collect_resource_max - AI_STRATEGIC_REWARDS.collect_resource_min);
  }
  if (action.type === 'capture_mine' && action.resource === 'gold') {
    return AI_STRATEGIC_REWARDS.capture_gold_mine;
  }
  if (action.type === 'capture_mine') return AI_STRATEGIC_REWARDS.capture_mine;
  if (action.type === 'capture_town') return AI_STRATEGIC_REWARDS.capture_town;
  if (action.type === 'recapture_town') return AI_STRATEGIC_REWARDS.recapture_town;
  if (action.type === 'defeat_hero') return AI_STRATEGIC_REWARDS.defeat_hero;
  if (action.type === 'capture_object') return AI_STRATEGIC_REWARDS.capture_object;
  return Math.max(0, finite(action.reward));
}

/**
 * A town loss is an ordinary -1500 event only when at least one other owned
 * castle remains. Last-castle defeat penalties are a separate future game rule.
 */
export function getStrategicTownLossPenalty(remainingOwnedCastles) {
  return finite(remainingOwnedCastles) > 0
    ? AI_STRATEGIC_PENALTIES.lose_non_final_town
    : 0;
}

/**
 * Value of the hero plus the army that is lost with that hero in a hero-vs-hero
 * defeat. Army strength uses the same creature-stat basis as AI hero ranking;
 * hero attack/defense/power/knowledge add a capped progression premium.
 * Weak armies stay near 500-800; a developed force approaches/exceeds 1500.
 * @param {any} hero
 */
export function getHeroLossPenalty(hero) {
  const armyStrength = (hero?.army ?? []).reduce((sum, stack) => {
    const creature = stack && CREATURES[stack.creatureId];
    if (!creature || !Number.isFinite(stack.count) || stack.count <= 0) return sum;
    return sum + stack.count * (
      creature.attack + creature.defense + creature.minDmg + creature.maxDmg
    );
  }, 0);
  const heroStats = ['attack', 'defense', 'power', 'knowledge']
    .reduce((sum, key) => sum + Math.max(1, finite(hero?.[key], 1)), 0);
  const progressionValue = Math.min(300, Math.max(0, heroStats - 4) * 8);
  const armyValue = 500 + 1500 * armyStrength / (armyStrength + 2500);
  return Math.round(armyValue + progressionValue);
}

/**
 * Evaluate an ordered plan using expected one-off rewards, income, time,
 * combat losses and failure risk. No reward is treated as guaranteed unless
 * successProbability is 1.
 *
 * @param {{actions:any[],successProbability?:number,expectedArmyLossRatio?:number,
 *   heroLossProbability?:number,heroLossPenalty?:number,
 *   travelDays?:number, dailyIncome?:number,incomeDays?:number,opportunityCost?:number,
 *   failurePenalty?:number}} plan
 */
export function evaluateStrategicPlan(plan) {
  const actions = Array.isArray(plan?.actions) ? plan.actions : [];
  const probability = clamp(finite(plan.successProbability, 1), 0, 1);
  const oneOffReward = actions.reduce((sum, action) => sum + getStrategicActionReward(action), 0);
  const income = Math.max(0, finite(plan.dailyIncome)) * Math.max(0, finite(plan.incomeDays));
  const lossRatio = clamp(finite(plan.expectedArmyLossRatio), 0, 1);
  const armyLossCost = Math.round(lossRatio * Math.max(0, finite(plan.armyValue)));
  const travelCost = Math.max(0, finite(plan.travelDays)) * Math.max(0, finite(plan.timeCostPerDay, 50));
  const opportunityCost = Math.max(0, finite(plan.opportunityCost));
  const failurePenalty = Math.max(0, finite(plan.failurePenalty));
  const heroLossCost = clamp(finite(plan.heroLossProbability), 0, 1)
    * Math.max(0, finite(plan.heroLossPenalty));
  const expectedValue = probability * (oneOffReward + income)
    - armyLossCost - heroLossCost - travelCost - opportunityCost
    - (1 - probability) * failurePenalty;
  return {
    score: Math.round(expectedValue * 100) / 100,
    expectedReward: Math.round((probability * (oneOffReward + income)) * 100) / 100,
    oneOffReward,
    incomeValue: income,
    armyLossCost,
    heroLossCost: Math.round(heroLossCost * 100) / 100,
    travelCost,
    opportunityCost,
    failureCost: Math.round((1 - probability) * failurePenalty * 100) / 100,
    successProbability: probability,
    actionCount: actions.length
  };
}

/**
 * Bounded deterministic beam search over caller-supplied feasible next actions.
 * The provider is called with each partial plan and returns legal continuations.
 * @param {{initialPlan?:any[],getNextActions:(plan:any[])=>any[],evaluate?:(plan:any[])=>number,
 *   maxDepth?:number,beamWidth?:number}} input
 */
export function searchStrategicPlans({
  initialPlan = [], getNextActions, evaluate = plan => evaluateStrategicPlan({ actions: plan }).score,
  maxDepth = AI_STRATEGIC_PLAN_LIMITS.maxDepth,
  beamWidth = AI_STRATEGIC_PLAN_LIMITS.beamWidth
}) {
  if (typeof getNextActions !== 'function') return [];
  const depthLimit = Math.max(1, Math.floor(finite(maxDepth, AI_STRATEGIC_PLAN_LIMITS.maxDepth)));
  const widthLimit = Math.max(1, Math.floor(finite(beamWidth, AI_STRATEGIC_PLAN_LIMITS.beamWidth)));
  let beam = [{ actions: [...initialPlan], score: finite(evaluate(initialPlan)) }];
  const completed = [...beam];
  for (let depth = 0; depth < depthLimit; depth++) {
    const expanded = [];
    for (const entry of beam) {
      const next = getNextActions(entry.actions) ?? [];
      for (const action of next) {
        const actions = [...entry.actions, action];
        expanded.push({ actions, score: finite(evaluate(actions)) });
      }
    }
    if (!expanded.length) break;
    expanded.sort((a, b) => b.score - a.score
      || JSON.stringify(a.actions).localeCompare(JSON.stringify(b.actions)));
    beam = expanded.slice(0, widthLimit);
    completed.push(...beam);
  }
  return completed.sort((a, b) => b.score - a.score
    || a.actions.length - b.actions.length
    || JSON.stringify(a.actions).localeCompare(JSON.stringify(b.actions)));
}
