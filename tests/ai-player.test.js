import test from 'node:test';
import assert from 'node:assert/strict';
import { runAiTurn, runAiTurnAnimated, chooseObjective } from '../src/core/ai-player.js';
import { assessTownThreat } from '../src/core/ai-town-defense.js';
import { updateAiTownSurveillance, getStrategicCounterattackBonus } from '../src/core/ai-town-surveillance.js';
import { findPath } from '../src/core/pathfinding.js';
import { getAdventureBlockers } from '../src/core/adventure.js';
import { createHero, createTown, createResourcePool, createCreatureStack, createTileMap } from '../src/data/types.js';
import { CREATURES } from '../src/data/creatures.js';
import { FACTIONS } from '../src/data/factions.js';
import { getSurvivingAttackerStacks, getSurvivingDefenderStacks, runToEnd } from '../src/core/combat.js';
import { setTownExcursionReturn } from '../src/core/ai-task-persistence.js';
import { createAiGlobalTaskPlan } from '../src/core/ai-global-task-planner.js';
import { AI_TOWN_EXCURSION_MAX_GARRISON_ATTACK_WIN_RATE, findSafeTownExcursionRoute } from '../src/core/ai-route-value.js';
import { updateAiTownRecoveryState, getAiTownRecoveryRecords } from '../src/core/ai-town-recovery.js';
import { chooseForcedTownAssaultTarget } from '../src/core/ai-force-concentration.js';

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
  aiHero.army[0] = createCreatureStack('spearman', 100, CREATURES.spearman.hp);
  const humanHero = createHero({ id: 'human-hero', owner: 0, name: 'Human', x: 1, y: 1, attack: 2, defense: 2 });
  humanHero.movementPoints = 1500;
  humanHero.army[0] = createCreatureStack('spearman', 5, CREATURES.spearman.hp);
  const aiTown = createTown({ id: 'ai-town', owner: 1, name: 'AI town', faction: 'castle', x: 1, y: 2,
    buildings: { village_hall: true }, dwellings: { spearman: 10 } });
  return {
    day: 1, currentPlayer: 1,
    players: [
      { id: 0, isAI: false, resources: createResourcePool({ gold: 100 }) },
      { id: 1, isAI: true, resources: createResourcePool({ gold: 10000, wood: 20, ore: 20 }) }
    ],
    heroes: [humanHero, aiHero], towns: [aiTown], map
  };
}

test('AI turn ignores a human player id', () => {
  const state = fixture();
  const before = structuredClone(state);
  const result = runAiTurn(state, 0);
  assert.equal(result.moved, 0);
  assert.deepEqual(state, before);
});

test('AI builds the next affordable town hall upgrade', () => {
  const state = fixture();
  const result = runAiTurn(state, 1);
  assert.deepEqual(result.built, ['ai-town:town_hall']);
  assert.equal(state.towns[0].buildings.town_hall, true);
  assert.equal(state.players[1].resources.gold, 6900);
});

test('AI recruits its strongest available dwelling stack when hero is in town', () => {
  const state = fixture();
  // Keep this economy test isolated from the separate AI hero-combat behavior.
  state.heroes = state.heroes.filter(hero => hero.id === 'ai-hero');
  state.towns[0].buildings.town_hall = true;
  state.towns[0].buildings.dwelling_spearman = true;
  const result = runAiTurn(state, 1);
  assert.equal(result.recruited.length, 1);
  assert.match(result.recruited[0], /^ai-town:spearmanx10$/);
  assert.equal(state.heroes.find(hero => hero.id === 'ai-hero').army[0].count, 110);
  assert.equal(state.towns[0].dwellings.spearman, 0);
});

test('AI keeps recruited creatures in town garrison when stationed hero has seven different stacks', () => {
  const state = fixture();
  state.heroes = state.heroes.filter(hero => hero.id === 'ai-hero');
  const hero = state.heroes[0];
  const otherCreatureIds = Object.keys(CREATURES).filter(id => id !== 'spearman');
  assert.equal(otherCreatureIds.length, 7);
  hero.army = otherCreatureIds.map(id => createCreatureStack(id, 1, CREATURES[id].hp));
  state.towns[0].buildings.town_hall = true;
  state.towns[0].buildings.dwelling_spearman = true;
  const result = runAiTurn(state, 1);
  assert.deepEqual(result.recruited, ['ai-town:spearmanx10']);
  assert.equal(hero.army.length, 7);
  assert.equal(hero.army.some(stack => stack?.creatureId === 'spearman'), false);
  assert.equal(state.towns[0].garrison.some(stack => stack?.creatureId === 'spearman' && stack.count === 10), true);
  assert.equal(state.towns[0].dwellings.spearman, 0);
});
test('AI moves toward and collects a reachable resource for its own player', () => {
  const state = fixture();
  // Keep this objective-scoring test isolated from the separate town-defense behavior.
  state.heroes = state.heroes.filter(hero => hero.owner === 1);
  state.towns[0].x = 7;
  state.towns[0].y = 4;
  state.towns[0].buildings.dwelling_spearman = true;
  state.map.objects.push({ type: 'resource', id: 'ai-gold', x: 3, y: 2, resource: 'gold', amount: 500 });
  const result = runAiTurn(state, 1);
  assert.ok(result.moved > 0);
  assert.equal(state.players[1].resources.gold, 8000);
  assert.equal(state.map.objects.some(o => o.id === 'ai-gold'), false);
  assert.equal(state.players[0].resources.gold, 100);
});

test('AI captures an unowned mine and leaves human assets untouched', () => {
  const state = fixture();
  state.towns[0].x = 7;
  state.towns[0].y = 4;
  state.map.objects.push({ type: 'mine', id: 'ai-ore-mine', x: 3, y: 2, resource: 'ore', owner: null, dailyIncome: 1 });
  const result = runAiTurn(state, 1);
  assert.equal(state.map.objects.find(o => o.id === 'ai-ore-mine').owner, 1);
  assert.equal(result.captured, 1);
  assert.equal(state.players[0].resources.gold, 100);
});

test('AI does not divert a hero to defend an owned mine; it continues normal objectives', () => {
  const state = fixture();
  const hero = state.heroes.find(entry => entry.id === 'ai-hero');
  state.heroes = state.heroes.filter(entry => entry.id !== 'human-hero');
  state.towns[0].x = 7;
  state.towns[0].y = 4;
  hero.movementPoints = 1500;
  hero.movementMax = 3000;

  state.map.objects.push(
    { type: 'mine', id: 'owned-ore-mine', x: 5, y: 2, resource: 'ore', owner: 1, dailyIncome: 1 },
    { type: 'resource', id: 'routine-gold', x: 1, y: 1, resource: 'gold', amount: 500 }
  );
  const enemy = createHero({
    id: 'mine-threat', owner: 0, name: 'Mine threat', x: 3, y: 2,
    attack: 2, defense: 2, movementPoints: 0, movementMax: 1000
  });
  enemy.army[0] = createCreatureStack('spearman', 5, CREATURES.spearman.hp);
  state.heroes.push(enemy);

  const result = runAiTurn(state, 1);

  assert.ok(result.moved > 0);
  assert.equal(state.map.objects.some(object => object.id === 'owned-ore-mine' && object.owner === 1), true);
  assert.equal(state.map.objects.some(object => object.id === 'routine-gold'), false,
    'the hero should continue its ordinary nearby economic objective');
  assert.ok(hero.y < 2, 'the hero should move toward the resource, not back toward the owned mine');
});

test('AI avoids an independent monster below the shared win threshold and continues its route', () => {
  const state = fixture();
  const hero = state.heroes.find(entry => entry.id === 'ai-hero');
  state.heroes = [hero];
  hero.army[0] = createCreatureStack('spearman', 1, CREATURES.spearman.hp);
  state.towns[0].x = 7;
  state.towns[0].y = 4;
  state.map.objects.push(
    { type: 'monster', id: 'dangerous-independent-guard', x: 2, y: 2, creatureId: 'spearman', count: 500 },
    { type: 'resource', id: 'safe-route-resource', x: 1, y: 3, resource: 'gold', amount: 500 }
  );

  const target = chooseObjective(state, hero, 1);

  assert.equal(target?.id, 'safe-route-resource',
    'a low-probability independent battle must not displace a reachable safe objective');
});

test('AI auto-resolves a weak neutral encounter and removes the defeated monster', () => {
  const state = fixture();
  state.towns[0].x = 7;
  state.towns[0].y = 4;
  state.map.objects.push({ type: 'monster', id: 'weak-guard', x: 2, y: 2, creatureId: 'spearman', count: 1 });
  state.map.objects.push({ type: 'resource', id: 'beyond-guard', x: 3, y: 2, resource: 'gold', amount: 100 });
  const result = runAiTurn(state, 1);
  assert.equal(result.battles, 1);
  assert.equal(state.map.objects.some(o => o.id === 'weak-guard'), false);
  assert.ok(state.heroes[1].army.some(s => s && s.count > 0));
});

import { endDayCycle, visitTile } from '../src/core/adventure.js';
import { endTurn } from '../src/core/turn-system.js';
import { createDemoMap, createDemoHero2, createDemoAiHero, createDemoTown2, ensureDemoCpB1Entities, HERO2_START, TOWN2_POS } from '../src/data/mapgen.js';

test('end-day cycle invokes AI turn before advancing to the next day', () => {
  const state = fixture();
  state.currentPlayer = 0;
  let called = 0;
  const events = endDayCycle(state, endTurn, (current, player, index) => {
    if (!player?.isAI) return [];
    called++;
    return [{ type: 'ai_turn', player: player.id ?? index, summary: runAiTurn(current, player.id ?? index) }];
  });
  assert.equal(called, 1);
  assert.equal(events.filter(e => e.type === 'ai_turn').length, 1);
  assert.equal(state.currentPlayer, 0);
  assert.equal(state.day, 2);
});

test('legacy second hero remains Nastenka on the player side while the new Vargard is AI', () => {
  const state = {
    day: 1, currentPlayer: 0,
    players: [{ id: 0, resources: createResourcePool({ gold: 10000, wood: 20, ore: 20 }) }],
    heroes: [createHero({ id: 'h1', name: 'Human', x: 3, y: 3 }), createDemoHero2()],
    towns: [createTown({ id: 't1', name: 'Human town', x: 24, y: 16 }), Object.assign(createDemoTown2(), { owner: 0 })],
    map: createDemoMap()
  };
  ensureDemoCpB1Entities(state);
  assert.equal(state.heroes[1].id, 'h2-demo-nastenka');
  assert.equal(state.heroes[1].name, 'Настенька');
  assert.equal(state.heroes[1].owner, 0);
  assert.equal(state.heroes.some(h => h.id === 'h3-demo-vargard' && h.owner === 1), true);
  assert.equal(state.towns[1].owner, 1);
});

test('progressed save restores the legacy Nastenka identity and adds a separate AI hero', () => {
  const state = {
    day: 2, currentPlayer: 0,
    heroes: [createHero({ id: 'human', name: 'Human', x: 3, y: 3 }), createDemoHero2()],
    towns: [createTown({ id: 't1', name: 'Human town', x: 24, y: 16 }), Object.assign(createDemoTown2(), { owner: 0 })],
    map: createDemoMap()
  };
  ensureDemoCpB1Entities(state);
  assert.equal(state.heroes[1].name, 'Настенька');
  assert.equal(state.heroes[1].gender, 'female');
  assert.equal(state.heroes[1].owner, 0);
  assert.equal(state.heroes.some(h => h.id === 'h3-demo-vargard' && h.owner === 1), true);
  assert.equal(state.towns[1].owner, 0);
});

test('day-one save with player progress does not migrate demo ownership', () => {
  const state = {
    day: 1, currentPlayer: 0,
    players: [{ id: 0, resources: createResourcePool({ gold: 9000, wood: 20, ore: 20 }) }],
    heroes: [createHero({ id: 'h1', name: 'Human', x: 3, y: 3 }), createDemoHero2()],
    towns: [createTown({ id: 't1', name: 'Human town', x: 24, y: 16 }), Object.assign(createDemoTown2(), { owner: 0 })],
    map: createDemoMap()
  };
  ensureDemoCpB1Entities(state);
  assert.equal(state.heroes[1].owner, 0);
  assert.equal(state.towns[1].owner, 0);
});


test('new demo factions have distinct player and AI hero identities', () => {
  const n = createDemoHero2();
  const v = createDemoAiHero();
  assert.equal(n.id, 'h2-demo-nastenka');
  assert.equal(n.name, 'Настенька');
  assert.equal(n.owner, 0);
  assert.equal(n.gender, 'female');
  assert.equal(v.id, 'h3-demo-vargard');
  assert.equal(v.name, 'Варгард');
  assert.equal(v.owner, 1);
  assert.notDeepEqual({ x: n.x, y: n.y }, { x: v.x, y: v.y });
});


test('AI attacks an enemy hero and resolves the encounter as a quick battle', () => {
  const state = fixture();
  state.towns[0].x = 7; state.towns[0].y = 4;
  state.heroes[0].x = 2; state.heroes[0].y = 2;
  state.heroes[0].army[0] = createCreatureStack('spearman', 1, CREATURES.spearman.hp);
  const result = runAiTurn(state, 1);
  assert.ok(result.battles >= 1);
  // Defeated human hero is removed from the active roster, not left empty.
  assert.equal(state.heroes.some(hero => hero.id === 'human-hero'), false);
  const survivingAiHero = state.heroes.find(hero => hero.id === 'ai-hero');
  assert.ok(survivingAiHero?.army.some(stack => stack && stack.count > 0));
});

