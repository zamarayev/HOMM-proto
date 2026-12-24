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
 * Score one legal construc¶»§q«^