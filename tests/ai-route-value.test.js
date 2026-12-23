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

test('AI can collect safe rewards on the way to an enemy hero objective', () => {
  const { state, hero, blocked } = fixture([
    { id: 'return-wood', type: 'resource', resource: 'wood', amount: 5, x: 4, y: 2 }
  ]);
  const target = { id: 'enemy-hero', owner: 0, objectiveType: 'hero', x: 8, y: 2 };
  const directPath = findPath(state.map, hero, target, blocked);
  const route = findValuableIntermediateRoute({
    state, hero, target, playerId: 1, blocked, directPath
  });

  assert.ok(route);
  assert.equal(route.intermediate.id, 'return-wood');
  assert.deepEqual(
    { x: route.path.tiles.at(-1).x, y: route.path.tiles.at(-1).y },
    { x: target.x, y: target.y }
  );
});

test('AI can collect safe rewards on the way to a neutral monster objective', () => {
  const { state, hero, blocked } = fixture([
    { id: 'return-gold', type: 'resource', resource: 'gold', amount: 500, x: 4, y: 2 }
  ]);
  const target = {
    id: 'guarded-monster', objectiveType: 'monster',
    type: 'monster', creatureId: 'spearman', count: 1, x: 8, y: 2
  };
  const directPath = findPath(state.map, hero, target, blocked);
  const route = findValuableIntermediateRoute({
    state, hero, target, playerId: 1, blocked, directPath
  });

  assert.ok(route);
  assert.equal(route.intermediate.id, 'return-gold');
  assert.deepEqual(
    { x: route.path.tiles.at(-1).x, y: route.path.tiles.at(-1).y },
    { x: target.x, y: target.y }
  );
});

test('AI never diverts a town-defense assignment through an optional resource reward', () => {
  const { state, hero, blocked } = fixture([
    { id: 'optional-wood', type: 'resource', resource: 'wood', amount: 50, x: 4, y: 2 }
  ]);
  const target = {
    id: 'owned-town', owner: 1, objectiveType: 'town_defense', x: 8, y: 2
  };
  const directPath = findPath(state.map, hero, target, blocked);
  const route = findValuableIntermediateRoute({
    state, hero, target, playerId: 1, blocked, directPath
  });

  assert.equal(route, null);
});
