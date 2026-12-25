// @ts-check
// Kingdom-wide development priorities. This module evaluates town actions
// against shared strategic goals; it never spends resources or mutates game state.
import { AI_STRATEGIC_CATEGORIES } from './ai-scoring-categories.js';
import { CREATURES } from '../data/creatures.js';

/**
 * Derive current kingdom goals from already-computed strategic facts.
 * Threat and recovery data are supplied by the turn planner to keep this module
 * deterministic and independent of pathfinding/combat simulation.
 */
export function createKingdomDevelopmentContext({
  recoveryTownIds = [],
  townThreats = {},
  expeditionActive = false,
  ownTownCount = 0,
  ownHeroCount = 0
} = {}) {
  const recoveringTownIds = new Set([...recoveryTownIds].map(String));
  const threats = Object.fromEntries(Object.entries(townThreats).map(([id, threat]) => [
    String(id),
    ['watch', 'high', 'critical'].includes(threat?.level) ? threat.level : 'safe'
  ]));
  const hasCriticalThreat = Object.values(threats).some(level => level === 'critical');
  const hasHighThreat = Object.values(threats).some(level => level === 'high');
  return Object.freeze({
    recoveringTownIds,
    threats: Object.freeze(threats),
    expeditionActive: Boolean(expeditionActive),
    ownTownCount: Math.max(0, Number(ownTownCount) || 0),
    ownHeroCount: Math.max(0, Number(ownHeroCount) || 0),
    hasCriticalThreat,
    hasHighThreat,
    hasRecovery: recoveringTownIds.size > 0
  });
}

/**
 * Score one legal construction candidate. The faction priority remains its
 * baseline ordering; strategic goals can move military support ahead of economy.
 * @param {{town:any,building:any,priorityIndex:number,context:ReturnType<typeof createKingdomDevelopmentContext>}} input
 */
export function scoreKingdomDevelopmentBuilding({ town, building, priorityIndex, context }) {
  if (!building || !context || !Number.isFinite(priorityIndex)) return 0;
  const baseline = Math.max(30, 100 - Math.max(0, priorityIndex) * 5);
  const townId = String(town?.id ?? '');
  const threat = context.threats[townId] ?? 'safe';
  const recovering = context.hasRecovery;
  const isDwelling = Boolean(building.creatureId);
  const isFortification = building.id === 'fort' || building.id === 'citadel';
  const isIncome = Number(building.goldIncome) > 0;
  const creature = building.creatureId ? CREATURES[building.creatureId] : null;
  // A dwelling is an immediate unlock and a recurring weekly production source.
  // Count production capacity once; future recruit strength is not added again.
  const productionBonus = creature
    ? Math.min(24, creature.growth * (
      creature.attack + creature.defense + creature.minDmg + creature.maxDmg + creature.speed
    ) / 12)
    : 0;
  const currentGoldIncome = town?.buildings?.capitol ? 4000
    : town?.buildings?.city_hall ? 2000
      : town?.buildings?.town_hall ? 1000 : 500;
  // Value the incremental daily income over a short payback horizon, but do not
  // let economy upgrades crowd out urgent defense or lost-town recovery.
  // Income upgrades are useful, but their long-term value must not
  // overwhelm immediately available creature production. Keep the bonus
  // bounded so military dwellings can win the shared resource allocator.
  const incomeBonus = isIncome && !context.hasRecovery
    && !context.hasHighThreat && !context.hasCriticalThreat
    ? Math.min(30, Math.max(0, Number(building.goldIncome) - currentGoldIncome) * 0.2)
    : 0;
  let multiplier = 1;

  if (threat === 'critical') {
    if (isFortification) multiplier = 2.1;
    else if (isDwelling) multiplier = 1.7;
    else if (isIncome) multiplier = 0.65;
  } else if (threat === 'high') {
    if (isFortification) multiplier = 1.9;
    else if (isDwelling) multiplier = 1.55;
    else if (isIncome) multiplier = 0.8;
  } else if (recovering) {
    if (isDwelling) multiplier = 1.9;
    else if (isFortification) multiplier = 1.35;
    else if (isIncome) multiplier = 0.85;
  } else if (context.expeditionActive) {
    if (isDwelling) multiplier = 1.25;
    else if (isIncome) multiplier = 1.05;
  } else if (isIncome) {
    multiplier = 1.2;
  }

  // With several towns, maintain a baseline military production pipeline even
  // when no single town is currently under attack.
  if (isDwelling && context.ownTownCount > 1 && multiplier === 1) multiplier = 1.1;
  return Math.round(baseline * multiplier + productionBonus + incomeBonus);
}

