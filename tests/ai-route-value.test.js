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
 ¶»§q«^