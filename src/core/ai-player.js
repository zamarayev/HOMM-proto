// @ts-check
// Deterministic, bounded first-pass AI turn. No DOM or rendering dependencies.
import { findPath } from './pathfinding.js';
import { applyBattleResult, applyHeroBattleResult, applyTownBattleResult, getAdventureBlockers, stepHero, visitTile } from './adventure.js';
import { createBattle, createSeededRng, getSurvivingAttackerStacks, getSurvivingDefenderStacks, runToEnd } from './combat.js';
import { CREATURES } from '../data/creatures.js';
import { BUILDINGS } from '../data/buildings.js';
import { FACTIONS } from '../data/factions.js';
import { buildStructure, canRecruit, isBuildingAvailableToTown, maxRecruitCount, recruitCreature, transferArmyStack } from './town.js';
import { RESOURCE_IDS } from '../data/types.js';
import { assessTownThreat, canHeroLeaveTownSafely, chooseTownDefenseAssignment, chooseTownDefenseFallback } from './ai-town-defense.js';
import { assessMineThreat, chooseMineDefenseAssignment } from './ai-mine-defense.js';
import { getEnemyHeroThreatBonuses, scoreStrategicObjective } from './ai-strategy.js';
import { estimateAiCombatRisk } from './ai-combat-risk.js';
import { findSafeTownExcursionRoute, findValuableIntermediateRoute } from './ai-route-value.js';
import { buildForceConcentrationPlan } from './ai-force-concentration.js';
import { chooseRegroupAssignment, chooseRecruitmentFallback, recruitFallbackAtTown } from './ai-fallback.js';
import { AI_HERO_ROLES, createHeroRoleAssignments, setHeroRole } from './ai-hero-roles.js';
import { createAiGlobalTaskPlan } from './ai-global-task-planner.js';
import { evaluateObjectiveReplanning } from './ai-replanning.js';
import { estimateTownRecoveryPotential, evaluateTownStrategicRisk } from './ai-strategic-risk.js';

// Runtime-only strategic memory. WeakMaps keep commitments out of serialized saves.
const AI_OBJECTIVE_COMMITMENTS = new WeakMap();
const AI_FORCE_CONCENTRATION_COMMITMENTS = new WeakMap();
const AI_MINE_CAPTURE_COOLDOWNS = new WeakMap();
const AI_MINE_RECAPTURE_COOLDOWN_DAYS = 3;

function getRuntimeMemory(scope, store) {
  if (!scope || typeof scope !== 'object') return null;
  let memory = store.get(scope);
  if (!memory) {
    memory = new Map();
    store.set(scope, memory);
  }
  return memory;
}

function getMineCaptureCooldowns(state) {
  return getRuntimeMemory(state?.map ?? state, AI_MINE_CAPTURE_COOLDOWNS);
}

function getForceConcentrationCommitments(state) {
  return getRuntimeMemory(state?.map ?? state, AI_FORCE_CONCENTRATION_COMMITMENTS);
}
export const AI_OBJECTIVE_SWITCH_MARGIN = 8;

// Do not keep sending a lone hero toward a town whose garrison is not a
// realistic assault target. Re-evaluate naturally when either army changes.
export const AI_TOWN_ASSAULT_MIN_WIN_RATE = 55;
export const AI_TOWN_ASSAULT_MAX_LOSS_RATIO = 0.55;

function isTownAssaultViable(combatRisk) {
  return Boolean(combatRisk
    && combatRisk.winRate >= AI_TOWN_ASSAULT_MIN_WIN_RATE
    && combatRisk.averageLossRatio <= AI_TOWN_ASSAULT_MAX_LOSS_RATIO);
}

function getObjectiveCommitments(state) {
  return getRuntimeMemory(state?.map ?? state, AI_OBJECTIVE_COMMITMENTS);
}


/**
 * Runs one bounded AI player turn.
 * Priorities: town economy, recruit at a town containing an owned hero, then
 * move the strongest available owned hero toward the nearest unclaimed map
 * objective (resource, mine, or enemy town). Neutral encounters are auto-resolved.
 *
 * @param {any} state
 * @param {number} playerId
 * @returns {{playerId:number, built:string[], recruited:string[], moved:number, captured:number, battles:number, losses:number}}
 */
function shouldPrioritizeTownDefense(state, hero, assignment, playerId, excludedObjectiveIds = new Set()) {
  if (!assignment?.town) return false;
  const objective = chooseObjective(state, hero, playerId, excludedObjectiveIds);
  const threat = assessTownThreat(state, assignment.town, playerId);
  const recoveryPotential = estimateTownRecoveryPotential(
    state, assignment.town, playerId, hero.id, threat
  );
  const decision = evaluateTownStrategicRisk({
    state,
    town: assignment.town,
    threat,
    objective,
    recoveryPotential
  });
  return decision.action === 'defend';
}

