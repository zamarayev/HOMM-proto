// @ts-check
// Pure, deterministic assessment of reachable threats against one owned town.
import { findPath } from './pathfinding.js';
import { getAdventureBlockers } from './adventure.js';
import { estimateAiCombatRisk } from './ai-combat-risk.js';

const THREAT_RANK = Object.freeze({ safe: 0, watch: 1, high: 2, critical: 3 });

// Route-cost radius for a nearby but not yet imminent town threat (roughly five ordinary map steps).
export const AI_TOWN_APPROACH_RADIUS = 600;

function armyAlive(army) {
  return Array.isArray(army) && army.some(stack => stack && stack.count > 0);
}

function stableSeed(day, ownerId, townId, heroId) {
  const value = [day ?? 1, ownerId, townId, heroId].join(':');
  let hash = 2166136261;
  for (let index = 0; index < value.length; index++) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash | 0;
}

function getTownDefenseStages(state, town, ownerId) {
  const stages = [];
  // Live encounter order is hostile heroes on the town tile first, then garrison.
  const stationedHero = (state.heroes ?? [])
    .filter(hero => hero.owner === ownerId && hero.x === town.x && hero.y === town.y && armyAlive(hero.army))
    .sort((a, b) => String(a.id).localeCompare(String(b.id)))[0];
  if (stationedHero) {
    stages.push({
      army: stationedHero.army,
      options: {
        defenderAttack: stationedHero.attack ?? 0,
        defenderDefense: stationedHero.defense ?? 0
      }
    });
  }
  if (armyAlive(town.garrison)) stages.push({ army: town.garrison });
  return { stages, stationedHeroId: stationedHero?.id ?? null };
}

/**
 * Assess credible enemy-hero threats to one owned town.
 *
 * Arrival turns use the existing route cost and hero movement values:
 * Forecast assumes the enemy's current turn is over and uses its full movement allowance.
 * No pathfinding, movement, combat, or game-state mutation is performed.
 *
 * @param {any} state
 * @param {any} town
 * @param {number} ownerId
 * @returns {{
 *   townId:string, ownerId:number, level:'safe'|'watch'|'high'|'critical',
 *   stationedHeroId:string|null, reachableEnemyHeroIds:string[],
 *   threats:Array<{heroId:string,routeCost:number,arrivalTurns:number,attackWinRate:number,
 *     defenderWinRate:number,expectedAttackerLossRatio:number}>,
 *   strongestAttackWinRate:number
 * }}
 */
export function assessTownThreat(state, town, ownerId) {
  const defense = getTownDefenseStages(state, town, ownerId);
  const threats = [];

  const enemies = (state.heroes ?? [])
    .filter(hero => hero.owner !== ownerId && armyAlive(hero.army))
    .sort((a, b) => String(a.id).localeCompare(String(b.id)));

  for (const enemy of enemies) {
    const path = findPath(
      state.map,
      { x: enemy.x, y: enemy.y },
      { x: town.x, y: town.y },
      getAdventureBlockers(state, enemy)
    );
    if (!path) continue;

    const movementMax = Number.isFinite(enemy.movementMax) && enemy.movementMax > 0
      ? enemy.movementMax
      : 1500;
    // The AI acts after this opponent has finished its turn. Forecast the
    // next opportunity using a full movement allowance.
    const arrivalTurns = path.total <= 0 ? 0 : Math.ceil(path.total / movementMax);
    const risk = defense.stages.length
      ? estimateAiCombatRisk(enemy.army, defense.stages, {
        attackerAttack: enemy.attack ?? 0,
        attackerDefense: enemy.defense ?? 0,
        seed: stableSeed(state.day, ownerId, town.id, enemy.id)
      })
      : { winRate: 100, averageLossRatio: 0 };

    threats.push({
      heroId: enemy.id,
      routeCost: path.total,
      arrivalTurns,
      attackWinRate: risk.winRate,
      defenderWinRate: 100 - risk.winRate,
      expectedAttackerLossRatio: risk.averageLossRatio
    });
  }

  threats.sort((a, b) =>
    a.arrivalTurns - b.arrivalTurns
    || b.attackWinRate - a.attackWinRate
    || String(a.heroId).localeCompare(String(b.heroId))
  );

  let level = 'safe';
  for (const threat of threats) {
    let candidate = 'watch';
    if (threat.arrivalTurns === 0 && threat.attackWinRate >= 50) candidate = 'critical';
    else if (threat.arrivalTurns <= 1 && threat.attackWinRate >= 30) candidate = 'high';

    if (THREAT_RANK[candidate] > THREAT_RANK[level]) level = candidate;
  }

  return {
    townId: String(town.id),
    ownerId,
    level,
    stationedHeroId: defense.stationedHeroId,
    reachableEnemyHeroIds: threats.map(threat => threat.heroId),
    threats,
    strongestAttackWinRate: threats.reduce((max, threat) => Math.max(max, threat.attackWinRate), 0),
    withinApproachRadius: threats.some(threat => threat.routeCost <= AI_TOWN_APPROACH_RADIUS)
  };
}


