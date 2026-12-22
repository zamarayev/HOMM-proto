// @ts-check
// Pure, deterministic assessment of reachable threats against one owned town.
import { findPath } from './pathfinding.js';
import { getAdventureBlockers } from './adventure.js';
import { estimateAiCombatRisk } from './ai-combat-risk.js';

const THREAT_RANK = Object.freeze({ safe: 0, watch: 1, high: 2, critical: 3 });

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
    const remainingCost = Math.max(0, path.total - movementPoints);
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
    else if (threat.arrivalTurns <= 2 && threat.attackWinRate >= 70) candidate = 'high';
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