function* runAiTurnSteps(state, playerId, tacticalBattles = false) {
  const player = state?.players?.find((p, i) => (p.id ?? i) === playerId);
  const summary = { playerId, built: [], recruited: [], moved: 0, captured: 0, battles: 0, losses: 0 };
  if (!player?.isAI || !state?.map || !Array.isArray(state.heroes) || !Array.isArray(state.towns)) return summary;

  const ownTowns = state.towns.filter(t => t.owner === playerId);
  const ownHeroes = state.heroes
    .filter(h => h.owner === playerId)
    .sort((a, b) => armyStrength(b) - armyStrength(a) || String(a.id).localeCompare(String(b.id)));

  // Each faction supplies preferences; shared town rules remain the authority
  // on whether a candidate is legal, affordable and constructible.
  for (const town of ownTowns) {
    const priorities = FACTIONS[town.faction]?.ai?.buildingPriority;
    if (!Array.isArray(priorities)) continue;
    const townThreat = assessTownThreat(state, town, playerId);
    const orderedPriorities = townThreat.level === 'high' || townThreat.level === 'critical'
      ? [...priorities.filter(id => id === 'fort' || id === 'citadel'),
        ...priorities.filter(id => id !== 'fort' && id !== 'citadel')]
      : priorities;
    for (const id of orderedPriorities) {
      if (typeof id !== 'string' || !BUILDINGS[id] || town.buildings?.[id]) continue;
      const result = buildStructure(town, player, id);
      if (result.ok) {
        summary.built.push(town.id + ':' + id);
        break;
      }
    }
  }

  const recruitedTownIds = new Set();
  const heroRecruitmentAttemptedTownIds = new Set();
  const heroRecruitmentAttemptedHeroIds = new Set();
  for (const h of ownHeroes) {
    const town = ownTowns.find(t => t.x === h.x && t.y === h.y);
    if (!town || heroRecruitmentAttemptedTownIds.has(town.id)) continue;
    heroRecruitmentAttemptedTownIds.add(town.id);
    heroRecruitmentAttemptedHeroIds.add(String(h.id));
    const before = summary.recruited.length;
    recruitAtTown(town, h, player, summary);
    if (summary.recruited.length > before) recruitedTownIds.add(town.id);
  }

  // Towns without a successful hero-stationed purchase can independently
  // reinforce their garrisons when a reachable enemy presents a High/Critical threat.
  for (const town of [...ownTowns].sort((a, b) => String(a.id).localeCompare(String(b.id)))) {
    if (recruitedTownIds.has(town.id)) continue;
    const threat = assessTownThreat(state, town, playerId);
    // A Watch-level threat is not an emergency, but an empty town can
    // prepare a garrison when simulated defensive gain justifies the cost.
    if (threat.level === 'safe') continue;
    const recruited = recruitDefensiveGarrison(town, player, state, playerId, threat);
    if (recruited) {
      recruitedTownIds.add(town.id);
      summary.recruited.push(town.id + ':' + recruited.creatureId + 'x' + recruited.count);
    }
  }

  const taskPlan = createAiGlobalTaskPlan(ownHeroes);
  const assignedDefenseTownIds = taskPlan.getReservedTargetIds('town_defense');
  const assignedDefenseMineIds = taskPlan.getReservedTargetIds('mine_defense');
  const assignedObjectiveIds = taskPlan.getReservedTargetIds('objective');
  // Only heroes with a credible defensive assignment are withheld from
  // offensive concentration; ownership of a town alone does not reserve one. 
  const defenseEligibleHeroIds = new Set();
  // Build one offensive concentration plan before movement. Any hero that can
  // cover an urgent town or mine defense is excluded; defense always wins.
  for (const candidate of ownHeroes) {
    if (candidate.movementPoints <= 0 || !armyAlive(candidate)) continue;
    const stationedTown = ownTowns.find(town => town.x === candidate.x && town.y === candidate.y);
    const townDefense = chooseTownDefenseAssignment(state, candidate, playerId);
    if ((townDefense && shouldPrioritizeTownDefense(state, candidate, townDefense, playerId, assignedObjectiveIds))
      || chooseMineDefenseAssignment(state, candidate, playerId)) {
      defenseEligibleHeroIds.add(String(candidate.id));
    }
  }
  // Keep a coordinated assault target stable across turns while it remains
  // viable. Re-evaluating the best target every day can otherwise make the
  // same heroes abandon one assault and regroup toward another on small score
  // fluctuations.
  const forceCommitments = getForceConcentrationCommitments(state);
  const preferredForceTarget = forceCommitments?.get(String(playerId)) ?? null;
  const forceConcentrationPlan = buildForceConcentrationPlan(
    state, playerId, ownHeroes, defenseEligibleHeroIds, preferredForceTarget
  );
  if (forceConcentrationPlan.size) {
    const selected = forceConcentrationPlan.values().next().value;
    forceCommitments?.set(String(playerId), {
      targetType: selected.targetType,
      targetId: selected.targetId
    });
  } else {
    forceCommitments?.delete(String(playerId));
  }
  const heroRoles = createHeroRoleAssignments(
    ownHeroes, defenseEligibleHeroIds, forceConcentrationPlan
  );
  // Reserve the shared assault target for every planned participant before
  // individual objectives are selected; non-participants must not duplicate it.
  for (const [heroId, assignment] of forceConcentrationPlan) {
    const groupId = assignment.targetType + ':' + assignment.targetId;
    taskPlan.claim({
      heroId, taskType: 'force_concentration', targetId: assignment.targetId, groupId
    });
  }
  for (let heroIndex = 0; heroIndex < ownHeroes.length; heroIndex++) {
    const h = ownHeroes[heroIndex];
    if (h.movementPoints <= 0 || !armyAlive(h)) continue;

    let assignedDefenseTownId = null;
    let assignedDefenseMineId = null;
    let fallbackRecruitment = null;
    // A threat forecast is not a permanent movement lock. The assignment
    // system below decides whether this hero can materially improve defense;
    // otherwise it remains free to pursue objectives or withdraw.

    const stationedTown = ownTowns.find(town => town.x === h.x && town.y === h.y);
    const departureSafe = !stationedTown || canHeroLeaveTownSafely(state, h, stationedTown, playerId);
    const safeExcursion = departureSafe ? null : findSafeTownExcursionRoute({
      state, hero: h, town: stationedTown, playerId,
      blocked: getAdventureBlockers(state, h),
      excludedObjectiveIds: assignedObjectiveIds
    });
    let forcedPath = null;
    let target;
    if (safeExcursion) {
      target = safeExcursion.target;
      forcedPath = safeExcursion.path;
      taskPlan.claim({ heroId: h.id, taskType: 'objective', targetId: target.id });
    } else if (stationedTown && !departureSafe) {
      // Keep the only effective defender at home if no reward can be collected
      // and the hero returned to town within this same movement allowance.
      continue;
    } else {
      const candidateDefenseAssignment = chooseTownDefenseAssignment(
        state, h, playerId, assignedDefenseTownIds
      );
      const defenseAssignment = candidateDefenseAssignment
        && shouldPrioritizeTownDefense(state, h, candidateDefenseAssignment, playerId, assignedObjectiveIds)
        ? candidateDefenseAssignment
        : null;
    if (defenseAssignment) {
      assignedDefenseTownId = String(defenseAssignment.town.id);
      taskPlan.claim({ heroId: h.id, taskType: 'town_defense', targetId: assignedDefenseTownId });
      target = {
        ...defenseAssignment.town,
        objectiveType: 'town_defense',
        defenseAssignment
      };
    } else {
      // Do not let an earlier mine assignment consume a hero while a later
      // available hero can still cover a High/Critical town threat.
      const laterHeroCanDefendTown = ownHeroes.slice(heroIndex + 1).some(candidate =>
        candidate.movementPoints > 0 && armyAlive(candidate)
        && (() => {
          const assignment = chooseTownDefenseAssignment(state, candidate, playerId, assignedDefenseTownIds);
          return assignment && shouldPrioritizeTownDefense(state, candidate, assignment, playerId, assignedObjectiveIds);
        })()
      );
      const mineAssignment = laterHeroCanDefendTown
        ? null
        : chooseMineDefenseAssignment(state, h, playerId, assignedDefenseMineIds);
      if (mineAssignment) {
        assignedDefenseMineId = String(mineAssignment.mine.id);
        taskPlan.claim({ heroId: h.id, taskType: 'mine_defense', targetId: assignedDefenseMineId });
        target = { ...mineAssignment.mine, objectiveType: 'mine_defense', mineDefenseAssignment: mineAssignment };
      } else {
        const planned = forceConcentrationPlan.get(String(h.id));
        const plannedTarget = planned?.targetType === 'town'
          ? state.towns.find(entry => String(entry.id) === planned.targetId && entry.owner !== playerId)
          : planned?.targetType === 'hero'
            ? state.heroes.find(entry => String(entry.id) === planned.targetId && entry.owner !== playerId)
            : null;
        target = plannedTarget
          ? { ...plannedTarget, objectiveType: planned.targetType }
          : chooseObjective(state, h, playerId, assignedObjectiveIds);
        if (!target) {
          const excludedReceivers = new Set([
            ...defenseEligibleHeroIds,
            ...forceConcentrationPlan.keys()
          ]);
          const regroup = chooseRegroupAssignment(state, h, playerId, excludedReceivers);
          if (regroup) {
            target = {
              id: 'regroup:' + String(regroup.hero.id),
              x: regroup.hero.x, y: regroup.hero.y,
              objectiveType: 'regroup', regroupAssignment: regroup
            };
            taskPlan.claim({ heroId: h.id, taskType: 'regroup', targetId: regroup.hero.id });
          } else {
            fallbackRecruitment = chooseRecruitmentFallback(state, h, playerId, player);
            if (fallbackRecruitment) {
              target = { ...fallbackRecruitment.town, objectiveType: 'recruitment_fallback' };
              taskPlan.claim({ heroId: h.id, taskType: 'recruitment_fallback', targetId: fallbackRecruitment.town.id });
            }
          }
          if (!target) {
            const fallback = chooseTownDefenseFallback(
              state, h, playerId, assignedDefenseTownIds
            );
            if (fallback) {
              assignedDefenseTownId = String(fallback.town.id);
              taskPlan.claim({ heroId: h.id, taskType: 'town_defense_fallback', targetId: assignedDefenseTownId });
              target = { ...fallback.town, objectiveType: 'town_defense_fallback' };
            }
          }
        }
      }
    }
    }
    if (!target) continue;
    const selectedRole = ['town_defense', 'mine_defense', 'town_defense_fallback'].includes(target.objectiveType)
      ? AI_HERO_ROLES.DEFENDER
      : target.objectiveType === 'regroup'
        ? AI_HERO_ROLES.SUPPORT
        : target.objectiveType === 'recruitment_fallback'
          ? AI_HERO_ROLES.REINFORCEMENT
          : forceConcentrationPlan.has(String(h.id))
            ? AI_HERO_ROLES.MAIN_ATTACKER
            : AI_HERO_ROLES.EXPLORER;
    setHeroRole(heroRoles, h.id, selectedRole);
    if (!['town_defense', 'mine_defense', 'town_defense_fallback', 'regroup', 'recruitment_fallback'].includes(target.objectiveType)) {
      if (!forceConcentrationPlan.has(String(h.id))) {
        taskPlan.claim({ heroId: h.id, taskType: 'objective', targetId: target.id });
      }
    }
    const blocked = getAdventureBlockers(state, h);
    const directPath = forcedPath ?? findPath(state.map, { x: h.x, y: h.y }, target, blocked);
    if (!directPath?.tiles?.length) continue;
    const valuedRoute = forcedPath ? null : findValuableIntermediateRoute({
      state, hero: h, target, playerId, blocked, directPath,
      isForceConcentrationParticipant: forceConcentrationPlan.has(String(h.id))
    });
    const path = valuedRoute?.path ?? directPath;

    for (let i = 0; i < path.tiles.length; i++) {
      const tile = path.tiles[i];
      if (tile.cost > h.movementPoints) break;
      const prev = { x: h.x, y: h.y };
      const monster = (state.map.objects ?? []).find(o => o.type === 'monster' && o.x === tile.x && o.y === tile.y);
      if (monster) {
        const def = CREATURES[monster.creatureId];
        if (!def || !Number.isInteger(monster.count) || monster.count <= 0) break;
        summary.battles++;
        const enemyArmy = Array(7).fill(null);
        enemyArmy[0] = { creatureId: monster.creatureId, count: monster.count, topHp: def.hp };
        const seed = ((state.day ?? 1) * 100003 + playerId * 1009 + h.x * 97 + h.y * 31 + i) | 0;
        const battle = createBattle(h.army, enemyArmy, createSeededRng(seed), {
          attackerAttack: h.attack ?? 0,
          attackerDefense: h.defense ?? 0,
          defenderAttack: def.attack,
          defenderDefense: def.defense
        });
        // Neutral encounters remain deterministic quick battles during animated AI turns.
        const result = runToEnd(battle);
        const survivors = getSurvivingAttackerStacks(battle);
        summary.losses += countLosses(h.army, survivors);
        applyBattleResult(state, h, monster, result, survivors, prev);
        yield { type: 'ai_battle_result', battleKind: 'neutral', heroId: h.id, name: h.name, opponentName: monster.creatureId, outcome: result, survivors };
        if (result.winner !== 'attacker') break;
      }
      if (!stepHero(h, tile)) break;
      summary.moved++;
      const events = visitTile(state, h);
      yield { type: 'hero_step', heroId: h.id, name: h.name, x: h.x, y: h.y, events };
      for (const event of events) {
        if (event.type === 'capture_mine') {
          summary.captured++;
          getMineCaptureCooldowns(state)?.set(String(event.id), {
            owner: playerId, day: Number(state.day ?? 1)
          });
        } else if (event.type === 'capture_town') {
          summary.captured++;
        }
      }
      const heroEncounter = events.find(event => event.type === 'hero_encounter');
      if (heroEncounter) {
        const enemyHero = state.heroes.find(candidate => candidate.id === heroEncounter.enemyHeroId);
        if (enemyHero) {
          summary.battles++;
          const seed = ((state.day ?? 1) * 130363 + playerId * 2017 + h.x * 131 + h.y * 47 + i) | 0;
          const battle = createBattle(h.army, enemyHero.army, createSeededRng(seed), {
            attackerAttack: h.attack ?? 0, attackerDefense: h.defense ?? 0,
            defenderAttack: enemyHero.attack ?? 0, defenderDefense: enemyHero.defense ?? 0
          });
          let outcome;
          if (tacticalBattles && enemyHero.owner === 0) {
            outcome = yield { type: 'ai_battle', battleKind: 'hero', heroId: h.id, enemyHeroId: enemyHero.id, name: h.name, opponentName: enemyHero.name, battle, prevPos: prev };
            if (!outcome?.winner) throw new Error('Player-owned hero defense requires a tactical result.');
          } else {
            outcome = runToEnd(battle);
          }
          const attackers = outcome.survivors ?? getSurvivingAttackerStacks(battle);
          const defenders = outcome.defenderSurvivors ?? getSurvivingDefenderStacks(battle);
          summary.losses += countLosses(h.army, attackers);
          applyHeroBattleResult(state, h, enemyHero, outcome, attackers, defenders, prev);
          yield { type: 'ai_battle_result', battleKind: 'hero', heroId: h.id, name: h.name, opponentName: enemyHero.name, outcome, survivors: attackers };
          if (outcome.winner !== 'attacker') break;
          const townAfterHeroBattle = state.towns.find(candidate => candidate.x === h.x && candidate.y === h.y);
          // A town tile can contain more than one hostile hero. Defeat every
          // hero on the tile before checking the town garrison; visitTile()
          // intentionally reports hero encounters before town encounters.
          let followUp = visitTile(state, h);
          const townAfterVisitCheck = state.towns.find(candidate => candidate.x === h.x && candidate.y === h.y);
          let followUpHeroEncounter = followUp.find(event => event.type === 'hero_encounter');
          let lostHeroFollowUp = false;
          while (followUpHeroEncounter) {
            const nextEnemyHero = state.heroes.find(candidate => candidate.id === followUpHeroEncounter.enemyHeroId);
            if (!nextEnemyHero) break;
            summary.battles++;
            const followUpSeed = ((state.day ?? 1) * 130363 + playerId * 2017 + h.x * 131 + h.y * 47 + i + summary.battles) | 0;
            const followUpBattle = createBattle(h.army, nextEnemyHero.army, createSeededRng(followUpSeed), {
              attackerAttack: h.attack ?? 0, attackerDefense: h.defense ?? 0,
              defenderAttack: nextEnemyHero.attack ?? 0, defenderDefense: nextEnemyHero.defense ?? 0
            });
            let followUpOutcome;
            if (tacticalBattles && nextEnemyHero.owner === 0) {
              followUpOutcome = yield {
                type: 'ai_battle', battleKind: 'hero', heroId: h.id, enemyHeroId: nextEnemyHero.id, name: h.name,
                opponentName: nextEnemyHero.name, battle: followUpBattle, prevPos: prev
              };
              if (!followUpOutcome?.winner) throw new Error('Player-owned follow-up hero defense requires a tactical result.');
            } else {
              followUpOutcome = runToEnd(followUpBattle);
            }
            const followUpAttackers = followUpOutcome.survivors ?? getSurvivingAttackerStacks(followUpBattle);
            const followUpDefenders = followUpOutcome.defenderSurvivors ?? getSurvivingDefenderStacks(followUpBattle);
            summary.losses += countLosses(h.army, followUpAttackers);
            applyHeroBattleResult(state, h, nextEnemyHero, followUpOutcome, followUpAttackers, followUpDefenders, prev);
            yield {
              type: 'ai_battle_result', battleKind: 'hero', heroId: h.id, name: h.name,
              opponentName: nextEnemyHero.name, outcome: followUpOutcome, survivors: followUpAttackers
            };
            if (followUpOutcome.winner !== 'attacker') {
              lostHeroFollowUp = true;
              break;
            }
            followUp = visitTile(state, h);
            followUpHeroEncounter = followUp.find(event => event.type === 'hero_encounter');
          }
          if (lostHeroFollowUp) break;
          const guardedTown = followUp.find(event => event.type === 'town_encounter');
          if (guardedTown) {
            const town = state.towns.find(candidate => candidate.id === guardedTown.townId);
            if (town) {
              summary.battles++;
              const townSeed = ((state.day ?? 1) * 170141 + playerId * 3001 + h.x * 89 + h.y * 53 + i) | 0;
              const playerOwnedTown = town.owner === 0;
              // The invading AI hero is the attacker; the town garrison is the defender.
              const townBattle = createBattle(h.army, town.garrison ?? [], createSeededRng(townSeed), {
                attackerAttack: h.attack ?? 0, attackerDefense: h.defense ?? 0
              });
              let townOutcome;
              let townAttackers;
              let townDefenders;
              if (playerOwnedTown) {
                const tacticalOutcome = yield {
                  type: 'ai_town_battle', heroId: h.id, townId: town.id,
                  name: h.name, opponentName: town.name, battle: townBattle, prevPos: prev
                };
                if (!tacticalOutcome?.winner) {
                  throw new Error('Player-owned town "' + town.name + '" requires a tactical garrison battle result; refusing automatic resolution.');
                }
                townOutcome = tacticalOutcome;
                townAttackers = townOutcome.survivors ?? getSurvivingAttackerStacks(townBattle);
                townDefenders = townOutcome.defenderSurvivors ?? getSurvivingDefenderStacks(townBattle);
              } else {
                townOutcome = runToEnd(townBattle);
                townAttackers = getSurvivingAttackerStacks(townBattle);
                townDefenders = getSurvivingDefenderStacks(townBattle);
              }
              summary.losses += countLosses(h.army, townAttackers);
              const townResult = applyTownBattleResult(state, h, town, townOutcome, townAttackers, townDefenders, prev);
              if (townOutcome.winner === 'attacker') summary.captured++;
              yield { type: 'ai_battle_result', battleKind: 'town', heroId: h.id, name: h.name, opponentName: town.name, outcome: townOutcome, survivors: townAttackers };
              if (townOutcome.winner !== 'attacker') break;
            }
          }
        }
      }
      const townEncounter = events.find(event => event.type === 'town_encounter');
      if (townEncounter) {
        const town = state.towns.find(candidate => candidate.id === townEncounter.townId);
        if (town) {
          summary.battles++;
          const seed = ((state.day ?? 1) * 170141 + playerId * 3001 + h.x * 89 + h.y * 53 + i) | 0;
          const playerOwnedTown = town.owner === 0;
          // The AI hero always attacks; the town garrison always defends.
          // CombatView explicitly gives the defender side to the human player.
          const battle = createBattle(h.army, town.garrison ?? [], createSeededRng(seed), {
            attackerAttack: h.attack ?? 0, attackerDefense: h.defense ?? 0
          });
          let outcome;
          let attackers;
          let defenders;
          if (playerOwnedTown) {
            const tacticalOutcome = yield {
              type: 'ai_town_battle', heroId: h.id, townId: town.id,
              name: h.name, opponentName: town.name, battle, prevPos: prev
            };
            if (!tacticalOutcome?.winner) {
              throw new Error('Player-owned town "' + town.name + '" requires a tactical garrison battle result; refusing automatic resolution.');
            }
            outcome = tacticalOutcome;
            attackers = outcome.survivors ?? getSurvivingAttackerStacks(battle);
            defenders = outcome.defenderSurvivors ?? getSurvivingDefenderStacks(battle);
          } else {
            outcome = runToEnd(battle);
            attackers = getSurvivingAttackerStacks(battle);
            defenders = getSurvivingDefenderStacks(battle);
          }
          summary.losses += countLosses(h.army, attackers);
          const townResult = applyTownBattleResult(state, h, town, outcome, attackers, defenders, prev);
          if (outcome.winner === 'attacker') summary.captured++;
          yield { type: 'ai_battle_result', battleKind: 'town', heroId: h.id, name: h.name, opponentName: town.name, outcome, survivors: attackers };
          if (outcome.winner !== 'attacker') break;
        }
      }
      const reachedOwnTown = state.towns.find(t => t.x === h.x && t.y === h.y && t.owner === playerId);
      if (reachedOwnTown && !heroRecruitmentAttemptedHeroIds.has(String(h.id))) {
        if (fallbackRecruitment) {
          if (String(fallbackRecruitment.town.id) === String(reachedOwnTown.id)) {
            heroRecruitmentAttemptedHeroIds.add(String(h.id));
            recruitFallbackAtTown(reachedOwnTown, h, player, fallbackRecruitment, summary);
          }
        } else {
          heroRecruitmentAttemptedHeroIds.add(String(h.id));
          recruitAtTown(reachedOwnTown, h, player, summary);
        }
      }
      if (h.movementPoints <= 0) break;
    }

    // Reassess after this hero's movement and any battles. Release the town
    // reservation if the hero was lost, arrived (so a second hero can be
    // considered against the updated stationed-defense estimate), or the
    // threat has fallen below High. A hero still travelling keeps its claim.
    if (assignedDefenseTownId) {
      const assignedTown = ownTowns.find(town => String(town.id) === assignedDefenseTownId);
      const updatedThreat = assignedTown
        ? assessTownThreat(state, assignedTown, playerId)
        : null;
      if (!armyAlive(h)
        || (assignedTown && h.x === assignedTown.x && h.y === assignedTown.y)
        || !updatedThreat || (updatedThreat.level !== 'high' && updatedThreat.level !== 'critical')) {
        assignedDefenseTownIds.delete(assignedDefenseTownId);
      }
    }
    if (assignedDefenseMineId) {
      const assignedMine = (state.map.objects ?? []).find(object =>
        object.type === 'mine' && String(object.id) === assignedDefenseMineId && object.owner === playerId
      );
      const updatedThreat = assignedMine ? assessMineThreat(state, assignedMine, playerId) : null;
      if (!armyAlive(h) || !updatedThreat || updatedThreat.level === 'safe') {
        assignedDefenseMineIds.delete(assignedDefenseMineId);
      }
    }
  }

  return summary;
}


