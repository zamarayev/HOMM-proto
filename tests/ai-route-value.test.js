import test from 'node:test';
import assert from 'node:assert/strict';
import { createTileMap, createHero } from '../src/data/types.js';
import { findPath } from '../src/core/pathfinding.js';
import { getAdventureBlockers } from '../src/core/adventure.js';
import {
  AI_ROUTE_VALUE_MAX_DETOUR,
  AI_ROUTE_VALUE_MAX_CANDIDATES,
  AI_ROUTE_VALUE_MAX_INTERMEDIATES,
  AI_ROUTE_VALUE_MAX_SEQUENCE_PAIRS,
  AI_TOWN_EXCURSION_RETURN_MAX_DAILY_RATIO,
  findValuableIntermediateRoute
} from '../src/core/ai-route-value.js';

function fixture(objects = []) {
  const map = createTileMap(9, 5);
  map.objects.push(...objects);
  const hero = createHero({
    id: 'ai-hero', owner: 1, name: 'AI Hero', x: 0, y: 2,
    movementPoints: 500
  });
  const target = {
    id: 'enemy-town', owner: 0, objectiveType: 'town',
    x: 8, y: 2, garrison: Array(7).fill(null)
  };
  const state = {
    map,
    heroes: [hero],
    towns: [target],
    players: [
      { id: 0, isAI: false, resources: { gold: 0, wood: 0, ore: 0 } },
      { id: 1, isAI: true, resources: { gold: 0, wood: 0, ore: 0 } }
    ]
  };
  const blocked = getAdventureBlockers(state, hero);
  const directPath = findPath(map, hero, target, blocked);
  return { state, hero, target, blocked, directPath };
}

test('AI route can collect a resource on the way to its town objective', () => {
  const { state, hero, target, blocked, directPath } = fixture([
    { id: 'wood-cache', type: 'resource', resource: 'wood', amount: 5, x: 4, y: 2 }
  ]);
  const route = findValuableIntermediateRoute({
    state, hero, target, playerId: 1, blocked, directPath
  });

  assert.ok(route);
  assert.equal(route.intermediate.id, 'wood-cache');
  assert.deepEqual(
    { x: route.path.tiles.at(-1).x, y: route.path.tiles.at(-1).y },
    { x: target.x, y: target.y }
  );
  assert.ok(route.path.tiles.some(tile => tile.x === 4 && tile.y === 2));
});

test('AI ignores a resource that requires an excessive detour', () => {
  const { state, hero, target, blocked, directPath } = fixture([
    { id: 'remote-cache', type: 'resource', resource: 'wood', amount: 1, x: 0, y: 0 }
  ]);
  const route = findValuableIntermediateRoute({
    state, hero, target, playerId: 1, blocked, directPath
  });

  assert.equal(route, null);
  assert.ok(AI_ROUTE_VALUE_MAX_DETOUR > 0);
});

test('AI only routes through neutral mines, not enemy-owned mines or monsters', () => {
  const { state, hero, target, blocked, directPath } = fixture([
    { id: 'enemy-mine', type: 'mine', resource: 'ore', dailyIncome: 2, owner: 0, x: 3, y: 2 },
    { id: 'neutral-monster', type: 'monster', creatureId: 'spearman', count: 1, x: 4, y: 2 }
  ]);
  const route = findValuableIntermediateRoute({
    state, hero, target, playerId: 1, blocked, directPath
  });

  assert.equal(route, null);
});

test('AI may route through a neutral mine without changing the final objective', () => {
  const { state, hero, target, blocked, directPath } = fixture([
    { id: 'neutral-mine', type: 'mine', resource: 'wood', dailyIncome: 2, owner: null, x: 4, y: 2 }
  ]);
  const route = findValuableIntermediateRoute({
    state, hero, target, playerId: 1, blocked, directPath
  });

  assert.ok(route);
  assert.equal(route.intermediate.id, 'neutral-mine');
  assert.deepEqual(
    { x: route.path.tiles.at(-1).x, y: route.path.tiles.at(-1).y },
    { x: target.x, y: target.y }
  );
});


test('AI ignores zero and invalid resource rewards as intermediate objectives', () => {
  const { state, hero, target, blocked, directPath } = fixture([
    { id: 'empty-cache', type: 'resource', resource: 'wood', amount: 0, x: 3, y: 2 },
    { id: 'invalid-cache', type: 'resource', resource: 'wood', amount: 'unknown', x: 4, y: 2 },
    { id: 'empty-mine', type: 'mine', resource: 'ore', dailyIncome: 0, owner: null, x: 5, y: 2 }
  ]);
  const route = findValuableIntermediateRoute({
    state, hero, target, playerId: 1, blocked, directPath
  });

  assert.equal(route, null);
});

test('AI does not divert a participant assigned to a coordinated force-concentration target', () => {
  const { state, hero, target, blocked, directPath } = fixture([
    { id: 'valuable-wood', type: 'resource', resource: 'wood', amount: 50, x: 4, y: 2 }
  ]);
  const route = findValuableIntermediateRoute({
    state, hero, target, playerId: 1, blocked, directPath,
    isForceConcentrationParticipant: true
  });

  assert.equal(route, null);
});

test('AI route valuation caps the number of candidate path searches', () => {
  assert.equal(AI_ROUTE_VALUE_MAX_CANDIDATES, 12);
});


