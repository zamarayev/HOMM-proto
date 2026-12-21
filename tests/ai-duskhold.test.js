import test from 'node:test';
import assert from 'node:assert/strict';
import { CREATURES } from '../src/data/creatures.js';
import { BUILDINGS } from '../src/data/buildings.js';
import { canBuild, canRecruit, buildStructure } from '../src/core/town.js';
import { createTown, createResourcePool, createHero, createCreatureStack } from '../src/data/types.js';
import { runAiTurn, runAiTurnAnimated } from '../src/core/ai-player.js';
import { runToEnd, getSurvivingAttackerStacks, getSurvivingDefenderStacks } from '../src/core/combat.js';

test('Duskhold has four unique, combat-ready faction creatures', () => {
  const ids = ['duskguard', 'shadebow', 'wraith', 'nightstalker'];
  for (const id of ids) {
    assert.equal(CREATURES[id].faction, 'duskhold');
    assert.ok(CREATURES[id].hp > 0 && CREATURES[id].growth > 0 && CREATURES[id].cost.gold > 0);
  }
  assert.equal(CREATURES.nightstalker.size, 2);
  assert.equal(CREATURES.shadebow.ranged, true);
});

test('Duskhold dwelling buildings cannot be built by another faction', () => {
  const tower = createTown({ id: 'tower', name: 'Tower', faction: 'tower' });
  assert.equal(BUILDINGS.dwelling_duskguard.faction, 'duskhold');
  assert.equal(canBuild(tower, createResourcePool({ gold: 10000, ore: 20 }), 'dwelling_duskguard').ok, false);
});

test('Duskhold castle cannot recruit generic creatures from legacy dwellings', () => {
  const town = createTown({ id: 'dusk', name: 'Duskhold', faction: 'duskhold', dwellings: { spearman: 5 } });
  const hero = createHero({ id: 'v', name: 'Vargard', owner: 1, x: 2, y: 2 });
  assert.equal(canRecruit(town, hero, createResourcePool({ gold: 10000 }), 'spearman', 1).ok, false);
});

test('AI recruits from its own Duskhold roster when hero is in the castle', () => {
  const town = createTown({ id: 'dusk', name: 'Сумрачная крепость', owner: 1, faction: 'duskhold', x: 2, y: 2, buildings: { village_hall: true, dwelling_duskguard: true }, dwellings: { duskguard: 8 } });
  const hero = createHero({ id: 'v', name: 'Варгард', owner: 1, x: 2, y: 2 });
  hero.army[0] = createCreatureStack('shadebow', 2, CREATURES.shadebow.hp);
  const state = { day: 2, players: [{ id: 0, isAI: false, resources: createResourcePool({ gold: 100 }) }, { id: 1, isAI: true, resources: createResourcePool({ gold: 10000, ore: 20, wood: 20 }) }], heroes: [hero], towns: [town], map: { width: 5, height: 5, terrain: Array(25).fill(0), roads: Array(25).fill(false), objects: [] } };
  const result = runAiTurn(state, 1);
  assert.ok(result.recruited.some(entry => entry.includes('duskguard')));
  assert.ok(hero.army.some(stack => stack?.creatureId === 'duskguard' && stack.count > 0));
});

test('Duskhold faction dwelling build grants its own weekly recruitment stock', () => {
  const town = createTown({ id: 'dusk', name: 'Duskhold', faction: 'duskhold' });
  const player = { resources: createResourcePool({ gold: 1000, ore: 10 }) };
  const result = buildStructure(town, player, 'dwelling_duskguard');
  assert.equal(result.ok, true);
  assert.equal(town.dwellings.duskguard, CREATURES.duskguard.growth);
});

test('animated Duskhold AI turn yields a tactical battle event for its neutral encounter', async () => {
  const town = createTown({ id: 'dusk', name: 'Сумрачная крепость', owner: 1, faction: 'duskhold', x: 4, y: 4, buildings: { village_hall: true, dwelling_duskguard: true }, dwellings: { duskguard: 0 } });
  const hero = createHero({ id: 'v', name: 'Варгард', owner: 1, x: 1, y: 2 });
  hero.army[0] = createCreatureStack('duskguard', 20, CREATURES.duskguard.hp);
  const monster = { type: 'monster', id: 'guard', x: 2, y: 2, creatureId: 'spearman', count: 1 };
  const state = {
    day: 2,
    players: [{ id: 0, isAI: false, resources: createResourcePool({ gold: 100 }) }, { id: 1, isAI: true, resources: createResourcePool({ gold: 10000 }) }],
    heroes: [hero], towns: [town],
    map: { width: 6, height: 6, terrain: Array(36).fill(0), roads: Array(36).fill(false), objects: [monster, { type: 'resource', id: 'gold', x: 3, y: 2, resource: 'gold', amount: 100 }] }
  };
  let battleResult = null;
  const result = await runAiTurnAnimated(state, 1, event => {
    if (event.type === 'ai_battle') {
      const outcome = runToEnd(event.battle);
      return {
        ...outcome,
        survivors: getSurvivingAttackerStacks(event.battle),
        defenderSurvivors: getSurvivingDefenderStacks(event.battle)
      };
    }
    if (event.type === 'ai_battle_result') battleResult = event.outcome;
  }, 0);
  assert.ok(battleResult?.winner);
  assert.ok(Array.isArray(battleResult.survivors));
  assert.equal(result.battles, 1);
  assert.equal(state.map.objects.some(o => o.id === 'guard'), false);
});