/** Synchronous compatibility wrapper used by deterministic unit tests. */
export function runAiTurn(state, playerId) {
  const iterator = runAiTurnSteps(state, playerId);
  let step = iterator.next();
  while (!step.done) step = iterator.next();
  return step.value;
}

/**
 * Runs the same deterministic AI logic while yielding after each visible hero step.
 * The caller controls pacing and rendering; game rules remain in the shared generator.
 * @param {any} state
 * @param {number} playerId
 * @param {(step:any)=>Promise<any>|any} onStep
 * @returns {Promise<any>}
 */
export async function runAiTurnAnimated(state, playerId, onStep, delayMs = 220) {
  const iterator = runAiTurnSteps(state, playerId, true);
  let step = iterator.next();
  while (!step.done) {
    const callbackResult = await onStep?.(step.value);
    if (delayMs > 0 && step.value?.type !== 'ai_battle' && step.value?.type !== 'ai_town_battle') {
      await new Promise(resolve => setTimeout(resolve, delayMs));
    }
    step = iterator.next(callbackResult);
  }
  return step.value;
}

function armyAlive(hero) {
  return Array.isArray(hero.army) && hero.army.some(s => s && s.count > 0);
}

function armyStrength(hero) {
  return (hero.army ?? []).reduce((sum, s) => {
    const def = s && CREATURES[s.creatureId];
    return sum + (def ? s.count * (def.attack + def.defense + def.minDmg + def.maxDmg) : 0);
  }, 0);
}

