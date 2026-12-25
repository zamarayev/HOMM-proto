import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getAiTownRecoveryAge,
  getAiLastTownLossDay,
  isAiForcedTownRecoveryActive,
  getAiTownRecoveryBuildingPriority,
  getAiTownRecoveryRecords,
  updateAiTownRecoveryState
} from '../src/core/ai-town-recovery.js';
import { FACTIONS } from '../src/data/factions.js';

test('lost AI towns are detected and recovery records survive a JSON save/load', () => {
  const state = {
    day: 1,
    towns: [{ id: 'capital', owner: 1 }, { id: 'outpost', owner: 1 }]
  };
  assert.deepEqual(updateAiTownRecoveryState(state, 1), {});

  state.day = 3;
  state.towns[1].owner = 0;
  const records = updateAiTownRecoveryState(state, 1);
  assert.deepEqual(records.outpost, {
    townId: 'outpost', lostDay: 3, currentOwnerId: 0
  });

  const restored = JSON.parse(JSON.stringify(state));
  assert.deepEqual(getAiTownRecoveryRecords(restored, 1), records);
  assert.equal(getAiTownRecoveryAge(records.outpost, 5), 2);
});

test('forced breakthrough activates on the seventh day after the final town is lost and clears on recapture', () => {
  const state = { day: 1, towns: [{ id: 'last-town', owner: 1 }] };
  updateAiTownRecoveryState(state, 1);

  state.day = 2;
  state.towns[0].owner = 0;
  updateAiTownRecoveryState(state, 1);

  assert.equal(getAiLastTownLossDay(state, 1), 2);
  assert.equal(isAiForcedTownRecoveryActive(state, 1, 7), false,
    'the six days after the loss day have not all elapsed yet');
  assert.equal(isAiForcedTownRecoveryActive(state, 1, 8), true,
    'the loss day is day one, so the forced breakthrough starts on day seven');

  state.day = 8;
  state.towns[0].owner = 1;
  updateAiTownRecoveryState(state, 1);
  assert.equal(getAiLastTownLossDay(state, 1), null);
  assert.equal(isAiForcedTownRecoveryActive(state, 1, 8), false);
});

test('ordinary town recovery records elapsed days without a seven-day deadline', () => {
  assert.equal(getAiTownRecoveryAge({ lostDay: 3 }, 5), 2);
  assert.equal(getAiTownRecoveryAge({ lostDay: 3 }, 10), 7);
  assert.equal(getAiTownRecoveryAge({ lostDay: 3 }, 23), 20,
    'ordinary expeditions and recovery objectives do not expire after seven days');
});

test('recovery record clears when the AI regains the town', () => {
  const state = { day: 1, towns: [{ id: 'capital', owner: 1 }] };
  updateAiTownRecoveryState(state, 1);
  state.day = 2;
  state.towns[0].owner = 0;
  updateAiTownRecoveryState(state, 1);
  state.day = 4;
  state.towns[0].owner = 1;
  assert.deepEqual(updateAiTownRecoveryState(state, 1), {});
  assert.deepEqual(getAiTownRecoveryRecords(state, 1), {});
});

test('recovery building order prioritizes available native dwellings and their prerequisites', () => {
  const priorities = FACTIONS.castle.ai.buildingPriority;
  const town = { faction: 'castle', buildings: { village_hall: true } };
  const ordered = getAiTownRecoveryBuildingPriority(town, priorities);
  assert.equal(ordered[0], 'dwelling_spearman');

  town.buildings.dwelling_spearman = true;
  const next = getAiTownRecoveryBuildingPriority(town, priorities);
  assert.equal(next[0], 'dwelling_archer',
    'the next available native dwelling is prioritized before its higher-tier unlocks');
});
