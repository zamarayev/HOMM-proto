import test from 'node:test';
import assert from 'node:assert/strict';
import { advanceTownRecoveryDay, syncTownRecoveryState } from '../src/core/town-recovery.js';

function makeState() {
  return {
    day: 1,
    players: [{ id: 0 }, { id: 1, isAI: true }],
    towns: [{ id: 'home', owner: 0 }, { id: 'enemy', owner: 1 }]
  };
}

test('losing the last town starts an inclusive seven-day window for human and AI', () => {
  const state = makeState();
  state.players[0].everOwnedTown = true;
  state.towns[0].owner = 1;
  const recovery = syncTownRecoveryState(state, 0);
  assert.deepEqual(recovery, { startedDay: 1, deadlineDay: 8 });
  state.players[1].everOwnedTown = true;
  state.towns[0].owner = 0;
  state.towns[1].owner = 0;
  assert.deepEqual(syncTownRecoveryState(state, 1), { startedDay: 1, deadlineDay: 8 });
});

test('losing a town while another remains does not start recovery', () => {
  const state = makeState();
  state.towns.push({ id: 'second-home', owner: 0 });
  state.towns[0].owner = 1;
  assert.equal(syncTownRecoveryState(state, 0), null);
});

test('capturing any town clears recovery immediately', () => {
  const state = makeState();
  state.players[0].everOwnedTown = true;
  state.towns[0].owner = 1;
  syncTownRecoveryState(state, 0);
  state.towns[1].owner = 0;
  assert.equal(syncTownRecoveryState(state, 0), null);
  assert.equal(state.players[0].townRecovery, undefined);
});

test('defeat occurs only after day seven fully elapses', () => {
  const state = makeState();
  state.players[0].everOwnedTown = true;
  state.towns[0].owner = 1;
  syncTownRecoveryState(state, 0);
  for (let day = 2; day <= 7; day++) {
    state.day = day;
    assert.deepEqual(advanceTownRecoveryDay(state, day - 1), []);
    assert.equal(state.players[0].defeated, undefined);
  }
  state.day = 8;
  assert.deepEqual(advanceTownRecoveryDay(state, 7), [
    { type: 'player_defeated', player: 0, day: 8 }
  ]);
  assert.equal(state.players[0].defeated, true);
});

test('capturing a town on day seven prevents defeat at the day-eight boundary', () => {
  const state = makeState();
  state.players[0].everOwnedTown = true;
  state.towns[0].owner = 1;
  syncTownRecoveryState(state, 0);
  state.day = 7;
  state.towns[1].owner = 0;
  syncTownRecoveryState(state, 0);
  state.day = 8;
  assert.deepEqual(advanceTownRecoveryDay(state, 7), []);
  assert.equal(state.players[0].defeated, undefined);
});

test('re-losing the last town after recovery starts a fresh seven-day window', () => {
  const state = makeState();
  state.players[0].everOwnedTown = true;
  state.towns[0].owner = 1;
  syncTownRecoveryState(state, 0);
  state.towns[1].owner = 0;
  syncTownRecoveryState(state, 0);
  state.day = 4;
  state.towns[1].owner = 1;
  assert.deepEqual(syncTownRecoveryState(state, 0), { startedDay: 4, deadlineDay: 11 });
});

test('defeated players are not revived by later town ownership changes', () => {
  const state = makeState();
  state.players[0].defeated = true;
  state.towns[0].owner = 1;
  state.towns[1].owner = 0;
  assert.equal(syncTownRecoveryState(state, 0), null);
  assert.equal(state.players[0].defeated, true);
});

test('players who never owned a town do not enter recovery', () => {
  const state = makeState();
  state.towns = [];
  assert.equal(syncTownRecoveryState(state, 0), null);
  state.day = 2;
  assert.deepEqual(advanceTownRecoveryDay(state, 1), []);
  assert.equal(state.players[0].townRecovery, undefined);
});
