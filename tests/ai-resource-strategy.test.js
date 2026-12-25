import test from 'node:test';
import assert from 'node:assert/strict';
import { getPlannedResourceRequirements, getProjectedResourceStock, getResourcePickupValue } from '../src/core/ai-resource-strategy.js';
import { createResourcePool, createTown, createTileMap } from '../src/data/types.js';
import { CREATURES } from '../src/data/creatures.js';

function fixture() {
  const map = createTileMap(5, 5, 0);
  map.objects.push({ id: 'owned-wood-mine', type: 'mine', owner: 1, resource: 'wood', dailyIncome: 2 });
  return {
    day: 1, map,
    players: [{ id: 1, isAI: true, resources: createResourcePool({ wood: 1, gold: 500 }) }],
    towns: [createTown({ id: 'town', owner: 1, faction: 'castle', buildings: { town_hall: true }, dwellings: { spearman: 5 } })]
  };
}

test('all currently implemented creatures require only gold for recruitment', () => {
  for (const creature of Object.values(CREATURES)) {
    assert.deepEqual(Object.keys(creature.cost), ['gold'],
      `${creature.id} should not require rare resources until advanced creature tiers are implemented`);
  }
});

test('projected stock includes only already-owned resource mines and scales by arrival days', () => {
  const state = fixture();
  state.map.objects.push({ id: 'neutral-ore-mine', type: 'mine', owner: null, resource: 'wood', dailyIncome: 100 });
  assert.equal(getProjectedResourceStock({ state, playerId: 1, resource: 'wood', etaDays: 3 }), 7);
});

test('near-term resource requirements include planned building costs but exclude current recruitment', () => {
  const required = getPlannedResourceRequirements({ state: fixture(), playerId: 1 });
  assert.equal(required.wood, 5);
  assert.equal(required.gold, 5000,
    'the five available spearmen must not inflate strategic resource demand for planned construction');
});

test('pickup value rises when it closes an actionable resource deficit', () => {
  const state = fixture();
  const pickup = { type: 'resource', resource: 'wood', amount: 4 };
  const urgent = getResourcePickupValue({ state, playerId: 1, candidate: pickup, etaDays: 0 });
  state.map.objects[0].dailyIncome = 10;
  const mineCovered = getResourcePickupValue({ state, playerId: 1, candidate: pickup, etaDays: 1 });
  assert.ok(urgent > mineCovered);
});

test('resource value never exceeds twice its base tier and ignores irrelevant surplus', () => {
  const state = fixture();
  state.players[0].resources.wood = 1000;
  const value = getResourcePickupValue({
    state, playerId: 1, candidate: { resource: 'wood', amount: 20 }, etaDays: 5
  });
  assert.equal(value, 200);
});


test('only the useful share of a surplus pickup receives the scarcity premium', () => {
  const state = fixture();
  state.players[0].resources.wood = 0;
  const pickup = { resource: 'wood', amount: 100 };
  const value = getResourcePickupValue({ state, playerId: 1, candidate: pickup, etaDays: 0 });
  assert.equal(value, 210,
    'five useful wood should receive the scarcity premium while the surplus stays at base value');
});
