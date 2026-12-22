import test from 'node:test';
import assert from 'node:assert/strict';
import { createHero, createTown, createCreatureStack, createResourcePool, createTileMap } from '../src/data/types.js';
import { CREATURES } from '../src/data/creatures.js';
import { FACTIONS } from '../src/data/factions.js';
import { chooseRegroupAssignment, chooseRecruitmentFallback, recruitFallbackAtTown } from '../src/core/ai-fallback.js';

function hero(id, x, y, count = 20) {
  const value = createHero({ id, owner: 1, name: id, x, y, attack: 0, defense: 0 });
  value.movementPoints = 1500;
  value.army = Array(7).fill(null);
  value.army[0] = createCreatureStack('spearman', count, CREATURES.spearman.hp);
  return value;
}

function regroupFixture() {
  const map = createTileMap(8, 5, 0);
  const receiver = hero('receiver', 3, 2, 20);
  const isolated = hero('isolated', 1, 2, 20);
  const enemyTown = createTown({ id: 'enemy-town', owner: 0, name: 'Enemy', faction: 'castle', x: 6, y: 2 });
  enemyTown.garrison[0] = createCreatureStack('spearman', 25, CREATURES.spearman.hp);
  return {
    day: 3, map, heroes: [receiver, isolated], towns: [enemyTown],
    players: [{ id: 0, resources: createResourcePool() }, { id: 1, resources: createResourcePool() }]
  };
}

test('regroup selects a reachable friendly rendezvous when combined force materially improves a concrete assault', () => {
  const state = regroupFixture();
  const before = structuredClone(state);
  const result = chooseRegroupAssignment(state, state.heroes[1], 1);
  assert.ok(result, 'the two-hero assault should materially outperform either hero alone');
  assert.equal(result.hero.id, 'receiver');
  assert.ok(result.improvement >= 20);
  assert.deepEqual(state, before, 'planning must not mutate game state');
});

test('regroup is rejected when there is no concrete enemy town or hero objective', () => {
  const state = regroupFixture();
  state.towns = [];
  assert.equal(chooseRegroupAssignment(state, state.heroes[1], 1), null);
});

test('regroup tie-breaking is deterministic', () => {
  const state = regroupFixture();
  const first = chooseRegroupAssignment(state, state.heroes[1], 1);
  const second = chooseRegroupAssignment(state, state.heroes[1], 1);
  assert.deepEqual(first, second);
});

test('recruitment fallback preserves the next-building reserve and requires a compatible hero slot', () => {
  const map = createTileMap(6, 4, 0);
  const h = hero('recruiter', 1, 1, 5);
  const town = createTown({ id: 'recruit-town', owner: 1, name: 'Recruit', faction: 'castle', x: 4, y: 1 });
  town.dwellings = { spearman: 10 };
  town.buildings = Object.fromEntries(FACTIONS.castle.ai.buildingPriority.map(id => [id, true]));
  const state = { map, heroes: [h], towns: [town] };
  const player = { resources: createResourcePool({ gold: 1000 }) };
  const result = chooseRecruitmentFallback(state, h, 1, player);
  assert.ok(result);
  assert.equal(result.town.id, town.id);
  assert.equal(result.creatureId, 'spearman');
  assert.ok(result.count > 0);

  h.army = Array.from({ length: 7 }, (_, index) => createCreatureStack(
    Object.keys(CREATURES).filter(id => id !== 'spearman')[index], 1, 1
  ));
  assert.equal(chooseRecruitmentFallback(state, h, 1, player), null,
    'a new creature type must not be recruited when the hero has no compatible or empty slot');
});

test('fallback recruitment executes only after arrival and transfers the hired stack to the hero', () => {
  const map = createTileMap(6, 4, 0);
  const h = hero('recruiter', 4, 1, 5);
  const town = createTown({ id: 'recruit-town', owner: 1, name: 'Recruit', faction: 'castle', x: 4, y: 1 });
  town.dwellings = { spearman: 10 };
  town.buildings = Object.fromEntries(FACTIONS.castle.ai.buildingPriority.map(id => [id, true]));
  const player = { resources: createResourcePool({ gold: 1000 }) };
  const assignment = { creatureId: 'spearman', count: 3 };
  const summary = { recruited: [] };
  const before = player.resources.gold;
  assert.equal(recruitFallbackAtTown(town, { ...h, x: 3, y: 1 }, player, assignment, summary), false);
  assert.equal(player.resources.gold, before);
  assert.equal(recruitFallbackAtTown(town, h, player, assignment, summary), true);
  assert.equal(h.army[0].count, 8);
  assert.equal(town.garrison.every(stack => stack === null), true);
  assert.deepEqual(summary.recruited, ['recruit-town:spearmanx3']);
});
