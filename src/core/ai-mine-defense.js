// @ts-check
// Pure, deterministic threat assessment and turn-local defense assignment for owned mines.
import { findPath } from './pathfinding.js';
import { getAdventureBlockers } from './adventure.js';
import { estimateAiCombatRisk } from './ai-combat-risk.js';
import { scoreStrategicObjective } from './ai-strategy.js';

const THREAT_RANK = Object.freeze({ safe: 0, watch: 1, high: 2, critical: 3 });

function armyAlive(army) {
  return Array.isArray(army) && army.some(stack => stack && stack.count > 0);
}

function stableSeed(day, ownerId, mineId, heroId) {
  const value = [day ?? 1, ownerId, mineId, heroId].join(':');
  let hash = 2166136261;
  for (let index = 0; index < value.length; index++) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash | 0;
}

function getMineDefenseStages(state, mine, ownerId) {
  const stationedHeroes = (state.heroes ?? [])
    .filter(hero => hero.owner === ownerId && hero.x === mine.x && hero.y === mine.y && armyAlive(hero.army))
    .sort((a, b) => String(a.id).localeCompare(String(b.id)));
  return {
    stationedHeroIds: stationedHeroes.map(hero => String(hero.id)),
    stages: stationedHeroes.map(hero => ({
      army: hero.army,
      options: { defenderAttack: hero.attack ?? 0, defenderDefense: hero.defense ?? 0 }
    }))
  };
}

/**
 * Assess reachable enemy heroes that could capture one currently owned mine.
 * A mine has no native army: only heroes physically stationed on its tile defend it.
 * @param {any} state
 * @param {any} mine
 * @param {number} ownerId
 */