/**
 * Whether a hero stationed in an owned town can safely leave it for a normal
 * objective. Evaluate the town after removing this hero from its defenders:
 * an enemy that can reach an otherwise undefended town before the next AI turn
 * must not trigger a leave/return oscillation.
 * @param {any} state
 * @param {any} hero
 * @param {any} town
 * @param {number} ownerId
 */
export function canHeroLeaveTownSafely(state, hero, town, ownerId) {
  const currentStages = getTownDefenseStages(state, town, ownerId).stages;
  const remainingStages = currentStages.filter(stage => stage.army !== hero.army);
  const enemies = (state.heroes ?? [])
    .filter(enemy => enemy.owner !== ownerId && armyAlive(enemy.army))
    .sort((a, b) => String(a.id).localeCompare(String(b.id)));

  for (const enemy of enemies) {
    const path = findPath(
      state.map,
      { x: enemy.x, y: enemy.y },
      { x: town.x, y: town.y },
      getAdventureBlockers(state, enemy)
    );
    if (!path) continue;
    const movementMax = Number.isFinite(enemy.movementMax) && enemy.movementMax > 0
      ? enemy.movementMax : 1500;
    if (path.total > movementMax) continue;

    const options = {
      attackerAttack: enemy.attack ?? 0,
      attackerDefense: enemy.defense ?? 0,
      seed: stableSeed(state.day, ownerId, town.id, enemy.id)
    };
    const currentRisk = currentStages.length
      ? estimateAiCombatRisk(enemy.army, currentStages, options)
      : { winRate: 100 };
    // If the stationed force is already unlikely to hold, allow it to withdraw.
    // The anti-oscillation guard is only for towns the hero can actually protect.
    if (currentRisk.winRate >= 30) continue;

    const exposedRisk = remainingStages.length
      ? estimateAiCombatRisk(enemy.army, remainingStages, options)
      : { winRate: 100 };
    if (exposedRisk.winRate >= 30) return false;
  }
  return true;
}


/**
 * Selects one reachable town that this hero can materially reinforce before
 * its strongest credible attack. Assignments are turn-local and deterministic.
 * @param {any} state
 * @param {any} hero
 * @param {number} ownerId
 * @param {Set<string>} assignedTownIds
 * @returns {{town:any,arrivalTurns:number,improvement:number,threatLevel:string}|null}
 */
