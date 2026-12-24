// @ts-check
// Pure, deterministic assessment of reachable threats against one owned town.
import { findPath } from './pathfinding.js';
import { getAdventureBlockers } from './adventure.js';
import { estimateAiCombatRisk } from './ai-combat-risk.js';

const THREAT_RANK = Object.freeze({ safe: 0, watch: 1, high: 2, critical: 3 });

export const AI_TOWN_RECOVERY_MIN_WIN_RATE = 45;

function movementDaysForRouteCost(hero, totalCost) {
  const movementMax = Number.isFinite(hero?.movementMax) && hero.movementMax > 0
    ? hero.movementMax : 1500;
  const movementPoints = Number.isFinite(hero?.movementPoints)
    ? Math.max(0, hero.movementPoints) : 0;
  const remainingCost = Math.max(0, Number(totalCost) - movementPoints);
  return remainingCost === 0 ? 0 : Math.ceil(remainingCost / movementMax);
}

/**
 * Evaluate whether a stationed hero can leave for its current strategic task,
 * return before the attack, or retake the town after a temporary loss.
 *
 * The recovery estimate simulates the hero against every enemy hero that can
 * occupy the town before the projected return. A captured town's original
 * garrison is not assumed to survive. Town income/building value is handled
 * by strategic scoring, not duplicated in this tactical feasibility check.
 *
 * @param {{state:any,town:any,hero:any,playerId:number,taskTarget?:any,taskActionTurns?:number}} input
 */