test('AI attacks a guarded enemy town and captures it after winning the tactical battle', async () => {
  const state = fixture();
  state.towns[0].x = 7; state.towns[0].y = 4;
  state.heroes[0].x = 6; state.heroes[0].y = 4;
  const enemyTown = createTown({ id: 'human-town', owner: 0, name: 'Human Castle', x: 2, y: 2 });
  enemyTown.garrison[0] = createCreatureStack('spearman', 1, CREATURES.spearman.hp);
  state.towns.push(enemyTown);
  const seen = [];
  const result = await runAiTurnAnimated(state, 1, step => {
    seen.push(step.type);
    if (step.type === 'ai_battle') return resolveAiBattle(step);
    if (step.type !== 'ai_town_battle') return;
    return {
      winner: 'attacker',
      survivors: getSurvivingAttackerStacks(step.battle),
      defenderSurvivors: getSurvivingDefenderStacks(step.battle)
    };
  }, 0);
  assert.ok(seen.includes('ai_town_battle'));
  assert.ok(result.battles >= 1);
  assert.equal(enemyTown.owner, 1);
  assert.deepEqual(enemyTown.garrison, Array(7).fill(null));
});

test('AI pauses its turn for a player town garrison tactical defense and resumes after the result', async () => {
  const state = fixture();
  state.towns[0].x = 7;
  state.towns[0].y = 4;
  state.heroes[0].x = 7;
  state.heroes[0].y = 3;
  const humanTown = createTown({ id: 'human-town', owner: 0, name: 'Human Castle', x: 2, y: 2 });
  humanTown.garrison[0] = createCreatureStack('spearman', 20, CREATURES.spearman.hp);
  state.towns.push(humanTown);

  const seen = [];
  const result = await runAiTurnAnimated(state, 1, step => {
    seen.push(step.type);
    if (step.type === 'ai_town_battle') {
      assert.equal(step.townId, humanTown.id);
      // The AI hero attacks; the player-controlled garrison defends.
      assert.equal(step.battle.units.some(unit => unit.side === 'attacker' && unit.count === 100), true);
      assert.equal(step.battle.units.some(unit => unit.side === 'defender' && unit.count === 20), true);
      return {
        winner: 'defender',
        survivors: getSurvivingAttackerStacks(step.battle),
        defenderSurvivors: getSurvivingDefenderStacks(step.battle)
      };
    }
  }, 0);

  assert.ok(seen.includes('ai_town_battle'));
  assert.ok(seen.includes('ai_battle_result'));
  assert.equal(result.battles, 1);
  assert.equal(humanTown.owner, 0);
  assert.equal(humanTown.garrison[0].count, 20);
  const aiHero = state.heroes.find(hero => hero.id === 'ai-hero');
  assert.deepEqual(aiHero.army, Array(7).fill(null));
});

test('AI-versus-AI town garrison encounters remain quick battles', async () => {
  const state = fixture();
  state.towns[0].x = 7;
  state.towns[0].y = 4;
  state.heroes[0].x = 7;
  state.heroes[0].y = 3;
  state.players.push({ id: 2, isAI: true, resources: createResourcePool({ gold: 100 }) });
  const rivalTown = createTown({ id: 'rival-town', owner: 2, name: 'Rival AI Castle', x: 2, y: 2 });
  rivalTown.garrison[0] = createCreatureStack('spearman', 1, CREATURES.spearman.hp);
  state.towns.push(rivalTown);

  const steps = [];
  await runAiTurnAnimated(state, 1, step => {
    steps.push(step.type);
    if (step.type === 'ai_battle') return resolveAiBattle(step);
  }, 0);
  assert.equal(steps.includes('ai_town_battle'), false);
  assert.equal(steps.includes('ai_battle'), false, 'AI-vs-AI town combat must not open a tactical screen');
  assert.ok(steps.includes('ai_battle_result'), 'the automatic battle result is still recorded');
  assert.equal(rivalTown.owner, 1);
});

test('animated AI neutral encounters resolve automatically without a tactical battle step', async () => {
  const state = fixture();
  state.towns[0].x = 7;
  state.towns[0].y = 4;
  state.map.objects.push({ type: 'monster', id: 'auto-guard', x: 2, y: 2, creatureId: 'spearman', count: 1 });
  const steps = [];
  const result = await runAiTurnAnimated(state, 1, step => {
    steps.push(step.type);
    if (step.type === 'ai_battle') return resolveAiBattle(step);
  }, 0);
  assert.equal(result.battles, 1);
  assert.ok(steps.includes('ai_battle_result'));
  assert.equal(steps.includes('ai_battle'), false, 'neutral combat must not open a tactical screen');
  assert.equal(state.map.objects.some(o => o.id === 'auto-guard'), false);
  assert.ok(state.heroes[1].army.some(stack => stack && stack.count > 0));
});

test('animated AI hero encounter against a player hero yields a tactical battle for player control', async () => {
  const state = fixture();
  state.towns[0].x = 7;
  state.towns[0].y = 4;
  const humanHero = state.heroes[0];
  humanHero.x = 2;
  humanHero.y = 2;
  humanHero.army[0] = createCreatureStack('spearman', 1, CREATURES.spearman.hp);

  const steps = [];
  await runAiTurnAnimated(state, 1, step => {
    steps.push(step.type);
    if (step.type === 'ai_battle' && step.battleKind === 'hero') {
      assert.equal(step.enemyHeroId, humanHero.id);
      return resolveAiBattle(step);
    }
  }, 0);
  assert.ok(steps.includes('ai_battle'), 'player-owned hero defense must be tactical');
});

test('animated AI hero encounter against another AI hero resolves automatically', async () => {
  const state = fixture();
  state.towns[0].x = 7;
  state.towns[0].y = 4;
  state.players.push({ id: 2, isAI: true, resources: createResourcePool({ gold: 100 }) });
  const rivalHero = createHero({ id: 'rival-ai-hero', owner: 2, name: 'Rival AI', x: 2, y: 2, attack: 1, defense: 1 });
  rivalHero.army[0] = createCreatureStack('spearman', 1, CREATURES.spearman.hp);
  state.heroes = [state.heroes.find(hero => hero.id === 'ai-hero'), rivalHero];

  const steps = [];
  await runAiTurnAnimated(state, 1, step => { steps.push(step.type); }, 0);
  assert.equal(steps.includes('ai_battle'), false, 'AI-vs-AI hero combat must not open a tactical screen');
  assert.ok(steps.includes('ai_battle_result'));
  assert.equal(state.heroes.some(hero => hero.id === rivalHero.id), false);
});

test('AI defeats every hero stationed in a guarded town before fighting its garrison', async () => {
  const state = fixture();
  state.towns[0].x = 7;
  state.towns[0].y = 4;

  const firstDefender = state.heroes[0];
  firstDefender.x = 2;
  firstDefender.y = 2;
  const secondDefender = createHero({ id: 'human-hero-2', owner: 0, name: 'Second Human', x: 2, y: 2, attack: 1, defense: 1 });
  secondDefender.army[0] = createCreatureStack('spearman', 2, CREATURES.spearman.hp);
  state.heroes.push(secondDefender);

  const humanTown = createTown({ id: 'human-town', owner: 0, name: 'Human Castle', x: 2, y: 2 });
  humanTown.garrison[0] = createCreatureStack('spearman', 8, CREATURES.spearman.hp);
  state.towns.push(humanTown);

  const seen = [];
  await runAiTurnAnimated(state, 1, step => {
    seen.push(step.type + (step.battleKind ? ':' + step.battleKind : ''));
    if (step.type === 'ai_battle') return resolveAiBattle(step);
    if (step.type === 'ai_town_battle') {
      assert.equal(step.townId, humanTown.id);
      // The AI hero is the attacker; the garrison is the defender.
      assert.equal(step.battle.units.some(unit => unit.side === 'attacker' && unit.count > 8), true);
      assert.equal(step.battle.units.some(unit => unit.side === 'defender' && unit.count === 8), true);
      return {
        winner: 'attacker',
        survivors: getSurvivingAttackerStacks(step.battle),
        defenderSurvivors: getSurvivingDefenderStacks(step.battle)
      };
    }
  }, 0);

  assert.ok(seen.includes('ai_battle_result:hero'));
  assert.ok(seen.includes('ai_town_battle'));
  assert.equal(state.heroes.some(hero => hero.id === firstDefender.id), false);
  assert.equal(state.heroes.some(hero => hero.id === secondDefender.id), false);
  assert.equal(humanTown.owner, 1);
  assert.deepEqual(humanTown.garrison, Array(7).fill(null));
});

test('AI defeats a 10-spearman hero in a captured town, then opens a separate 10-spearman garrison battle', async () => {
  const state = fixture();
  state.towns[0].x = 7;
  state.towns[0].y = 4;

  const humanHero = state.heroes.find(hero => hero.owner === 0);
  humanHero.x = 2;
  humanHero.y = 2;
  humanHero.army = Array(7).fill(null);
  humanHero.army[0] = createCreatureStack('spearman', 10, CREATURES.spearman.hp);

  const aiHero = state.heroes.find(hero => hero.owner === 1);
  aiHero.x = 1;
  aiHero.y = 2;
  // This test isolates sequential hero/town combat ordering; remove the remote
  // AI town so town-defense assignment cannot become a competing strategic goal.
  state.towns = [];

  const capturedTown = createTown({ id: 'captured-town', owner: 1, name: 'Captured Town', x: 2, y: 2 });
  state.towns.push(capturedTown);
  const captureEvents = visitTile(state, humanHero);
  assert.ok(captureEvents.some(event => event.type === 'capture_town'));
  assert.equal(capturedTown.owner, 0, 'entering an unguarded enemy town must capture it for the player');
  capturedTown.garrison[0] = createCreatureStack('spearman', 10, CREATURES.spearman.hp);

  const seen = [];
  await runAiTurnAnimated(state, 1, step => {
    seen.push(step.type + (step.battleKind ? ':' + step.battleKind : ''));
    if (step.type === 'ai_battle') {
      assert.equal(step.battleKind, 'hero');
      assert.equal(step.enemyHeroId, humanHero.id, 'the AI hero battle must identify the player-owned defender');
      return resolveAiBattle(step);
    }
    if (step.type === 'ai_town_battle') {
      assert.equal(step.townId, capturedTown.id);
      // The invading AI hero attacks; the garrison is the player-controlled defender.
      assert.equal(step.battle.units.some(unit => unit.side === 'attacker' && unit.count > 10), true);
      assert.equal(step.battle.units.some(unit => unit.side === 'defender' && unit.count === 10), true);
      return {
        winner: 'defender',
        survivors: getSurvivingAttackerStacks(step.battle),
        defenderSurvivors: getSurvivingDefenderStacks(step.battle)
      };
    }
  }, 0);

  assert.ok(seen.includes('ai_battle_result:hero'), 'the first battle must be against the stationed hero');
  assert.ok(seen.includes('ai_town_battle'), 'the surviving town garrison must get its own tactical battle');
  assert.equal(state.heroes.some(hero => hero.id === humanHero.id), false, 'the defeated player hero must be removed');
  assert.equal(capturedTown.owner, 0, 'the town must remain player-owned when its garrison wins');
  assert.ok(capturedTown.garrison.some(stack => stack && stack.count > 0), 'surviving garrison must remain in the town');
  assert.ok(seen.includes('ai_battle_result:town'), 'the garrison battle result must be reported without debug diagnostics');
  assert.equal(capturedTown.owner, 0, 'the player town must remain held after a garrison victory');
  assert.ok(capturedTown.garrison.some(stack => stack && stack.count > 0), 'the surviving garrison must remain in the town');
});

test('AI attacks a hero stationed in a guarded town and then opens the garrison battle', async () => {
  const state = fixture();
  state.towns[0].x = 7;
  state.towns[0].y = 4;
  const stationedHero = state.heroes[0];
  stationedHero.x = 2;
  stationedHero.y = 2;

  const humanTown = createTown({ id: 'human-town', owner: 0, name: 'Human Castle', x: 2, y: 2 });
  humanTown.garrison[0] = createCreatureStack('spearman', 20, CREATURES.spearman.hp);
  state.towns.push(humanTown);

  let townBattleSeen = false;
  await runAiTurnAnimated(state, 1, step => {
    if (step.type === 'ai_battle') return resolveAiBattle(step);
    if (step.type !== 'ai_town_battle') return;
    townBattleSeen = true;
    assert.equal(step.townId, humanTown.id);
    return {
      winner: 'defender',
      survivors: getSurvivingAttackerStacks(step.battle),
      defenderSurvivors: getSurvivingDefenderStacks(step.battle)
    };
  }, 0);

  assert.equal(state.heroes.some(hero => hero.id === stationedHero.id), false);
  assert.equal(townBattleSeen, true);
  assert.equal(humanTown.owner, 0);
  assert.equal(humanTown.garrison[0].count, 20);
});


test('AI refuses to auto-resolve a player-owned town battle when the tactical handler returns no result', async () => {
  const state = fixture();
  state.towns[0].x = 7;
  state.towns[0].y = 4;
  state.heroes[0].x = 7;
  state.heroes[0].y = 3;
  const humanTown = createTown({ id: 'human-town-no-result', owner: 0, name: 'Protected Castle', x: 2, y: 2 });
  humanTown.garrison[0] = createCreatureStack('spearman', 20, CREATURES.spearman.hp);
  state.towns.push(humanTown);

  await assert.rejects(
    runAiTurnAnimated(state, 1, () => undefined, 0),
    /requires a tactical garrison battle result; refusing automatic resolution/
  );
  assert.equal(humanTown.owner, 0, 'missing UI result must never transfer town ownership');
  assert.equal(humanTown.garrison[0].count, 20, 'missing UI result must preserve the garrison');
});


test('AI uses the Duskhold faction registry to continue its construction priorities', () => {
  const state = fixture();
  state.heroes = [];
  const town = state.towns[0];
  town.faction = 'duskhold';
  town.buildings = {
    village_hall: true,
    town_hall: true,
    city_hall: true,
    capitol: true,
    fort: true,
    citadel: true
  };
  town.dwellings = {};
  const result = runAiTurn(state, 1);
  assert.deepEqual(result.built, ['ai-town:dwelling_duskguard']);
  assert.equal(town.dwellings.duskguard, CREATURES.duskguard.growth);
});

