import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AI_TASK_STATUS,
  createAiTaskManager
} from '../src/core/ai-task-manager.js';

const heroes = [{ id: 'hero-a' }, { id: 'hero-b' }];

test('task lifecycle moves through assigned, active, paused and completed', () => {
  const manager = createAiTaskManager({ heroes, day: 3 });
  const task = manager.createTask({ type: 'capture_mine', targetId: 'mine-1', ownerPlayerId: 1 });
  assert.equal(task.status, AI_TASK_STATUS.PROPOSED);
  assert.equal(manager.assignTask(task.id, 'hero-a'), true);
  assert.equal(manager.activateTask(task.id), true);
  assert.equal(manager.pauseTask(task.id), true);
  assert.equal(manager.resumeTask(task.id), true);
  assert.equal(manager.completeTask(task.id), true);
  assert.equal(manager.getTask(task.id).status, AI_TASK_STATUS.COMPLETED);
  assert.equal(manager.getHeroTask('hero-a'), null);
  assert.equal(manager.getReservedTargetIds().has('mine-1'), false);
});

test('one hero cannot own two live tasks', () => {
  const manager = createAiTaskManager({ heroes });
  const first = manager.createTask({ type: 'capture_mine', targetId: 'mine-1' });
  const second = manager.createTask({ type: 'collect_resource', targetId: 'resource-1' });
  assert.equal(manager.assignTask(first.id, 'hero-a'), true);
  assert.equal(manager.assignTask(second.id, 'hero-a'), false);
  assert.equal(manager.getHeroTask('hero-a').id, first.id);
});

test('proposed tasks do not reserve targets until as¶»§q«^