function countLosses(before, after) {
  let losses = 0;
  for (let i = 0; i < 7; i++) {
    const oldCount = before?.[i]?.count ?? 0;
    const newCount = after?.[i]?.count ?? 0;
    losses += Math.max(0, oldCount - newCount);
  }
  return losses;
}

function recruitAtTown(town, hero, player, summary) {
  const available = Object.keys(town.dwellings ?? {})
    .filter(id => (town.dwellings[id] ?? 0) > 0 && CREATURES[id]
      && (town.faction !== 'duskhold' || CREATURES[id].faction === 'duskhold'))
    .sort((a, b) => creatureStrength(b) - creatureStrength(a) || a.localeCompare(b));
  for (const creatureId of available) {
    const count = maxRecruitCount(town, player.resources, creatureId);
    if (count <= 0) continue;
    const result = recruitCreature(town, hero, player, creatureId, count);
    if (result.ok) {
      // AI recruits into the town garrison like a human player, then transfers the stack to its stationed hero.
      if (hero && hero.x === town.x && hero.y === town.y && result.slot !== undefined) {
        transferArmyStack(town.garrison, hero.army, result.slot, town.garrison[result.slot]?.count ?? 0);
      }
      summary.recruited.push(town.id + ':' + creatureId + 'x' + count);
      break;
    }
  }
}