export function chooseTownDefenseAssignment(state, hero, ownerId, assignedTownIds = new Set()) {
  if (!armyAlive(hero?.army) || !Number.isFinite(hero?.movementPoints) || hero.movementPoints <= 0) return null;
  const candidates = [];

  for (const town of (state.towns ?? [])
    .filter(entry => entry.owner === ownerId && !assignedTownIds.has(String(entry.id)))
    .sort((a, b) => String(a.id).localeCompare(String(b.id)))) {
    const threat = assessTownThreat(state, town, ownerId);
    if (threat.level !== 'high' && threat.level !== 'critical') continue;
    // A different stationed hero may still need reinforcement. The current
    // encounter model resolves heroes before the town garrison, so preserve
    // that order and append this incoming hero before the garrison stage.
    if (threat.stationedHeroId === hero.id) continue;

    const path = findPath(
      state.map,
      { x: hero.x, y: hero.y },
      { x: town.x, y: town.y },
      getAdventureBlockers(state, hero)
    );
    if (!path?.tiles?.length) continue;

    const movementMax = Number.isFinite(hero.movementMax) && hero.movementMax > 0
      ? hero.movementMax
      : 1500;
    const remainingCost = Math.max(0, path.total - Math.max(0, hero.movementPoints));
    const arrivalTurns = remainingCost === 0 ? 0 : Math.ceil(remainingCost / movementMax);
    // Do not pull an offensive hero away for a distant forecast. A town-defense
    // assignment is actionable only when the enemy can arrive this turn or next.
    const relevantThreats = threat.threats.filter(item =>
      item.arrivalTurns <= 1 && arrivalTurns <= item.arrivalTurns
    );
    if (!relevantThreats.length) continue;

    const currentDefense = getTownDefenseStages(state, town, ownerId);
    const projectedStages = currentDefense.stages
      .filter(stage => stage.army !== town.garrison);
    projectedStages.push({ army: hero.army, options: {
      defenderAttack: hero.attack ?? 0,
      defenderDefense: hero.defense ?? 0
    } });
    if (armyAlive(town.garrison)) projectedStages.push({ army: town.garrison });

    let improvement = 0;
    for (const enemyThreat of relevantThreats) {
      const enemy = (state.heroes ?? []).find(entry => entry.id === enemyThreat.heroId);
      if (!enemy) continue;
      const options = {
        attackerAttack: enemy.attack ?? 0,
        attackerDefense: enemy.defense ?? 0,
        seed: stableSeed(state.day, ownerId, town.id, enemy.id)
      };
      const current = estimateAiCombatRisk(enemy.army, currentDefense.stages, options);
      const reinforced = estimateAiCombatRisk(enemy.army, projectedStages, options);
      const winRateGain = Math.max(0, current.winRate - reinforced.winRate);
      const addedAttackerLoss = Math.max(0, reinforced.averageLossRatio - current.averageLossRatio);
      improvement += (enemyThreat.arrivalTurns === 0 ? 3 : enemyThreat.arrivalTurns <= 1 ? 2 : 1)
        * (winRateGain + addedAttackerLoss * 20);
    }

    if (improvement < 15) continue;
    candidates.push({
      town,
      arrivalTurns,
      improvement,
      threatLevel: threat.level
    });
  }

  candidates.sort((a, b) =>
    (a.threatLevel === 'critical' ? 0 : 1) - (b.threatLevel === 'critical' ? 0 : 1)
    || a.arrivalTurns - b.arrivalTurns
    || b.improvement - a.improvement
    || String(a.town.id).localeCompare(String(b.town.id))
  );
  return candidates[0] ?? null;
}


/**
 * Last-resort destination is intentionally disabled for Watch-only threats.
 * High/Critical threats are handled by the material-improvement assignment above.
 * @param {any} state
 * @param {any} hero
 * @param {number} ownerId
 * @param {Set<string>} assignedTownIds
 * @returns {{town:any,arrivalTurns:number,threatLevel:string}|null}
 */
export function chooseTownDefenseFallback(state, hero, ownerId, assignedTownIds = new Set()) {
  if (!armyAlive(hero?.army) || !Number.isFinite(hero?.movementPoints) || hero.movementPoints <= 0) return null;
  const candidates = [];

  for (const town of (state.towns ?? [])
    .filter(entry => entry.owner === ownerId && !assignedTownIds.has(String(entry.id)))
    .sort((a, b) => String(a.id).localeCompare(String(b.id)))) {
    const threat = assessTownThreat(state, town, ownerId);
    // Watch is informational only. A two-turn forecast must never pull a hero
    // away from an economic/offensive objective, even as a last resort.
    if (threat.level !== 'high' && threat.level !== 'critical') continue;
    if (threat.stationedHeroId) continue;

    const path = findPath(
      state.map,
      { x: hero.x, y: hero.y },
      { x: town.x, y: town.y },
      getAdventureBlockers(state, hero)
    );
    if (!path?.tiles?.length) continue;

    const movementMax = Number.isFinite(hero.movementMax) && hero.movementMax > 0
      ? hero.movementMax
      : 1500;
    const remainingCost = Math.max(0, path.total - Math.max(0, hero.movementPoints));
    const arrivalTurns = remainingCost === 0 ? 0 : Math.ceil(remainingCost / movementMax);
    if (!threat.threats.some(item => item.arrivalTurns <= 1 && arrivalTurns <= item.arrivalTurns)) continue;

    candidates.push({ town, arrivalTurns, threatLevel: threat.level });
  }

  candidates.sort((a, b) =>
    a.arrivalTurns - b.arrivalTurns
    || String(a.town.id).localeCompare(String(b.town.id))
  );
  return candidates[0] ?? null;
}