test('AI safely skips towns whose faction has no registered build priorities', () => {
  const state = fixture();
  state.heroes = [];
  state.towns[0].faction = 'unregistered_faction';
  const result = runAiTurn(state, 1);
  assert.deepEqual(result.built, []);
  assert.equal(state.towns[0].buildings.town_hall, undefined);
});

test('AI skips invalid faction priority IDs and continues to the next valid candidate', () => {
  const state = fixture();
  state.heroes = [];
  const original = FACTIONS.castle.ai.buildingPriority;
  try {
    FACTIONS.castle.ai.buildingPriority = ['missing_building', 'town_hall'];
    const result = runAiTurn(state, 1);
    assert.deepEqual(result.built, ['ai-town:town_hall']);
  } finally {
    FACTIONS.castle.ai.buildingPriority = original;
  }
});


test('AI shared construction rules reject a cross-faction dwelling and continue its priority list', () => {
  const state = fixture();
  state.heroes = [];
  const town = state.towns[0];
  town.faction = 'duskhold';
  town.buildings = { village_hall: true };
  const original = FACTIONS.duskhold.ai.buildingPriority;
  try {
    FACTIONS.duskhold.ai.buildingPriority = ['dwelling_spearman', 'town_hall'];
    const result = runAiTurn(state, 1);
    assert.deepEqual(result.built, ['ai-town:town_hall']);
    assert.equal(town.buildings.dwelling_spearman, undefined);
  } finally {
    FACTIONS.duskhold.ai.buildingPriority = original;
  }
});


test('AI uses the Castle faction registry to build its own first dwelling', () => {
  const state = fixture();
  state.heroes = [];
  const town = state.towns[0];
  town.buildings = {
    village_hall: true, town_hall: true, city_hall: true, capitol: true, fort: true, citadel: true
  };
  town.dwellings = {};
  const result = runAiTurn(state, 1);
  assert.deepEqual(result.built, ['ai-town:dwelling_spearman']);
  assert.equal(town.dwellings.spearman, CREATURES.spearman.growth);
  assert.equal(town.buildings.dwelling_duskguard, undefined);
});


test('AI objective selection accounts for occupied intermediate tiles', () => {
  const map = createTileMap(5, 5, 0);
  const hero = createHero({ id: 'route-hero', owner: 1, name: 'Route AI', x: 1, y: 2 });
  const state = {
    map,
    heroes: [hero],
    towns: [createTown({ id: 'own-blocker', owner: 1, name: 'Own town', faction: 'castle', x: 2, y: 2 })]
  };
  map.objects.push(
    { type: 'resource', id: 'a-detour', x: 3, y: 2, resource: 'gold', amount: 100 },
    { type: 'resource', id: 'z-direct', x: 1, y: 0, resource: 'gold', amount: 100 }
  );

  const target = chooseObjective(state, hero, 1);
  assert.equal(target.id, 'z-direct', 'the route through the occupied own-town tile must be scored as a detour');
});

test('AI objective selection still permits the selected occupied object as its endpoint', () => {
  const map = createTileMap(5, 3, 0);
  const hero = createHero({ id: 'endpoint-hero', owner: 1, name: 'Endpoint AI', x: 0, y: 1 });
  const targetObject = { type: 'resource', id: 'goal-resource', x: 2, y: 1, resource: 'gold', amount: 100 };
  const state = { map, heroes: [hero], towns: [], mapObjects: [] };
  map.objects.push(targetObject);

  const target = chooseObjective(state, hero, 1);
  assert.equal(target.id, 'goal-resource');
});


test('AI prioritizes resource piles that satisfy the next faction building deficit', () => {
  const state = fixture();
  state.towns[0].x = 7;
  state.towns[0].y = 4;
  state.towns[0].buildings.town_hall = true;
  state.players[1].resources.wood = 0;
  state.map.objects.push(
    { type: 'resource', id: 'needed-wood', x: 3, y: 2, resource: 'wood', amount: 5 },
    { type: 'resource', id: 'unneeded-gems', x: 2, y: 2, resource: 'gems', amount: 8 }
  );
  assert.equal(chooseObjective(state, state.heroes[1], 1).id, 'needed-wood');
});

test('AI values mine income and resource demand when selecting between mines', () => {
  const state = fixture();
  state.towns[0].x = 7;
  state.towns[0].y = 4;
  state.towns[0].buildings.town_hall = true;
  state.players[1].resources.wood = 0;
  state.map.objects.push(
    { type: 'mine', id: 'needed-wood-mine', x: 3, y: 2, resource: 'wood', owner: null, dailyIncome: 2 },
    { type: 'mine', id: 'gold-mine', x: 2, y: 2, resource: 'gold', owner: null, dailyIncome: 2 }
  );
  assert.equal(chooseObjective(state, state.heroes[1], 1).id, 'needed-wood-mine',
    'the mine producing a currently demanded resource should rank higher at equal income');
});

test('AI values towns by their actual daily gold income', () => {
  const state = fixture();
  state.towns[0].x = 7;
  state.towns[0].y = 4;
  state.towns.push(
    createTown({ id: 'low-income-town', owner: 0, name: 'Low income', x: 2, y: 2,
      buildings: { village_hall: true } }),
    createTown({ id: 'high-income-town', owner: 0, name: 'High income', x: 3, y: 2,
      buildings: { capitol: true } })
  );
  assert.equal(chooseObjective(state, state.heroes[1], 1).id, 'high-income-town');
});

test('AI objective scoring remains deterministic when strategic scores tie', () => {
  const state = fixture();
  // Keep the opposing hero in the fixture, but make it a remote, non-urgent threat.
  const humanHero = state.heroes.find(hero => hero.owner === 0);
  humanHero.movementPoints = 0;
  humanHero.movementMax = 1;
  state.towns[0].x = 7;
  state.towns[0].y = 4;
  state.map.objects.push(
    { type: 'resource', id: 'a-resource', x: 3, y: 2, resource: 'gold', amount: 100 },
    { type: 'resource', id: 'z-resource', x: 3, y: 2, resource: 'gold', amount: 100 }
  );
  assert.equal(chooseObjective(state, state.heroes[1], 1).id, 'a-resource');
});


test('AI reinforces its town garrison for a weak one-turn Watch threat before hero recruitment', () => {
  const state = fixture();
  const town = state.towns[0];
  const defender = state.heroes.find(hero => hero.id === 'ai-hero');
  const enemy = state.heroes.find(hero => hero.id === 'human-hero');
  town.builtToday = true;
  town.buildings = Object.fromEntries(FACTIONS.castle.ai.buildingPriority.map(id => [id, true]));
  town.dwellings = { spearman: 10 };
  defender.army[0] = createCreatureStack('spearman', 100, CREATURES.spearman.hp);
  defender.attack = 10;
  defender.defense = 10;
  enemy.x = town.x;
  enemy.y = town.y - 1;
  enemy.movementPoints = 0;
  enemy.movementMax = 1500;
  enemy.attack = 0;
  enemy.defense = 0;
  enemy.army[0] = createCreatureStack('spearman', 12, CREATURES.spearman.hp);
  state.players[1].resources = createResourcePool({ gold: 10000, wood: 100, ore: 100 });

  const threat = assessTownThreat(state, town, 1);
  assert.equal(threat.threats[0].arrivalTurns, 1);
  assert.equal(threat.level, 'watch');

  const result = runAiTurn(state, 1);

  assert.equal(result.recruited.length, 1);
  assert.match(result.recruited[0], /^ai-town:spearmanx/);
  assert.ok(town.garrison.some(stack => stack?.creatureId === 'spearman' && stack.count > 0),
    'the defensive purchase must remain in the town garrison');
  assert.equal(defender.army[0].count, 100,
    'the defensive purchase must not be transferred into the stationed hero');
});

test('AI starts building a garrison for a stationed hero when a Watch threat is two turns away', () => {
  const state = fixture();
  const town = state.towns[0];
  const defender = state.heroes.find(hero => hero.id === 'ai-hero');
  const enemy = state.heroes.find(hero => hero.id === 'human-hero');
  town.builtToday = true;
  town.buildings = Object.fromEntries(FACTIONS.castle.ai.buildingPriority.map(id => [id, true]));
  town.dwellings = { spearman: 10 };
  defender.army[0] = createCreatureStack('spearman', 100, CREATURES.spearman.hp);
  defender.attack = 10;
  defender.defense = 10;
  enemy.x = town.x + 2;
  enemy.y = town.y;
  enemy.movementPoints = 0;
  const enemyPath = findPath(state.map, { x: enemy.x, y: enemy.y }, town,
    getAdventureBlockers(state, enemy));
  assert.ok(enemyPath);
  enemy.movementMax = Math.ceil(enemyPath.total / 2);
  enemy.attack = 0;
  enemy.defense = 0;
  enemy.army[0] = createCreatureStack('spearman', 12, CREATURES.spearman.hp);
  state.players[1].resources = createResourcePool({ gold: 10000, wood: 100, ore: 100 });

  const threat = assessTownThreat(state, town, 1);
  assert.equal(threat.threats[0].arrivalTurns, 2);
  assert.equal(threat.level, 'watch');

  const result = runAiTurn(state, 1);

  assert.ok(result.recruited.some(entry => /^ai-town:spearmanx/.test(entry)),
    'the AI should invest in the town garrison instead of relying only on its stationed hero');
  assert.ok(town.garrison.some(stack => stack?.creatureId === 'spearman' && stack.count > 0),
    'the defensive purchase must remain in the garrison');
  assert.ok(defender.x !== town.x || defender.y !== town.y,
    'after preparing the garrison, the hero should remain free to resume its expedition');
});

test('AI autonomously reinforces a critical town garrison without a stationed hero', () => {
  const state = fixture();
  const town = state.towns[0];
  town.x = 3; town.y = 2;
  town.buildings = { village_hall: true, town_hall: true };
  town.builtToday = true;
  town.dwellings = { spearman: 10 };
  state.heroes = [];
  const enemy = createHero({ id: 'near-enemy', owner: 0, name: 'Enemy', x: 2, y: 2, attack: 0, defense: 0 });
  enemy.army[0] = createCreatureStack('spearman', 1, CREATURES.spearman.hp);
  state.heroes.push(enemy);
  state.players[1].resources = createResourcePool({ gold: 1000, wood: 10, ore: 10 });

  const result = runAiTurn(state, 1);

  assert.ok(result.recruited.length >= 1);
  assert.ok(result.recruited.every(entry => /^ai-town:spearmanx/.test(entry)));
  assert.ok(town.garrison.some(stack => stack?.creatureId === 'spearman' && stack.count > 0));
  assert.equal(town.dwellings.spearman < 10, true);
});

test('AI purchases available creatures into a safe town garrison during an active expedition', () => {
  const state = fixture();
  const hero = state.heroes.find(entry => entry.id === 'ai-hero');
  hero.x = 4;
  hero.y = 2;
  const town = state.towns[0];
  town.builtToday = true;
  town.buildings = { village_hall: true, town_hall: true };
  town.dwellings = { spearman: 10 };
  const plan = createAiGlobalTaskPlan([hero], { state, playerId: 1, day: 1 });
  assert.equal(plan.claim({
    heroId: hero.id, taskType: 'objective', targetId: 'long-term-expedition',
    metadata: { objectiveType: 'mine' }
  }), true);

  const result = runAiTurn(state, 1);

  assert.equal(result.recruited.length, 1);
  assert.match(result.recruited[0], /^ai-town:spearmanx/);
  assert.ok(town.garrison.some(stack => stack?.creatureId === 'spearman' && stack.count > 0),
    'available units should accumulate in the owned town while its hero continues a strategic expedition');
  assert.equal(town.dwellings.spearman < 10, true);
});

test('High town threat preserves the reserve for the next faction-priority building', () => {
  const state = fixture();
  const town = state.towns[0];
  town.x = 3; town.y = 2;
  town.builtToday = true;
  town.buildings = { village_hall: true, town_hall: true };
  town.dwellings = { spearman: 10 };
  state.heroes = [];
  const enemy = createHero({ id: 'approaching-enemy', owner: 0, name: 'Enemy', x: 2, y: 2, attack: 0, defense: 0 });
  enemy.movementPoints = 0;
  enemy.army[0] = createCreatureStack('spearman', 1, CREATURES.spearman.hp);
  state.heroes.push(enemy);
  state.players[1].resources = createResourcePool({ gold: 1000, wood: 10, ore: 10 });

  const result = runAiTurn(state, 1);

  assert.deepEqual(result.recruited, []);
  assert.equal(town.dwellings.spearman, 10);
  assert.deepEqual(town.garrison, Array(7).fill(null));
  assert.equal(state.players[1].resources.gold, 1000);
});

test('Critical threat may release only the configured half of the strategic reserve', () => {
  const state = fixture();
  const town = state.towns[0];
  town.x = 3; town.y = 2;
  town.builtToday = true;
  town.buildings = { village_hall: true, town_hall: true };
  town.dwellings = { spearman: 10 };
  state.heroes = [];
  const enemy = createHero({ id: 'critical-enemy', owner: 0, name: 'Enemy', x: 2, y: 2, attack: 0, defense: 0 });
  enemy.army[0] = createCreatureStack('spearman', 1, CREATURES.spearman.hp);
  state.heroes.push(enemy);
  state.players[1].resources = createResourcePool({ gold: 1000, wood: 10, ore: 10 });

  const result = runAiTurn(state, 1);

  assert.ok(result.recruited.length >= 1);
  assert.equal(state.players[1].resources.gold >= 500, true);
  assert.equal(state.players[1].resources.gold < 1000, true);
});