export function assessTownRecoverability({
  state, town, hero, playerId, taskTarget = null, taskActionTurns = 0,
  strategicTaskValue = 0, taskProgressRatio = 0
}) {
  const threat = assessTownThreat(state, town, playerId);
  const potentialThreats = threat.threats;

  const blocked = getAdventureBlockers(state, hero);
  let taskEtaTurns = 0;
  let returnEtaTurns = 0;
  let taskRouteAvailable = true;
  if (taskTarget && Number.isFinite(Number(taskTarget.x)) && Number.isFinite(Number(taskTarget.y))) {
    const outbound = findPath(state.map, { x: hero.x, y: hero.y }, taskTarget, blocked);
    const returning = findPath(state.map, taskTarget, town, blocked);
    if (!outbound || !returning) {
      taskRouteAvailable = false;
      taskEtaTurns = Infinity;
      returnEtaTurns = Infinity;
    } else {
      const actionTurns = Math.max(0, Math.floor(Number(taskActionTurns) || 0));
      const roundTripCost = outbound.total + returning.total;
      taskEtaTurns = movementDaysForRouteCost(hero, outbound.total) + actionTurns;
      returnEtaTurns = movementDaysForRouteCost(hero, roundTripCost) + actionTurns;
    }
  } else {
    taskRouteAvailable = false;
    taskEtaTurns = Infinity;
    returnEtaTurns = Infinity;
  }

  if (!potentialThreats.length) {
    return {
      decision: 'continue_expedition',
      reason: 'no_reachable_threat',
      threat,
      taskTargetId: taskTarget?.id == null ? null : String(taskTarget.id),
      taskEtaTurns,
      returnEtaTurns,
      enemyOccupationTurns: 0,
      retakeWinRate: null,
      canRetake: false,
      canHoldWithoutHero: true
    };
  }

  // A Watch-level enemy matters only when its arrival overlaps the projected
  // absence for this specific expedition. Short trips remain unaffected.
  const relevantThreats = potentialThreats.filter(item => item.arrivalTurns <= returnEtaTurns);
  if (!relevantThreats.length) {
    return {
      decision: 'continue_expedition',
      reason: 'return_before_attack',
      threat,
      taskTargetId: taskTarget?.id == null ? null : String(taskTarget.id),
      taskEtaTurns,
      returnEtaTurns,
      enemyArrivalTurns: potentialThreats[0].arrivalTurns,
      enemyOccupationTurns: 0,
      retakeWinRate: null,
      canRetake: false,
      canHoldWithoutHero: true
    };
  }

  if (!taskTarget) {
    return {
      decision: 'hold_defense',
      reason: 'no_active_strategic_task',
      threat,
      taskTargetId: null,
      taskEtaTurns: 0,
      returnEtaTurns: Infinity,
      enemyArrivalTurns: relevantThreats[0].arrivalTurns,
      enemyOccupationTurns: Infinity,
      retakeWinRate: null,
      canRetake: false,
      canHoldWithoutHero: false
    };
  }

  const firstThreat = relevantThreats[0];
  // A same-turn tie is not guaranteed: the enemy may resolve its move first.
  const returnsBeforeAttack = returnEtaTurns < firstThreat.arrivalTurns;
  if (!taskRouteAvailable) {
    return {
      decision: 'hold_defense',
      reason: 'task_route_blocked',
      threat,
      taskTargetId: taskTarget?.id == null ? null : String(taskTarget.id),
      taskEtaTurns,
      returnEtaTurns,
      enemyArrivalTurns: firstThreat.arrivalTurns,
      enemyOccupationTurns: Infinity,
      retakeWinRate: null,
      canRetake: false,
      canHoldWithoutHero: false
    };
  }

  // Estimate casualties from the committed task before evaluating a later
  // retake. This is conditional on task success and deliberately uses losses
  // on victories, not the full defeat-loss average.
  const taskDefenderStages = [];
  if (Array.isArray(taskTarget?.army) && armyAlive(taskTarget.army)) {
    taskDefenderStages.push({ army: taskTarget.army, options: {
      defenderAttack: taskTarget.attack ?? 0,
      defenderDefense: taskTarget.defense ?? 0
    } });
  } else if (Array.isArray(taskTarget?.garrison)) {
    const stationedEnemies = (state.heroes ?? [])
      .filter(entry => entry.owner !== playerId
        && entry.x === taskTarget.x && entry.y === taskTarget.y && armyAlive(entry.army))
      .sort((a, b) => String(a.id).localeCompare(String(b.id)));
    for (const defender of stationedEnemies) {
      taskDefenderStages.push({ army: defender.army, options: {
        defenderAttack: defender.attack ?? 0,
        defenderDefense: defender.defense ?? 0
      } });
    }
    if (armyAlive(taskTarget.garrison)) taskDefenderStages.push({ army: taskTarget.garrison });
  }
  let taskWinRate = null;
  let taskExpectedLossRatio = 0;
  let projectedHeroArmy = hero.army;
  if (taskDefenderStages.length && armyAlive(hero?.army)) {
    const taskRisk = estimateAiCombatRisk(hero.army, taskDefenderStages, {
      attackerAttack: hero.attack ?? 0,
      attackerDefense: hero.defense ?? 0,
      seed: stableSeed(state.day, playerId, town.id, hero.id + ':task')
    });
    taskWinRate = taskRisk.winRate;
    taskExpectedLossRatio = taskRisk.averageWinLossRatio;
    const survivalRatio = Math.max(0, 1 - taskExpectedLossRatio);
    projectedHeroArmy = hero.army.map(stack => {
      if (!stack || stack.count <= 0 || survivalRatio <= 0) return null;
      return {
        ...stack,
        count: Math.max(1, Math.floor(stack.count * survivalRatio))
      };
    });
  }

  // A town objective may be represented by the town object, while the
  // actual combat target is an enemy hero stationed on that town tile.
  // Resolve both forms to hero IDs so a defender defeated during the task
  // is not counted again as a future occupier of our home town.
  const taskTargetEnemyHeroIds = new Set(
    (state.heroes ?? [])
      .filter(entry => entry.owner !== playerId
        && entry.x === taskTarget.x && entry.y === taskTarget.y
        && armyAlive(entry.army))
      .map(entry => String(entry.id))
  );
  if ((state.heroes ?? []).some(entry => String(entry.id) === String(taskTarget.id)
    && entry.owner !== playerId && armyAlive(entry.army))) {
    taskTargetEnemyHeroIds.add(String(taskTarget.id));
  }

  // If several enemy heroes can reach the town before our return, the retake
  // estimate must face all of them in encounter order, not only those already
  // neutralized by the committed objective.
  const retakeStages = threat.threats
    .filter(item => item.arrivalTurns <= returnEtaTurns
      && !taskTargetEnemyHeroIds.has(String(item.heroId)))
    .map(item => {
      const attacker = (state.heroes ?? []).find(entry => String(entry.id) === item.heroId);
      return attacker ? { army: attacker.army, options: {
        defenderAttack: attacker.attack ?? 0,
        defenderDefense: attacker.defense ?? 0
      } } : null;
    })
    .filter(Boolean);
  let retakeWinRate = null;
  if (retakeStages.length && armyAlive(projectedHeroArmy)) {
    const retakeRisk = estimateAiCombatRisk(projectedHeroArmy, retakeStages, {
      attackerAttack: hero.attack ?? 0,
      attackerDefense: hero.defense ?? 0,
      seed: stableSeed(state.day, playerId, town.id, hero.id + ':retake')
    });
    retakeWinRate = retakeRisk.winRate;
  }
  // A meaningful strategic objective can justify a calculated temporary
  // town loss when the hero still has a credible chance to retake it. Keep
  // low-value detours conservative, but do not make a nearby enemy an
  // automatic expedition lock when the strategic score supports the risk.
  const normalizedTaskValue = Math.max(0, Number(strategicTaskValue) || 0);
  const normalizedProgress = Math.max(0, Math.min(1, Number(taskProgressRatio) || 0));
  const requiredRetakeWinRate = Math.max(25,
    (normalizedTaskValue >= 30 ? 25
      : normalizedTaskValue >= 20 ? 35
        : AI_TOWN_RECOVERY_MIN_WIN_RATE + 10)
      - (normalizedProgress >= 0.75 ? 5 : 0)
  );
  const canRetake = retakeWinRate != null
    && retakeWinRate >= requiredRetakeWinRate;
  const targetsImminentThreat = taskWinRate != null
    && taskWinRate >= requiredRetakeWinRate
    && relevantThreats.some(item => taskTargetEnemyHeroIds.has(String(item.heroId))
      && taskEtaTurns <= item.arrivalTurns);

  // The permanent garrison must be able to stop every imminent attacker,
  // not merely the strongest one, before it can safely release the hero.
  const garrisonAttackWinRates = relevantThreats.map(item => {
    const attacker = (state.heroes ?? []).find(entry => String(entry.id) === item.heroId);
    if (!attacker) return 100;
    return estimateAiCombatRisk(attacker.army,
      armyAlive(town.garrison) ? [{ army: town.garrison }] : [], {
        attackerAttack: attacker.attack ?? 0,
        attackerDefense: attacker.defense ?? 0,
        seed: stableSeed(state.day, playerId, town.id, attacker.id + ':garrison')
      }).winRate;
  });
  const canHoldWithoutHero = armyAlive(town.garrison)
    && garrisonAttackWinRates.length > 0
    && garrisonAttackWinRates.every(winRate => winRate < 45);
  // Defeating one approaching hero is enough only when no other imminent
  // attacker remains, or the permanent garrison can stop all the others.
  const taskNeutralizesThreat = targetsImminentThreat
    && (relevantThreats.length === 1 || canHoldWithoutHero);

  const enemyOccupationTurns = Math.max(0, returnEtaTurns - firstThreat.arrivalTurns);
  const decision = returnsBeforeAttack || taskNeutralizesThreat || canRetake || canHoldWithoutHero
    ? 'continue_expedition'
    : 'hold_defense';

  return {
    decision,
    reason: returnsBeforeAttack ? 'return_before_attack'
      : taskNeutralizesThreat ? 'intercepting_attacker'
        : canRetake ? 'retake_is_viable'
          : canHoldWithoutHero ? 'garrison_can_hold'
            : 'loss_not_recoverable',
    threat,
    taskTargetId: taskTarget?.id == null ? null : String(taskTarget.id),
    taskEtaTurns,
    returnEtaTurns,
    enemyArrivalTurns: firstThreat.arrivalTurns,
    enemyOccupationTurns,
    taskWinRate,
    taskExpectedLossRatio,
    retakeWinRate,
    requiredRetakeWinRate,
    strategicTaskValue: normalizedTaskValue,
    taskProgressRatio: normalizedProgress,
    canRetake,
    taskNeutralizesThreat,
    garrisonAttackWinRates,
    canHoldWithoutHero
  };
}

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
 * 0 means the enemy can reach the town with its remaining movement this turn.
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
    const movementPoints = Number.isFinite(enemy.movementPoints)
      ? Math.max(0, enemy.movementPoints)
      : 0;
    // During the AI's turn, opponents earlier in turn order have already
    // acted. Their unused movement is not available again until the next day,
    // so never classify them as a same-turn attacker just because they kept
    // their full movement points.
    const activePlayerIndex = Number.isInteger(state.currentPlayer)
      && state.currentPlayer >= 0 && state.currentPlayer < (state.players ?? []).length
      ? state.currentPlayer : -1;
    const enemyPlayerIndex = (state.players ?? []).findIndex((player, index) =>
      (player.id ?? index) === enemy.owner);
    const enemyAlreadyActed = activePlayerIndex >= 0 && enemyPlayerIndex >= 0
      && enemyPlayerIndex < activePlayerIndex;
    const availableMovementPoints = enemyAlreadyActed ? 0 : movementPoints;
    const remainingCost = Math.max(0, path.total - availableMovementPoints);
    const arrivalTurns = remainingCost === 0 ? 0 : Math.ceil(remainingCost / movementMax);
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
    strongestAttackWinRate: threats.reduce((max, threat) => Math.max(max, threat.attackWinRate), 0)
  };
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
