import test from 'node:test';
import assert from 'node:assert/strict';
import { runAiTurn, runAiTurnAnimated, chooseObjective } from '../src/core/ai-player.js';
import { assessTownThreat } from '../src/core/ai-town-defense.js';
import { findSafeTownExcursionRoute } from '../src/core/ai-route-value.js';
import { findPath } from '../src/core/pathfinding.js';
import { getAdventureBlockers } from '../src/core/adventure.js';
import { createHero, createTown, createResourcePool, createCreatureStack, createTileMap } from '../src/data/types.js';
import { CREATURES } from '../src/data/creatures.js';
import { FACTIONS } from '../src/data/factions.js';
import { getSurvivingAttackerStacks, getSurvivingDefenderStacks, runToEnd } from '../src/core/combat.js';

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

  assert.equal(result.recruited.length, 1);
  assert.match(result.recruited[0], /^ai-town:spearmanx/);
  assert.ok(town.garrison.some(stack => stack?.creatureId === 'spearman' && stack.count > 0));
  assert.equal(town.dwellings.spearman < 10, true);
});

test('AI does not emergency-recruit for a safe town', () => {
  const state = fixture();
  state.heroes = [];
  const town = state.towns[0];
  town.builtToday = true;
  town.buildings = { village_hall: true, town_hall: true };
  town.dwellings = { spearman: 10 };

  const result = runAiTurn(state, 1);

  assert.deepEqual(result.recruited, []);
  assert.deepEqual(town.garrison, Array(7).fill(null));
  assert.equal(town.dwellings.spearman, 10);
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

  assert.equal(result.recruited.length, 1);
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


test('AI hero reinforces a reachable threatened town instead of pursuing a routine resource objective', () => {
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
  state.heroes.push(Object.assign(createHero({
    id: 'urgent-enemy', owner: 0, name: 'Urgent enemy', x: 3, y: 2, attack: 2, defense: 2
  }), {
    army: [createCreatureStack('spearman', 30, CREATURES.spearman.hp), null, null, null, null, null, null],
    movementPoints: 0
  }));
  state.map.objects.push({ type: 'resource', id: 'routine-gold', x: 1, y: 1, resource: 'gold', amount: 500 });

  const result = runAiTurn(state, 1);

  assert.ok(result.moved > 0);
  assert.ok(defender.x > 1, 'the hero should advance toward the threatened town');
  assert.equal(defender.y, state.towns[0].y);
  assert.equal(state.map.objects.some(object => object.id === 'routine-gold'), true);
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

test('AI hero already defending a critical town does not abandon it for an economic objective', () => {
  const state = fixture();
  const defender = state.heroes.find(hero => hero.id === 'ai-hero');
  state.heroes = state.heroes.filter(hero => hero.id !== 'human-hero');
  state.towns[0].garrison = Array(7).fill(null);
  state.towns[0].dwellings = {};
  defender.army[0] = createCreatureStack('spearman', 1, CREATURES.spearman.hp);
  const enemy = createHero({ id: 'critical-enemy', owner: 0, name: 'Critical enemy', x: 1, y: 1, attack: 2, defense: 2 });
  enemy.army[0] = createCreatureStack('spearman', 100, CREATURES.spearman.hp);
  state.heroes.push(enemy);
  state.map.objects.push({ type: 'resource', id: 'economic-target', x: 3, y: 2, resource: 'gold', amount: 500 });

  const result = runAiTurn(state, 1);

  assert.ok(result.moved > 0, 'a same-turn short resource trip is allowed even under pressure');
  assert.equal(defender.x, state.towns[0].x, 'the hero must return to the threatened town');
  assert.equal(defender.y, state.towns[0].y, 'the hero must return to the threatened town');
  assert.equal(state.map.objects.some(object => object.id === 'economic-target'), false,
    'the nearby resource should be collected during the short excursion');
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


test('AI prioritizes a reachable undefended human town over a nearby economic objective', () => {
  const state = fixture();
  state.heroes = state.heroes.filter(hero => hero.owner === 1);
  state.towns[0].x = 7;
  state.towns[0].y = 4;
  const emptyTown = createTown({ id: 'empty-human-town', owner: 0, name: 'Empty Castle', x: 3, y: 2 });
  state.towns.push(emptyTown);
  state.map.objects.push({
    type: 'mine', id: 'tempting-mine', x: 2, y: 2,
    resource: 'gold', owner: null, dailyIncome: 8
  });
  assert.equal(chooseObjective(state, state.heroes[0], 1).id, 'empty-human-town');
  assert.equal(chooseObjective(state, state.heroes[0], 1, new Set(['empty-human-town'])).id, 'tempting-mine',
    'a second available hero must be able to select a different strategic objective');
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


test('AI hero already defending a high-threat town does not abandon it for an economic objective', () => {
  const state = fixture();
  const defender = state.heroes.find(hero => hero.id === 'ai-hero');
  const town = state.towns[0];
  state.heroes = [defender];
  town.garrison = Array(7).fill(null);
  town.dwellings = {};
  town.buildings = {};
  defender.army[0] = createCreatureStack('spearman', 10, CREATURES.spearman.hp);

  const enemy = createHero({
    id: 'one-turn-enemy', owner: 0, name: 'Approaching enemy', x: 1, y: 1,
    attack: 2, defense: 2, movementPoints: 0
  });
  enemy.army[0] = createCreatureStack('spearman', 500, CREATURES.spearman.hp);
  const enemyPath = findPath(state.map, { x: enemy.x, y: enemy.y }, town, getAdventureBlockers(state, enemy));
  enemy.movementMax = enemyPath.total;
  state.heroes.push(enemy);
  state.players[1].resources = createResourcePool({ gold: 0, wood: 0, ore: 0 });
  state.map.objects.push({ type: 'resource', id: 'economic-target', x: 3, y: 2, resource: 'gold', amount: 500 });

  const threat = assessTownThreat(state, town, 1);
  assert.equal(threat.level, 'high');
  assert.equal(threat.threats[0].arrivalTurns, 1);

  const result = runAiTurn(state, 1);

  assert.ok(result.moved > 0, 'the hero may make a short same-turn trip while retaining the town');
  assert.equal(defender.x, town.x);
  assert.equal(defender.y, town.y);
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
  const nearbyMine = {
    type: 'mine', id: 'economic-target-near-town', x: 4, y: 2,
    resource: 'gold', owner: null, dailyIncome: 1
  };
  state.map.objects.push(nearbyMine);
  // Limit the remaining movement to the outbound leg: this test is about
  // leaving town for a nearby mine, not completing a round trip in one day.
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


test('AI makes a same-turn round trip to capture a nearby mine despite a dangerous nearby enemy', () => {
  const state = fixture();
  const hero = state.heroes.find(entry => entry.id === 'ai-hero');
  const enemy = state.heroes.find(entry => entry.id === 'human-hero');
  const town = state.towns[0];
  hero.army[0] = createCreatureStack('spearman', 10, CREATURES.spearman.hp);
  town.garrison = [createCreatureStack('spearman', 1, CREATURES.spearman.hp), null, null, null, null, null, null];
  town.dwellings = {};
  town.builtToday = true;
  enemy.x = 1;
  enemy.y = 1;
  enemy.movementPoints = 0;
  enemy.movementMax = 1500;
  enemy.army[0] = createCreatureStack('spearman', 500, CREATURES.spearman.hp);
  const mine = {
    type: 'mine', id: 'short-trip-ore', x: 2, y: 2,
    resource: 'ore', owner: null, dailyIncome: 10
  };
  state.map.objects.push(mine);

  const garrisonThreat = assessTownThreat(state, town, 1, { excludeStationedHero: true });
  assert.ok(['high', 'critical'].includes(garrisonThreat.level),
    'the garrison alone should be under real pressure');

  const result = runAiTurn(state, 1);

  assert.ok(result.moved > 0);
  assert.equal(mine.owner, 1, 'the short excursion should capture the mine');
  assert.equal(hero.x, town.x, 'the hero must return to town in the same turn');
  assert.equal(hero.y, town.y, 'the hero must return to town in the same turn');
});

test('AI allows a short two-day mine excursion when the garrison can defend without the hero', () => {
  const state = fixture();
  const hero = state.heroes.find(entry => entry.id === 'ai-hero');
  const enemy = state.heroes.find(entry => entry.id === 'human-hero');
  const town = state.towns[0];
  town.garrison = [createCreatureStack('spearman', 100, CREATURES.spearman.hp), null, null, null, null, null, null];
  hero.movementMax = 1500;
  enemy.x = 1;
  enemy.y = 1;
  enemy.movementPoints = 0;
  enemy.movementMax = 1500;
  enemy.army[0] = createCreatureStack('spearman', 1, CREATURES.spearman.hp);
  const mine = {
    type: 'mine', id: 'two-day-ore', x: 3, y: 2,
    resource: 'ore', owner: null, dailyIncome: 10
  };
  state.map.objects.push(mine);

  const outbound = findPath(state.map, { x: hero.x, y: hero.y }, mine, getAdventureBlockers(state, hero));
  const returnPath = findPath(state.map, mine, town, getAdventureBlockers(state, hero));
  assert.ok(outbound?.total > 0 && returnPath?.total > 0);
  hero.movementPoints = outbound.total;
  hero.movementMax = returnPath.total * 2;

  const excursion = findSafeTownExcursionRoute({
    state, hero, playerId: 1, blocked: getAdventureBlockers(state, hero)
  });
  assert.equal(excursion?.resource.id, mine.id);
  assert.equal(excursion?.twoDay, true);

  // The nearby weak enemy validated the garrison-only risk calculation above;
  // remove it here so objective selection isolates the overnight return commitment.
  state.heroes = state.heroes.filter(entry => entry.id !== enemy.id);
  // Keep the pre-existing garrison intact; otherwise routine recruitment merges
  // and transfers the entire stack to the stationed hero before the excursion.
  town.dwellings = {};
  const firstTurn = runAiTurn(state, 1);
  assert.ok(firstTurn.moved > 0);
  assert.equal(mine.owner, 1, 'the hero should capture the mine on the outbound day');
  assert.notDeepEqual({ x: hero.x, y: hero.y }, { x: town.x, y: town.y });

  state.day = 2;
  hero.movementPoints = hero.movementMax;
  const secondTurn = runAiTurn(state, 1);
  assert.ok(secondTurn.moved > 0);
  assert.equal(hero.x, town.x, 'the pending excursion must return the hero to its home town');
  assert.equal(hero.y, town.y, 'the pending excursion must return the hero to its home town');
});
