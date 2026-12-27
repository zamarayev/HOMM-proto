import test from 'node:test';
import assert from 'node:assert/strict';
import { createHero, createTown } from '../src/data/types.js';
import { visitTile, applyTownBattleResult } from '../src/core/adventure.js';

function makeState() {
  return {
    day: 3,
    players: [{ id: 0 }, { id: 1, isAI: true }],
    heroes: [],
    towns: [createTown({ id: 'last', name: 'Last', owner: 0, x: 2, y: 2 })],
    map: { width: 5, height: 5, objects: [] }
  };
}

test('unguarded town capture clears the recovering player state and starts it for previous owner', () => {
  const state = makeState();
  state.towns[0].owner = 1;
  const hero = createHero({ id: 'h-human', name: 'Human', owner: 0, x: 2, y: 2 });
  state.heroes.push(hero);
  const events = visitTile(state, hero);
  assert.ok(events.some(event => event.type === 'capture_town'));
  assert.deepEqual(state.players[1].townRecovery, { startedDay: 3, deadlineDay: 10 });
  assert.equal(state.players[0].townRecovery, undefined);
});

test('town battle capture starts recovery for the defeated last-town owner', () => {
  const state = makeState();
  const hero = createHero({ id: 'h-ai', name: 'AI', owner: 1, x: 2, y: 2 });
  const town = state.towns[0];
  applyTownBattleResult(state, hero, town, { winner: 'attacker' }, [], [], { x: 1, y: 2 });
  assert.deepEqual(state.players[0].townRecovery, { startedDay: 3, deadlineDay: 10 });
  assert.equal(town.owner, 1);
});

test('capturing a town while in recovery clears the timer', () => {
  const state = makeState();
  state.players[0].townRecovery = { startedDay: 1, deadlineDay: 8 };
  state.towns[0].owner = 1;
  const hero = createHero({ id: 'h-human', name: 'Human', owner: 0, x: 2, y: 2 });
  visitTile(state, hero);
  assert.equal(state.players[0].townRecovery, undefined);
});