test('AI route can collect two distinct safe rewards before its unchanged town objective', () => {
  const { state, hero, target, blocked, directPath } = fixture([
    { id: 'first-cache', type: 'resource', resource: 'wood', amount: 5, x: 2, y: 2 },
    { id: 'second-cache', type: 'resource', resource: 'ore', amount: 5, x: 6, y: 2 }
  ]);
  const route = findValuableIntermediateRoute({
    state, hero, target, playerId: 1, blocked, directPath
  });

  assert.ok(route);
  assert.deepEqual(route.intermediates.map(object => object.id), ['first-cache', 'second-cache']);
  assert.equal(route.intermediate.id, 'first-cache');
  assert.deepEqual(
    { x: route.path.tiles.at(-1).x, y: route.path.tiles.at(-1).y },
    { x: target.x, y: target.y }
  );
  const visited = route.path.tiles.map(tile => tile.x + ',' + tile.y);
  assert.equal(new Set(visited).size, visited.length);
});

test('AI action sequence search remains bounded', () => {
  assert.equal(AI_ROUTE_VALUE_MAX_INTERMEDIATES, 2);
  assert.equal(AI_ROUTE_VALUE_MAX_SEQUENCE_PAIRS, 24);
});


test('AI takes a valuable resource near its owned town and returns there in the same turn', async () => {
  const { state, hero } = fixture([
    { id: 'home-cache', type: 'resource', resource: 'wood', amount: 50, x: 3, y: 2 }
  ]);
  const home = { id: 'home-town', owner: 1, x: 0, y: 2 };
  state.towns.push(home);
  hero.x = 1;
  hero.y = 2;
  hero.movementPoints = 1000;
  const { findSafeTownExcursionRoute } = await import('../src/core/ai-route-value.js');
  const route = findSafeTownExcursionRoute({
    state, hero, playerId: 1, blocked: getAdventureBlockers(state, hero)
  });

  assert.ok(route);
  assert.equal(route.resource.id, 'home-cache');
  assert.equal(route.town.id, 'home-town');
  assert.deepEqual(
    { x: route.path.tiles.at(-1).x, y: route.path.tiles.at(-1).y },
    { x: home.x, y: home.y }
  );
  assert.ok(route.path.total <= hero.movementPoints);
});

test('AI does not take a town resource excursion if it cannot return in the same turn', async () => {
  const { state, hero } = fixture([
    { id: 'distant-cache', type: 'resource', resource: 'wood', amount: 50, x: 7, y: 4 }
  ]);
  const home = { id: 'home-town', owner: 1, x: 0, y: 2 };
  state.towns.push(home);
  hero.x = 1;
  hero.y = 2;
  hero.movementPoints = 200;
  const { findSafeTownExcursionRoute } = await import('../src/core/ai-route-value.js');
  const route = findSafeTownExcursionRoute({
    state, hero, playerId: 1, blocked: getAdventureBlockers(state, hero)
  });

  assert.equal(route, null);
});


test('AI allows a guarded overnight resource excursion when the return costs at most half a day', async () => {
  const { state, hero } = fixture([
    { id: 'overnight-cache', type: 'resource', resource: 'wood', amount: 50, x: 4, y: 2 }
  ]);
  const home = { id: 'home-town', owner: 1, x: 0, y: 2, garrison: Array(7).fill(null) };
  home.garrison[0] = { creatureId: 'spearman', count: 20, topHp: 10 };
  state.towns.push(home);
  hero.x = 1;
  hero.y = 2;
  hero.movementMax = 1000;
  hero.movementPoints = 500;
  const { findSafeTownExcursionRoute } = await import('../src/core/ai-route-value.js');
  const route = findSafeTownExcursionRoute({
    state, hero, playerId: 1, blocked: getAdventureBlockers(state, hero)
  });

  assert.ok(route);
  assert.equal(route.twoDay, true);
  assert.equal(route.resource.id, 'overnight-cache');
  assert.ok(route.returnPath.total <= hero.movementMax * AI_TOWN_EXCURSION_RETURN_MAX_DAILY_RATIO);
  assert.deepEqual(
    { x: route.path.tiles.at(-1).x, y: route.path.tiles.at(-1).y },
    { x: route.resource.x, y: route.resource.y }
  );
});

test('AI refuses an overnight resource excursion when the town has no garrison', async () => {
  const { state, hero } = fixture([
    { id: 'overnight-cache', type: 'resource', resource: 'wood', amount: 50, x: 4, y: 2 }
  ]);
  state.towns.push({ id: 'unguarded-town', owner: 1, x: 0, y: 2, garrison: Array(7).fill(null) });
  hero.x = 1;
  hero.y = 2;
  hero.movementMax = 1000;
  hero.movementPoints = 500;
  const { findSafeTownExcursionRoute } = await import('../src/core/ai-route-value.js');
  const route = findSafeTownExcursionRoute({
    state, hero, playerId: 1, blocked: getAdventureBlockers(state, hero)
  });

  assert.equal(route, null);
});


test('same-day-only excursion mode excludes every overnight route', async () => {
  const { state, hero } = fixture([
    { id: 'overnight-only-cache', type: 'resource', resource: 'wood', amount: 50, x: 4, y: 2 }
  ]);
  const home = { id: 'home-town', owner: 1, x: 0, y: 2, garrison: Array(7).fill(null) };
  home.garrison[0] = { creatureId: 'spearman', count: 20, topHp: 10 };
  state.towns.push(home);
  hero.x = 1;
  hero.y = 2;
  hero.movementMax = 1000;
  hero.movementPoints = 500;
  const { findSafeTownExcursionRoute } = await import('../src/core/ai-route-value.js');
  const route = findSafeTownExcursionRoute({
    state, hero, playerId: 1, blocked: getAdventureBlockers(state, hero),
    sameDayOnly: true, homeTownId: home.id
  });

  assert.equal(route, null,
    'a guaranteed-return override must never accept a two-day excursion');
});
