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
