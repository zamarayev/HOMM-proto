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
      + value * (AI_STRATEGIC_REWARDS.collect_resource_max - AI_STRATEGIC_REWARDS.coll¶»§q«^