/** Map a building to the strategic domain it primarily supports. */
export function getKingdomBuildingCategory(building) {
  if (building?.creatureId) return AI_STRATEGIC_CATEGORIES.RECRUITMENT;
  if (building?.id === 'fort' || building?.id === 'citadel') return AI_STRATEGIC_CATEGORIES.DEFENSE;
  if (Number(building?.goldIncome) > 0) return AI_STRATEGIC_CATEGORIES.ECONOMY;
  return AI_STRATEGIC_CATEGORIES.DEVELOPMENT;
}

/**
 * Build a deterministic, affordable candidate list across all owned towns.
 * Affordability/legality must still be rechecked by canBuild/buildStructure
 * immediately before execution because earlier actions share and spend the pool.
 */
export function rankKingdomBuildingCandidates({ towns, prioritiesByTown, buildings, context }) {
  const candidates = [];
  for (const town of towns ?? []) {
    if (!town || town.builtToday) continue;
    const priorities = prioritiesByTown?.[String(town.id)] ?? [];
    priorities.forEach((id, priorityIndex) => {
      const building = buildings?.[id];
      if (!building || town.buildings?.[id]) return;
      const threat = context?.threats?.[String(town.id)] ?? 'safe';
      const isFortification = building.id === 'fort' || building.id === 'citadel';
      const isDwelling = Boolean(building.creatureId);
      const allocationMultiplier = threat === 'critical' && isFortification ? 5
        : threat === 'high' && isFortification ? 2.5
          : context?.hasRecovery && isDwelling ? 1.5 : 1;
      candidates.push({
        town,
        buildingId: id,
        building,
        priorityIndex,
        category: getKingdomBuildingCategory(building),
        allocationMultiplier,
        score: scoreKingdomDevelopmentBuilding({ town, building, priorityIndex, context })
      });
    });
  }
  return candidates.sort((a, b) =>
    b.score - a.score
    || a.priorityIndex - b.priorityIndex
    || String(a.town.id).localeCompare(String(b.town.id))
    || a.buildingId.localeCompare(b.buildingId)
  );
}

/** Return the bounded urgency factor for kingdom development needs. */
export function getKingdomGoalUrgency(context, townId) {
  if (!context) return 1;
  const threat = context.threats[String(townId)] ?? 'safe';
  if (threat === 'critical') return 2;
  if (threat === 'high') return 1.7;
  if (context.recoveringTownIds.has(String(townId))) return 1.6;
  if (context.expeditionActive) return 1.2;
  return 1;
}
/** Two deliberately broad combat categories; ranged includes every distance attack type. */
export const AI_CREATURE_COMBAT_CATEGORIES = Object.freeze({
  RANGED: 'ranged',
  MELEE: 'melee'
});

/** Classify from the combat capability, never from localized creature names. */
export function getCreatureCombatCategory(creature) {
  return creature?.ranged === true
    ? AI_CREATURE_COMBAT_CATEGORIES.RANGED
    : AI_CREATURE_COMBAT_CATEGORIES.MELEE;
}

/** Use the same per-creature combat-strength proxy as strategic army scoring. */
export function getArmyCombatStrengthByCategory(army) {
  const totals = { ranged: 0, melee: 0 };
  for (const stack of army ?? []) {
    if (!stack || !(stack.count > 0)) continue;
    const creature = CREATURES[stack.creatureId];
    if (!creature) continue;
    const category = getCreatureCombatCategory(creature);
    const strength = Math.max(0,
      Number(creature.attack) + Number(creature.defense)
      + Number(creature.minDmg) + Number(creature.maxDmg)
    );
    totals[category] += strength * stack.count;
  }
  return totals;
}

/**
 * Gently prefer the underrepresented half of the army. The 1:1 target is
 * measured by combat strength, not creature count; the multiplier is bounded
 * so composition never outweighs unit quality and affordability.
 */
export function getRecruitmentCompositionMultiplier({ creature, count, army } = {}) {
  if (!creature || !(count > 0)) return 1;
  const current = getArmyCombatStrengthByCategory(army);
  const total = current.ranged + current.melee;
  if (total <= 0) return 1;
  const category = getCreatureCombatCategory(creature);
  const share = current[category] / total;
  const deficit = Math.max(0, 0.5 - share);
  const excess = Math.max(0, share - 0.5);
  return Math.max(0.8, Math.min(1.4, 1 + deficit * 0.8 - excess * 0.4));
}