function creatureStrength(id) {
  const c = CREATURES[id];
  return c ? c.attack + c.defense + c.minDmg + c.maxDmg + c.speed : 0;
}

export const AI_GARRISON_NORMAL_RESERVE_RATIO = 0.2;
export const AI_GARRISON_CRITICAL_RESERVE_RELEASE_RATIO = 0.5;
export const AI_GARRISON_MIN_DEFENSE_GAIN = 5;

function getGarrisonRecruitmentBudget(town, resources, level) {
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
    const normalReserve = Math.max(
      Math.floor(balance * AI_GARRISON_NORMAL_RESERVE_RATIO),
      buildingReserve
    );
    const retained = level === 'critical' || level === 'high'
      ? Math.floor(normalReserve * (1 - AI_GARRISON_CRITICAL_RESERVE_RELEASE_RATIO))
      : normalReserve;
    budget[resourceId] = Math.max(0, balance - retained);
  }
  return budget;
}

function getTownDefenseStages(state, town, ownerId, garrison = town.garrison) {
  const stages = [];
  const stationedHero = (state.heroes ?? [])
    .filter(hero => hero.owner === ownerId && hero.x === town.x && hero.y === town.y
      && hero.army?.some(stack => stack && stack.count > 0))
    .sort((a, b) => String(a.id).localeCompare(String(b.id)))[0];
  if (stationedHero) {
    stages.push({ army: stationedHero.army, options: {
      defenderAttack: stationedHero.attack ?? 0,
      defenderDefense: stationedHero.defense ?? 0
    } });
  }
  if (garrison?.some(stack => stack && stack.count > 0)) stages.push({ army: garrison });
  return stages;
}

