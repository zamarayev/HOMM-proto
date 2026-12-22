import test from 'node:test';
import assert from 'node:assert/strict';
import { endDayCycle } from '../src/core/adventure.js';

test('one-player cycle ends after one turn', () => {
  const state = { players: [{}], currentPlayer: 0, day: 1 };
  let calls = 0;
  const events = endDayCycle(state, s => {
    calls++;
    s.currentPlayer = 0;
    s.day++;
    return [{ type: 'day', day: s.day }];
  });
  assert.equal(calls, 1);
  assert.deepEqual(events, [{ type: 'day', day: 2 }]);
});

test('two-player cycle preserves the normal player 0 -> player 1 -> new day sequence', () => {
  const state = { players: [{}, {}], currentPlayer: 0 };
  const visited = [];
  const events = endDayCycle(state, s => {
    s.currentPlayer = (s.currentPlayer + 1) % s.players.length;
    visited.push(s.currentPlayer);
    return [{ type: 'turn', player: s.currentPlayer }];
  });
  assert.deepEqual(visited, [1, 0]);
  assert.deepEqual(events, [{ type: 'turn', player: 1 }, { type: 'turn', player: 0 }]);
  assert.equal(state.currentPlayer, 0);
});

test('multi-player cycle starting from a non-zero player ends at player 0', () => {
  const state = { players: [{}, {}, {}, {}], currentPlayer: 2 };
  let calls = 0;
  endDayCycle(state, s => {
    calls++;
    s.currentPlayer = (s.currentPlayer + 1) % s.players.length;
    return [];
  });
  assert.equal(calls, 2);
  assert.equal(state.currentPlayer, 0);
});

test('rejects missing or empty players before invoking endTurn', () => {
  let calls = 0;
  const endTurn = () => { calls++; return []; };
  assert.throws(() => endDayCycle({}, endTurn), /at least one player/);
  assert.throws(() => endDayCycle({ players: [] }, endTurn), /at least one player/);
  assert.equal(calls, 0);
});

test('rejects invalid currentPlayer before invoking endTurn', () => {
  let calls = 0;
  const endTurn = () => { calls++; return []; };
  for (const currentPlayer of [-1, 2, 0.5, Number.NaN]) {
    assert.throws(
      () => endDayCycle({ players: [{}, {}], currentPlayer }, endTurn),
      /currentPlayer is outside/
    );
  }
  assert.equal(calls, 0);
});

test('stops immediately when endTurn does not advance the player', () => {
  const state = { players: [{}, {}], currentPlayer: 0 };
  let calls = 0;
  assert.throws(() => endDayCycle(state, () => {
    calls++;
    return [];
  }), /did not advance/);
  assert.equal(calls, 1);
});

test('rejects an invalid player index returned by endTurn', () => {
  const state = { players: [{}, {}], currentPlayer: 0 };
  assert.throws(() => endDayCycle(state, s => {
    s.currentPlayer = 9;
    return [];
  }), /endTurn produced an invalid currentPlayer/);
});

test('bounds a cycling callback that never returns to player 0', () => {
  const state = { players: [{}, {}, {}], currentPlayer: 1 };
  let calls = 0;
  assert.throws(() => endDayCycle(state, s => {
    calls++;
    s.currentPlayer = s.currentPlayer === 1 ? 2 : 1;
    return [];
  }), /did not return to player 0 within the player limit/);
  assert.equal(calls, state.players.length);
});

test('integrates with the real endTurn implementation for the two-player game', async () => {
  const { endTurn } = await import('../src/core/turn-system.js');
  const { createResourcePool } = await import('../src/data/types.js');
  const state = {
    players: [
      { id: 0, resources: createResourcePool() },
      { id: 1, resources: createResourcePool() }
    ],
    currentPlayer: 0,
    day: 1,
    heroes: [],
    towns: [],
    map: { objects: [] }
  };
  const events = endDayCycle(state, endTurn);
  assert.equal(state.currentPlayer, 0);
  assert.equal(state.day, 2);
  assert.equal(events.filter(event => event.type === 'day').length, 1);
});

test('rejects a one-player callback that does not advance the day', () => {
  const state = { players: [{}], currentPlayer: 0, day: 4 };
  let calls = 0;
  assert.throws(() => endDayCycle(state, () => {
    calls++;
    return [];
  }), /did not advance the day/);
  assert.equal(calls, 1);
  assert.equal(state.day, 4);
});


test('canonical endTurn starts and expires town recovery on global day boundaries', async () => {
  const { endTurn } = await import('../src/core/turn-system.js');
  const state = {
    players: [
      { id: 0, everOwnedTown: true, resources: { wood: 0, ore: 0, mercury: 0, sulfur: 0, crystal: 0, gems: 0, gold: 0 } },
      { id: 1, isAI: true, resources: { wood: 0, ore: 0, mercury: 0, sulfur: 0, crystal: 0, gems: 0, gold: 0 } }
    ],
    currentPlayer: 1,
    day: 1,
    heroes: [],
    towns: [{ id: 'enemy-town', owner: 1, buildings: {}, dwellings: {}, builtToday: false }],
    map: { objects: [] }
  };

  let events = endTurn(state);
  assert.equal(state.day, 2);
  assert.deepEqual(state.players[0].townRecovery, { startedDay: 1, deadlineDay: 8 });
  assert.equal(events.some(event => event.type === 'player_defeated'), false);

  for (let expectedDay = 3; expectedDay <= 8; expectedDay++) {
    state.currentPlayer = 1;
    events = endTurn(state);
    assert.equal(state.day, expectedDay);
    if (expectedDay < 8) {
      assert.equal(state.players[0].defeated, undefined);
      assert.equal(events.some(event => event.type === 'player_defeated'), false);
    }
  }
  assert.equal(state.players[0].defeated, true);
  assert.ok(events.some(event => event.type === 'player_defeated' && event.player === 0 && event.day === 8));
});
