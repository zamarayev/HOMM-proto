// @ts-check
// Bounded, deterministic, turn-local offensive force concentration.
import { findPath } from './pathfinding.js';
import { getAdventureBlockers } from './adventure.js';
import {
  createBattle, createSeededRng, getSurvivingAttackerStacks,
  getSurvivingDefenderStacks, runToEnd
} from './combat.js';
import { CREATURES } from '../data/creatures.js';
import { scoreStrategicObjective } from './ai-strategy.js';

export const AI_FORCE_CONCENTRATION_RUNS = 20;
// A coordinated assault is retained unless another viable target is materially better.
export const AI_FORCE_CONCENTRATION_SWITCH_MARGIN = 8;

function armyAlive(army) {
  return Array.isArray(army) && army.some(stack => stack && stack.count > 0);
}

function cloneArmy(army) {
  return Array.from({ length: 7 }, (_, index) => {
    const stack = army?.[index];
    return stack && stack.count > 0 ? { ...stack } : null;
  });
}

function armyHp(army) {
  return (army ?? []).reduce((sum, stack) => {
    const creature = stack && CREATURES[stack.creatureId];
    if (!creature || stack.count <= 0) return sum;
    return sum + (stack.count - 1) * creature.hp + (stack.topHp ?? creature.hp);
  }, 0);
}

function stableSeed(day, playerId, targetId, sample) {
  const value = [day ?? 1, playerId, targetId, sample].join(':');
  let hash = 2166136261;
  for (let index = 0; index < value.length; index++) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash | 0;
}

function targetStages(state, target, playerId) {
  if (target.objectiveType === 'hero') {
    return armyAlive(target.army) ? [{
      army: target.army,
      options: { defenderAttack: target.attack ?? 0, defenderDefense: target.defense ?? 0 }
    }] : [];
  }
  const stages = (state.heroes ?? [])
    .filter(hero => hero.owner !== playerId && hero.x === target.x && hero.y === target.y
      && armyAlive(hero.army))
    .sort((a, b) => String(a.id).localeCompare(String(b.id)))
    .map(hero => ({
      army: hero.army,
      options: { defenderAttack: hero.attack ?? 0, defenderDefense: hero.defense ?? 0 }
    }));
  if (armyAlive(target.garrison)) stages.push({ army: target.garrison });
  return stages;
}

/**
 * Simulates separate heroes attacking sequentially. Defender survivors carry
 * between battles; each attacker keeps only its own surviving army.
 * @param {any[]} heroes
 * @param {any[]} stages
 * @param {number} seed
 */
function simulateAssault(heroes, stages, seed) {
  const initialAttackerHp = heroes.reduce((sum, hero) => sum + armyHp(hero.army), 0);
  if (!initialAttackerHp || !stages.length) return { winRate: 0, averageLossRatio: 1, runs: AI_FORCE_CONCENTRATION_RUNS };
  let wins = 0;
  let totalLossRatio = 0;

  for (let sample = 0; sample < AI_FORCE_CONCENTRATION_RUNS; sample++) {
    let defenders = stages.map(stage => ({ army: cloneArmy(stage.army), options: stage.options }));
    let totalSurvivorHp = 0;
    let won = false;
    let processedHeroes = 0;

    for (let heroIndex = 0; heroIndex < heroes.length; heroIndex++) {
      processedHeroes = heroIndex + 1;
      const hero = heroes[heroIndex];
      let attackers = cloneArmy(hero.army);
      for (let stageIndex = 0; stageIndex < defenders.length; stageIndex++) {
        const defender = defenders[stageIndex];
        if (!armyAlive(defender.army)) continue;
        const battleSeed = (seed + sample * 7919 + heroIndex * 104729 + stageIndex * 130363) | 0;
        const battle = createBattle(attackers, defender.army, createSeededRng(battleSeed), {
          attackerAttack: hero.attack ?? 0,
          attackerDefense: hero.defense ?? 0,
          ...(defender.options ?? {})
        });
        const result = runToEnd(battle);
        attackers = getSurvivingAttackerStacks(battle);
        defender.army = getSurvivingDefenderStacks(battle);
        if (result.winner !== 'attacker') break;
      }
      totalSurvivorHp += armyHp(attackers);
      if (defenders.every(stage => !armyAlive(stage.army))) {
        won = true;
        break;
      }
    }
    // Heroes not needed after an early victory retain their full armies.
    if (won) {
      for (let index = processedHeroes; index < heroes.length; index++) {
        totalSurvivorHp += armyHp(heroes[index].army);
      }
    }

    if (won) wins++;
    totalLossRatio += Math.min(1, Math.max(0, (initialAttackerHp - totalSurvivorHp) / initialAttackerHp));
  }

  return {
    winRate: Math.round(wins / AI_FORCE_CONCENTRATION_RUNS * 100),
    averageLossRatio: totalLossRatio / AI_FORCE_CONCENTRATION_RUNS,
    runs: AI_FORCE_CONCENTRATION_RUNS
  };
}

/**
 * Evaluates a concrete enemy target using the same bounded sequential-force
 * projection as the shared offensive planner. This is read-only.
 * @param {any} state
 * @param {number} playerId
 * @param {any[]} heroes
 * @param {any} target
 */
