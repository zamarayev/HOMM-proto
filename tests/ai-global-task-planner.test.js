import test from 'node:test';
import assert from 'node:assert/strict';
import { createAiGlobalTaskPlan, AI_TASK_PRIORITIES } from '../src/core/ai-global-task-planner.js';

const heroes = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];

test('global task plan gives each hero at most one task', () => {
  const plan = createAiGlobalTaskPlan(heroes);
  assert.equal(plan.claim({ heroId: 'a', taskType: 'town_defense', targetId: 'town-1' }), true);
  assert.equal(plan.claim({ heroId: 'a', taskType: 'objective', targetId: 'mine-1' }), false);
  assert.equal(plan.getAssignment('a').taskType, 'town_defense');
  assert.equal(plan.getAssignments().length, 1);
});

test('exclusive task targets are reserved across heroes', () => {
  const plan = createAiGlobalTaskPlan(heroes);
  assert.equal(plan.claim({ heroId: 'a', taskType: 'town_defense', targetId: 'town-1' }), true);
  assert.equal(plan.claim({ heroId: 'b', taskType: 'town_defense', targetId: 'town-1' }), false);
  assert.deepEqual([...plan.getReservedTargetIds('town_defense')], ['town-1']);
});

test('failed replacement preserves the hero previous active task and reservation', () => {
  const plan = createAiGlobalTaskPlan(heroes);
  assert.equal(plan.claim({
    heroId: 'a', taskType: 'objective', targetId: 'mine-1'
  }), true);
  assert.equal(plan.claim({
    heroId: 'b', taskType: 'objective', targetId: 'mine-2'
  }), true);

  assert.equal(plan.claim({
    heroId: 'a', taskType: 'objective', targetId: 'mine-2', priority: 70
  }), false);

  assert.equal(plan.getAssignment('a').targetId, 'mine-1');
  assert.equal(plan.getTask('a').status, 'active');
  assert.equal(plan.getTask('b').targetId, 'mine-2');
  assert.deepEqual([...plan.getReservedTargetIds('objective')].sort(), ['mine-1', 'mine-2']);
});

test('town defense and its fallback share one reservation', () => {
  const firstPlan = createAiGlobalTaskPlan(heroes);
  assert.equal(firstPlan.claim({
    heroId: 'a', taskType: 'town_defense', targetId: 'town-1'
  }), true);
  assert.equal(firstPlan.claim({
    heroId: 'b', taskType: 'town_defense_fallback', targetId: 'town-1'
  }), false);

  const fallbackPlan = createAiGlobalTaskPlan(heroes);
  assert.equal(fallbackPlan.claim({
    heroId: 'a', taskType: 'town_defense_fallback', targetId: 'town-1'
  }), true);
  assert.equal(fallbackPlan.claim({
    heroId: 'b', taskType: 'town_defense', targetId: 'town-1'
  }), false);
  assert.deepEqual([...fallbackPlan.getReservedTargetIds('town_defense')], ['town-1']);
});

test('force concentration deliberately shares one objective among its participants', () => {
  const plan = createAiGlobalTaskPlan(heroes);
  assert.equal(plan.claim({
    heroId: 'a', taskType: 'force_concentration', targetId: 'enemy-town', groupId: 'assault-1'
  }), true);
  assert.equal(plan.claim({
    heroId: 'b', taskType: 'force_concentration', targetId: 'enemy-town', groupId: 'assault-1'
  }), true);
  assert.equal(plan.claim({
    heroId: 'c', taskType: 'objective', targetId: 'enemy-town'
  }), false);
  assert.deepEqual([...plan.getReservedTargetIds('objective')], ['enemy-town']);
  assert.equal(plan.getAssignments().length, 2);
});

test('a different concentration group cannot join an existing reservation', () => {
  const plan = createAiGlobalTaskPlan(heroes);
  assert.equal(plan.claim({
    heroId: 'a', taskType: 'force_concentration', targetId: 'enemy-town', groupId: 'assault-1'
  }), true);
  assert.equal(plan.claim({
    heroId: 'b', taskType: 'force_concentration', targetId: 'enemy-town', groupId: 'assault-2'
  }), false);
});