function scoreDefensiveRecruitment(town, state, ownerId, threat, creatureId, count) {
  const creature = CREATURES[creatureId];
  const projectedGarrison = Array.from({ length: 7 }, (_, index) => {
    const stack = town.garrison?.[index];
    return stack ? { ...stack } : null;
  });
  const existingSlot = projectedGarrison.findIndex(stack => stack?.creatureId === creatureId);
  const emptySlot = projectedGarrison.findIndex(stack => stack === null);
  const slot = existingSlot >= 0 ? existingSlot : emptySlot;
  if (slot < 0) return null;
  if (projectedGarrison[slot]) projectedGarrison[slot].count += count;
  else projectedGarrison[slot] = { creatureId, count, topHp: creature.hp };

  let gain = 0;
  const currentStages = getTownDefenseStages(state, town, ownerId);
  const projectedStages = getTownDefenseStages(state, town, ownerId, projectedGarrison);
  for (const enemyThreat of threat.threats) {
    const enemy = state.heroes.find(hero => hero.id === enemyThreat.heroId);
    if (!enemy) continue;
    const seed = stableCombatSeed(state.day ?? 1, ownerId, enemy.id, town.id);
    const options = { attackerAttack: enemy.attack ?? 0, attackerDefense: enemy.defense ?? 0, seed };
    const before = estimateAiCombatRisk(enemy.army, currentStages, options);
    const after = estimateAiCombatRisk(enemy.army, projectedStages, options);
    const urgency = enemyThreat.arrivalTurns === 0 ? 3 : enemyThreat.arrivalTurns <= 1 ? 2 : 1;
    gain += urgency * (
      Math.max(0, before.winRate - after.winRate)
      + Math.max(0, before.averageLossRatio - after.averageLossRatio) * 20
    );
  }

  const unitCost = Object.entries(creature.cost ?? {}).reduce((sum, [resource, amount]) => {
    const weight = resource === 'gold' ? 1 : resource === 'wood' || resource === 'ore' ? 250 : 500;
    return sum + weight * amount * count;
  }, 0);
  return { gain, efficiency: gain / Math.max(1, unitCost) };
}