test('AI makes at most one hero-stationed recruitment purchase per town in one turn', () => {
  const state = fixture();
  const first = state.heroes.find(hero => hero.id === 'ai-hero');
  const second = createHero({ id: 'ai-hero-2', owner: 1, name: 'AI 2', x: first.x, y: first.y });
  second.army[0] = createCreatureStack('archer', 1, CREATURES.archer.hp);
  state.heroes = [first, second];
  state.towns[0].builtToday = true;
  state.towns[0].buildings.town_hall = true;
  state.towns[0].dwellings = { spearman: 10 };

  const result = runAiTurn(state, 1);

  assert.equal(result.recruited.length, 1);
  assert.equal(state.towns[0].dwellings.spearman, 0);
});

test('AI never discards a full town garrison to make room for emergency recruits', () => {
  const state = fixture();
  const town = state.towns[0];
  town.x = 3; town.y = 2;
  town.builtToday = true;
  town.buildings = { village_hall: true, town_hall: true };
  town.dwellings = { spearman: 10 };
  const existingIds = Object.keys(CREATURES).filter(id => id !== 'spearman').slice(0, 7);
  town.garrison = existingIds.map(id => createCreatureStack(id, 1, CREATURES[id].hp));
  const before = structuredClone(town.garrison);
  state.heroes = [];
  const enemy = createHero({ id: 'full-garrison-enemy', owner: 0, name: 'Enemy', x: 2, y: 2, attack: 0, defense: 0 });
  enemy.army[0] = createCreatureStack('spearman', 1, CREATURES.spearman.hp);
  state.heroes.push(enemy);

  const result = runAiTurn(state, 1);

  assert.deepEqual(result.recruited, []);
  assert.deepEqual(town.garrison, before);
  assert.equal(town.dwellings.spearman, 10);
});


test('AI does not recall an expeditionary hero for a one-day approach to its town', () => {
  const state = fixture();
  const defender = state.heroes.find(hero => hero.id === 'ai-hero');
  state.heroes = state.heroes.filter(hero => hero.id !== 'human-hero');
  state.towns[0].x = 4;
  state.towns[0].y = 2;
  state.towns[0].garrison = Array(7).fill(null);
  state.towns[0].dwellings = {};
  defender.x = 1;
  defender.y = 2;
  defender.movementPoints = 1500;
  const approachingEnemy = createHero({
    id: 'urgent-enemy', owner: 0, name: 'Nearby enemy', x: 3, y: 2,
    attack: 2, defense: 2, movementPoints: 0, movementMax: 500
  });
  approachingEnemy.army[0] = createCreatureStack('spearman', 30, CREATURES.spearman.hp);
  state.heroes.push(approachingEnemy);
  state.map.objects.push({ type: 'resource', id: 'routine-gold', x: 1, y: 1, resource: 'gold', amount: 500 });

  const result = runAiTurn(state, 1);

  assert.ok(result.moved > 0);
  assert.equal(state.map.objects.some(object => object.id === 'routine-gold'), false,
    'the hero should continue its own objective instead of being recalled');
  assert.notDeepEqual({ x: defender.x, y: defender.y }, { x: state.towns[0].x, y: state.towns[0].y });
});

test('AI pursues a nearby mine instead of reacting to a town threat two turns away', () => {
  const state = fixture();
  const defender = state.heroes.find(hero => hero.id === 'ai-hero');
  state.heroes = state.heroes.filter(hero => hero.id !== 'human-hero');
  const town = state.towns[0];
  town.x = 7;
  town.y = 4;
  defender.x = 5;
  defender.y = 3;
  defender.movementPoints = 1500;
  defender.movementMax = 1500;

  const distantEnemy = createHero({
    id: 'two-turn-enemy', owner: 0, name: 'Distant enemy', x: 4, y: 4,
    attack: 2, defense: 2, movementPoints: 0, movementMax: 300
  });
  const enemyPath = findPath(state.map, { x: distantEnemy.x, y: distantEnemy.y }, town, getAdventureBlockers(state, distantEnemy));
  distantEnemy.movementMax = Math.ceil(enemyPath.total / 2);
  distantEnemy.army[0] = createCreatureStack('spearman', 100, CREATURES.spearman.hp);
  state.heroes.push(distantEnemy);
  const mine = {
    type: 'mine', id: 'nearby-ore-mine', x: 5, y: 2,
    resource: 'ore', owner: null, dailyIncome: 1
  };
  state.map.objects.push(mine);

  const result = runAiTurn(state, 1);

  assert.equal(assessTownThreat(state, town, 1).level, 'watch');
  assert.equal(mine.owner, 1);
  assert.ok(result.captured > 0);
});

test('AI holds its town when a Watch threat arrives during a long expedition', () => {
  const state = fixture();
  const defender = state.heroes.find(hero => hero.id === 'ai-hero');
  state.heroes = [defender];
  const town = state.towns[0];
  town.builtToday = true;
  town.dwellings = {};
  town.garrison = Array(7).fill(null);
  defender.army[0] = createCreatureStack('spearman', 1, CREATURES.spearman.hp);
  defender.attack = 0;
  defender.defense = 0;
  defender.movementPoints = 0;
  defender.movementMax = 500;

  const enemy = createHero({
    id: 'two-turn-overwhelming-enemy', owner: 0, name: 'Overwhelming enemy',
    x: 3, y: 2, attack: 10, defense: 10, movementPoints: 0
  });
  enemy.army[0] = createCreatureStack('spearman', 500, CREATURES.spearman.hp);
  const enemyPath = findPath(state.map, { x: enemy.x, y: enemy.y }, town,
    getAdventureBlockers(state, enemy));
  assert.ok(enemyPath);
  enemy.movementMax = Math.ceil(enemyPath.total / 2);
  state.heroes.push(enemy);
  state.map.objects.push({
    type: 'mine', id: 'distant-expedition-mine', x: 7, y: 4,
    resource: 'ore', owner: null, dailyIncome: 1
  });

  const threat = assessTownThreat(state, town, 1);
  assert.equal(threat.level, 'watch');
  assert.equal(threat.threats[0].arrivalTurns, 2);

  const result = runAiTurn(state, 1);

  assert.equal(result.moved, 0);
  assert.deepEqual({ x: defender.x, y: defender.y }, { x: town.x, y: town.y });
  assert.equal(state.map.objects.find(object => object.id === 'distant-expedition-mine').owner, null);
});

test('AI keeps an offensive objective when an enemy is merely one turn from its town', () => {
  const state = fixture();
  const defender = state.heroes.find(hero => hero.id === 'ai-hero');
  state.heroes = state.heroes.filter(hero => hero.id !== 'human-hero');
  state.towns[0].garrison = Array(7).fill(null);
  state.towns[0].dwellings = {};
  defender.army[0] = createCreatureStack('spearman', 1, CREATURES.spearman.hp);
  defender.movementPoints = 800;
  const enemy = createHero({
    id: 'critical-enemy', owner: 0, name: 'Nearby enemy', x: 1, y: 1,
    attack: 2, defense: 2, movementPoints: 0
  });
  enemy.army[0] = createCreatureStack('spearman', 100, CREATURES.spearman.hp);
  const enemyPath = findPath(state.map, { x: enemy.x, y: enemy.y }, state.towns[0], getAdventureBlockers(state, enemy));
  enemy.movementMax = enemyPath.total;
  state.heroes.push(enemy);
  state.map.objects.push({ type: 'resource', id: 'economic-target', x: 7, y: 4, resource: 'gold', amount: 500 });

  const result = runAiTurn(state, 1);

  assert.ok(result.moved > 0, 'the hero should continue toward an offensive objective');
  assert.equal(state.map.objects.some(object => object.id === 'economic-target'), false);
});


test('AI uses Slice H recruitment fallback only after normal objectives are exhausted', () => {
  const state = fixture();
  const hero = state.heroes.find(entry => entry.id === 'ai-hero');
  state.heroes = [hero];
  state.towns[0].x = 7;
  state.towns[0].y = 4;
  state.towns[0].dwellings = { spearman: 10 };
  state.towns[0].buildings = Object.fromEntries(FACTIONS.castle.ai.buildingPriority.map(id => [id, true]));

  const result = runAiTurn(state, 1);
  assert.ok(result.moved > 0, 'the hero should travel to the useful recruitment town');
  assert.deepEqual(result.recruited, ['ai-town:spearmanx10']);
  assert.equal(hero.x, 7);
  assert.equal(hero.y, 4);
  assert.equal(hero.army[0].count, 110);
  assert.equal(state.towns[0].garrison.every(stack => stack === null), true);
});


test('AI prioritizes an immediately capturable mine over an undefended town approach', () => {
  const state = fixture();
  state.heroes = state.heroes.filter(hero => hero.owner === 1);
  // The mine is one step away; the town needs more movement than remains today.
  state.heroes[0].movementPoints = 100;
  state.towns[0].x = 7;
  state.towns[0].y = 4;
  const emptyTown = createTown({ id: 'empty-human-town', owner: 0, name: 'Empty Castle', x: 3, y: 2 });
  state.towns.push(emptyTown);
  state.map.objects.push({
    type: 'mine', id: 'tempting-mine', x: 2, y: 2,
    resource: 'gold', owner: null, dailyIncome: 8
  });
  assert.equal(chooseObjective(state, state.heroes[0], 1).id, 'tempting-mine',
    'a mine that can be captured this turn should beat a town that requires an approach turn');
  assert.equal(chooseObjective(state, state.heroes[0], 1, new Set(['tempting-mine'])).id, 'empty-human-town',
    'the town remains a valid fallback when the mine is already assigned to another hero');
});

test('empty town scoring does not receive an undefended-town priority bonus', async () => {
  const { scoreStrategicObjective } = await import('../src/core/ai-strategy.js');
  const state = fixture();
  const town = createTown({ id: 'test-town', owner: 0, name: 'Test', x: 4, y: 2 });
  const emptyScore = scoreStrategicObjective({
    state, candidate: { ...town, objectiveType: 'town' }, playerId: 1, pathCost: 0
  });
  const guarded = {
    ...town,
    garrison: [createCreatureStack('spearman', 1, CREATURES.spearman.hp)]
  };
  const guardedScore = scoreStrategicObjective({
    state, candidate: { ...guarded, objectiveType: 'town' }, playerId: 1, pathCost: 0
  });
  assert.equal(emptyScore, guardedScore);
});


test('AI retains its current objective through small strategic score fluctuations', () => {
  const state = fixture();
  state.heroes = state.heroes.filter(hero => hero.id === 'ai-hero');
  const hero = state.heroes[0];
  hero.x = 1;
  hero.y = 2;
  state.towns[0].buildings = { village_hall: true };
  state.towns.push(createTown({ id: 'enemy-town', owner: 0, name: 'Enemy town', x: 2, y: 2 }));
  state.map.objects.push({
    type: 'resource', id: 'distant-wood', x: 6, y: 2, resource: 'wood', amount: 10
  });

  assert.equal(chooseObjective(state, hero, 1).id, 'enemy-town',
    'the nearby town should be selected while the wood pile has low strategic value');

  // A new building deficit makes the resource more attractive, but not enough
  // to justify abandoning the already selected town.
  state.players[1].resources.wood = 0;
  assert.equal(chooseObjective(state, hero, 1).id, 'enemy-town',
    'a small score lead must not reverse the hero\'s current route');
});

test('AI switches objectives when the current target is no longer valid', () => {
  const state = fixture();
  state.heroes = state.heroes.filter(hero => hero.id === 'ai-hero');
  const hero = state.heroes[0];
  hero.x = 1;
  hero.y = 2;
  state.towns[0].buildings = { village_hall: true };
  state.towns.push(createTown({ id: 'enemy-town', owner: 0, name: 'Enemy town', x: 2, y: 2 }));
  state.map.objects.push({
    type: 'resource', id: 'near-wood', x: 1, y: 3, resource: 'wood', amount: 10
  });
  state.players[1].resources.wood = 0;

  assert.equal(chooseObjective(state, hero, 1).id, 'enemy-town');
  state.towns = state.towns.filter(town => town.id !== 'enemy-town');
  assert.equal(chooseObjective(state, hero, 1).id, 'near-wood',
    'the hero should select another reachable objective after its current target disappears');
});


test('AI does not abandon an offensive expedition merely because a strong enemy is one turn away', () => {
  const state = fixture();
  const defender = state.heroes.find(hero => hero.id === 'ai-hero');
  const town = state.towns[0];
  state.heroes = [defender];
  town.garrison = Array(7).fill(null);
  town.dwellings = {};
  town.buildings = {};
  defender.army[0] = createCreatureStack('spearman', 10, CREATURES.spearman.hp);
  defender.movementPoints = 800;
  defender.movementMax = 500;

  const enemy = createHero({
    id: 'one-turn-enemy', owner: 0, name: 'Approaching enemy', x: 1, y: 1,
    attack: 2, defense: 2, movementPoints: 0
  });
  enemy.army[0] = createCreatureStack('spearman', 500, CREATURES.spearman.hp);
  const enemyPath = findPath(state.map, { x: enemy.x, y: enemy.y }, town, getAdventureBlockers(state, enemy));
  enemy.movementMax = enemyPath.total;
  state.heroes.push(enemy);
  state.players[1].resources = createResourcePool({ gold: 0, wood: 0, ore: 0 });
  state.map.objects.push({ type: 'resource', id: 'economic-target', x: 6, y: 2, resource: 'gold', amount: 500 });

  const threat = assessTownThreat(state, town, 1);
  assert.equal(threat.level, 'high');
  assert.equal(threat.threats[0].arrivalTurns, 1);

  const result = runAiTurn(state, 1);

  assert.ok(result.moved > 0, 'the hero should keep moving toward its strategic objective');
  assert.notDeepEqual({ x: defender.x, y: defender.y }, { x: town.x, y: town.y });
  assert.equal(state.map.objects.some(object => object.id === 'economic-target'), false);
});

