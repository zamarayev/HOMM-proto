// @ts-check
// Deterministic, bounded first-pass AI turn. No DOM or rendering dependencies.
import { findPath } from './pathfinding.js';
import { applyBattleResult, applyHeroBattleResult, applyTownBattleResult, getAdventureBlockers, stepHero, visitTile } from './adventure.js';
import { createBattle, createSeededRng, getSurvivingAttackerStacks, getSurvivingDefenderStacks, runToEnd } from './combat.js';
import { CREATURES } from '../data/creatures.js';
import { BUILDINGS } from '../data/buildings.js';
import { FACTIONS } from '../data/factions.js';
import { buildStructure, canBuild, canRecruit, isBuildingAvailableToTown, maxRecruitCount, recruitCreature, transferArmyStack } from './town.js';
import { RESOURCE_IDS } from '../data/types.js';
import { assessTownRecoverability, assessTownThreat, chooseTownDefenseAssignment, chooseTownDefenseFallback } from './ai-town-defense.js';
import { getEnemyHeroThreatBonuses, scoreStrategicObjective } from './ai-strategy.js';
import { estimateAiCombatRisk } from './ai-combat-risk.js';
import { AI_COMBAT_MIN_WIN_RATE, evaluateCombatEngagement } from './ai-combat-evaluation.js';
import { AI_TOWN_EXCURSION_MAX_GARRISON_ATTACK_WIN_RATE, findSafeTownExcursionRoute, findValuableIntermediateRoute } from './ai-route-value.js';
import { buildForceConcentrationPlan, chooseForcedTownAssaultTarget, shouldBeginForcedTownAssault } from './ai-force-concentration.js';
import { chooseRegroupAssignment, chooseRecruitmentFallback, recruitFallbackAtTown } from './ai-fallback.js';
import { AI_HERO_ROLES, createHeroRoleAssignments, setHeroRole } from './ai-hero-roles.js';
import { createAiGlobalTaskPlan } from './ai-global-task-planner.js';
import { getTownExcursionReturn, setTownExcursionReturn, clearTownExcursionReturn, getAiTaskSnapshot } from './ai-task-persistence.js';
import { evaluateObjectiveReplanning } from './ai-replanning.js';
import { getAiTownRecoveryRecords, getAiLastTownLossDay, updateAiTownRecoveryState, getAiTownRecoveryBuildingPriority, isAiForcedTownRecoveryActive } from './ai-town-recovery.js';
import { updateAiTownSurveillance, getStrategicCounterattackBonus } from './ai-town-surveillance.js';
import { createKingdomDevelopmentContext, getRecruitmentCompositionMultiplier, rankKingdomBuildingCandidates, rankKingdomDevelopmentActions, scoreKingdomRecruitment } from './ai-kingdom-development.js';
import { evaluateTaskInterruption } from './ai-task-arbitration.js';

// Strategic objective commitments are stored on game state and survive save/load.
export const AI_OBJECTIVE_SWITCH_MARGIN = 8;
export const AI_REACHABLE_MINE_PRIORITY_BONUS = 24;
export const AI_UNREACHABLE_TOWN_PRIORITY_PENALTY = 8;
// Losing every town is an existential strategic emergency: viable recapture
// targets must outrank routine mines and stale expedition commitments.
export const AI_LAST_TOWN_RECOVERY_PRIORITY_BONUS = 120;
// A genuinely undefended enemy town within half a full movement day is a
// low-risk territorial opportunity, not an ordinary economic objective.
export const AI_EMPTY_TOWN_RUSH_DAILY_RATIO = 0.5;
export const AI_EMPTY_TOWN_RUSH_PRIORITY_BONUS = 50;
export const AI_EMPTY_TOWN_NEARBY_PRIORITY_BONUS = 16;

// Do not keep sending a lone hero toward a town whose garrison is not a
// realistic assault target. Re-evaluate naturally when either army changes.
export const AI_TOWN_ASSAULT_MIN_WIN_RATE = AI_COMBAT_MIN_WIN_RATE;
export const AI_TOWN_ASSAULT_MAX_LOSS_RATIO = 0.55;

function getObjectiveCommitments(state) {
  if (!state || typeof state !== 'object') return null;
  if (!state.aiObjectiveCommitments || typeof state.aiObjectiveCommitments !== 'object'
    || Array.isArray(state.aiObjectiveCommitments)) state.aiObjectiveCommitments = {};
  return new Map(Object.entries(state.aiObjectiveCommitments)
    .filter(([heroId, value]) => heroId && value && typeof value.key === 'string'
      && Number.isFinite(value.lastDay)));
}

