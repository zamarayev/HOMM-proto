import test from 'node:test';
import assert from 'node:assert/strict';
import { createScenarioState, normalizeLoadedScenarioState } from '../src/core/scenario-loader.js';
import { createHero, createResourcePool, createTileMap } from '../src/data/types.js';
import { applyBattleResult, visitTile } from '../src/core/adventure.js';
import { runAiTurn } from '../src/core/ai-player.js';

test('scenario registry creates the original classic map without changing its dimensions', () => {
  const state = createScenarioState('classic');
  assert.equal(state.map.width, 28);
  assert.equal(state.map.height, 20);
  assert.equal(state.scenarioId, 'classic');
  assert.equal(state.heroes.filter(hero => hero.owner === 0).length, 2);
  assert.equal(state.heroes.filter(hero => hero.owner === 1).length, 1);
  assert.equal(state.towns.filter(town => town.owner === 0).length, 1);
  assert.equal(state.towns.filter(town => town.owner === 1).length, 1);
});

test('large scenario starts two heroes and two towns per side on a 56x40 map', () => {
  const state = createScenarioState('large');
  assert.equal(state.map.width, 56);
  assert.equal(state.map.height, 40);
  assert.equal(state.scenarioId, 'large');
  assert.equal(state.heroes.filter(hero => hero.owner === 0).length, 2);
  assert.equal(state.heroes.filter(hero => hero.owner === 1).length, 2);
  assert.equal(state.towns.filter(town => town.owner === 0).length, 2);
  assert.equal(state.towns.filter(town => town.owner === 1).length, 2);
  for (const hero of state.heroes) {
    assert.ok(hero.x >= 0 && hero.x < state.map.width);
    assert.ok(hero.y >= 0 && hero.y < state.map.height);
    assert.ok(state.towns.some(town => town.owner === hero.owner && town.x === hero.x && town.y === hero.y),
      `${hero.name} must start at its assigned castle`);
  }
});

test('AI can process a kingdom with two castles and two stationed heroes', () => {
  const state = createScenarioState('large');
  for (const hero of state.heroes.filter(entry => entry.owner === 1)) hero.movementPoints = 0;
  const summary = runAiTurn(state, 1);
  assert.equal(summary.playerId, 1);
  assert.equal(state.towns.filter(town => town.owner === 1).length, 2);
  assert.equal(state.heroes.filter(hero => hero.owner === 1).length, 2);
});

test('large map generation is deterministic and mixes guarded and unguarded valuable points', () => {
  const first = createScenarioState('large', 123);
  const second = createScenarioState('large', 123);
  assert.deepEqual(first.map, second.map);
  const points = first.map.objects.filter(object => object.type === 'mine' || object.type === 'resource');
  const guarded = points.filter(object => object.guardMonsterId);
  const unguarded = points.filter(object => !object.guardMonsterId);
  assert.ok(guarded.length >= 8);
  assert.ok(unguarded.length >= 8);
  for (const object of guarded) {
    const guard = first.map.objects.find(entry => entry.id === object.guardMonsterId);
    assert.ok(guard);
    assert.equal(guard.type, 'monster');
    assert.equal(guard.x, object.x);
    assert.equal(guard.y, object.y);
    assert.equal(guard.guardedObjectId, object.id);
  }
});

test('legacy saves without scenario metadata stay classic and keep their saved map', () => {
  const legacy = createScenarioState('classic');
  const savedMap = legacy.map;
  delete legacy.scenarioId;
  delete legacy.scenarioVersion;
  const loaded = normalizeLoadedScenarioState(legacy);
  assert.equal(loaded.scenarioId, 'classic');
  assert.equal(loaded.scenarioVersion, 1);
  assert.equal(loaded.map, savedMap);
  assert.equal(loaded.map.width, 28);
});

test('a neutral guard blocks pickup until the stack is defeated', () => {
  const map = createTileMap(5, 5);
  const hero = createHero({ id: 'guard-test-hero', name: 'Test', x: 2, y: 2 });
  hero.army[0] = { creatureId: 'spearman', count: 10, topHp: 10 };
  const resource = { type: 'resource', id: 'guarded-gold', x: 2, y: 2, resource: 'gold', amount: 500, guardMonsterId: 'guard-gold' };
  const guard = { type: 'monster', id: 'guard-gold', x: 2, y: 2, creatureId: 'archer', count: 4, guardedObjectId: resource.id };
  map.objects.push(resource, guard);
  const state = {
    map,
    players: [{ id: 0, resources: createResourcePool({}) }],
    heroes: [hero],
    towns: []
  };

  const firstVisit = visitTile(state, hero);
  assert.equal(firstVisit[0].type, 'encounter');
  assert.equal(state.players[0].resources.gold, 0);
  assert.ok(map.objects.some(object => object.id === resource.id));

  applyBattleResult(state, hero, guard, { winner: 'attacker' }, hero.army, { x: 1, y: 2 });
  const afterVictory = visitTile(state, hero);
  assert.equal(afterVictory[0].type, 'pickup');
  assert.equal(state.players[0].resources.gold, 500);
  assert.ok(!map.objects.some(object => object.id === resource.id));
});