test('AI leaves town to pursue an objective when only a weak enemy is within one move', () => {
  const state = fixture();
  const defender = state.heroes.find(hero => hero.id === 'ai-hero');
  const town = state.towns[0];
  state.heroes = [defender];
  town.garrison = Array(7).fill(null);
  town.dwellings = {};
  town.buildings = {};
  defender.army[0] = createCreatureStack('spearman', 10, CREATURES.spearman.hp);

  const enemy = createHero({
    id: 'weak-one-turn-enemy', owner: 0, name: 'Weak approaching enemy',
    x: 1, y: 1, attack: 0, defense: 0, movementPoints: 0
  });
  enemy.army[0] = createCreatureStack('spearman', 1, CREATURES.spearman.hp);
  const enemyPath = findPath(state.map, { x: enemy.x, y: enemy.y }, town, getAdventureBlockers(state, enemy));
  assert.ok(enemyPath);
  enemy.movementMax = enemyPath.total;
  state.heroes.push(enemy);
  state.players[1].resources = createResourcePool({ gold: 0, wood: 0, ore: 0 });
  const nearbyMine = { type: 'mine', id: 'economic-target-near-town', x: 4, y: 2, resource: 'gold', owner: null, dailyIncome: 1 };
  state.map.objects.push(nearbyMine);
  const minePath = findPath(state.map, { x: defender.x, y: defender.y }, nearbyMine, getAdventureBlockers(state, defender));
  assert.ok(minePath?.total > 0);
  defender.movementPoints = minePath.total;

  const threat = assessTownThreat(state, town, 1);
  assert.equal(threat.threats[0].arrivalTurns, 1);
  assert.equal(threat.level, 'watch', 'the weak enemy is not a credible winning attacker');

  const result = runAiTurn(state, 1);

  assert.ok(result.moved > 0, 'the hero should not be pinned to town by a weak enemy');
  assert.equal(defender.x === town.x && defender.y === town.y, false);
  assert.notDeepEqual({ x: defender.x, y: defender.y }, { x: town.x, y: town.y },
    'the hero should leave town to pursue the nearby mine');
});


test('AI town assault viability stays stable across game days when armies do not change', () => {
  const state = fixture();
  const hero = state.heroes.find(entry => entry.id === 'ai-hero');
  state.heroes = [hero];
  hero.x = 1;
  hero.y = 2;
  hero.army[0] = createCreatureStack('spearman', 8, CREATURES.spearman.hp);
  state.towns[0].x = 7;
  state.towns[0].y = 4;

  const guardedTown = createTown({
    id: 'stable-human-town', owner: 0, name: 'Stable Human Town', x: 5, y: 2
  });
  guardedTown.garrison[0] = createCreatureStack('spearman', 8, CREATURES.spearman.hp);
  state.towns.push(guardedTown);
  state.map.objects.push({
    type: 'resource', id: 'nearby-resource', x: 2, y: 2, resource: 'gold', amount: 500
  });

  const selectedTargets = [];
  for (let day = 1; day <= 8; day++) {
    state.day = day;
    selectedTargets.push(chooseObjective(state, hero, 1)?.id ?? null);
  }

  assert.equal(new Set(selectedTargets).size, 1,
    'unchanged armies must not cause the AI to alternate between a town assault and an economic target');
});

test('AI rejects a guarded town as an objective when its solo assault is not viable', () => {
  const state = fixture();
  const hero = state.heroes.find(entry => entry.id === 'ai-hero');
  state.heroes = [hero];
  hero.x = 1;
  hero.y = 2;
  hero.army[0] = createCreatureStack('spearman', 1, CREATURES.spearman.hp);
  state.towns[0].x = 7;
  state.towns[0].y = 4;

  const guardedTown = createTown({
    id: 'strong-human-town', owner: 0, name: 'Strong Human Town', x: 5, y: 2
  });
  guardedTown.garrison[0] = createCreatureStack('spearman', 100, CREATURES.spearman.hp);
  state.towns.push(guardedTown);
  state.map.objects.push({
    type: 'mine', id: 'nearby-sulfur-mine', x: 2, y: 2,
    resource: 'sulfur', owner: null, dailyIncome: 1
  });

  const target = chooseObjective(state, hero, 1);
  assert.equal(target?.id, 'nearby-sulfur-mine',
    'the hero should pursue a useful alternative instead of repeatedly approaching an unwinnable town');
});

test('AI resumes the same strategic task after saving and loading between turns', () => {
  const state = fixture();
  state.heroes = state.heroes.filter(hero => hero.id === 'ai-hero');
  const hero = state.heroes[0];
  hero.movementPoints = 100;
  state.map.objects.push({
    type: 'resource', id: 'long-route-wood', x: 7, y: 2,
    resource: 'wood', amount: 10
  });

  runAiTurn(state, 1);
  const firstSnapshot = state.aiTaskSnapshots?.['1'];
  const firstTask = firstSnapshot?.tasks?.find(task => task.status === 'active');
  assert.ok(firstTask, 'the first turn should persist an active strategic task');
  assert.equal(firstTask.targetId, 'long-route-wood');

  const restored = JSON.parse(JSON.stringify(state));
  restored.day = 2;
  restored.heroes[0].movementPoints = 100;
  runAiTurn(restored, 1);

  const restoredSnapshot = restored.aiTaskSnapshots?.['1'];
  const resumedTask = restoredSnapshot?.tasks?.find(task =>
    task.id === firstTask.id && task.status === 'active');
  assert.ok(resumedTask, 'the active task should retain its identity after reload');
  assert.equal(resumedTask.targetId, firstTask.targetId);
  assert.equal(restored.aiObjectiveCommitments?.['ai-hero']?.key, 'resource:long-route-wood');
});


test('AI keeps a strategic expedition active beyond ten days while it still owns its only castle', () => {
  const state = fixture();
  state.map = createTileMap(22, 5, 0);
  state.heroes = state.heroes.filter(hero => hero.id === 'ai-hero');
  const hero = state.heroes[0];
  const town = state.towns[0];
  town.x = 1;
  town.y = 2;
  town.builtToday = true;
  town.buildings = Object.fromEntries(FACTIONS.castle.ai.buildingPriority.map(id => [id, true]));
  town.dwellings = {};
  hero.x = 1;
  hero.y = 2;
  hero.movementMax = 100;
  state.players[1].resources = createResourcePool({ gold: 0, wood: 0, ore: 0 });
  state.map.objects.push({
    type: 'resource', id: 'long-expedition-target',
    x: 21, y: 2, resource: 'gold', amount: 1000
  });

  let originalTaskId = null;
  for (let day = 1; day <= 12; day++) {
    state.day = day;
    hero.movementPoints = 100;
    runAiTurn(state, 1);
    const active = state.aiTaskSnapshots?.['1']?.tasks?.find(task =>
      task.status === 'active' && task.targetId === 'long-expedition-target');
    assert.ok(active, `the strategic task should remain active on day ${day}`);
    if (originalTaskId == null) originalTaskId = active.id;
    assert.equal(active.id, originalTaskId,
      'ordinary elapsed days must not replace or expire the strategic commitment');
    assert.equal(state.towns.filter(entry => entry.owner === 1).length, 1,
      'the AI still owns its only castle throughout the expedition');
  }

  assert.ok(hero.x > town.x, 'the hero should actively advance instead of remaining in the castle');
  assert.ok(hero.x < 21, 'the long strategic expedition should still be in progress after twelve days');
});

test('AI resumes a persisted town-excursion return after save/load', () => {
  const state = fixture();
  state.heroes = state.heroes.filter(hero => hero.id === 'ai-hero');
  const hero = state.heroes[0];
  const town = state.towns[0];
  town.x = 1;
  town.y = 2;
  hero.x = 7;
  hero.y = 2;
  hero.movementPoints = 1500;
  hero.movementMax = 1500;
  state.map.objects.push({
    type: 'mine', id: 'strategic-mine-after-excursion',
    x: 7, y: 4, resource: 'ore', owner: null, dailyIncome: 3
  });
  const taskPlan = createAiGlobalTaskPlan([hero], { state, playerId: 1, day: 1 });
  assert.equal(taskPlan.claim({
    heroId: hero.id, taskType: 'objective',
    targetId: 'strategic-mine-after-excursion', metadata: { objectiveType: 'mine' }
  }), true);
  const originalTaskId = taskPlan.getAssignment(hero.id).taskId;
  state.map.objects.push({
    type: 'resource', id: 'already-collected-excursion-gold',
    x: 7, y: 2, resource: 'gold', amount: 500
  });
  // The resource has already been collected on the outbound day.
  state.map.objects = state.map.objects.filter(object =>
    object.id !== 'already-collected-excursion-gold');
  assert.equal(setTownExcursionReturn(state, hero.id, {
    townId: town.id, resourceId: 'already-collected-excursion-gold', createdDay: 1
  }), true);

  const restored = JSON.parse(JSON.stringify(state));
  restored.day = 2;
  restored.heroes[0].movementPoints = 1500;
  runAiTurn(restored, 1);

  const restoredHero = restored.heroes[0];
  const restoredTown = restored.towns[0];
  assert.deepEqual({ x: restoredHero.x, y: restoredHero.y },
    { x: restoredTown.x, y: restoredTown.y });
  assert.equal(restored.aiTownExcursionReturns, undefined,
    'the persisted return record should clear after the hero reaches its town');
  const returnSnapshot = restored.aiTaskSnapshots?.['1'];
  const taskAfterReturn = returnSnapshot?.tasks?.find(task => task.id === originalTaskId);
  assert.equal(taskAfterReturn?.status, 'active',
    'the original strategic task must remain active during the temporary return leg');

  restored.day = 3;
  restored.heroes[0].movementPoints = 1500;
  const resumed = runAiTurn(restored, 1);
  assert.ok(resumed.moved > 0, 'the hero should resume movement after returning home');
  assert.deepEqual(
    { x: restored.heroes[0].x, y: restored.heroes[0].y },
    { x: 7, y: 4 },
    'the hero should continue toward the original strategic mine'
  );
  const resumedTask = restored.aiTaskSnapshots?.['1']?.tasks?.find(task => task.id === originalTaskId);
  assert.equal(resumedTask?.status, 'completed',
    'the original task should complete only after the hero resumes and captures its target');
  assert.equal(resumedTask?.targetId, 'strategic-mine-after-excursion');
  assert.equal(restored.map.objects.find(object => object.id === 'strategic-mine-after-excursion')?.owner, 1);
});

test('AI creates a two-day town excursion through normal route planning and resumes its strategic mine after save/load', () => {
  const state = fixture();
  state.heroes = state.heroes.filter(hero => hero.id === 'ai-hero');
  const hero = state.heroes[0];
  const town = state.towns[0];
  // A large gold deficit makes the nearby resource valuable enough to justify
  // the temporary excursion, while the mine remains the committed strategic goal.
  state.players[1].resources.gold = 0;
  town.x = 1;
  town.y = 2;
  town.garrison[0] = createCreatureStack('spearman', 1, CREATURES.spearman.hp);

  hero.x = 2;
  hero.y = 2;
  hero.movementPoints = 100;
  hero.movementMax = 1500;

  const resource = {
    type: 'resource', id: 'two-day-excursion-gold',
    x: 3, y: 2, resource: 'gold', amount: 1000
  };
  const mine = {
    type: 'mine', id: 'strategic-mine-after-normal-excursion',
    x: 5, y: 2, resource: 'ore', owner: null, dailyIncome: 1000
  };
  state.map.objects.push(resource, mine);

  // Keep the higher-value mine as the strategic commitment while the normal
  // route planner evaluates the nearby resource as a temporary town excursion.
  state.aiObjectiveCommitments = {
    'ai-hero': {
      key: 'mine:strategic-mine-after-normal-excursion',
      lastDay: 1,
      lastX: hero.x,
      lastY: hero.y,
      lastDistance: 300,
      stalledTurns: 0
    }
  };

  const blocked = getAdventureBlockers(state, hero);
  const plannedExcursion = findSafeTownExcursionRoute({ state, hero, playerId: 1, blocked });
  assert.equal(plannedExcursion?.twoDay, true,
    'the fixture should expose a safe two-day excursion through the normal route helper');

  runAiTurn(state, 1);

  assert.deepEqual({ x: hero.x, y: hero.y }, { x: 3, y: 2 },
    'the first turn should execute the outbound leg selected by normal route planning');
  assert.equal(state.map.objects.some(object => object.id === resource.id), false,
    'the resource should be collected on the outbound leg');
  assert.equal(state.aiTownExcursionReturns?.['ai-hero']?.townId, town.id,
    'normal route planning should persist the return destination');
  assert.equal(state.aiTownExcursionReturns?.['ai-hero']?.resourceId, resource.id);
  const firstTask = state.aiTaskSnapshots?.['1']?.tasks?.find(task => task.status === 'active');
  assert.ok(firstTask, 'the original strategic mine task should remain active during the excursion');
  assert.equal(firstTask.targetId, mine.id);

  // The ordinary JSON save/load path must preserve the unfinished excursion.
  const restored = JSON.parse(JSON.stringify(state));
  restored.day = 2;
  restored.heroes[0].movementPoints = 1500;
  runAiTurn(restored, 1);

  assert.deepEqual(
    { x: restored.heroes[0].x, y: restored.heroes[0].y },
    { x: town.x, y: town.y },
    'the next turn should return the hero to its owned town'
  );
  assert.equal(restored.aiTownExcursionReturns, undefined,
    'the return record should clear after reaching town');
  const taskAfterReturn = restored.aiTaskSnapshots?.['1']?.tasks?.find(task => task.id === firstTask.id);
  assert.equal(taskAfterReturn?.status, 'active',
    'the strategic mine task must survive the temporary return leg');

  restored.day = 3;
  restored.heroes[0].movementPoints = 1500;
  runAiTurn(restored, 1);

  assert.deepEqual(
    { x: restored.heroes[0].x, y: restored.heroes[0].y },
    { x: mine.x, y: mine.y },
    'the hero should resume its original strategic route after returning home'
  );
  assert.equal(restored.map.objects.find(object => object.id === mine.id)?.owner, 1,
    'the resumed strategic objective should be captured');
  const completedTask = restored.aiTaskSnapshots?.['1']?.tasks?.find(task => task.id === firstTask.id);
  assert.equal(completedTask?.status, 'completed');
});


