import test from 'node:test';
import assert from 'node:assert/strict';
import { runAiTurn, runAiTurnAnimated, chooseObjective } from '../src/core/ai-player.js';
import { assessTownThreat } from '../src/core/ai-town-defense.js';
import { findPath } from '../src/core/pathfinding.js';
import { getAdventureBlockers } from '../src/core/adventure.js';
import { createHero, createTown, createResourcePool, createCreatureStack, createTileMap } from '../src/data/types.js';
import { CREATURES } from '../src/data/creatures.js';
import { FACTIONS } from '../src/data/factions.js';
import { getSurvivingAttackerStacks, getSurvivingDefenderStacks, runToEnd } from '../src/core/combat.js';
import { setTownExcursionReturn } from '../src/core/ai-task-persistence.js';
import { createAiGlobalTaskPlan } from '../src/core/ai-global-task-planner.js';
import { findSafeTownExcursionRoute } from '../src/core/ai-route-value.js';
import { updateAiTownRecoveryState, getAiTownRecoveryRecords } from '../src/core/ai-town-recovery.js';

function resolveAiBattle(step) {
  const outcome = runToEnd(step.battle);
  return {
    ...outcome,
    survivors: getSurvivingAttackerStacks(step.battle),
    defenderSurvivors: getSurvivingDefenderStacks(step.battle)
  };
}

function fixture() {
  const map = createTileMap(8, 5, 0);
  const aiHero = createHero({ id: 'ai-hero', owner: 1, name: 'AI', x: 1, y: 2, attack: 10, defense: 10 });
  aiHero.movementPoints = 1500;
  aiHero.army[0] = createCreatureStack('spearman', 100, CR¶»§q«^