export function assessMineThreat(state, mine, ownerId) {
  const defense = getMineDefenseStages(state, mine, ownerId);
  const threats = [];
  const enemies = (state.heroes ?? [])
    .filter(hero => hero.owner !== ownerId && armyAlive(hero.army))
    .sort((a, b) => String(a.id).localeCompare(String(b.id)));

  for (const enemy of enemies) {
    const path = findPath(
      state.map,
      { x: enemy.x, y: enemy.y },
      { x: mine.x, y: mine.y },
      getAdventureBlockers(state, enemy)
    );
    if (!path) continue;

    const movementMax = Number.isFinite(enemy.movementMax) && enemy.movementMax > 0
      ? enemy.movementMax : 1500;
    const movementPoints = Number.isFinite(enemy.movementPoints)
      ? Math.max(0, enemy.movementPoints) : 0;
    const remainingCost = Math.max(0, path.total - movementPoints);
    const arrivalTurns = remainingCost === 0 ? 0 : Math.ceil(remainingCost / movementMax);
    const risk = defense.stages.length
      ? estimateAiCombatRisk(enemy.army, defense.stages, {
        attackerAttack: enemy.attack ?? 0,
        attackerDefense: enemy.defense ?? 0,
        seed: stableSeed(state.day, ownerId, mine.id, enemy.id)
      })
      : { winRate: 100, averageLossRatio: 0 };

    threats.push({
      heroId: String(enemy.id),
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
    || a.heroId.localeCompare(b.heroId)
  );

  let level = 'safe';
  for (const threat of threats) {
    let candidate = 'safe';
    if (!defense.stages.length) {
      if (threat.arrivalTurns === 0) candidate = 'critical';
      else if (threat.arrivalTurns === 1) candidate = 'high';
      else if (threat.arrivalTurns === 2) candidate = 'watch';
    } else if (threat.arrivalTurns === 0 && threat.attackWinRate >= 50) candidate = 'critical';
    else if (threat.arrivalTurns <= 1 && threat.attackWinRate >= 30) candidate = 'high';
    else if (threat.arrivalTurns <= 2 && threat.attackWinRate >= 70) candidate = 'high';
    else if (threat.arrivalTurns <= 2) candidate = 'watch';
    if (THREAT_RANK[candidate] > THREAT_RANK[level]) level = candidate;
  }

  return {
    mineId: String(mine.id),
    ownerId,
    resource: mine.resource ?? null,
    dailyIncome: Math.max(0, Number(mine.dailyIncome) || 0),
    level,
    stationedHeroIds: defense.stationedHeroIds,
    threats
  };
}

/**
 * Choose one mine a hero can reinforce strictly before a reachable enemy arrives.
 * Economic value ranks eligible sites but never overrides town-defense priority.
 * @param {any} state
 * @param {any} hero
 * @param {number} ownerId
 * @param {Set<string>} assignedMineIds
 */
export function chooseMineDefenseAssignment(state, hero, ownerId, assignedMineIds = new Set()) {
  if (!armyAlive(hero?.army) || !Number.isFinite(hero?.movementPoints) || hero.movementPoints <= 0) return null;
  const candidates = [];

  const mines = (state.map?.objects ?? [])
    .filter(object => object.type === 'mine' && object.owner === ownerId
      && object.id != null && Number.isInteger(object.x) && Number.isInteger(object.y)
      && !assignedMineIds.has(String(object.id)))
    .sort((a, b) => String(a.id).localeCompare(String(b.id)));

  for (const mine of mines) {
    if (hero.x === mine.x && hero.y === mine.y) continue;
    const threat = assessMineThreat(state, mine, ownerId);
    if (threat.level === 'safe') continue;

    const path = findPath(
      state.map,
      { x: hero.x, y: hero.y },
      { x: mine.x, y: mine.y },
      getAdventureBlockers(state, hero)
    );
    if (!path?.tiles?.length) continue;

    const movementMax = Number.isFinite(hero.movementMax) && hero.movementMax > 0
      ? hero.movementMax : 1500;
    const remainingCost = Math.max(0, path.total - Math.max(0, hero.movementPoints));
    const arrivalTurns = remainingCost === 0 ? 0 : Math.ceil(remainingCost / movementMax);

    const currentDefense = getMineDefenseStages(state, mine, ownerId).stages;
    const projectedDefense = [...currentDefense, {
      army: hero.army,
      options: { defenderAttack: hero.attack ?? 0, defenderDefense: hero.defense ?? 0 }
    }];

    let improvement = 0;
    let urgency = 0;
    let eligibleThreats = 0;
    for (const enemyThreat of threat.threats) {
      // Equal arrival bands are deliberately not considered safe reinforcement.
      if (arrivalTurns >= enemyThreat.arrivalTurns) continue;
      const enemy = (state.heroes ?? []).find(entry => String(entry.id) === enemyThreat.heroId);
      if (!enemy) continue;
      const options = {
        attackerAttack: enemy.attack ?? 0,
        attackerDefense: enemy.defense ?? 0,
        seed: stableSeed(state.day, ownerId, mine.id, enemy.id)
      };
      const current = currentDefense.length
        ? estimateAiCombatRisk(enemy.army, currentDefense, options)
        : { winRate: 100, averageLossRatio: 0 };
      const reinforced = estimateAiCombatRisk(enemy.army, projectedDefense, options);
      const winRateGain = Math.max(0, current.winRate - reinforced.winRate);
      const addedAttackerLoss = Math.max(0, reinforced.averageLossRatio - current.averageLossRatio);
      const gain = winRateGain + addedAttackerLoss * 20;
      if (gain < 15) continue;
      eligibleThreats++;
      improvement = Math.max(improvement, gain);
      urgency = Math.max(urgency, enemyThreat.arrivalTurns === 0 ? 3
        : enemyThreat.arrivalTurns === 1 ? 2 : 1);
    }
    if (!eligibleThreats) continue;

    const economicValue = scoreStrategicObjective({
      state,
      candidate: { ...mine, objectiveType: 'mine' },
      playerId: ownerId,
      pathCost: path.total
    });
    candidates.push({ mine, arrivalTurns, improvement, urgency, economicValue, threatLevel: threat.level });
  }

  candidates.sort((a, b) =>
    b.urgency - a.urgency
    || b.improvement - a.improvement
    || b.economicValue - a.economicValue
    || a.arrivalTurns - b.arrivalTurns
    || String(a.mine.id).localeCompare(String(b.mine.id))
  );
  return candidates[0] ?? null;
}
