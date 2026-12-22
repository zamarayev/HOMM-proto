// @ts-check
// Bounded, deterministic, turn-local regroup and recruitment fallback planning.
import { findPath } from './pathfinding.js';
import { getAdventureBlockers } from './adventure.js';
import { evaluateForceConcentration } from './ai-force-concentration.js';
import { scoreStrategicObjective } from './ai-strategy.js';
import { CREATURES } from '../data/creatures.js';
import { BUILDINGS } from '../data/buildings.js';
import { FACTIONS } from '../data/factions.js';
import { RESOURCE_IDS } from '../data/types.js';
import { canRecruit, isBuildingAvailableToTown, maxRecruitCount, recruitCreature, transferArmyStack } from './town.js';

function armyAlive(hero) {
  return Array.isArray(hero?.army) && hero.army.some(stack => stack && stack.count > 0);
}

function armyCanReceive(hero, creatureId) {
  return (hero.army ?? []).some(stack => stack?.creatureId === creatureId)
    || (hero.army ?? []).some(stack => stack === null);
}

function recruitmentBudget(town, resources) {
  const priorities = FACTIONS[town.faction]?.ai?.buildingPriority ?? [];
  const nextBuilding = priorities
    .map(id => BUILDINGS[id])
    .find(def => def && !town.buildings?.[def.id]
      && isBuildingAvailableToTown(town, def.id)
      && def.requires.every(id => town.buildings?.[id]));
  const budget = {};
  for (const resourceId of RESOURCE_IDS) {
    const balance = Math.max(0, Number(resources?.[resourceId]) || 0);
    const buildingReserve = Math.min(balance, nextBuilding?.cost?.[resourceId] ?? 0);
    const normalReserve = Math.max(Math.floor(balance * 0.2), buildingReserve);
    budget[resourceId] = Math.max(0, balance - normalReserve);
  }
  return budget;
}

/**
 * Find a friendly rendezvous that materially improves a concrete enemy
 * town/hero assault projection. No army or game state is modified.
 */
export function chooseRegroupAssignment(state, hero, ownerId, excludedHeroIds = new Set()) {
  if (!armyAlive(hero) || hero.movementPoints <= 0) return null;
  const blocked = getAdventureBlockers(state, hero);
  const enemyTargets = [
    ...(state.towns ?? []).filter(town => town.owner !== ownerId)
      .map(town => ({ ...town, objectiveType: 'town' })),
    ...(state.heroes ?? []).filter(enemy => enemy.owner !== ownerId && armyAlive(enemy.army)
      && !(state.towns ?? []).some(town => town.owner !== ownerId
        && town.x === enemy.x && town.y === enemy.y))
      .map(enemy => ({ ...enemy, objectiveType: 'hero' }))
  ].sort((a, b) => a.objectiveType.localeCompare(b.objectiveType)
    || String(a.id).localeCompare(String(b.id)));
  const receivers = (state.heroes ?? [])
    .filter(other => other.id !== hero.id && String(other.owner) === String(ownerId)
      && armyAlive(other) && !excludedHeroIds.has(String(other.id)))
    .sort((a, b) => String(a.id).localeCompare(String(b.id)));
  let best = null;

  for (const receiver of receivers) {
    const rendezvous = findPath(state.map, { x: hero.x, y: hero.y }, receiver, blocked);
    if (!rendezvous?.tiles?.length) continue;
    for (const target of enemyTargets) {
      if (receiver.x === target.x && receiver.y === target.y) continue;
      const targetPath = findPath(
        state.map, { x: receiver.x, y: receiver.y }, target, getAdventureBlockers(state, receiver)
      );
      if (!targetPath?.tiles?.length) continue;
      const projection = evaluateForceConcentration(state, ownerId, [receiver, hero], target);
      if (!projection || projection.gain < 20 || projection.combined.winRate < 50) continue;
      const strategic = scoreStrategicObjective({
        state, candidate: target, playerId: ownerId,
        pathCost: targetPath.total, combatRisk: projection.combined
      });
      const score = strategic + projection.gain * 0.2
        - projection.combined.averageLossRatio * 10 - rendezvous.total / 1500;
      const candidate = {
        hero: receiver, targetId: String(target.id), targetType: target.objectiveType,
        pathCost: rendezvous.total, improvement: projection.gain, score
      };
      if (!best || candidate.score > best.score
        || (candidate.score === best.score && candidate.pathCost < best.pathCost)
        || (candidate.score === best.score && candidate.pathCost === best.pathCost
          && String(candidate.hero.id).localeCompare(String(best.hero.id)) < 0)) best = candidate;
    }
  }
  return best;
}

/**
 * Select an owned town where affordable recruitment can meaningfully strengthen
 * this hero. Existing building and defensive resource reserves are retained.
 */
export function chooseRecruitmentFallback(state, hero, ownerId, player) {
  if (!armyAlive(hero) || hero.movementPoints <= 0) return null;
  const candidates = [];
  const towns = (state.towns ?? []).filter(town => town.owner === ownerId)
    .sort((a, b) => String(a.id).localeCompare(String(b.id)));
  for (const town of towns) {
    if (town.x === hero.x && town.y === hero.y) continue;
    const path = findPath(state.map, { x: hero.x, y: hero.y }, town, getAdventureBlockers(state, hero));
    if (!path?.tiles?.length) continue;
    const budget = recruitmentBudget(town, player.resources);
    let bestCreature = null;
    for (const creatureId of Object.keys(town.dwellings ?? {}).sort()) {
      const creature = CREATURES[creatureId];
      if (!creature || creature.faction !== town.faction || (town.dwellings[creatureId] ?? 0) <= 0
        || !armyCanReceive(hero, creatureId)) continue;
      const count = maxRecruitCount(town, budget, creatureId);
      if (count <= 0 || !canRecruit(town, hero, budget, creatureId, count).ok) continue;
      const gain = count * (creature.attack + creature.defense + creature.minDmg + creature.maxDmg + creature.speed);
      if (!bestCreature || gain > bestCreature.gain
        || (gain === bestCreature.gain && creatureId.localeCompare(bestCreature.creatureId) < 0)) {
        bestCreature = { creatureId, count, gain };
      }
    }
    if (!bestCreature || bestCreature.gain <= 0) continue;
    candidates.push({
      town, ...bestCreature, pathCost: path.total,
      efficiency: bestCreature.gain / Math.max(1, path.total)
    });
  }
  candidates.sort((a, b) => b.efficiency - a.efficiency
    || a.pathCost - b.pathCost || String(a.town.id).localeCompare(String(b.town.id)));
  return candidates[0] ?? null;
}

/** Execute only the previously selected, revalidated recruitment after arrival. */
export function recruitFallbackAtTown(town, hero, player, assignment, summary) {
  if (!town || !hero || hero.x !== town.x || hero.y !== town.y || !assignment) return false;
  if (!armyCanReceive(hero, assignment.creatureId)) return false;
  const budget = recruitmentBudget(town, player.resources);
  const count = Math.min(assignment.count, maxRecruitCount(town, budget, assignment.creatureId));
  if (count <= 0 || !canRecruit(town, hero, budget, assignment.creatureId, count).ok) return false;
  const result = recruitCreature(town, null, player, assignment.creatureId, count);
  if (!result.ok || result.slot === undefined) return false;
  const transfer = transferArmyStack(town.garrison, hero.army, result.slot, count);
  if (!transfer.ok) return false;
  summary.recruited.push(town.id + ':' + assignment.creatureId + 'x' + count);
  return true;
}