test('AI prioritizes and recaptures a previously owned town when the assault is viable', async () => {
  const state = fixture();
  const hero = state.heroes.find(entry => entry.id === 'ai-hero');
  state.heroes = [hero];
  const lostTown = state.towns[0];
  hero.x = 1;
  hero.y = 3;
  hero.movementPoints = 1500;
  lostTown.garrison = Array(7).fill(null);
  lostTown.garrison[0] = createCreatureStack('spearman', 1, CREATURES.spearman.hp);
  updateAiTownRecoveryState(state, 1);
  lostTown.owner = 0;
  updateAiTownRecoveryState(state, 1);
  state.day = 2;
  state.map.objects.push({
    type: 'resource', id: 'nearby-recovery-distraction',
    x: 2, y: 3, resource: 'gold', amount: 500
  });

  const selected = chooseObjective(state, hero, 1);
  assert.equal(selected?.id, lostTown.id);
  assert.equal(selected?.objectiveType, 'recapture_town');

  const result = await runAiTurnAnimated(state, 1, step => {
    if (step.type === 'ai_battle') return resolveAiBattle(step);
    if (step.type === 'ai_town_battle') return resolveAiBattle(step);
  }, 0);

  assert.ok(result.battles > 0);
  assert.equal(lostTown.owner, 1);
  const recoveryTask = state.aiTaskSnapshots?.['1']?.tasks?.find(task =>
    task.metadata?.objectiveType === 'recapture_town');
  assert.equal(recoveryTask?.type, 'capture_town');
  assert.equal(recoveryTask?.status, 'completed');
  updateAiTownRecoveryState(state, 1);
  assert.deepEqual(getAiTownRecoveryRecords(state, 1), {},
    'the recovery record clears once the town is owned again');
});

test('AI does not launch an unwinnable recapture assault and can pursue another objective', () => {
  const state = fixture();
  const hero = state.heroes.find(entry => entry.id === 'ai-hero');
  state.heroes = [hero];
  hero.x = 1;
  hero.y = 3;
  const lostTown = state.towns[0];
  lostTown.garrison = Array(7).fill(null);
  lostTown.garrison[0] = createCreatureStack('spearman', 500, CREATURES.spearman.hp);
  updateAiTownRecoveryState(state, 1);
  lostTown.owner = 0;
  state.day = 2;
  state.map.objects.push({
    type: 'resource', id: 'safe-recovery-alternative',
    x: 2, y: 3, resource: 'gold', amount: 500
  });

  const selected = chooseObjective(state, hero, 1);
  assert.equal(selected?.id, 'safe-recovery-alternative');
  assert.notEqual(selected?.objectiveType, 'recapture_town');
});

test('lost-town recovery prioritizes dwelling construction and recruits a defensive garrison', () => {
  const state = fixture();
  const hero = state.heroes.find(entry => entry.id === 'ai-hero');
  state.heroes = [hero];
  const lostTown = state.towns[0];
  const outpost = createTown({
    id: 'recovery-outpost', owner: 1, name: 'Recovery Outpost',
    faction: 'castle', x: 7, y: 4, buildings: { village_hall: true },
    dwellings: {}, garrison: Array(7).fill(null)
  });
  state.towns.push(outpost);
  updateAiTownRecoveryState(state, 1);
  lostTown.owner = 0;
  lostTown.garrison = Array(7).fill(null);
  hero.x = outpost.x;
  hero.y = outpost.y;
  hero.movementPoints = 0;

  const result = runAiTurn(state, 1);

  assert.ok(result.built.includes('recovery-outpost:dwelling_spearman'));
  assert.ok(result.recruited.some(entry => entry.startsWith('recovery-outpost:spearmanx')));
  assert.ok(outpost.garrison.some(stack => stack?.creatureId === 'spearman' && stack.count > 0),
    'newly produced creatures should be recruited into the town garrison during recovery');
});

test('kingdom development prioritizes fortification for a confirmed immediate town threat', () => {
  const state = fixture();
  const aiHero = state.heroes.find(hero => hero.id === 'ai-hero');
  const enemyHero = state.heroes.find(hero => hero.id === 'human-hero');
  state.heroes = [aiHero, enemyHero];
  aiHero.x = 7;
  aiHero.y = 4;
  aiHero.movementPoints = 0;
  enemyHero.x = 2;
  enemyHero.y = 2;
  enemyHero.movementPoints = 1500;
  enemyHero.movementMax = 1500;
  enemyHero.army[0] = createCreatureStack('spearman', 100, CREATURES.spearman.hp);

  const town = state.towns[0];
  town.x = 1;
  town.y = 2;
  town.buildings = {
    village_hall: true,
    town_hall: true,
    city_hall: true,
    capitol: true
  };
  town.garrison = Array(7).fill(null);

  const result = runAiTurn(state, 1);

  assert.ok(result.built.includes('ai-town:fort'),
    'an imminent, overwhelmingly favorable enemy assault should move fortification ahead of routine income');
  assert.equal(town.buildings.fort, true);
  assert.equal(aiHero.x, 7, 'kingdom construction must not require the expeditionary hero to return');
});


test('resumed strategic task remains primary after a temporary economic detour', () => {
  const state = fixture();
  const hero = state.heroes.find(entry => entry.id === 'ai-hero');
  state.heroes = [hero];
  state.map.objects.push(
    { type: 'mine', id: 'primary-mine', x: 5, y: 2, resource: 'ore', owner: null, dailyIncome: 1 },
    { type: 'resource', id: 'valuable-pickup', x: 3, y: 2, resource: 'gold', amount: 5000 }
  );
  state.aiObjectiveCommitments = {
    'ai-hero': {
      key: 'resource:valuable-pickup', startedDay: 1, initialDistance: 10,
      lastDay: 1, lastX: hero.x, lastY: hero.y, lastDistance: 10, stalledTurns: 0
    }
  };

  const selected = chooseObjective(
    state, hero, 1, new Set(), null,
    {
      type: 'objective', targetId: 'primary-mine', createdDay: 1,
      metadata: { objectiveType: 'mine', initialDistance: 20 },
      progress: { lastDistance: null, stalledTurns: 0 }
    }
  );

  assert.equal(selected?.id, 'primary-mine');
});

test('a committed combat target that becomes unviable is paused while another objective is selected', () => {
  const state = fixture();
  const hero = state.heroes.find(entry => entry.id === 'ai-hero');
  state.heroes = [hero];
  const town = state.towns[0];
  hero.x = 1;
  hero.y = 3;
  town.owner = 0;
  town.garrison = Array(7).fill(null);
  town.garrison[0] = createCreatureStack('spearman', 100000, CREATURES.spearman.hp);
  state.aiTownRecoveryRecords = { '1': { 'ai-town': { townId: 'ai-town', lostDay: 1, currentOwnerId: 0 } } };
  state.map.objects.push({
    type: 'resource', id: 'safe-alternative', x: 3, y: 2,
    resource: 'gold', amount: 500
  });
  state.aiObjectiveCommitments = {
    'ai-hero': {
      key: 'recapture_town:ai-town', startedDay: 1, initialDistance: 20,
      lastDay: 1, lastX: hero.x, lastY: hero.y, lastDistance: 20, stalledTurns: 0
    }
  };

  const selected = chooseObjective(
    state, hero, 1, new Set(), null,
    {
      type: 'objective', targetId: 'ai-town', createdDay: 1,
      metadata: { objectiveType: 'recapture_town', initialDistance: 20 },
      progress: { lastDistance: null, stalledTurns: 0 }
    }
  );

  assert.equal(selected?.id, 'safe-alternative');
  assert.equal(selected?.taskInterruptionReason, 'combat_unviable');
});


test('a critical threat in one town outranks routine income construction in another', () => {
  const state = fixture();
  const aiHero = state.heroes.find(hero => hero.id === 'ai-hero');
  const enemyHero = state.heroes.find(hero => hero.id === 'human-hero');
  state.heroes = [aiHero, enemyHero];
  aiHero.x = 7;
  aiHero.y = 4;
  aiHero.movementPoints = 0;
  enemyHero.x = 2;
  enemyHero.y = 2;
  enemyHero.movementPoints = 1500;
  enemyHero.movementMax = 1500;
  enemyHero.army[0] = createCreatureStack('spearman', 100, CREATURES.spearman.hp);

  const threatenedTown = state.towns[0];
  threatenedTown.x = 1;
  threatenedTown.y = 2;
  threatenedTown.buildings = {
    village_hall: true, town_hall: true, city_hall: true, capitol: true
  };
  threatenedTown.garrison = Array(7).fill(null);
  const safeTown = createTown({
    id: 'safe-town', owner: 1, name: 'Safe Town', faction: 'castle',
    x: 7, y: 0, buildings: { village_hall: true }, dwellings: {},
    garrison: Array(7).fill(null)
  });
  state.towns.push(safeTown);
  state.players[1].resources = createResourcePool({ gold: 3000, wood: 10, ore: 10 });

  const result = runAiTurn(state, 1);

  assert.ok(result.built.includes('ai-town:fort'));
  assert.equal(safeTown.buildings.town_hall, undefined,
    'routine income must not consume the shared budget before a confirmed critical defense');
});


test('AI fills an exposed town garrison against a one-turn Watch threat while preserving its reserve', () => {
  const state = fixture();
  const aiHero = state.heroes.find(hero => hero.id === 'ai-hero');
  const enemyHero = state.heroes.find(hero => hero.id === 'human-hero');
  const town = state.towns[0];

  aiHero.x = town.x;
  aiHero.y = town.y;
  aiHero.army[0] = createCreatureStack('spearman', 100, CREATURES.spearman.hp);
  enemyHero.x = town.x + 1;
  enemyHero.y = town.y;
  enemyHero.movementPoints = 0;
  enemyHero.movementMax = 1500;
  enemyHero.army[0] = createCreatureStack('spearman', 1, CREATURES.spearman.hp);

  town.builtToday = true;
  town.buildings = {
    village_hall: true,
    dwelling_spearman: true,
    dwelling_archer: true
  };
  town.dwellings = { spearman: 10, archer: 8 };
  town.garrison = Array(7).fill(null);
  state.players[1].resources = createResourcePool({ gold: 10000, wood: 20, ore: 20 });

  const threat = assessTownThreat(state, town, 1);
  assert.equal(threat.level, 'watch',
    'the stationed hero should make the weak approaching enemy look non-critical');
  assert.ok(threat.threats.some(item => item.arrivalTurns <= 1));

  const initialGold = state.players[1].resources.gold;
  runAiTurn(state, 1);

  assert.ok(town.garrison.some(stack => stack?.creatureId === 'spearman' && stack.count === 10),
    'the first available defensive stack should be recruited at maximum stock');
  assert.ok(town.garrison.some(stack => stack?.creatureId === 'archer' && stack.count === 8),
    'recruitment must continue after the first stack even when marginal combat gain is low');
  assert.ok(state.players[1].resources.gold >= Math.floor(initialGold * 0.2),
    'urgent reinforcement must preserve the anchored normal strategic reserve');
});

test('a nearby enemy does not cancel a guaranteed same-day economic objective', () => {
  const state = fixture();
  const hero = state.heroes.find(entry => entry.id === 'ai-hero');
  const enemy = state.heroes.find(entry => entry.id === 'human-hero');
  state.heroes = [hero, enemy];
  hero.movementPoints = 1500;
  hero.movementMax = 1500;
  hero.army[0] = createCreatureStack('spearman', 1, CREATURES.spearman.hp);
  enemy.x = 2;
  enemy.y = 2;
  enemy.movementPoints = 0;
  enemy.movementMax = 1500;
  enemy.army[0] = createCreatureStack('spearman', 10000, CREATURES.spearman.hp);

  const town = state.towns[0];
  town.garrison = Array(7).fill(null);
  const resource = {
    type: 'resource', id: 'critical-threat-nearby-cache',
    x: 1, y: 3, resource: 'gold', amount: 500
  };
  state.map.objects.push(resource);
  state.map.objects.push({
    type: 'mine', id: 'preserved-primary-mine',
    x: 6, y: 2, resource: 'ore', owner: null, dailyIncome: 1
  });
  state.aiTaskSnapshots = {
    '1': {
      version: 1, nextId: 2,
      tasks: [{
        id: 'ai-task-1', type: 'objective', targetId: 'preserved-primary-mine',
        ownerPlayerId: 1, assignedHeroId: hero.id, status: 'active',
        priority: 60, createdDay: 1, updatedDay: 1,
        metadata: { objectiveType: 'mine' },
        progress: { lastDistance: null, stalledTurns: 0 },
        execution: { mode: 'direct' }
      }]
    }
  };

  const threat = assessTownThreat(state, town, 1);
  assert.ok(['high', 'critical'].includes(threat.level),
    'the fixture must contain a confirmed immediate home-town threat');

  const guaranteed = findSafeTownExcursionRoute({
    state, hero, playerId: 1, blocked: getAdventureBlockers(state, hero),
    sameDayOnly: true, homeTownId: town.id
  });
  assert.ok(guaranteed);
  assert.equal(guaranteed.twoDay, false);

  const result = runAiTurn(state, 1);

  assert.ok(result.moved > 0, 'the hero should not be pinned by proximity alone');
  assert.equal(state.map.objects.some(object => object.id === resource.id), false,
    'the safe same-day pickup should complete');
  assert.equal(state.map.objects.find(object => object.id === 'preserved-primary-mine')?.owner, 1,
    'after the safe pickup, the hero should continue the committed strategic mine objective');
  assert.equal(state.aiTownExcursionReturns?.[hero.id], undefined);
  const primaryTask = state.aiTaskSnapshots?.['1']?.tasks?.find(task =>
    task.targetId === 'preserved-primary-mine');
  assert.equal(primaryTask?.status, 'completed',
    'the hero should be free to finish the committed strategic objective');
});