function persistObjectiveCommitments(state, commitments) {
  if (!state || typeof state !== 'object' || !(commitments instanceof Map)) return;
  const entries = Object.fromEntries(commitments);
  if (Object.keys(entries).length) state.aiObjectiveCommitments = entries;
  else delete state.aiObjectiveCommitments;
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
function* runAiTurnSteps(state, playerId, tacticalBattles = false) {
  const player = state?.players?.find((p, i) => (p.id ?? i) === playerId);
  const summary = { playerId, built: [], recruited: [], moved: 0, captured: 0, battles: 0, losses: 0 };
  const postCaptureReinforcedTownIds = new Set();
  if (!player?.isAI || player.defeated || !state?.map || !Array.isArray(state.heroes) || !Array.isArray(state.towns)) return summary;

  const ownTowns = state.towns.filter(t => t.owner === playerId);
  const ownHeroes = state.heroes
    .filter(h => h.owner === playerId)
    .sort((a, b) => armyStrength(b) - armyStrength(a) || String(a.id).localeCompare(String(b.id)));
  const townRecoveryRecords = updateAiTownRecoveryState(state, playerId);
  const currentDay = Number(state.day ?? 1);
  const playerKey = String(playerId);
  const lastTownLossDay = getAiLastTownLossDay(state, playerId);
  const lostLastTown = ownTowns.length === 0 && lastTownLossDay != null;
  const storedForcedAssault = state.aiForcedTownAssaults?.[playerKey];
  const previousForcedAssault = storedForcedAssault?.lostDay === lastTownLossDay
    ? storedForcedAssault : null;
  const forcedTownTarget = lostLastTown
    ? chooseForcedTownAssaultTarget(state, playerId, ownHeroes, previousForcedAssault?.targetId)
    : null;
  const forcedTownTargetId = forcedTownTarget?.id == null ? null : String(forcedTownTarget.id);
  const recoveryTaskCommitted = lostLastTown && forcedTownTargetId != null
    && (getAiTaskSnapshot(state, playerId)?.tasks ?? []).some(task =>
      String(task.targetId) === forcedTownTargetId
      && ownHeroes.some(hero => String(hero.id) === String(task.assignedHeroId))
      && ['assigned', 'active', 'paused'].includes(task.status)
      && (task.type === 'capture_town' || task.metadata?.objectiveType === 'recapture_town'));
  // Do not wait until crisis day seven when the selected target needs several
  // movement days: launch on the last day that still allows arrival by the deadline.
  const launchForcedAssault = lostLastTown
    && shouldBeginForcedTownAssault(state, playerId, currentDay, forcedTownTarget, ownHeroes);
  const forcedTownRecovery = isAiForcedTownRecoveryActive(state, playerId, currentDay)
    || (lostLastTown && (launchForcedAssault || recoveryTaskCommitted || Boolean(previousForcedAssault)));
  // Once launched, the emergency route is sticky: falling ETA after today's
  // movement must not release the hero into ordinary mine/resource planning.
  if (forcedTownRecovery && forcedTownTargetId) {
    if (!state.aiForcedTownAssaults || typeof state.aiForcedTownAssaults !== 'object'
      || Array.isArray(state.aiForcedTownAssaults)) state.aiForcedTownAssaults = {};
    state.aiForcedTownAssaults[playerKey] = {
      targetId: forcedTownTargetId,
      lostDay: lastTownLossDay,
      startedDay: Number.isInteger(previousForcedAssault?.startedDay)
        ? previousForcedAssault.startedDay : currentDay
    };
  } else if (!lostLastTown && state.aiForcedTownAssaults) {
    delete state.aiForcedTownAssaults[playerKey];
    if (!Object.keys(state.aiForcedTownAssaults).length) delete state.aiForcedTownAssaults;
  }
  updateAiTownSurveillance(state, playerId);
  const recoveringLostTown = Object.keys(townRecoveryRecords).length > 0;

  // Kingdom development runs in parallel with hero operations, but its
  // priorities are derived from the same strategic situation: urgent town
  // threats, recovery goals and active expeditions.
  const townThreats = Object.fromEntries(ownTowns.map(town => [
    String(town.id), assessTownThreat(state, town, playerId)
  ]));
  const expeditionActive = ownHeroes.some(hero =>
    !ownTowns.some(town => town.x === hero.x && town.y === hero.y)
  );
  const developmentContext = createKingdomDevelopmentContext({
    recoveryTownIds: Object.keys(townRecoveryRecords),
    townThreats,
    expeditionActive,
    ownTownCount: ownTowns.length,
    ownHeroCount: ownHeroes.length
  });
  const prioritiesByTown = Object.fromEntries(ownTowns.map(town => {
    const priorities = FACTIONS[town.faction]?.ai?.buildingPriority;
    return [String(town.id), !Array.isArray(priorities) ? []
      : recoveringLostTown ? getAiTownRecoveryBuildingPriority(town, priorities) : priorities];
  }));
  const buildingCandidates = rankKingdomBuildingCandidates({
    towns: ownTowns, prioritiesByTown, buildings: BUILDINGS, context: developmentContext
  });

  // Immediate defensive recruitment keeps its combat-simulation gate. Ordinary
  // development purchases are deferred to the shared allocator below.
  const recruitmentPlans = [];
  const persistedTasks = getAiTaskSnapshot(state, playerId)?.tasks ?? [];
  for (const town of [...ownTowns].sort((a, b) => String(a.id).localeCompare(String(b.id)))) {
    const threat = townThreats[String(town.id)];
    const hasImmediateThreat = threat.threats.some(enemyThreat => enemyThreat.arrivalTurns <= 1);
    const hasNearThreat = threat.threats.some(enemyThreat => enemyThreat.arrivalTurns <= 2);
    const defensivePurchases = hasImmediateThreat
      ? recruitDefensiveGarrison(town, player, state, playerId, threat)
      : [];
    for (const defensivePurchase of defensivePurchases) {
      summary.recruited.push(town.id + ':' + defensivePurchase.creatureId + 'x' + defensivePurchase.count);
    }
    const defensivePurchase = defensivePurchases.length > 0;

    const stationedHero = ownHeroes.some(hero => hero.x === town.x && hero.y === town.y);
    const heroOnStrategicExpedition = ownHeroes.some(hero =>
      (hero.x !== town.x || hero.y !== town.y)
      && persistedTasks.some(task => String(task.assignedHeroId) === String(hero.id)
        && task.status === 'active'
        && ['objective', 'capture_town', 'concentrate_force'].includes(task.type)));
    // A stationed hero must not become the only defence indefinitely. When
    // a Watch threat can reach the town within two turns, build a real garrison
    // alongside the hero's army so the recoverability check can release the hero.
    const shouldRecruitGarrison = recoveringLostTown
      || (!stationedHero && heroOnStrategicExpedition)
      || (stationedHero && hasNearThreat);
    if (!defensivePurchase && shouldRecruitGarrison) {
      recruitmentPlans.push({
        key: 'garrison:' + String(town.id), town, hero: null, destination: 'garrison'
      });
    }
  }

  const plannedHeroTowns = new Set();
  for (const hero of ownHeroes) {
    const town = ownTowns.find(entry => entry.x === hero.x && entry.y === hero.y);
    if (!town || plannedHeroTowns.has(String(town.id))) continue;
    plannedHeroTowns.add(String(town.id));
    recruitmentPlans.push({
      key: 'hero:' + String(town.id), town, hero, destination: 'hero'
    });
  }

  // One shared pool decides whether the next useful action is construction,
  // hero recruitment or garrison recruitment. Rebuild candidates after every
  // purchase so affordability, prerequisites and remaining creature stock stay current.
  const builtTownIds = new Set();
  const completedRecruitmentPlans = new Set();
  const heroRecruitmentAttemptedHeroIds = new Set();
  while (true) {
    const availableBuildings = buildingCandidates
      .filter(candidate => !builtTownIds.has(String(candidate.town.id))
        && !candidate.town.builtToday
        && canBuild(candidate.town, player.resources, candidate.buildingId).ok);
    const availableRecruitments = [];
    for (const plan of recruitmentPlans) {
      if (completedRecruitmentPlans.has(plan.key)) continue;
      const budget = Object.fromEntries(RESOURCE_IDS.map(resource => [
        resource, Math.floor(Math.max(0, Number(player.resources?.[resource]) || 0) * 0.8)
      ]));
      let bestRecruitment = null;
      for (const creatureId of Object.keys(plan.town.dwellings ?? {}).sort()) {
        const creature = CREATURES[creatureId];
        if (!creature || creature.faction !== plan.town.faction
          || (plan.town.dwellings[creatureId] ?? 0) <= 0) continue;
        if (!Array.isArray(plan.town.garrison) || plan.town.garrison.length !== 7) {
          plan.town.garrison = Array.isArray(plan.town.garrison)
            ? [...plan.town.garrison.slice(0, 7), ...Array(Math.max(0, 7 - plan.town.garrison.length)).fill(null)]
            : Array(7).fill(null);
        }
        const count = maxRecruitCount(plan.town, budget, creatureId);
        if (count <= 0 || !canRecruit(plan.town, null, player.resources, creatureId, count).ok) continue;
        const score = scoreKingdomRecruitment({
          creature, count, context: developmentContext,
          townId: plan.town.id, destination: plan.destination,
          army: plan.hero?.army ?? plan.town.garrison
        });
        const candidate = { ...plan, creatureId, creature, count, score };
        if (!bestRecruitment || candidate.score > bestRecruitment.score
          || (candidate.score === bestRecruitment.score
            && candidate.creatureId.localeCompare(bestRecruitment.creatureId) < 0)) {
          bestRecruitment = candidate;
        }
      }
      if (bestRecruitment) availableRecruitments.push(bestRecruitment);
    }

    const actions = rankKingdomDevelopmentActions({
      buildingCandidates: availableBuildings,
      recruitmentCandidates: availableRecruitments
    });
    const action = actions[0];
    if (!action) break;

    if (action.kind === 'building') {
      const result = buildStructure(action.town, player, action.buildingId);
      builtTownIds.add(String(action.town.id));
      if (result.ok) summary.built.push(action.town.id + ':' + action.buildingId);
      continue;
    }

    const result = recruitCreature(action.town, null, player, action.creatureId, action.count);
    completedRecruitmentPlans.add(action.key);
    if (!result.ok) continue;
    if (action.destination === 'hero' && action.hero) {
      heroRecruitmentAttemptedHeroIds.add(String(action.hero.id));
      if (result.slot !== undefined) {
        transferArmyStack(
          action.town.garrison, action.hero.army,
          result.slot, action.town.garrison[result.slot]?.count ?? 0
        );
      }
    }
    summary.recruited.push(action.town.id + ':' + action.creatureId + 'x' + action.count);
  }

  const taskPlan = createAiGlobalTaskPlan(ownHeroes, { state, playerId, day: Number(state.day ?? 1), snapshot: getAiTaskSnapshot(state, playerId) });
  taskPlan.reconcile(task => {
    if (isAiTaskTargetCompleted(state, playerId, task)) return false;
    const id = String(task.targetId);
    const type = task.metadata?.objectiveType;
    if (task.type === 'objective' || task.type === 'capture_town') {
      if (type === 'town' || type === 'recapture_town') return state.towns.some(t => String(t.id) === id && t.owner !== playerId);
      if (type === 'hero') return state.heroes.some(h => String(h.id) === id && h.owner !== playerId);
      return (state.map.objects ?? []).some(o => String(o.id) === id
        && (type ? o.type === type : ['resource', 'monster', 'mine'].includes(o.type))
        && (o.type !== 'mine' || o.owner !== playerId));
    }
    if (task.type === 'defend_town' || task.type === 'town_defense_fallback')
      return state.towns.some(t => String(t.id) === id && t.owner === playerId);
    if (task.type === 'concentrate_force')
      return state.towns.some(t => String(t.id) === id && t.owner !== playerId)
        || state.heroes.some(h => String(h.id) === id && h.owner !== playerId);
    if (task.type === 'regroup')
      return state.heroes.some(h => String(h.id) === id && h.owner === playerId);
    if (task.type === 'recruitment_fallback')
      return state.towns.some(t => String(t.id) === id && t.owner === playerId);
    return true;
  });
  // Read reservations only after stale/completed tasks have been reconciled;
  // otherwise released targets remain excluded for the rest of this AI turn.
  const assignedDefenseTownIds = taskPlan.getReservedTargetIds('town_defense');
  const assignedObjectiveIds = taskPlan.getReservedTargetIds('objective');
  // Build one offensive concentration plan before movement. Heroes eligible
  // for urgent town defense are excluded; town defense always wins.
  const defenseEligibleHeroIds = new Set();
  for (const candidate of ownHeroes) {
    if (candidate.movementPoints <= 0 || !armyAlive(candidate)) continue;
    if (chooseTownDefenseAssignment(state, candidate, playerId)) {
      defenseEligibleHeroIds.add(String(candidate.id));
    }
  }
  const forceConcentrationPlan = buildForceConcentrationPlan(
    state, playerId, ownHeroes, defenseEligibleHeroIds, forcedTownTargetId
  );
  const heroRoles = createHeroRoleAssignments(
    ownHeroes, defenseEligibleHeroIds, forceConcentrationPlan
  );
  // Reserve the shared assault target for every planned participant before
  // individual objectives are selected; non-participants must not duplicate it.
  for (const [heroId, assignment] of forceConcentrationPlan) {
    const groupId = assignment.targetType + ':' + assignment.targetId;
    taskPlan.claim({
      heroId, taskType: 'force_concentration', targetId: assignment.targetId, groupId,
      ...(forcedTownRecovery ? { priority: 110 } : {})
    });
  }
  for (let heroIndex = 0; heroIndex < ownHeroes.length; heroIndex++) {
    const h = ownHeroes[heroIndex];
    if (h.movementPoints <= 0 || !armyAlive(h)) continue;

    let assignedDefenseTownId = null;
    let fallbackRecruitment = null;
    const stationedTown = ownTowns.find(town => town.x === h.x && town.y === h.y);
    const stationedThreat = stationedTown
      ? assessTownThreat(state, stationedTown, playerId)
      : null;
    // A same-day resource route is only an optional economic detour. It
    // must not override a committed strategic objective or the town-defense
    // recoverability decision.
    const guaranteedTownExcursion = stationedTown
      ? findSafeTownExcursionRoute({
        state, hero: h, playerId, blocked: getAdventureBlockers(state, h),
        sameDayOnly: true, homeTownId: stationedTown.id
      })
      : null;
    // A dangerous town may still permit a same-turn mine capture when the
    // hero can return before the opponent acts. Do not use this exception for
    // ordinary resources: the existing recoverability gate remains in force.
    const garrisonThreat = stationedTown && stationedThreat
      && ['high', 'critical'].includes(stationedThreat.level)
      ? assessTownThreat(state, stationedTown, playerId, { excludeStationedHero: true })
      : null;
    const forceStationedTownExcursion = guaranteedTownExcursion?.resource?.type === 'mine'
      && Boolean(garrisonThreat?.threats.some(item => item.arrivalTurns <= 1
        && item.attackWinRate >= AI_TOWN_EXCURSION_MAX_GARRISON_ATTACK_WIN_RATE))
      && !forceConcentrationPlan.has(String(h.id));
    // A threat label alone must not cancel a strategic expedition. Estimate
    // the complete task route, return timing, and the hero's ability to retake
    // the town if the enemy captures it first.
    const strategicTask = taskPlan.getTask(h.id);
    // The seven-day breakthrough overrides stale economic tasks.
    const taskCanBeResumed = !forcedTownRecovery && strategicTask
      && !['defend_town', 'town_defense_fallback', 'recruitment_fallback'].includes(strategicTask.type);
    // A hero's own forced capture_town reservation must not exclude that same
    // target when chooseObjective is reevaluated on the following game day.
    const objectiveExclusions = new Set(assignedObjectiveIds);
    if (forcedTownRecovery && String(strategicTask?.targetId) === forcedTownTargetId) {
      objectiveExclusions.delete(forcedTownTargetId);
    }
    const strategicTaskTarget = taskCanBeResumed
      ? state.towns.find(entry => String(entry.id) === String(strategicTask.targetId))
        ?? state.heroes.find(entry => String(entry.id) === String(strategicTask.targetId))
        ?? (state.map.objects ?? []).find(entry => String(entry.id) === String(strategicTask.targetId))
      : chooseObjective(
        state, h, playerId, objectiveExclusions,
        heroRoles.get(String(h.id)), null, forcedTownTargetId
      );
    const taskObjectiveType = strategicTask?.metadata?.objectiveType
      ?? strategicTaskTarget?.objectiveType
      ?? strategicTaskTarget?.type;
    // Target interactions resolve on tile entry, but the hero remains at the objective afterward.
    // This post-arrival time affects return ETA, not the time needed to reach the target.
    const taskActionTurns = ['town', 'recapture_town', 'hero', 'monster', 'mine'].includes(taskObjectiveType)
      || strategicTask?.type === 'capture_town' ? 1 : 0;
    const taskPath = strategicTaskTarget
      ? findPath(state.map, { x: h.x, y: h.y }, strategicTaskTarget, getAdventureBlockers(state, h))
      : null;
    const strategicTaskValue = strategicTaskTarget && taskPath
      ? scoreStrategicObjective({
        state, candidate: strategicTaskTarget, playerId, pathCost: taskPath.total
      })
      : 0;
    const commitment = state.aiObjectiveCommitments?.[String(h.id)];
    const initialDistance = Number(commitment?.initialDistance);
    const currentDistance = Number(commitment?.lastDistance);
    const taskProgressRatio = Number.isFinite(initialDistance) && initialDistance > 0
      && Number.isFinite(currentDistance)
      ? Math.max(0, Math.min(1, (initialDistance - currentDistance) / initialDistance))
      : 0;
    const directTownAttack = Boolean(stationedThreat?.threats.some(item => item.isOnTownTile));
    const townRecoverability = stationedTown
      && directTownAttack
      ? assessTownRecoverability({
        state, town: stationedTown, hero: h, playerId,
        taskTarget: strategicTaskTarget, taskActionTurns,
        strategicTaskValue, taskProgressRatio
      })
      : null;
    const expeditionRecoverable = townRecoverability?.decision === 'continue_expedition';
    // Proximity alone never recalls the expeditionary hero. Sustained enemy
    // presence is handled as strategic counter-pressure; only an enemy already
    // on the town tile can trigger the emergency recoverability gate.
    if (directTownAttack && !expeditionRecoverable
      && !forceStationedTownExcursion) continue;

    let defenseAssignment = chooseTownDefenseAssignment(
      state, h, playerId, assignedDefenseTownIds
    );
    const interruptedTask = taskPlan.getTask(h.id);
    if (defenseAssignment && interruptedTask) {
      const commitment = state.aiObjectiveCommitments?.[String(h.id)];
      const initialDistance = Number(commitment?.initialDistance);
      const currentDistance = Number(commitment?.lastDistance);
      const progressRatio = Number.isFinite(initialDistance) && initialDistance > 0
        && Number.isFinite(currentDistance)
        ? Math.max(0, Math.min(1, (initialDistance - currentDistance) / initialDistance))
        : 0;
      const arbitration = evaluateTaskInterruption({
        taskStatus: interruptedTask.status,
        reason: 'defense',
        threatLevel: defenseAssignment.threatLevel,
        benefit: defenseAssignment.improvement,
        progressRatio
      });
      if (arbitration.action !== 'pause') defenseAssignment = null;
    }
    let target;
    if (defenseAssignment) {
      assignedDefenseTownId = String(defenseAssignment.town.id);
      if (interruptedTask && !['defend_town', 'town_defense_fallback', 'recruitment_fallback'].includes(interruptedTask.type)) {
        // Urgent defense temporarily takes control of the hero, but must not
        // destroy the strategic objective that can be resumed afterwards.
        taskPlan.pause(h.id);
      }
      taskPlan.claim({ heroId: h.id, taskType: 'town_defense', targetId: assignedDefenseTownId });
      target = {
        ...defenseAssignment.town,
        objectiveType: 'town_defense',
        defenseAssignment
      };
    } else {
      // A previous strategic task may have been paused for an urgent defense.
      // Resume it before selecting a fresh objective once no defense assignment remains.
      taskPlan.resumePaused(h.id);
      const planned = forceConcentrationPlan.get(String(h.id));
        const plannedTarget = planned?.targetType === 'town'
          ? state.towns.find(entry => String(entry.id) === planned.targetId && entry.owner !== playerId)
          : planned?.targetType === 'hero'
            ? state.heroes.find(entry => String(entry.id) === planned.targetId && entry.owner !== playerId)
            : null;
        const pendingReturn = getTownExcursionReturn(state, h.id);
        const returnTown = pendingReturn
          ? state.towns.find(town => String(town.id) === pendingReturn.townId && town.owner === playerId)
          : null;
        const pendingObjective = pendingReturn && (state.map.objects ?? []).find(object =>
          String(object.id) === pendingReturn.resourceId
          && object.type === (pendingReturn.resourceType ?? 'resource'));
        const resourceStillPresent = Boolean(pendingObjective)
          && (pendingReturn.resourceType !== 'mine' || pendingObjective.owner !== playerId);
        if (pendingReturn && returnTown && !resourceStillPresent) {
          target = { ...returnTown, objectiveType: 'town_excursion_return' };
        } else {
          if (pendingReturn) clearTownExcursionReturn(state, h.id);
          target = plannedTarget
            ? { ...plannedTarget, objectiveType: planned.targetType }
            : (() => {
              const excluded = new Set(assignedObjectiveIds);
              const existingTask = taskPlan.getTask(h.id);
              if (existingTask?.type === 'objective' || existingTask?.type === 'concentrate_force')
                excluded.delete(String(existingTask.targetId));
              if (forcedTownRecovery && String(existingTask?.targetId) === forcedTownTargetId) {
                excluded.delete(forcedTownTargetId);
              }
              return chooseObjective(
                state, h, playerId, excluded, heroRoles.get(String(h.id)),
                taskPlan.getTask(h.id), forcedTownTargetId
              );
            })();
        }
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
    if (!target) continue;
    if (target.taskInterruptionReason) {
      const currentTask = taskPlan.getTask(h.id);
      const arbitration = evaluateTaskInterruption({
        taskStatus: currentTask?.status,
        reason: target.taskInterruptionReason
      });
      if (arbitration.action === 'pause') taskPlan.pause(h.id);
    }
    const selectedRole = ['town_defense', 'town_defense_fallback'].includes(target.objectiveType)
      ? AI_HERO_ROLES.DEFENDER
      : target.objectiveType === 'regroup'
        ? AI_HERO_ROLES.SUPPORT
        : target.objectiveType === 'recruitment_fallback'
          ? AI_HERO_ROLES.REINFORCEMENT
          : forceConcentrationPlan.has(String(h.id))
            ? AI_HERO_ROLES.MAIN_ATTACKER
            : AI_HERO_ROLES.EXPLORER;
    setHeroRole(heroRoles, h.id, selectedRole);
    if (!['town_defense', 'town_defense_fallback', 'regroup', 'recruitment_fallback', 'town_excursion_return'].includes(target.objectiveType)) {
      if (!forceConcentrationPlan.has(String(h.id))) {
        taskPlan.claim({
          heroId: h.id,
          taskType: target.objectiveType === 'recapture_town' ? 'recapture_town' : 'objective',
          targetId: target.id,
          ...(forcedTownRecovery && String(target.id) === forcedTownTargetId ? { priority: 110 } : {}),
          metadata: { objectiveType: target.objectiveType, initialDistance: Number.isFinite(target.distance) ? target.distance : null }
        });
      }
      if (forcedTownRecovery && String(target.id) === forcedTownTargetId) {
        assignedObjectiveIds.add(forcedTownTargetId);
      }
    }
    // A rejected reservation or a stale resumed task must never authorize a
    // route to a different objective. The return leg of a persisted excursion
    // is the only temporary route that intentionally has no task assignment.
    const routeTaskTargetId = target.objectiveType === 'regroup'
      ? target.regroupAssignment?.hero?.id
      : target.id;
    if (target.objectiveType !== 'town_excursion_return'
      && !taskPlan.hasAssignmentForTarget(h.id, routeTaskTargetId)) continue;
    const blocked = getAdventureBlockers(state, h);
    const directPath = findPath(state.map, { x: h.x, y: h.y }, target, blocked);
    if (!directPath?.tiles?.length) {
      const currentTask = taskPlan.getTask(h.id);
      const arbitration = evaluateTaskInterruption({
        taskStatus: currentTask?.status,
        reason: 'route_blocked'
      });
      if (arbitration.action === 'pause') taskPlan.pause(h.id);
      else taskPlan.invalidate(h.id);
      continue;
    }
    const valuedRoute = findValuableIntermediateRoute({
      state, hero: h, target, playerId, blocked, directPath,
      // A single hero also follows the direct emergency assault route.
      isForceConcentrationParticipant: forcedTownRecovery
        || forceConcentrationPlan.has(String(h.id))
    });
    // A nearby owned town can serve as a temporary home base: collect a
    // valuable resource only when the hero can return there this same turn.
    // Do not interrupt coordinated assaults or town/hero objectives.
    const townExcursion = !forcedTownRecovery
      ? (guaranteedTownExcursion
        ?? (['resource', 'mine'].includes(target.objectiveType)
          && !forceConcentrationPlan.has(String(h.id))
          ? findSafeTownExcursionRoute({ state, hero: h, playerId, blocked,
            excludeObjectId: target.objectiveType === 'mine' ? target.id : null })
          : null))
      : null;
    const objectiveScore = Number.isFinite(target.score)
      ? target.score
      : scoreStrategicObjective({ state, candidate: target, playerId, pathCost: directPath.total });
    const path = target.objectiveType === 'town_excursion_return'
      ? directPath
      : townExcursion && (forceStationedTownExcursion
        || (String(townExcursion.resource.id) !== String(target.id)
          && townExcursion.score > objectiveScore))
        ? townExcursion.path
        : valuedRoute?.path ?? directPath;
    if (townExcursion?.twoDay && path === townExcursion.path) {
      setTownExcursionReturn(state, h.id, {
        townId: String(townExcursion.town.id),
        resourceId: String(townExcursion.resource.id),
        resourceType: townExcursion.resource.type,
        createdDay: Number(state.day ?? 1)
      });
      // Keep the strategic task and persist the temporary execution overlay
      // independently, so save/load cannot turn the excursion into a new goal.
      taskPlan.updateExecution(h.id, {
        mode: 'town_excursion',
        temporaryTargetId: String(townExcursion.resource.id),
        returnTargetId: String(townExcursion.town.id)
      });
    }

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
      const pendingReturn = getTownExcursionReturn(state, h.id);
      if (pendingReturn && state.towns.some(town => String(town.id) === pendingReturn.townId
        && town.owner === playerId && town.x === h.x && town.y === h.y)) {
        clearTownExcursionReturn(state, h.id);
        taskPlan.updateExecution(h.id, {
          mode: 'direct', temporaryTargetId: null, returnTargetId: null
        });
      }
      yield { type: 'hero_step', heroId: h.id, name: h.name, x: h.x, y: h.y, events };
      for (const event of events) {
        if (event.type === 'capture_mine') summary.captured++;
        else if (event.type === 'capture_town') {
          summary.captured++;
          reinforceOwnedTownsAfterCapture(state, player, playerId, summary, postCaptureReinforcedTownIds);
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
              if (townOutcome.winner === 'attacker') {
                summary.captured++;
                reinforceOwnedTownsAfterCapture(state, player, playerId, summary, postCaptureReinforcedTownIds);
              }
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
          if (outcome.winner === 'attacker') {
            summary.captured++;
            reinforceOwnedTownsAfterCapture(state, player, playerId, summary, postCaptureReinforcedTownIds);
          }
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
          recruitAtTown(reachedOwnTown, h, player, summary, developmentContext);
        }
      }
      if (h.movementPoints <= 0) break;
    }

    // Reassess after this hero's movement and any battles. Release the town
    // reservation if the hero was lost, arrived (so a second hero can be
    // considered against the updated stationed-defense estimate), or the
    // threat has fallen below High. A hero still travelling keeps its claim.
    const currentTask = taskPlan.getTask(h.id);
    if (currentTask) {
      if (!armyAlive(h)) taskPlan.fail(h.id);
      else if (isAiTaskTargetCompleted(state, playerId, currentTask)) taskPlan.complete(h.id);
    }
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
  }

  return summary;
}


function isAiTaskTargetCompleted(state, playerId, task) {
  const targetId = String(task.targetId);
  if (['objective', 'capture_town', 'concentrate_force'].includes(task.type)) {
    const object = (state.map?.objects ?? []).find(entry => String(entry.id) === targetId);
    if (object?.type === 'resource' || object?.type === 'monster') {
      return !(state.map.objects ?? []).some(entry => String(entry.id) === targetId);
    }
    if (object?.type === 'mine') return object.owner === playerId;
    const town = (state.towns ?? []).find(entry => String(entry.id) === targetId);
    if (town) return town.owner === playerId;
    const hero = (state.heroes ?? []).find(entry => String(entry.id) === targetId);
    if (hero) return hero.owner === playerId;
    return true;
  }
  if (task.type === 'defend_town' || task.type === 'town_defense_fallback') {
    const town = (state.towns ?? []).find(entry => String(entry.id) === targetId);
    if (!town || town.owner !== playerId) return true;
    const threat = assessTownThreat(state, town, playerId);
    return threat.level !== 'high' && threat.level !== 'critical';
  }
  if (task.type === 'regroup') {
    const targetHero = (state.heroes ?? []).find(entry => String(entry.id) === targetId);
    const assignedHero = (state.heroes ?? []).find(entry => String(entry.id) === task.assignedHeroId);
    return !targetHero || Boolean(assignedHero && targetHero.x === assignedHero.x && targetHero.y === assignedHero.y);
  }
  if (task.type === 'recruitment_fallback') {
    const town = (state.towns ?? []).find(entry => String(entry.id) === targetId);
    const hero = (state.heroes ?? []).find(entry => String(entry.id) === task.assignedHeroId);
    return !town || Boolean(hero && hero.x === town.x && hero.y === town.y);
  }
  return false;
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

function recruitAtTown(town, hero, player, summary, developmentContext = null) {
  // Keep a modest shared-resource reserve for the next kingdom action without
  // letting a distant future building consume the entire recruitment budget.
  const budget = Object.fromEntries(RESOURCE_IDS.map(resource => [
    resource, Math.floor(Math.max(0, Number(player.resources?.[resource]) || 0) * 0.8)
  ]));
  const available = Object.keys(town.dwellings ?? {})
    .filter(id => (town.dwellings[id] ?? 0) > 0 && CREATURES[id]
      && (town.faction !== 'duskhold' || CREATURES[id].faction === 'duskhold'))
    .map(creatureId => {
      const count = maxRecruitCount(town, budget, creatureId);
      return {
        creatureId,
        count,
        score: scoreKingdomRecruitment({
          creature: CREATURES[creatureId], count, context: developmentContext,
          townId: town.id, destination: 'hero', army: hero?.army ?? town.garrison
        })
      };
    })
    .filter(candidate => candidate.count > 0)
    .sort((a, b) => b.score - a.score
      || creatureStrength(b.creatureId) - creatureStrength(a.creatureId)
      || a.creatureId.localeCompare(b.creatureId));
  for (const candidate of available) {
    const { creatureId, count } = candidate;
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
export const AI_GARRISON_EMPTY_LAYER_BONUS = 5;

function getGarrisonRecruitmentBudget(town, resources, level, reserveResources = resources) {
  const priorities = FACTIONS[town.faction]?.ai?.buildingPriority ?? [];
  const nextBuilding = priorities
    .map(id => BUILDINGS[id])
    .find(def => def && !town.buildings?.[def.id]
      && isBuildingAvailableToTown(town, def.id)
      && def.requires.every(id => town.buildings?.[id]));
  const budget = {};
  for (const resourceId of RESOURCE_IDS) {
    const balance = Math.max(0, Number(resources?.[resourceId]) || 0);
    const reserveBalance = Math.max(0, Number(reserveResources?.[resourceId]) || 0);
    const buildingReserve = Math.min(reserveBalance, nextBuilding?.cost?.[resourceId] ?? 0);
    const normalReserve = Math.max(
      Math.floor(reserveBalance * AI_GARRISON_NORMAL_RESERVE_RATIO),
      buildingReserve
    );
    // Calculate the reserve once from the pre-defense balance. Recomputing it
    // after every purchase would compound the release and eventually spend
    // nearly the entire kingdom treasury.
    const retained = level === 'critical'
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

  // A nearby Watch threat still warrants a second defensive layer when the
  // town has no garrison at all, even if its stationed hero currently wins
  // the simulated battle comfortably.
  const hasTownGarrison = town.garrison?.some(stack => stack && stack.count > 0);
  if (threat.level === 'watch' && !hasTownGarrison
    && threat.threats.some(enemyThreat => enemyThreat.arrivalTurns <= 1)) {
    gain += AI_GARRISON_EMPTY_LAYER_BONUS;
  }

  const unitCost = Object.entries(creature.cost ?? {}).reduce((sum, [resource, amount]) => {
    const weight = resource === 'gold' ? 1 : resource === 'wood' || resource === 'ore' ? 250 : 500;
    return sum + weight * amount * count;
  }, 0);
  const compositionMultiplier = getRecruitmentCompositionMultiplier({
    creature, count, army: town.garrison
  });
  return { gain, efficiency: gain / Math.max(1, unitCost) * compositionMultiplier };
}

function recruitTownGarrison(town, player, developmentContext = null, reserveResources = player.resources) {
  const threatLevel = developmentContext?.threats?.[String(town.id)] ?? 'safe';
  const budgetLevel = threatLevel === 'critical' ? 'critical' : 'watch';
  const budget = getGarrisonRecruitmentBudget(town, player.resources, budgetLevel, reserveResources);
  const candidates = Object.keys(town.dwellings ?? {})
    .filter(id => CREATURES[id]?.faction === town.faction && (town.dwellings[id] ?? 0) > 0)
    .sort();
  let best = null;
  for (const creatureId of candidates) {
    const creature = CREATURES[creatureId];
    const count = maxRecruitCount(town, budget, creatureId);
    if (count <= 0 || !canRecruit(town, null, budget, creatureId, count).ok) continue;
    const score = scoreKingdomRecruitment({
      creature, count, context: developmentContext,
      townId: town.id, destination: 'garrison', army: town.garrison
    });
    const candidate = { creatureId, count, efficiency: score };
    if (!best || candidate.efficiency > best.efficiency
      || (candidate.efficiency === best.efficiency && creatureId.localeCompare(best.creatureId) < 0)) best = candidate;
  }
  if (!best) return null;
  const result = recruitCreature(town, null, player, best.creatureId, best.count);
  return result.ok ? { creatureId: best.creatureId, count: best.count } : null;
}


/**
 * A successful town capture changes the strategic risk for the whole kingdom.
 * Reinforce every owned town from its own dwellings before the turn continues;
 * the hero remains on its current strategic route. One bounded recruitment
 * action per town guarantees that both the original and newly captured castles
 * can receive a passive garrison without one town consuming the whole treasury.
 */
function reinforceOwnedTownsAfterCapture(state, player, ownerId, summary, reinforcedTownIds) {
  const towns = (state.towns ?? [])
    .filter(town => town.owner === ownerId && !reinforcedTownIds.has(String(town.id)));
  if (!towns.length) return;

  const heroes = (state.heroes ?? []).filter(hero => hero.owner === ownerId);
  const townThreats = Object.fromEntries(towns.map(town => [
    String(town.id), assessTownThreat(state, town, ownerId)
  ]));
  const context = createKingdomDevelopmentContext({
    townThreats,
    expeditionActive: true,
    ownTownCount: (state.towns ?? []).filter(town => town.owner === ownerId).length,
    ownHeroCount: heroes.length
  });
  const threatOrder = { critical: 0, high: 1, watch: 2, safe: 3 };
  const reserveResources = { ...player.resources };

  towns.sort((a, b) =>
    (threatOrder[townThreats[String(a.id)]?.level] ?? 3)
      - (threatOrder[townThreats[String(b.id)]?.level] ?? 3)
    || armyStrength({ army: a.garrison }) - armyStrength({ army: b.garrison })
    || String(a.id).localeCompare(String(b.id))
  );

  for (const town of towns) {
    const townId = String(town.id);
    reinforcedTownIds.add(townId);
    const purchase = recruitTownGarrison(town, player, context, reserveResources);
    if (purchase) {
      summary.recruited.push(town.id + ':' + purchase.creatureId + 'x' + purchase.count);
    }
  }
}

function recruitDefensiveGarrison(town, player, state, ownerId, threat) {
  const purchases = [];
  const reserveResources = { ...player.resources };
  // Re-evaluate after each purchase, but keep the strategic reserve anchored
  // to the pre-defense treasury so repeated purchases cannot drain it away.
  while (true) {
    const budget = getGarrisonRecruitmentBudget(
      town, player.resources, threat.level, reserveResources
    );
    const candidates = Object.keys(town.dwellings ?? {})
      .filter(id => CREATURES[id]?.faction === town.faction && (town.dwellings[id] ?? 0) > 0)
      .sort();
    let best = null;

    for (const creatureId of candidates) {
      const count = maxRecruitCount(town, budget, creatureId);
      if (count <= 0 || !canRecruit(town, null, budget, creatureId, count).ok) continue;
      const score = scoreDefensiveRecruitment(town, state, ownerId, threat, creatureId, count);
      if (!score) continue;
      if (threat.level === 'critical' && score.gain <= 0) {
        // Even when the current combat simulation shows no marginal win-rate
        // change, a confirmed Critical threat must still spend on affordable
        // defensive strength rather than leave the resource pool idle.
        score.efficiency = scoreKingdomRecruitment({
          creature: CREATURES[creatureId], count, context: null,
          townId: town.id, destination: 'garrison', army: town.garrison
        });
      } else if (threat.level !== 'critical'
        && !threat.threats.some(enemyThreat => enemyThreat.arrivalTurns <= 1)
        && score.gain < AI_GARRISON_MIN_DEFENSE_GAIN) {
        // Once an enemy can reach the town by the next turn, keep recruiting
        // every affordable defensive stack within the anchored strategic
        // reserve. The empty-layer bonus only rewards the first stack; it must
        // not make later purchases stop while the town is still exposed.
        continue;
      }
      const candidate = { creatureId, count, ...score };
      if (!best || candidate.efficiency > best.efficiency
        || (candidate.efficiency === best.efficiency && candidate.creatureId.localeCompare(best.creatureId) < 0)) {
        best = candidate;
      }
    }

    if (!best) break;
    const result = recruitCreature(town, null, player, best.creatureId, best.count);
    if (!result.ok) break;
    purchases.push({ ...result, creatureId: best.creatureId, count: best.count });
  }
  return purchases;
}

function stableCombatSeed(playerId, heroId, targetId) {
  // Combat viability must not change just because a new game day started.
  // Otherwise a hero can alternate between approaching and abandoning the same town.
  const value = [playerId, heroId, targetId].join(':');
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

  if (candidate.objectiveType === 'town' || candidate.objectiveType === 'recapture_town') {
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

export function chooseObjective(
  state, hero, playerId, excludedObjectiveIds = new Set(), heroRoles = null, activeTask = null,
  forcedTargetId = null
) {
  const candidates = [];
  // Objective ranking and movement execution must use identical blockers.
  // The target tile itself remains enterable because findPath permits a blocked goal.
  const blocked = getAdventureBlockers(state, hero);
  for (const object of state.map.objects ?? []) {
    if (object.type === 'resource' || object.type === 'monster'
      || (object.type === 'mine' && object.owner !== playerId)) {
      candidates.push({ ...object, objectiveType: object.type });
    }
  }
  const recoveryRecords = getAiTownRecoveryRecords(state, playerId);
  const hasOwnedTown = (state.towns ?? []).some(town => town.owner === playerId);
  for (const town of state.towns ?? []) {
    if (town.owner !== playerId) {
      const recoveryRecord = recoveryRecords[String(town.id)];
      candidates.push({
        ...town,
        // If the AI has no town at all, any viable enemy town is a recovery
        // objective even when an ownership snapshot was absent after load.
        objectiveType: recoveryRecord || !hasOwnedTown ? 'recapture_town' : 'town'
      });
    }
  }
  for (const enemy of state.heroes ?? []) {
    if (enemy.owner !== playerId) candidates.push({ ...enemy, objectiveType: 'hero' });
  }

  const heroThreatBonuses = getEnemyHeroThreatBonuses(state, playerId);
  const commitments = getObjectiveCommitments(state);
  const heroKey = hero?.id == null ? null : String(hero.id);
  const commitment = heroKey == null ? null : commitments?.get(heroKey);
  const storedCommittedKey = typeof commitment === 'string' ? commitment : commitment?.key ?? null;
  const activeTaskType = activeTask?.metadata?.objectiveType
    ?? (activeTask?.type === 'capture_town' ? 'recapture_town' : null);
  const activeTaskKey = activeTaskType && activeTask?.targetId != null
    ? activeTaskType + ':' + String(activeTask.targetId) : null;
  const committedKey = activeTaskKey ?? storedCommittedKey;
  let committed = null;
  let best = null;
  let nearbyEmptyTown = null;
  let committedBlockedReason = null;

  for (const candidate of candidates) {
    if (forcedTargetId != null && String(candidate.id) !== String(forcedTargetId)) continue;
    const key = candidate.objectiveType + ':' + String(candidate.id);
    if (excludedObjectiveIds.has(String(candidate.id))) continue;
    if (candidate.x === hero.x && candidate.y === hero.y) continue;
    const path = findPath(state.map, { x: hero.x, y: hero.y }, candidate, blocked);
    if (!path || !path.tiles.length) {
      if (key === committedKey) committedBlockedReason = 'route_blocked';
      continue;
    }
    const combatStages = getObjectiveCombatStages(state, candidate, playerId);
    const combatRisk = combatStages.length
      ? estimateAiCombatRisk(hero.army, combatStages, {
        attackerAttack: hero.attack ?? 0,
        attackerDefense: hero.defense ?? 0,
        seed: stableCombatSeed(playerId, hero.id, candidate.id)
      })
      : null;
    // Do not deliberately engage a combat target below the shared win-rate
    // threshold. This applies equally to neutral creatures, enemy heroes and
    // town assaults, so the AI can route around a stronger blocker and keep
    // pursuing its strategic objective. Strategic sacrifice is evaluated
    // separately and is never inferred from a low win chance alone.
    if (combatStages.length && combatRisk && forcedTargetId == null) {
      const targetType = candidate.objectiveType === 'monster' ? 'monster'
        : candidate.objectiveType === 'hero' ? 'hero' : 'town';
      const engagement = evaluateCombatEngagement({
        targetType,
        isIndependent: candidate.isIndependent === true,
        isStrategic: candidate.isStrategic === true,
        strategicBenefit: candidate.strategicBenefit ?? 0,
        winRate: combatRisk.winRate,
        averageLossRatio: combatRisk.averageLossRatio
      });
      if (!engagement.allowed) {
        if (key === committedKey) committedBlockedReason = 'combat_unviable';
        continue;
      }
    }

    let score = scoreStrategicObjective({
      state, candidate, playerId, pathCost: path.total, combatRisk,
      attackingHero: hero,
      heroRoles,
      heroThreatBonus: candidate.objectiveType === 'hero'
        ? heroThreatBonuses.get(String(candidate.id)) ?? 0
        : 0
    });
    // When an enemy repeatedly loiters near an AI town, or has captured one,
    // reward a viable strike against that enemy's exposed town. This is a
    // strategic alternative to reflexively recalling the hero home.
    score += getStrategicCounterattackBonus(state, playerId, candidate, combatRisk);
    if (!hasOwnedTown && candidate.objectiveType === 'recapture_town') {
      score += AI_LAST_TOWN_RECOVERY_PRIORITY_BONUS;
    }

    if (candidate.objectiveType === 'town') {
      const movementMax = Number.isFinite(hero.movementMax) && hero.movementMax > 0
        ? hero.movementMax : 1500;
      const hasGarrison = candidate.garrison?.some(stack => stack && stack.count > 0) ?? false;
      const hasHeroGuard = (state.heroes ?? []).some(enemy =>
        enemy.owner !== playerId && enemy.x === candidate.x && enemy.y === candidate.y
        && enemy.army?.some(stack => stack && stack.count > 0));
      const isEmpty = !hasGarrison && !hasHeroGuard;
      if (isEmpty && path.total <= movementMax) {
        const withinHalfDay = path.total <= movementMax * AI_EMPTY_TOWN_RUSH_DAILY_RATIO;
        const canCaptureThisTurn = path.total <= Math.max(0, Number(hero.movementPoints) || 0);
        // A half-day opportunity is a hard rush only when the hero can actually
        // reach and capture it this turn. If today's movement is already spent,
        // retain a modest preference and re-evaluate after movement refreshes.
        score += withinHalfDay
          ? (canCaptureThisTurn ? AI_EMPTY_TOWN_RUSH_PRIORITY_BONUS : 0)
          : AI_EMPTY_TOWN_NEARBY_PRIORITY_BONUS;
        const evaluatedTown = { ...candidate, distance: path.total, score, commitmentKey: key };
        if (withinHalfDay && canCaptureThisTurn
          && (!nearbyEmptyTown || score > nearbyEmptyTown.score
            || (score === nearbyEmptyTown.score
              && String(candidate.id).localeCompare(String(nearbyEmptyTown.id)) < 0))) {
          nearbyEmptyTown = evaluatedTown;
        }
      }
    }
    // Prefer a mine that can be captured this turn over a distant town approach.
    // A town remains a valid strategic target, but travel-only progress toward
    // an assault that cannot begin this turn should not eclipse an immediate
    // permanent economic gain.
    if (candidate.objectiveType === 'mine' && path.total <= Math.max(0, Number(hero.movementPoints) || 0)) {
      score += AI_REACHABLE_MINE_PRIORITY_BONUS;
    } else if (candidate.objectiveType === 'town'
      && path.total > Math.max(0, Number(hero.movementPoints) || 0)) {
      score -= AI_UNREACHABLE_TOWN_PRIORITY_PENALTY;
    }
    const evaluated = { ...candidate, distance: path.total, score, commitmentKey: key };
    if (key === committedKey) committed = evaluated;
    if (!best || score > best.score
      || (score === best.score && String(candidate.id).localeCompare(String(best.id)) < 0)) {
      best = evaluated;
    }
  }

  if (!best) {
    if (heroKey != null) commitments?.delete(heroKey);
    persistObjectiveCommitments(state, commitments);
    return null;
  }

  // Preserve a useful route while its remaining path cost is decreasing. Repeated days
  // without route progress gradually lower hysteresis so stale targets
  // cannot hold a hero indefinitely.
  const effectiveCommitment = activeTaskKey && activeTaskKey !== storedCommittedKey
    ? {
      key: activeTaskKey,
      startedDay: Number(activeTask?.createdDay) || Number(state.day ?? 1),
      initialDistance: Number.isFinite(Number(activeTask?.metadata?.initialDistance))
        ? Number(activeTask.metadata.initialDistance) : committed?.distance,
      lastDay: Number(state.day ?? 1) - 1,
      lastX: hero.x,
      lastY: hero.y,
      lastDistance: Number.isFinite(Number(activeTask?.progress?.lastDistance))
        ? Number(activeTask.progress.lastDistance) : committed?.distance,
      stalledTurns: Number(activeTask?.progress?.stalledTurns) || 0
    }
    : commitment;
  const replanning = committed
    ? evaluateObjectiveReplanning({
      commitment: effectiveCommitment, hero, day: state.day ?? 1, currentDistance: committed.distance,
      bestScore: best.score, committedScore: committed.score,
      switchMargin: AI_OBJECTIVE_SWITCH_MARGIN
    })
    : { stalledTurns: 0, shouldSwitch: true };
  // An economic pickup may be executed as a temporary route overlay, but
  // it must not replace an already useful strategic commitment. This keeps
  // resource opportunities from resetting a multi-day mine/town/hero campaign.
  const temporaryEconomicDetour = committed
    && committed.objectiveType !== 'resource'
    && best.objectiveType === 'resource';
  // Do not let a stale mine/resource commitment or the ordinary mine
  // reachability bonus hide a free town capture within half a movement day.
  // Defense assignments and coordinated force-concentration targets are
  // resolved before chooseObjective(), while guarded/blocked towns never enter
  // nearbyEmptyTown because their route or combat gate failed above.
  const selected = nearbyEmptyTown && best.objectiveType !== 'hero'
    ? nearbyEmptyTown
    : committed && (temporaryEconomicDetour
      || (best.commitmentKey !== committed.commitmentKey && !replanning.shouldSwitch))
      ? committed
      : best;
  if (heroKey != null) {
    const switched = !committed || selected.commitmentKey !== committed.commitmentKey;
    commitments?.set(heroKey, {
      key: selected.commitmentKey,
      startedDay: switched ? Number(state.day ?? 1) : effectiveCommitment?.startedDay ?? Number(state.day ?? 1),
      initialDistance: switched
        ? selected.distance
        : Number.isFinite(Number(effectiveCommitment?.initialDistance))
          ? Number(effectiveCommitment.initialDistance)
          : selected.distance,
      lastDay: Number(state.day ?? 1),
      lastX: hero.x,
      lastY: hero.y,
      lastDistance: selected.distance,
      stalledTurns: switched ? 0 : replanning.stalledTurns
    });
    persistObjectiveCommitments(state, commitments);
  }
  const { commitmentKey, ...target } = selected;
  return committedBlockedReason
    ? { ...target, taskInterruptionReason: committedBlockedReason }
    : target;
}