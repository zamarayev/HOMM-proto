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

function getStoredTownLossDay(state, playerId) {
  const explicit = Number(state?.aiLastTownLossDays?.[String(playerId)]);
  if (Number.isInteger(explicit) && explicit > 0) return explicit;
  const records = state?.aiTownRecoveryRecords?.[String(playerId)];
  const days = Object.values(records && typeof records === 'object' && !Array.isArray(records) ? records : {})
    .map(record => Number(record?.lostDay))
    .filter(day => Number.isInteger(day) && day > 0);
  return days.length ? Math.max(...days) : null;
}

function armyPower(army) {
  return (army ?? []).reduce((sum, stack) => {
    const creature = stack && CREATURES[stack.creatureId];
    if (!creature || stack.count <= 0) return sum;
    return sum + stack.count * (creature.attack + creature.defense + creature.minDmg + creature.maxDmg);
  }, 0);
}

/**
 * Estimates the number of AI turns needed for a hero to reach a town.
 * Arrival on the current turn counts as one; a hero with no movement left
 * must wait for its next movement refresh.
 * @param {any} state
 * @param {any} hero
 * @param {any} town
 */
export function getTownAssaultArrivalDays(state, hero, town) {
  if (!state?.map || !hero || !town) return Number.MAX_SAFE_INTEGER;
  const path = findPath(state.map, { x: hero.x, y: hero.y }, town, getAdventureBlockers(state, hero));
  if (!path) return Number.MAX_SAFE_INTEGER;
  // A hero already standing on the town tile cannot trigger its capture by stepping onto it.
  if (!path.tiles.length) return Number.MAX_SAFE_INTEGER;
  const movementMax = Number.isFinite(hero.movementMax) && hero.movementMax > 0
    ? hero.movementMax : 1500;
  let days = 1;
  let movementLeft = Math.max(0, Number(hero.movementPoints) || 0);
  for (const tile of path.tiles) {
    const cost = Number(tile.cost);
    if (!Number.isFinite(cost) || cost > movementMax) return Number.MAX_SAFE_INTEGER;
    if (cost > movementLeft) {
      days++;
      movementLeft = movementMax;
    }
    movementLeft -= cost;
  }
  return days;
}

/**
 * Start the emergency route no later than the last turn on which the selected
 * town can still be reached by the end of crisis day seven.
 * @param {any} state
 * @param {number} playerId
 * @param {number} day
 * @param {any} target
 * @param {any[]} heroes
 */
export function shouldBeginForcedTownAssault(state, playerId, day, target, heroes) {
  const lostDay = getStoredTownLossDay(state, playerId);
  if (!Number.isInteger(lostDay) || lostDay <= 0 || !target) return false;
  const deadlineDay = lostDay + 6;
  const daysAvailable = deadlineDay - Number(day) + 1;
  if (daysAvailable <= 0) return true;
  const arrivalDays = (heroes ?? [])
    .filter(hero => String(hero.owner) === String(playerId) && armyAlive(hero.army))
    .map(hero => getTownAssaultArrivalDays(state, hero, target));
  const earliestArrival = arrivalDays.length ? Math.min(...arrivalDays) : Number.MAX_SAFE_INTEGER;
  return earliestArrival >= daysAvailable;
}

/**
 * Selects the weakest reachable enemy town that can still be reached by the
 * deadline. If none can, select the quickest reachable town and begin now.
 * Strength includes the town garrison and every defending hero.
 * @param {any} state
 * @param {number} playerId
 * @param {any[]} heroes
 */