test('AI resumes its committed mine after an optional same-day resource detour', () => {
  const state = fixture();
  const hero = state.heroes.find(entry => entry.id === 'ai-hero');
  state.heroes = [hero];
  hero.movementPoints = 1500;
  hero.movementMax = 1500;
  const resource = {
    type: 'resource', id: 'optional-same-day-cache',
    x: 1, y: 3, resource: 'gold', amount: 500
  };
  const mine = {
    type: 'mine', id: 'valuable-committed-mine',
    x: 6, y: 2, resource: 'ore', owner: null, dailyIncome: 1000
  };
  state.map.objects.push(resource, mine);
  state.aiTaskSnapshots = {
    '1': {
      version: 1, nextId: 2,
      tasks: [{
        id: 'ai-task-1', type: 'objective', targetId: mine.id,
        ownerPlayerId: 1, assignedHeroId: hero.id, status: 'active',
        priority: 60, createdDay: 1, updatedDay: 1,
        metadata: { objectiveType: 'mine' },
        progress: { lastDistance: null, stalledTurns: 0 },
        execution: { mode: 'direct' }
      }]
    }
  };

  runAiTurn(state, 1);

  if (mine.owner !== 1) {
    assert.equal(state.map.objects.some(object => object.id === resource.id), false,
      'if the economic detour is chosen, it should complete rather than repeat');
    assert.deepEqual({ x: hero.x, y: hero.y },
      { x: state.towns[0].x, y: state.towns[0].y },
      'a same-day detour should return the hero to its home town');
    state.day = 2;
    hero.movementPoints = 1500;
    runAiTurn(state, 1);
  }

  assert.equal(mine.owner, 1,
    'the strategic mine must be pursued after the optional resource detour is complete');
  const task = state.aiTaskSnapshots?.['1']?.tasks?.find(task => task.id === 'ai-task-1');
  assert.equal(task?.status, 'completed');
});


test('AI makes a same-turn mine excursion from a critically threatened town and returns home', () => {
  const state = fixture();
  const hero = state.heroes.find(entry => entry.id === 'ai-hero');
  const enemy = state.heroes.find(entry => entry.id === 'human-hero');
  const town = state.towns[0];
  hero.army[0] = createCreatureStack('spearman', 10, CREATURES.spearman.hp);
  town.garrison = [createCreatureStack('spearman', 1, CREATURES.spearman.hp), null, null, null, null, null, null];
  town.dwellings = {};
  town.builtToday = true;
  enemy.x = 1; enemy.y = 1; enemy.movementPoints = 0; enemy.movementMax = 1500;
  enemy.army[0] = createCreatureStack('spearman', 500, CREATURES.spearman.hp);
  const mine = { type: 'mine', id: 'short-trip-ore', x: 2, y: 2, resource: 'ore', owner: null, dailyIncome: 10 };
  state.map.objects.push(mine);
  const garrisonThreat = assessTownThreat(state, town, 1, { excludeStationedHero: true });
  assert.ok(garrisonThreat.threats.some(item => item.arrivalTurns <= 1 && item.attackWinRate >= AI_TOWN_EXCURSION_MAX_GARRISON_ATTACK_WIN_RATE));
  const result = runAiTurn(state, 1);
  assert.ok(result.moved > 0);
  assert.equal(mine.owner, 1);
  assert.equal(hero.x, town.x);
  assert.equal(hero.y, town.y);
});

test('AI route planner supports a two-day mine excursion backed by an independent garrison', () => {
  const state = fixture();
  const hero = state.heroes.find(entry => entry.id === 'ai-hero');
  const enemy = state.heroes.find(entry => entry.id === 'human-hero');
  const town = state.towns[0];
  town.garrison = [createCreatureStack('spearman', 100, CREATURES.spearman.hp), null, null, null, null, null, null];
  enemy.x = 1; enemy.y = 1; enemy.movementPoints = 0; enemy.movementMax = 1500;
  enemy.army[0] = createCreatureStack('spearman', 1, CREATURES.spearman.hp);
  const mine = { type: 'mine', id: 'two-day-ore', x: 3, y: 2, resource: 'ore', owner: null, dailyIncome: 10 };
  state.map.objects.push(mine);
  const outbound = findPath(state.map, { x: hero.x, y: hero.y }, mine, getAdventureBlockers(state, hero));
  const returnPath = findPath(state.map, mine, town, getAdventureBlockers(state, hero));
  assert.ok(outbound?.total > 0 && returnPath?.total > 0);
  hero.movementPoints = outbound.total;
  hero.movementMax = returnPath.total * 2;
  const excursion = findSafeTownExcursionRoute({ state, hero, playerId: 1, blocked: getAdventureBlockers(state, hero) });
  assert.equal(excursion?.resource.id, mine.id);
  assert.equal(excursion?.twoDay, true);
  assert.equal(setTownExcursionReturn(state, hero.id, {
    townId: town.id, resourceId: mine.id, resourceType: 'mine', createdDay: 1
  }), true);
  assert.equal(state.aiTownExcursionReturns?.['ai-hero']?.resourceType, 'mine');
});

test('town surveillance requires three consecutive days within four cells', () => {
  const state = fixture();
  const town = state.towns[0];
  const enemy = state.heroes.find(hero => hero.id === 'human-hero');
  enemy.x = town.x + 4;
  enemy.y = town.y;
  const observation = () => state.aiTownSurveillance?.['1']?.[town.id]?.[enemy.id]?.consecutiveDays ?? 0;

  updateAiTownSurveillance(state, 1);
  assert.equal(observation(), 1);
  updateAiTownSurveillance(state, 1);
  assert.equal(observation(), 1, 'repeated evaluation in one day must not increment suspicion');

  state.day = 2;
  updateAiTownSurveillance(state, 1);
  assert.equal(observation(), 2);
  state.day = 3;
  updateAiTownSurveillance(state, 1);
  assert.equal(observation(), 3);
  assert.equal(getStrategicCounterattackBonus(state, 1, {
    id: 'enemy-town', owner: 0, objectiveType: 'town'
  }), 22);

  enemy.x = town.x + 5;
  state.day = 4;
  updateAiTownSurveillance(state, 1);
  assert.equal(observation(), 0, 'leaving the surveillance radius resets the streak');
});

test('persistent nearby enemy heroes become favorable counter-pressure targets without overriding combat risk', () => {
  const state = fixture();
  const town = state.towns[0];
  const enemy = state.heroes.find(hero => hero.id === 'human-hero');
  enemy.x = town.x + 2;
  enemy.y = town.y;
  enemy.army[0] = createCreatureStack('spearman', 1, CREATURES.spearman.hp);

  updateAiTownSurveillance(state, 1);
  state.day = 2;
  updateAiTownSurveillance(state, 1);
  state.day = 3;
  updateAiTownSurveillance(state, 1);

  const candidate = { id: enemy.id, owner: enemy.owner, objectiveType: 'hero' };
  assert.equal(getStrategicCounterattackBonus(state, 1, candidate), 0,
    'a hero strike needs an explicit combat forecast');
  assert.equal(getStrategicCounterattackBonus(state, 1, candidate, {
    winRate: 59, averageLossRatio: 0
  }), 0, 'a merely plausible or unfavorable fight receives no counter-pressure bonus');
  const favorableBonus = getStrategicCounterattackBonus(state, 1, candidate, {
    winRate: 70, averageLossRatio: 0
  });
  const costlyBonus = getStrategicCounterattackBonus(state, 1, candidate, {
    winRate: 70, averageLossRatio: 0.5
  });
  assert.equal(favorableBonus, 14);
  assert.ok(costlyBonus < favorableBonus,
    'expected army losses reduce the incentive to pursue the enemy hero');

  enemy.x = town.x + 5;
  state.day = 4;
  updateAiTownSurveillance(state, 1);
  assert.equal(getStrategicCounterattackBonus(state, 1, candidate, {
    winRate: 70, averageLossRatio: 0
  }), 0, 'leaving the surveillance radius removes the counter-pressure incentive');
});

test('after losing a town, AI values an accessible enemy town as a counterattack', () => {
  const state = fixture();
  const hero = state.heroes.find(entry => entry.id === 'ai-hero');
  state.heroes = [hero];
  hero.x = 5;
  hero.y = 2;
  const lostTown = state.towns[0];
  lostTown.owner = 0;
  lostTown.x = 0;
  lostTown.y = 4;
  const enemyTown = createTown({
    id: 'counterattack-town', owner: 0, name: 'Counterattack target',
    faction: 'castle', x: 6, y: 2, buildings: { village_hall: true },
    dwellings: {}, garrison: Array(7).fill(null)
  });
  state.towns.push(enemyTown);
  state.aiTownRecoveryRecords = {
    '1': { [lostTown.id]: { townId: lostTown.id, lostDay: 2, currentOwnerId: 0 } }
  };

  assert.equal(getStrategicCounterattackBonus(state, 1, {
    ...enemyTown, objectiveType: 'town'
  }), 28);
  assert.equal(chooseObjective(state, hero, 1)?.id, enemyTown.id,
    'a viable enemy town can be a better response than marching straight back to the lost town');
});

test('after capturing a town, AI passively recruits both its original and newly captured garrisons', () => {
  const state = fixture();
  const aiHero = state.heroes.find(hero => hero.id === 'ai-hero');
  state.heroes = [aiHero];
  aiHero.x = 1;
  aiHero.y = 2;
  aiHero.movementPoints = 1500;
  aiHero.movementMax = 1500;

  const originalTown = state.towns[0];
  originalTown.x = 0;
  originalTown.y = 2;
  originalTown.builtToday = true;
  originalTown.buildings = { village_hall: true, dwelling_spearman: true };
  originalTown.dwellings = { spearman: 10 };
  originalTown.garrison = Array(7).fill(null);

  const capturedTown = createTown({
    id: 'captured-castle',
    owner: 0,
    name: 'Captured Castle',
    faction: 'castle',
    x: 2,
    y: 2,
    buildings: { village_hall: true, dwelling_spearman: true },
    dwellings: { spearman: 10 }
  });
  capturedTown.builtToday = true;
  capturedTown.garrison = Array(7).fill(null);
  state.towns.push(capturedTown);
  state.players[1].resources = createResourcePool({ gold: 10000, wood: 20, ore: 20 });

  const result = runAiTurn(state, 1);

  assert.equal(capturedTown.owner, 1, 'the AI must first win the town assault');
  assert.ok(result.captured >= 1);
  assert.ok(originalTown.garrison.some(stack => stack?.creatureId === 'spearman' && stack.count > 0),
    'the original castle receives passive reinforcements');
  assert.ok(capturedTown.garrison.some(stack => stack?.creatureId === 'spearman' && stack.count > 0),
    'the newly captured castle receives passive reinforcements');
  assert.ok(result.recruited.some(entry => entry.startsWith('ai-town:spearmanx')));
  assert.ok(result.recruited.some(entry => entry.startsWith('captured-castle:spearmanx')));
  assert.equal(aiHero.x, capturedTown.x);
  assert.equal(aiHero.y, capturedTown.y,
    'garrison reinforcement must not send the single hero marching between castles');
});


test('on the seventh day without a town, AI commits its only hero to the weakest enemy town despite poor combat odds', () => {
  const state = fixture();
  const hero = state.heroes.find(entry => entry.id === 'ai-hero');
  state.heroes = [hero];
  hero.x = 2;
  hero.y = 2;

  const lostTown = state.towns[0];
  lostTown.x = 1;
  lostTown.y = 2;
  updateAiTownRecoveryState(state, 1);
  state.day = 2;
  lostTown.owner = 0;
  lostTown.garrison = Array(7).fill(null);
  lostTown.garrison[0] = createCreatureStack('spearman', 150, CREATURES.spearman.hp);
  updateAiTownRecoveryState(state, 1);

  const strongerTown = createTown({
    id: 'stronger-enemy-town', owner: 0, name: 'Stronger town',
    faction: 'castle', x: 7, y: 4
  });
  strongerTown.garrison[0] = createCreatureStack('spearman', 1000, CREATURES.spearman.hp);
  state.towns.push(strongerTown);
  state.map.objects.push({
    type: 'mine', id: 'tempting-mine', x: 3, y: 2,
    resource: 'gold', owner: 0, dailyIncome: 1000
  });
  state.day = 8;

  const target = chooseForcedTownAssaultTarget(state, 1, state.heroes);
  assert.equal(target?.id, lostTown.id);
  const selected = chooseObjective(state, hero, 1, new Set(), null, null, target.id);

  assert.equal(selected?.id, lostTown.id);
  assert.equal(selected?.objectiveType, 'recapture_town',
    'the forced breakthrough must bypass ordinary combat thresholds');
});

