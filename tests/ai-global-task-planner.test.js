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
  }), false);¶»§q«^