function recruitDefensiveGarrison(town, player, state, ownerId, threat) {
  const budget = getGarrisonRecruitmentBudget(town, player.resources, threat.level);
  const candidates = Object.keys(town.dwellings ?? {})
    .filter(id => CREATURES[id]?.faction === town.faction && (town.dwellings[id] ?? 0) > 0)
    .sort();
  let best = null;

  for (const creatureId of candidates) {
    const count = maxRecruitCount(town, budget, creatureId);
    if (count <= 0 || !canRecruit(town, null, budget, creatureId, count).ok) continue;
    const score = scoreDefensiveRecruitment(town, state, ownerId, threat, creatureId, count);
    if (!score || score.gain < AI_GARRISON_MIN_DEFENSE_GAIN) continue;
    const candidate = { creatureId, count, ...score };
    if (!best || candidate.efficiency > best.efficiency
      || (candidate.efficiency === best.efficiency && candidate.creatureId.localeCompare(best.creatureId) < 0)) {
      best = candidate;
    }
  }

  if (!best) return null;
  const result = recruitCreature(town, null, player, best.creatureId, best.count);
  return result.ok ? result : null;
}

function stableCombatSeed(day, playerId, heroId, targetId) {
  const value = [day, playerId, heroId, targetId].join(':');
  let hash = 2166136261;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash | 0;
}

function getObjectiveCombatStages(state, candidate, playerId) {
  if (candidate.objectiveType === 'monster') {
    const creature = CREATURES[candidate.creatureId];
    if (!creature || !Number.isInteger(candidate.count) || candidate.count <= 0) return [];
    const army = Array(7).fill(null);
    army[0] = { creatureId: candidate.creatureId, count: candidate.count, topHp: creature.hp };
    return [{ army, options: {
      defenderAttack: creature.attack,
      defenderDefense: creature.defense
    } }];
  }

  if (candidate.objectiveType === 'hero') {
    return candidate.army?.some(stack => stack && stack.count > 0)
      ? [{ army: candidate.army, options: {
        defenderAttack: candidate.attack ?? 0,
        defenderDefense: candidate.defense ?? 0
      } }]
      : [];
  }

  if (candidate.objectiveType === 'town') {
    const stages = (state.heroes ?? [])
      .filter(enemy => enemy.owner !== playerId && enemy.x === candidate.x && enemy.y === candidate.y
        && enemy.army?.some(stack => stack && stack.count > 0))
      .map(enemy => ({ army: enemy.army, options: {
        defenderAttack: enemy.attack ?? 0,
        defenderDefense: enemy.defense ?? 0
      } }));
    if (candidate.garrison?.some(stack => stack && stack.count > 0)) {
      stages.push({ army: candidate.garrison });
    }
    return stages;
  }

  return [];
}

