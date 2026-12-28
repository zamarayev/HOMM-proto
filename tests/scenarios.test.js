import test from 'node:test';
import assert from 'node:assert/strict';
import { createScenarioState, normalizeLoadedScenarioState } from '../src/core/scenario-loader.js';
import { createHero, createResourcePool, createTileMap, MAP_FEATURE, isPassable } from '../src/data/types.js';
import { TERRAIN } from '../src/data/terrain.js';
import { findPath } from '../src/core/pathfinding.js';
import { LARGE_STARTS } from '../src/scenarios/large/map.js';
import { applyBattleResult, visitTile } from '../src/core/adventure.js';
import { runAiTurn } from '../src/core/ai-player.js';
import { getAiLastTownLossDay } from '../src/core/ai-town-recovery.js';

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

test('AI last-town loss is detected when its only town is captured before its first turn', () => {
  const state = createScenarioState('classic');
  const aiTown = state.towns.find(town => town.owner === 1);
  assert.ok(aiTown);
  assert.equal(state.aiTownOwnershipSnapshots?.['1']?.[aiTown.id], 1,
    'new scenarios must seed the AI ownership baseline before any AI turn');

  state.day = 4;
  aiTown.owner = 0;
  runAiTurn(state, 1);

  assert.equal(getAiLastTownLossDay(state, 1), 4,
    'the first AI turn must detect the loss against the scenario-start ownership snapshot');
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

test('Nastenka remains a female hero in both scenarios and when loading older saves', () => {
  for (const scenarioId of ['classic', 'large']) {
    const state = createScenarioState(scenarioId);
    const nastenka = state.heroes.find(hero => hero.id === 'h2-demo-nastenka');
    assert.ok(nastenka);
    assert.equal(nastenka.gender, 'female');
    assert.equal(nastenka.name, 'Настенька');
  }

  const saved = createScenarioState('large');
  const nastenka = saved.heroes.find(hero => hero.id === 'h2-demo-nastenka');
  assert.ok(nastenka);
  nastenka.gender = 'male';
  nastenka.name = 'Nastenka';
  normalizeLoadedScenarioState(saved);
  assert.equal(nastenka.gender, 'female');
  assert.equal(nastenka.name, 'Настенька');
});

test('large map guarantees every resource mine and rare-resource pile near both players across seeds', () => {
  const resourceTypes = ['wood', 'ore', 'gold', 'mercury', 'sulfur', 'crystal', 'gems'];
  const rareTypes = ['mercury', 'sulfur', 'crystal', 'gems'];

  for (let seed = 1; seed <= 24; seed++) {
    const state = createScenarioState('large', seed);
    for (const owner of [0, 1]) {
      const starts = LARGE_STARTS.filter(start => start.owner === owner).map(start => start.hero);
      const inHomeRegion = (object, maxDistance = 16) => starts.some(start => Math.hypot(object.x - start.x, object.y - start.y) <= maxDistance);
      const nearbyMines = state.map.objects.filter(object => object.type === 'mine' && inHomeRegion(object));
      const nearbyPiles = state.map.objects.filter(object => object.type === 'resource' && inHomeRegion(object, 18));

      for (const resource of resourceTypes) {
        assert.ok(nearbyMines.some(mine => mine.resource === resource),
          `seed ${seed}: player ${owner} has no nearby ${resource} mine`);
      }
      for (const resource of rareTypes) {
        assert.ok(nearbyPiles.some(pile => pile.resource === resource),
          `seed ${seed}: player ${owner} has no nearby ${resource} pickup`);
      }
    }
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

test('large map generates all four blocking scenery types without sealing starting roads', () => {
  for (let seed = 1; seed <= 24; seed++) {
    const state = createScenarioState('large', seed);
    const features = state.map.features;
    assert.ok(Array.isArray(features) && features.length === state.map.width * state.map.height);
    for (const type of [MAP_FEATURE.FOREST, MAP_FEATURE.SNOW_FOREST, MAP_FEATURE.MOUNTAIN, MAP_FEATURE.SNOW_MOUNTAIN]) {
      assert.ok(features.includes(type), `seed ${seed}: missing scenery feature ${type}`);
    }
    for (const start of LARGE_STARTS) {
      assert.equal(isPassable(state.map, start.hero.x, start.hero.y), true);
      assert.ok(findPath(state.map, start.hero, { x: 28, y: 19 }), `seed ${seed}: start route blocked`);
    }
  }
});

test('AI heroes can route around blocking scenery to every strategic resource on representative Large seeds', () => {
  for (const seed of [1, 7, 13, 24]) {
    const state = createScenarioState('large', seed);
    const strategicTargets = state.map.objects.filter(object => object.type === 'mine' || object.type === 'resource');
    for (const start of LARGE_STARTS) {
      for (const target of strategicTargets) {
        assert.ok(
          findPath(state.map, start.hero, { x: target.x, y: target.y }),
          `seed ${seed}: hero at ${start.hero.x},${start.hero.y} cannot reach ${target.type} ${target.id}`
        );
      }
    }
    const ai = state.heroes.filter(hero => hero.owner === 1);
    const summary = runAiTurn(state, 1);
    assert.equal(summary.playerId, 1);
    for (const hero of ai) {
      assert.equal(isPassable(state.map, hero.x, hero.y), true,
        `seed ${seed}: AI hero ${hero.id} ended on an impassable tile`);
    }
  }
});

test('large-map scenery never overlaps water and snowy features stay in snow biomes', () => {
  for (let seed = 1; seed <= 48; seed++) {
    const state = createScenarioState('large', seed);
    for (let index = 0; index < state.map.features.length; index++) {
      const feature = state.map.features[index];
      if (!feature) continue;
      const terrainId = state.map.terrain[index];
      assert.equal(TERRAIN[terrainId]?.passable, true,
        `seed ${seed}: scenery ${feature} overlaps impassable terrain at tile ${index}`);
      const snowyFeature = feature === MAP_FEATURE.SNOW_FOREST || feature === MAP_FEATURE.SNOW_MOUNTAIN;
      assert.equal(terrainId === 3, snowyFeature,
        `seed ${seed}: scenery ${feature} does not match terrain ${terrainId} at tile ${index}`);
    }
  }
});