export function evaluateForceConcentration(state, playerId, heroes, target) {
  const participants = (heroes ?? [])
    .filter(hero => String(hero.owner) === String(playerId) && hero.movementPoints >= 0 && armyAlive(hero.army))
    .sort((a, b) => {
      const strength = hero => (hero.army ?? []).reduce((sum, stack) => {
        const creature = stack && CREATURES[stack.creatureId];
        return sum + (creature ? stack.count * (creature.attack + creature.defense + creature.minDmg + creature.maxDmg) : 0);
      }, 0);
      return strength(b) - strength(a) || String(a.id).localeCompare(String(b.id));
    });
  if (participants.length < 2) return null;
  const stages = targetStages(state, target, playerId);
  if (!stages.length) return null;
  const seed = stableSeed(state.day, playerId, target.id, 0);
  const combined = simulateAssault(participants, stages, seed);
  const bestSolo = Math.max(...participants.map(hero => simulateAssault([hero], stages, seed).winRate));
  return { combined, bestSolo, gain: combined.winRate - bestSolo };
}

/**
 * Builds one shared offensive target for this AI turn, or returns an empty map.
 * Heroes with defensive obligations are excluded by the caller.
 * @param {any} state
 * @param {number} playerId
 * @param {any[]} heroes
 * @param {Set<string>} [excludedHeroIds]
 * @param {{targetType:string,targetId:string}|null} [preferredTarget]
 * @returns {Map<string, {targetType:'town'|'hero',targetId:string}>}
 */
export function buildForceConcentrationPlan(
  state, playerId, heroes, excludedHeroIds = new Set(), preferredTarget = null
) {
  const eligible = (heroes ?? [])
    .filter(hero => String(hero.owner) === String(playerId)
      && !excludedHeroIds.has(String(hero.id))
      && hero.movementPoints > 0 && armyAlive(hero.army))
    .sort((a, b) => {
      const strength = hero => (hero.army ?? []).reduce((sum, stack) => {
        const creature = stack && CREATURES[stack.creatureId];
        return sum + (creature ? stack.count * (creature.attack + creature.defense + creature.minDmg + creature.maxDmg) : 0);
      }, 0);
      return strength(b) - strength(a) || String(a.id).localeCompare(String(b.id));
    });
  if (eligible.length < 2) return new Map();

  const targets = [
    ...(state.towns ?? []).filter(town => town.owner !== playerId)
      .map(town => ({ ...town, objectiveType: 'town' })),
    ...(state.heroes ?? []).filter(hero => hero.owner !== playerId && armyAlive(hero.army)
      && !(state.towns ?? []).some(town => town.owner !== playerId
        && town.x === hero.x && town.y === hero.y))
      .map(hero => ({ ...hero, objectiveType: 'hero' }))
  ].sort((a, b) =>
    a.objectiveType.localeCompare(b.objectiveType) || String(a.id).localeCompare(String(b.id))
  );

  let best = null;
  let preferredCandidate = null;
  for (const target of targets) {
    const stages = targetStages(state, target, playerId);
    // Empty towns need no coordinated assault; each hero evaluates them individually.
    if (!stages.length) continue;
    const participants = [];
    for (const hero of eligible) {
      if (hero.x === target.x && hero.y === target.y) continue;
      const path = findPath(state.map, { x: hero.x, y: hero.y }, target, getAdventureBlockers(state, hero));
      if (path?.tiles?.length) participants.push({ hero, pathCost: path.total });
    }
    if (participants.length < 2) continue;

    const participantHeroes = participants.map(entry => entry.hero);
    const seed = stableSeed(state.day, playerId, target.id, 0);
    const combined = simulateAssault(participantHeroes, stages, seed);
    const bestSolo = Math.max(...participantHeroes.map(hero =>
      simulateAssault([hero], stages, seed).winRate
    ));
    const gain = combined.winRate - bestSolo;
    // Concentrate only when the combined force materially improves on the best solo assault.
    // A high absolute win rate alone is not a reason to pull multiple heroes off separate objectives.
    if (!(combined.winRate >= 70 && gain >= 20)) continue;

    const pathCost = participants.reduce((sum, entry) => sum + entry.pathCost, 0) / participants.length;
    const strategic = scoreStrategicObjective({
      state, candidate: target, playerId, pathCost, combatRisk: combined
    });
    const score = strategic + combined.winRate * 0.1 - combined.averageLossRatio * 10;
    const candidate = { target, participants, combined, bestSolo, score };
    if (preferredTarget
      && String(preferredTarget.targetType) === String(target.objectiveType)
      && String(preferredTarget.targetId) === String(target.id)) {
      preferredCandidate = candidate;
    }
    if (!best || candidate.score > best.score
      || (candidate.score === best.score && candidate.combined.winRate > best.combined.winRate)
      || (candidate.score === best.score && candidate.combined.winRate === best.combined.winRate
        && (String(candidate.target.objectiveType).localeCompare(String(best.target.objectiveType)) < 0
          || (candidate.target.objectiveType === best.target.objectiveType
            && String(candidate.target.id).localeCompare(String(best.target.id)) < 0)))) {
      best = candidate;
    }
  }

  // Preserve the previous group target while it remains viable and the
  // newly best alternative is within a bounded score margin. Invalid or
  // materially inferior targets are still abandoned immediately.
  if (preferredCandidate && (!best
    || (best.target.id === preferredCandidate.target.id
      && best.target.objectiveType === preferredCandidate.target.objectiveType)
    || best.score <= preferredCandidate.score + AI_FORCE_CONCENTRATION_SWITCH_MARGIN)) {
    best = preferredCandidate;
  }
  if (!best) return new Map();
  return new Map(best.participants.map(entry => [
    String(entry.hero.id),
    { targetType: best.target.objectiveType, targetId: String(best.target.id) }
  ]));
}