export function chooseForcedTownAssaultTarget(state, playerId, heroes, preferredTargetId = null) {
  // Once an emergency assault has started, retain its target while it remains
  // an enemy town reachable by at least one living AI hero. Re-scoring every
  // turn can otherwise redirect an already committed multi-day march.
  const viableHeroes = (heroes ?? []).filter(hero =>
    String(hero.owner) === String(playerId) && armyAlive(hero.army));
  if (preferredTargetId != null) {
    const preferredTown = (state?.towns ?? []).find(town =>
      town?.owner !== playerId && String(town.id) === String(preferredTargetId));
    if (preferredTown && viableHeroes.some(hero =>
      getTownAssaultArrivalDays(state, hero, preferredTown) !== Number.MAX_SAFE_INTEGER)) {
      return { ...preferredTown, objectiveType: 'recapture_town' };
    }
  }

  const candidates = [];
  const lostDay = getStoredTownLossDay(state, playerId);
  const deadlineDay = Number.isInteger(lostDay) && lostDay > 0 ? lostDay + 6 : Number(state?.day ?? 1);
  const daysAvailable = Math.max(0, deadlineDay - Number(state?.day ?? 1) + 1);
  for (const town of (state?.towns ?? []).filter(entry => entry.owner !== playerId)) {
    const arrivals = (heroes ?? [])
      .filter(hero => String(hero.owner) === String(playerId) && armyAlive(hero.army))
      .map(hero => getTownAssaultArrivalDays(state, hero, town));
    const arrivalDays = arrivals.length ? Math.min(...arrivals) : Number.MAX_SAFE_INTEGER;
    if (arrivalDays === Number.MAX_SAFE_INTEGER) continue;
    const defensePower = targetStages(state, town, playerId)
      .reduce((sum, stage) => sum + armyPower(stage.army), 0);
    candidates.push({ town, defensePower, arrivalDays });
  }
  const onTime = candidates.filter(candidate => candidate.arrivalDays <= daysAvailable);
  const pool = onTime.length ? onTime : candidates;
  pool.sort((a, b) => onTime.length
    ? a.defensePower - b.defensePower
      || a.arrivalDays - b.arrivalDays
      || String(a.town.id).localeCompare(String(b.town.id))
    : a.arrivalDays - b.arrivalDays
      || a.defensePower - b.defensePower
      || String(a.town.id).localeCompare(String(b.town.id))
  );
  return pool.length ? { ...pool[0].town, objectiveType: 'recapture_town' } : null;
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
 * @returns {Map<string, {targetType:'town'|'hero',targetId:string}>}
 */
export function buildForceConcentrationPlan(state, playerId, heroes, excludedHeroIds = new Set(), forcedTargetId = null) {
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

  const targets = forcedTargetId != null
    ? (state.towns ?? []).filter(town => town.owner !== playerId
      && String(town.id) === String(forcedTargetId))
      .map(town => ({ ...town, objectiveType: 'town' }))
    : [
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
    // During a forced last-town breakthrough, every reachable hero joins the
    // selected weakest-town assault even when the projected odds are poor.
    // Outside that emergency, retain the normal opportunity-cost and safety gates.
    if (forcedTargetId == null && !(combined.winRate >= 70 && gain >= 20)) continue;

    const pathCost = participants.reduce((sum, entry) => sum + entry.pathCost, 0) / participants.length;
    const strategic = scoreStrategicObjective({
      state, candidate: target, playerId, pathCost, combatRisk: combined
    });
    const score = strategic + combined.winRate * 0.1 - combined.averageLossRatio * 10;
    const candidate = { target, participants, combined, bestSolo, score };
    if (!best || candidate.score > best.score
      || (candidate.score === best.score && candidate.combined.winRate > best.combined.winRate)
      || (candidate.score === best.score && candidate.combined.winRate === best.combined.winRate
        && (String(candidate.target.objectiveType).localeCompare(String(best.target.objectiveType)) < 0
          || (candidate.target.objectiveType === best.target.objectiveType
            && String(candidate.target.id).localeCompare(String(best.target.id)) < 0)))) {
      best = candidate;
    }
  }

  if (!best) return new Map();
  return new Map(best.participants.map(entry => [
    String(entry.hero.id),
    { targetType: best.target.objectiveType, targetId: String(best.target.id) }
  ]));
}