test('task priority metadata is deterministic and unknown heroes or task types are rejected', () => {
  const plan = createAiGlobalTaskPlan(heroes);
  assert.equal(AI_TASK_PRIORITIES.town_defense > AI_TASK_PRIORITIES.objective, true);
  assert.equal(plan.claim({ heroId: 'missing', taskType: 'objective', targetId: 'mine-1' }), false);
  assert.equal(plan.claim({ heroId: 'a', taskType: 'wander', targetId: 'tile-1' }), false);
});


test('task lifecycle facade exposes completion, invalidation and failure transitions', () => {
  const plan = createAiGlobalTaskPlan(heroes);
  assert.equal(plan.claim({ heroId: 'a', taskType: 'objective', targetId: 'mine-1' }), true);
  const task = plan.getTask('a');
  assert.equal(task.status, 'active');
  assert.equal(plan.complete('a'), true);
  assert.equal(plan.getTask('a').status, 'completed');

  assert.equal(plan.claim({ heroId: 'b', taskType: 'objective', targetId: 'mine-2' }), true);
  assert.equal(plan.invalidate('b'), true);
  assert.equal(plan.getTask('b').status, 'invalid');

  assert.equal(plan.claim({ heroId: 'c', taskType: 'objective', targetId: 'mine-3' }), true);
  assert.equal(plan.fail('c'), true);
  assert.equal(plan.getTask('c').status, 'failed');
});

test('hero can receive a new task after the previous task is completed', () => {
  const plan = createAiGlobalTaskPlan(heroes);
  assert.equal(plan.claim({ heroId: 'a', taskType: 'objective', targetId: 'mine-1' }), true);
  assert.equal(plan.complete('a'), true);
  assert.equal(plan.claim({ heroId: 'a', taskType: 'objective', targetId: 'mine-2' }), true);
  assert.equal(plan.getTask('a').targetId, 'mine-2');
  assert.equal(plan.getTask('a').status, 'active');
});

test('active task assignments survive a JSON save/load and restore reservations', () => {
  const state = {};
  const first = createAiGlobalTaskPlan(heroes, { state, playerId: 1, day: 4 });
  assert.equal(first.claim({
    heroId: 'a', taskType: 'objective', targetId: 'mine-1',
    metadata: { objectiveType: 'mine' }
  }), true);
  const restoredState = JSON.parse(JSON.stringify(state));
  const restored = createAiGlobalTaskPlan(heroes, {
    state: restoredState, playerId: 1, day: 5,
    snapshot: restoredState.aiTaskSnapshots['1']
  });
  assert.equal(restored.getTask('a').targetId, 'mine-1');
  assert.equal(restored.getTask('a').status, 'active');
  assert.equal(restored.claim({
    heroId: 'b', taskType: 'objective', targetId: 'mine-1'
  }), false);
  assert.equal(restored.getAssignment('a').taskType, 'objective');
});

test('reconciliation invalidates stale targets and releases their reservation', () => {
  const state = {};
  const plan = createAiGlobalTaskPlan(heroes, { state, playerId: 1 });
  assert.equal(plan.claim({ heroId: 'a', taskType: 'objective', targetId: 'mine-1' }), true);
  assert.equal(plan.reconcile(task => task.targetId !== 'mine-1'), true);
  assert.equal(plan.getTask('a'), null);
  assert.equal(plan.hasAssignment('a'), false);
  assert.equal(plan.claim({ heroId: 'b', taskType: 'objective', targetId: 'mine-1' }), true);
});