test('forced last-town breakthrough overrides a stale mine task and stays on the town route across days', () => {
  const state = fixture();
  const hero = state.heroes.find(entry => entry.id === 'ai-hero');
  state.heroes = [hero];
  hero.x = 1;
  hero.y = 2;
  hero.movementMax = 1000;
  hero.movementPoints = 75;

  const lostTown = state.towns[0];
  state.map = createTileMap(60, 60, 0);
  lostTown.x = 55;
  lostTown.y = 55;
  lostTown.garrison = [createCreatureStack('spearman', 150, CREATURES.spearman.hp), null, null, null, null, null, null];
  updateAiTownRecoveryState(state, 1);
  state.day = 2;
  lostTown.owner = 0;
  updateAiTownRecoveryState(state, 1);
  // This route cannot fit inside the remaining seven-day window at 1,000
  // movement points per day, so the emergency route must start immediately.

  const temptingMine = {
    type: 'mine', id: 'off-route-breakthrough-mine',
    x: 2, y: 3, resource: 'ore', owner: null, dailyIncome: 1000
  };
  state.map.objects.push(temptingMine);
  state.aiTaskSnapshots = {
    '1': {
      version: 1, nextId: 2,
      tasks: [{
        id: 'ai-task-1', type: 'objective', targetId: temptingMine.id,
        ownerPlayerId: 1, assignedHeroId: hero.id, status: 'active',
        priority: 60, createdDay: 1, updatedDay: 1,
        metadata: { objectiveType: 'mine' },
        progress: { lastDistance: null, stalledTurns: 0 },
        execution: { mode: 'direct' }
      }]
    }
  };

  let previousDistance = Math.abs(lostTown.x - hero.x) + Math.abs(lostTown.y - hero.y);
  for (let day = 2; day <= 4; day++) {
    state.day = day;
    hero.movementPoints = 1000;
    const turnResult = runAiTurn(state, 1);
    const distance = Math.abs(lostTown.x - hero.x) + Math.abs(lostTown.y - hero.y);
    const remainingPath = findPath(state.map, { x: hero.x, y: hero.y }, lostTown, getAdventureBlockers(state, hero));
    assert.ok(distance < previousDistance,
      `the hero must make progress toward the forced town target on every available movement day (day ${day}, position ${hero.x},${hero.y}, distance ${distance}, previous ${previousDistance}, movement ${hero.movementPoints}, moved ${turnResult.moved}, lastLoss ${state.aiLastTownLossDays?.['1']}, ownTowns ${state.towns.filter(town => town.owner === 1).length}, path ${remainingPath?.total ?? 'none'}, task ${JSON.stringify(state.aiTaskSnapshots?.['1']?.tasks?.find(entry => entry.assignedHeroId === hero.id && entry.status === 'active'))})`);
    previousDistance = distance;
    assert.equal(temptingMine.owner, null,
      'a single-hero emergency assault must not divert to an off-route mine');
    const task = state.aiTaskSnapshots?.['1']?.tasks?.find(entry =>
      entry.assignedHeroId === hero.id && entry.status === 'active');
    assert.equal(task?.targetId, lostTown.id,
      'the forced town objective must replace the stale mine task and remain assigned');
  }
});

test('AI urgently recaptures a viable town when it has lost every town, overriding an active mine commitment', () => {
  const state = fixture();
  const hero = state.heroes.find(entry => entry.id === 'ai-hero');
  state.heroes = [hero];
  const lostTown = state.towns[0];
  hero.x = 2;
  hero.y = 2;
  hero.movementPoints = 1500;
  lostTown.garrison = Array(7).fill(null);
  updateAiTownRecoveryState(state, 1);
  lostTown.owner = 0;
  updateAiTownRecoveryState(state, 1);
  state.map.objects.push({
    type: 'mine', id: 'nearby-mine', x: 3, y: 2, resource: 'ore', owner: 0, dailyIncome: 2
  });
  state.aiObjectiveCommitments = {
    'ai-hero': {
      key: 'mine:nearby-mine', startedDay: 1, initialDistance: 1,
      lastDay: 1, lastX: hero.x, lastY: hero.y, lastDistance: 1, stalledTurns: 0
    }
  };

  const selected = chooseObjective(state, hero, 1, new Set(), null, {
    type: 'objective', targetId: 'nearby-mine', createdDay: 1,
    metadata: { objectiveType: 'mine', initialDistance: 1 },
    progress: { lastDistance: 1, stalledTurns: 0 }
  });

  assert.equal(selected?.id, lostTown.id);
  assert.equal(selected?.objectiveType, 'recapture_town',
    'last-town recovery must override a routine expedition objective when the assault is viable');
});



test('AI rushes a reachable empty enemy town over a nearby mine and stale mine commitment', () => {
  const state = fixture();
  const hero = state.heroes.find(entry => entry.id === 'ai-hero');
  state.heroes = [hero];
  state.towns[0].x = 1;
  state.towns[0].y = 4;
  const emptyTown = createTown({
    id: 'empty-human-town', owner: 0, name: 'Empty human town', x: 3, y: 2
  });
  emptyTown.garrison = Array(7).fill(null);
  state.towns.push(emptyTown);
  state.map.objects.push({
    type: 'mine', id: 'nearby-mine-for-town-rush',
    x: 2, y: 3, resource: 'ore', owner: 0, dailyIncome: 2
  });
  state.aiObjectiveCommitments = {
    'ai-hero': {
      key: 'mine:nearby-mine-for-town-rush', startedDay: 1,
      initialDistance: 150, lastDay: 1, lastX: hero.x, lastY: hero.y,
      lastDistance: 150, stalledTurns: 0
    }
  };

  const selected = chooseObjective(state, hero, 1, new Set(), null, {
    type: 'objective', targetId: 'nearby-mine-for-town-rush', createdDay: 1,
    metadata: { objectiveType: 'mine', initialDistance: 150 },
    progress: { lastDistance: 150, stalledTurns: 0 }
  });

  assert.equal(selected?.id, emptyTown.id);
  assert.equal(selected?.objectiveType, 'town');
  assert.equal(state.aiObjectiveCommitments['ai-hero'].key, 'town:empty-human-town',
    'the nearby town must replace the stale mine commitment');
});

test('AI captures an empty enemy town instead of diverting to a nearby mine', () => {
  const state = fixture();
  const hero = state.heroes.find(entry => entry.id === 'ai-hero');
  state.heroes = [hero];
  state.towns[0].x = 1;
  state.towns[0].y = 4;
  const emptyTown = createTown({
    id: 'capture-empty-town', owner: 0, name: 'Capture empty town', x: 3, y: 2
  });
  emptyTown.garrison = Array(7).fill(null);
  state.towns.push(emptyTown);
  const mine = {
    type: 'mine', id: 'mine-off-route', x: 2, y: 3,
    resource: 'ore', owner: 0, dailyIncome: 2
  };
  state.map.objects.push(mine);
  state.aiObjectiveCommitments = {
    'ai-hero': {
      key: 'mine:mine-off-route', startedDay: 1,
      initialDistance: 150, lastDay: 1, lastX: hero.x, lastY: hero.y,
      lastDistance: 150, stalledTurns: 0
    }
  };

  runAiTurn(state, 1);

  assert.equal(emptyTown.owner, 1, 'the hero should complete the low-risk town capture');
  assert.equal(mine.owner, 0, 'the hero must not divert to the mine');
});

test('AI does not hard-rush an empty enemy town beyond half a movement day', () => {
  const state = fixture();
  const hero = state.heroes.find(entry => entry.id === 'ai-hero');
  state.heroes = [hero];
  hero.movementMax = 1000;
  state.towns[0].x = 1;
  state.towns[0].y = 4;
  const fartherTown = createTown({
    id: 'farther-empty-town', owner: 0, name: 'Farther empty town', x: 7, y: 2
  });
  fartherTown.garrison = Array(7).fill(null);
  state.towns.push(fartherTown);
  state.map.objects.push({
    type: 'mine', id: 'high-value-nearby-mine', x: 2, y: 2,
    resource: 'gold', owner: 0, dailyIncome: 1000
  });
  state.aiObjectiveCommitments = {
    'ai-hero': {
      key: 'mine:high-value-nearby-mine', startedDay: 1,
      initialDistance: 75, lastDay: 1, lastX: hero.x, lastY: hero.y,
      lastDistance: 75, stalledTurns: 0
    }
  };

  const selected = chooseObjective(state, hero, 1, new Set(), null, {
    type: 'objective', targetId: 'high-value-nearby-mine', createdDay: 1,
    metadata: { objectiveType: 'mine', initialDistance: 75 },
    progress: { lastDistance: 75, stalledTurns: 0 }
  });

  assert.equal(selected?.id, 'high-value-nearby-mine',
    'a one-day-away town should add context, not forcibly break a valuable mine commitment');
});

test('AI does not rush a guarded enemy town even when it is within half a day', () => {
  const state = fixture();
  const hero = state.heroes.find(entry => entry.id === 'ai-hero');
  state.heroes = [hero];
  state.towns[0].x = 1;
  state.towns[0].y = 4;
  const guardedTown = createTown({
    id: 'guarded-human-town', owner: 0, name: 'Guarded human town', x: 3, y: 2
  });
  guardedTown.garrison = Array(7).fill(null);
  guardedTown.garrison[0] = createCreatureStack('spearman', 1000, CREATURES.spearman.hp);
  state.towns.push(guardedTown);
  const mine = {
    type: 'mine', id: 'safe-mine-near-hero', x: 2, y: 2,
    resource: 'gold', owner: 0, dailyIncome: 1000
  };
  state.map.objects.push(mine);

  const selected = chooseObjective(state, hero, 1);

  assert.equal(selected?.id, mine.id,
    'an infeasible guarded town must not receive the empty-town rush override');
});


test('defeated AI player does not execute another turn', () => {
  const state = fixture();
  const aiPlayer = state.players.find(player => player.id === 1);
  aiPlayer.defeated = true;
  const before = JSON.stringify(state);
  const result = runAiTurn(state, 1);
  assert.equal(result.moved, 0);
  assert.deepEqual(result.built, []);
  assert.deepEqual(result.recruited, []);
  assert.equal(JSON.stringify(state), before);
});


test('runAiTurn pauses an expedition for town defense and replaces its stale target after save/load', () => {
  const state = fixture();
  const hero = state.heroes.find(entry => entry.id === 'ai-hero');
  const town = state.towns[0];
  state.heroes = [hero];
  state.map = createTileMap(22, 5, 0);
  town.x = 1;
  town.y = 2;
  town.builtToday = true;
  town.buildings = {
    village_hall: true, town_hall: true, city_hall: true, capitol: true
  };
  town.dwellings = {};
  town.garrison = Array(7).fill(null);
  hero.x = town.x;
  hero.y = town.y;
  hero.movementMax = 1500;
  hero.movementPoints = 150;
  hero.army[0] = createCreatureStack('spearman', 1000, CREATURES.spearman.hp);

  const expeditionMine = {
    type: 'mine', id: 'interrupted-expedition-mine',
    x: 20, y: 2, resource: 'ore', owner: null, dailyIncome: 100
  };
  state.map.objects.push(expeditionMine);

  runAiTurn(state, 1);

  const initialTask = state.aiTaskSnapshots?.['1']?.tasks?.find(task =>
    task.status === 'active' && task.targetId === expeditionMine.id);
  assert.ok(initialTask, 'the first turn should assign the long-range mine expedition');
  assert.notDeepEqual({ x: hero.x, y: hero.y }, { x: town.x, y: town.y },
    'the hero should leave town and begin the expedition');
  assert.equal(expeditionMine.owner, null, 'the long-range mine must remain uncaptured');

  const enemy = createHero({
    id: 'town-invader', owner: 0, name: 'Town Invader',
    x: town.x, y: town.y, attack: 10, defense: 10, movementPoints: 0
  });
  enemy.army[0] = createCreatureStack('spearman', 500, CREATURES.spearman.hp);
  state.heroes.push(enemy);
  state.day = 2;
  hero.movementPoints = 1500;

  const threat = assessTownThreat(state, town, 1);
  assert.ok(['high', 'critical'].includes(threat.level),
    'the invading hero must create a real High/Critical town threat');

  runAiTurn(state, 1);

  const defenseSnapshot = state.aiTaskSnapshots?.['1'];
  const pausedExpedition = defenseSnapshot?.tasks?.find(task => task.id === initialTask.id);
  assert.equal(pausedExpedition?.status, 'paused',
    'the urgent defense should pause rather than erase the strategic expedition');
  const defenseTask = defenseSnapshot.tasks.find(task =>
    task.type === 'defend_town' && task.targetId === town.id);
  assert.ok(defenseTask && ['active', 'completed'].includes(defenseTask.status),
    'the hero should receive a town-defense task, which may complete immediately on arrival');

  // Simulate an ordinary JSON save/load. The old mine disappears while the
  // defense threat also ends before the next AI turn.
  const restored = JSON.parse(JSON.stringify(state));
  restored.map.objects = restored.map.objects.filter(object => object.id !== expeditionMine.id);
  restored.heroes = restored.heroes.filter(entry => entry.id === hero.id);
  restored.day = 3;
  restored.heroes[0].movementPoints = 1500;
  const replacement = {
    type: 'resource', id: 'replacement-after-defense',
    x: 10, y: 2, resource: 'gold', amount: 5000
  };
  restored.map.objects.push(replacement);

  // Separate objective discovery from task assignment so a failure tells us
  // whether the planner cannot see the replacement or the task manager rejects it.
  const objectivePreview = chooseObjective(
    structuredClone(restored), structuredClone(restored.heroes[0]), 1
  );
  assert.equal(objectivePreview?.id, replacement.id,
    'the replacement resource should be a valid objective before task assignment; selected: '
      + JSON.stringify(objectivePreview));

  runAiTurn(restored, 1);

  const resumedSnapshot = restored.aiTaskSnapshots?.['1'];
  const invalidatedExpedition = resumedSnapshot?.tasks?.find(task => task.id === initialTask.id);
  assert.equal(invalidatedExpedition?.status, 'invalid',
    'reconciliation must invalidate the paused expedition whose target disappeared');
  const releasedDefense = resumedSnapshot?.tasks?.find(task =>
    task.type === 'defend_town' && task.targetId === town.id);
  assert.ok(releasedDefense && ['completed', 'invalid', 'cancelled', 'failed'].includes(releasedDefense.status),
    'the expired defense task must be terminal before new objective assignment');
  const replacementTask = resumedSnapshot?.tasks?.find(task =>
    task.targetId === replacement.id
    && ['active', 'completed'].includes(task.status));
  assert.ok(replacementTask,
    'the AI should claim and pursue a fresh valid objective instead of remaining stuck on the paused task');
  assert.ok(restored.heroes[0].x > town.x,
    'the hero should resume movement toward the replacement objective');
});