/**
 * Strategic value of recruiting one available creature stack. Tactical defense
 * gains are evaluated separately by the combat simulator; this score guides
 * ordinary development recruitment between the hero and town garrison.
 * @param {{creature:any,count:number,context:ReturnType<typeof createKingdomDevelopmentContext>,townId:string|number,destination?:'hero'|'garrison'}} input
 */
export function scoreKingdomRecruitment({
  creature, count, context, townId, destination = 'garrison', army = null
}) {
  if (!creature || !Number.isFinite(count) || count <= 0) return 0;
  const strength = Math.max(0,
    Number(creature.attack) + Number(creature.defense)
    + Number(creature.minDmg) + Number(creature.maxDmg) + Number(creature.speed)
  );
  const weightedCost = Object.entries(creature.cost ?? {}).reduce((sum, [resource, amount]) => {
    const weight = resource === 'gold' ? 1
      : resource === 'wood' || resource === 'ore' ? 250 : 500;
    return sum + Math.max(0, Number(amount) || 0) * weight * count;
  }, 0);
  let multiplier = 1;
  const id = String(townId);
  const threat = context?.threats[id] ?? 'safe';
  const recovering = context?.hasRecovery ?? false;

  if (destination === 'garrison' && (threat === 'critical' || threat === 'high')) {
    multiplier = threat === 'critical' ? 2 : 1.6;
  } else if (destination === 'garrison' && threat === 'watch') {
    multiplier = 1.35;
  } else if (recovering) {
    multiplier = destination === 'hero' ? 1.5 : 1.6;
  } else if (context?.expeditionActive) {
    multiplier = destination === 'hero' ? 1.25 : 1.1;
  }
  const compositionMultiplier = getRecruitmentCompositionMultiplier({ creature, count, army });
  return Math.round((strength * count / Math.max(1, weightedCost)) * multiplier * compositionMultiplier * 1000);
}


const DEFAULT_RESOURCE_WEIGHTS = Object.freeze({
  gold: 1, wood: 250, ore: 250, mercury: 500, crystal: 500, gems: 500
});

/**
 * Compare construction and recruitment against the same kingdom resource pool.
 * Recruitment scores are already strength-per-weighted-cost values; construction
 * scores are converted to the same efficiency scale using their real building cost.
 * @param {{buildingCandidates?:any[],recruitmentCandidates?:any[],resourceWeights?:Record<string,number>}} input
 */
export function rankKingdomDevelopmentActions({
  buildingCandidates = [],
  recruitmentCandidates = [],
  resourceWeights = {}
} = {}) {
  const weights = { ...DEFAULT_RESOURCE_WEIGHTS, ...resourceWeights };
  const actions = [];

  for (const candidate of buildingCandidates) {
    const weightedCost = Object.entries(candidate.building?.cost ?? {})
      .reduce((sum, [resource, amount]) => sum
        + Math.max(0, Number(amount) || 0) * Math.max(0, Number(weights[resource]) || 0), 0);
    const strategicValue = Math.max(0, Number(candidate.score) || 0);
    actions.push({
      ...candidate,
      kind: 'building',
      weightedCost,
      utility: strategicValue * Math.max(0, Number(candidate.allocationMultiplier) || 1) * 1000 / Math.max(1, weightedCost)
    });
  }

  for (const candidate of recruitmentCandidates) {
    actions.push({
      ...candidate,
      kind: 'recruitment',
      weightedCost: Object.entries(candidate.creature?.cost ?? {})
        .reduce((sum, [resource, amount]) => sum
          + Math.max(0, Number(amount) || 0) * Math.max(0, Number(weights[resource]) || 0)
            * Math.max(0, Number(candidate.count) || 0), 0),
      utility: Math.max(0, Number(candidate.score) || 0)
    });
  }

  return actions.sort((a, b) =>
    b.utility - a.utility
    || (a.kind === b.kind ? 0 : a.kind === 'building' ? -1 : 1)
    || (a.priorityIndex ?? Number.MAX_SAFE_INTEGER) - (b.priorityIndex ?? Number.MAX_SAFE_INTEGER)
    || String(a.town?.id ?? '').localeCompare(String(b.town?.id ?? ''))
    || String(a.buildingId ?? a.creatureId ?? '').localeCompare(String(b.buildingId ?? b.creatureId ?? ''))
  );
}