export function chooseObjective(state, hero, playerId, excludedObjectiveIds = new Set()) {
  const candidates = [];
  // Objective ranking and movement execution must use identical blockers.
  // The target tile itself remains enterable because findPath permits a blocked goal.
  const blocked = getAdventureBlockers(state, hero);
  for (const object of state.map.objects ?? []) {
    if (object.type === 'mine' && object.owner !== playerId) {
      const lastCapture = getMineCaptureCooldowns(state)?.get(String(object.id));
      if (lastCapture?.owner === playerId
        && Number(state.day ?? 1) - lastCapture.day < AI_MINE_RECAPTURE_COOLDOWN_DAYS) continue;
    }
    if (object.type === 'resource' || object.type === 'monster'
      || (object.type === 'mine' && object.owner !== playerId)) {
      candidates.push({ ...object, objectiveType: object.type });
    }
  }
  for (const town of state.towns ?? []) {
    if (town.owner !== playerId) candidates.push({ ...town, objectiveType: 'town' });
  }
  for (const enemy of state.heroes ?? []) {
    if (enemy.owner !== playerId) candidates.push({ ...enemy, objectiveType: 'hero' });
  }

  const heroThreatBonuses = getEnemyHeroThreatBonuses(state, playerId);
  const commitments = getObjectiveCommitments(state);
  const heroKey = hero?.id == null ? null : String(hero.id);
  const commitment = heroKey == null ? null : commitments?.get(heroKey);
  const committedKey = typeof commitment === 'string' ? commitment : commitment?.key ?? null;
  let committed = null;
  let best = null;

  for (const candidate of candidates) {
    if (excludedObjectiveIds.has(String(candidate.id))) continue;
    if (candidate.x === hero.x && candidate.y === hero.y) continue;
    const path = findPath(state.map, { x: hero.x, y: hero.y }, candidate, blocked);
    if (!path || !path.tiles.length) continue;
    const combatStages = getObjectiveCombatStages(state, candidate, playerId);
    const combatRisk = combatStages.length
      ? estimateAiCombatRisk(hero.army, combatStages, {
        attackerAttack: hero.attack ?? 0,
        attackerDefense: hero.defense ?? 0,
        seed: stableCombatSeed(state.day ?? 1, playerId, hero.id, candidate.id)
      })
      : null;
    // A town is not a useful objective merely because it is reachable. If
    // the current hero cannot win a bounded combat projection without
    // catastrophic losses, leave it out of objective ranking entirely.
    // This also invalidates a stale commitment when the garrison was reinforced.
    if (candidate.objectiveType === 'town' && combatStages.length
      && !isTownAssaultViable(combatRisk)) continue;
    // Mine value must account for the cost of getting the hero back to friendly
    // territory. This is a soft expedition penalty, not a one-turn return rule:
    // distant high-value mines can still justify a multi-turn expedition.
    let returnCost = 0;
    if (candidate.objectiveType === 'mine') {
      const returnBlocked = getAdventureBlockers(state, {
        ...hero, x: candidate.x, y: candidate.y
      });
      const returnPaths = (state.towns ?? [])
        .filter(town => town.owner === playerId)
        .map(town => findPath(state.map, { x: candidate.x, y: candidate.y }, town, returnBlocked))
        .filter(route => route?.tiles?.length);
      returnCost = returnPaths.reduce((bestCost, route) =>
        Math.min(bestCost, route.total), Number.POSITIVE_INFINITY);
      if (!Number.isFinite(returnCost)) returnCost = 0;
    }
    const score = scoreStrategicObjective({
      state, candidate, playerId, pathCost: path.total, returnCost, combatRisk,
      heroThreatBonus: candidate.objectiveType === 'hero'
        ? heroThreatBonuses.get(String(candidate.id)) ?? 0
        : 0
    });
    const key = candidate.objectiveType + ':' + String(candidate.id);
    const evaluated = { ...candidate, distance: path.total, score, commitmentKey: key };
    if (key === committedKey) committed = evaluated;
    if (!best || score > best.score
      || (score === best.score && String(candidate.id).localeCompare(String(best.id)) < 0)) {
      best = evaluated;
    }
  }

  if (!best) {
    if (heroKey != null) commitments?.delete(heroKey);
    return null;
  }

  // Preserve a useful route while its remaining path cost is decreasing. Repeated days
  // without route progress gradually lower hysteresis so stale targets
  // cannot hold a hero indefinitely.
  const replanning = committed
    ? evaluateObjectiveReplanning({
      commitment, hero, day: state.day ?? 1, currentDistance: committed.distance,
      bestScore: best.score, committedScore: committed.score,
      switchMargin: AI_OBJECTIVE_SWITCH_MARGIN
    })
    : { stalledTurns: 0, shouldSwitch: true };
  const selected = committed && best.commitmentKey !== committed.commitmentKey
    && !replanning.shouldSwitch
    ? committed
    : best;
  if (heroKey != null) {
    const switched = !committed || selected.commitmentKey !== committed.commitmentKey;
    commitments?.set(heroKey, {
      key: selected.commitmentKey,
      lastDay: Number(state.day ?? 1),
      lastX: hero.x,
      lastY: hero.y,
      lastDistance: selected.distance,
      stalledTurns: switched ? 0 : replanning.stalledTurns
    });
  }
  const { commitmentKey, ...target } = selected;
  return target;
}