test('multiple hero assignments and shared concentration reservations survive save/load', () => {
  const state = {};
  const first = createAiGlobalTaskPlan(heroes, { state, playerId: 1, day: 7 });
  assert.equal(first.claim({
    heroId: 'a', taskType: 'force_concentration',
    targetId: 'enemy-town', groupId: 'assault-east'
  }), true);
  assert.equal(first.claim({
    heroId: 'b', taskType: 'force_concentration',
    targetId: 'enemy-town', groupId: 'assault-east'
  }), true);
  assert.equal(first.claim({
    heroId: 'c', taskType: 'objective', targetId: 'ore-mine'
  }), true);

  const restoredState = JSON.parse(JSON.stringify(state));
  const restoreHeroes = [...heroes, { id: 'd' }];
  const restored = createAiGlobalTaskPlan(restoreHeroes, {
    state: restoredState, playerId: 1, day: 8,
    snapshot: restoredState.aiTaskSnapshots['1']
  });

  assert.equal(restored.getTask('a').groupId, 'assault-east');
  assert.equal(restored.getTask('b').groupId, 'assault-east');
  assert.equal(restored.getTask('c').targetId, 'ore-mine');
  assert.equal(restored.claim({
    heroId: 'd', taskType: 'objective', targetId: 'enemy-town'
  }), false, 'a restored concentration group must retain its exclusive reservation');
  assert.equal(restored.claim({
    heroId: 'd', taskType: 'force_concentration',
    targetId: 'enemy-town', groupId: 'assault-west'
  }), false, 'a different group must not join the restored concentration reservation');
  assert.deepEqual([...restored.getReservedTargetIds('objective')].sort(),
    ['enemy-town', 'ore-mine']);
});


test('reconciliation invalidates a paused task restored from save when its target is stale', () => {
  const state = {};
  const first = createAiGlobalTaskPlan(heroes, { state, playerId: 1, day: 4 });
  assert.equal(first.claim({
    heroId: 'a', taskType: 'objective', targetId: 'captured-mine',
    metadata: { objectiveType: 'mine' }
  }), true);
  const taskId = first.getAssignment('a').taskId;
  assert.equal(first.pause('a'), true);

  const restoredState = JSON.parse(JSON.stringify(state));
  const restored = createAiGlobalTaskPlan(heroes, {
    state: restoredState, playerId: 1, day: 5,
    snapshot: restoredState.aiTaskSnapshots['1']
  });
  assert.equal(restored.getTask('a'), null, 'paused work is not an active assignment');
  assert.equal(restored.hasAssignment('a'), false);
  assert.equal(restored.reconcile(task => task.targetId !== 'captured-mine'), true);
  assert.equal(restored.resumePaused('a'), false, 'a stale paused task must not be resumed');
  assert.equal(restored.claim({
    heroId: 'b', taskType: 'objective', targetId: 'captured-mine'
  }), true, 'invalidating the paused task must release its reservation');
  assert.equal(restored.getTask('b').targetId, 'captured-mine');
  assert.equal(restoredState.aiTaskSnapshots['1'].tasks.find(task => task.id === taskId).status, 'invalid');
});

test('route assignment guard only accepts the task target currently assigned to the hero', () => {
  const plan = createAiGlobalTaskPlan(heroes);
  assert.equal(plan.claim({ heroId: 'a', taskType: 'objective', targetId: 'mine-1' }), true);
  assert.equal(plan.hasAssignmentForTarget('a', 'mine-1'), true);
  assert.equal(plan.hasAssignmentForTarget('a', 'mine-2'), false);
});

test('global task plan pauses a strategic assignment and resumes it after defense', () => {
  const state = {};
  const first = createAiGlobalTaskPlan(heroes, { state, playerId: 1, day: 4 });
  assert.equal(first.claim({
    heroId: 'a', taskType: 'objective', targetId: 'distant-mine',
    metadata: { objectiveType: 'mine' }
  }), true);
  const strategicTaskId = first.getAssignment('a').taskId;
  assert.equal(first.pause('a'), true);
  assert.equal(first.getTask('a'), null);
  assert.equal(first.claim({
    heroId: 'a', taskType: 'town_defense', targetId: 'home-town'
  }), true);
  assert.equal(first.getTask('a').targetId, 'home-town');

  assert.equal(first.complete('a'), true);
  assert.equal(first.resumePaused('a'), true);
  assert.equal(first.getTask('a').id, strategicTaskId);
  assert.equal(first.getTask('a').targetId, 'distant-mine');
  assert.equal(first.getTask('a').status, 'active');

  const restoredState = JSON.parse(JSON.stringify(state));
  const restored = createAiGlobalTaskPlan(heroes, {
    state: restoredState, playerId: 1, day: 5,
    snapshot: restoredState.aiTaskSnapshots['1']
  });
  assert.equal(restored.getTask('a').targetId, 'distant-mine');
  assert.equal(restored.getTask('a').status, 'active');
});
