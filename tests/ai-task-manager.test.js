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

test('proposed tasks do not reserve targets until assigned', () => {
  const manager = createAiTaskManager({ heroes });
  const first = manager.createTask({ type: 'capture_mine', targetId: 'mine-1' });
  const second = manager.createTask({ type: 'capture_mine', targetId: 'mine-1' });
  assert.equal(manager.getReservedTargetIds().size, 0);
  assert.equal(manager.assignTask(first.id, 'hero-a'), true);
  assert.equal(manager.assignTask(second.id, 'hero-b'), false);
});

test('exclusive target reservations prevent duplicate assignments', () => {
  const manager = createAiTaskManager({ heroes });
  const first = manager.createTask({ type: 'capture_mine', targetId: 'target-1' });
  const second = manager.createTask({ type: 'collect_resource', targetId: 'target-1' });
  assert.equal(manager.assignTask(first.id, 'hero-a'), true);
  assert.equal(manager.assignTask(second.id, 'hero-b'), false);
});

test('concentration tasks may share a target only inside the same group', () => {
  const manager = createAiTaskManager({ heroes: [...heroes, { id: 'hero-c' }] });
  const first = manager.createTask({
    type: 'concentrate_force', targetId: 'enemy-town', groupId: 'assault-1'
  });
  const second = manager.createTask({
    type: 'concentrate_force', targetId: 'enemy-town', groupId: 'assault-1'
  });
  const third = manager.createTask({
    type: 'concentrate_force', targetId: 'enemy-town', groupId: 'assault-2'
  });
  assert.equal(manager.assignTask(first.id, 'hero-a'), true);
  assert.equal(manager.assignTask(second.id, 'hero-b'), true);
  assert.equal(manager.assignTask(third.id, 'hero-c'), false);
});

test('terminal tasks release hero and target reservations', () => {
  const manager = createAiTaskManager({ heroes });
  const first = manager.createTask({ type: 'defend_town', targetId: 'town-1' });
  const second = manager.createTask({ type: 'defend_town', targetId: 'town-1' });
  assert.equal(manager.assignTask(first.id, 'hero-a'), true);
  assert.equal(manager.cancelTask(first.id), true);
  assert.equal(manager.assignTask(second.id, 'hero-b'), true);
});

test('progress and temporary execution state are stored separately from the strategic target', () => {
  const manager = createAiTaskManager({ heroes, day: 4 });
  const task = manager.createTask({
    type: 'capture_town',
    targetId: 'town-1',
    progress: { lastDistance: 12 },
    execution: { mode: 'direct' }
  });
  manager.assignTask(task.id, 'hero-a');
  manager.activateTask(task.id);
  assert.equal(manager.updateProgress(task.id, { lastDistance: 8, stalledTurns: 0 }), true);
  assert.equal(manager.updateExecution(task.id, {
    mode: 'excursion', temporaryTargetId: 'resource-2', returnTargetId: 'town-home'
  }), true);
  const updated = manager.getTask(task.id);
  assert.equal(updated.targetId, 'town-1');
  assert.equal(updated.execution.temporaryTargetId, 'resource-2');
  assert.equal(updated.execution.returnTargetId, 'town-home');
});

test('serialization restores live assignments and advances generated task ids', () => {
  const manager = createAiTaskManager({ heroes, day: 5 });
  const task = manager.createTask({ type: 'town_excursion', targetId: 'resource-1' });
  manager.assignTask(task.id, 'hero-a');
  manager.activateTask(task.id);
  const restored = createAiTaskManager({
    heroes,
    day: 6,
    snapshot: manager.serialize()
  });
  assert.equal(restored.getHeroTask('hero-a').id, task.id);
  const next = restored.createTask({ type: 'regroup', targetId: 'hero-b' });
  assert.equal(next.id, 'ai-task-2');
});

test('restore discards assignments to missing heroes and conflicting reservations', () => {
  const snapshot = {
    version: 1,
    nextId: 4,
    tasks: [
      { id: 'old-1', type: 'capture_mine', targetId: 'mine-1', reservationKey: 'mine-1',
        status: 'active', assignedHeroId: 'missing', createdDay: 1, updatedDay: 1 },
      { id: 'old-2', type: 'capture_mine', targetId: 'mine-2', reservationKey: 'same',
        status: 'active', assignedHeroId: 'hero-a', createdDay: 1, updatedDay: 1 },
      { id: 'old-3', type: 'collect_resource', targetId: 'resource-3', reservationKey: 'same',
        status: 'active', assignedHeroId: 'hero-b', createdDay: 1, updatedDay: 1 }
    ]
  };
  const manager = createAiTaskManager({ heroes, snapshot });
  assert.equal(manager.getTask('old-1'), null);
  assert.ok(manager.getTask('old-2'));
  assert.equal(manager.getTask('old-3'), null);
});

test('invalid task transitions and unknown heroes are rejected', () => {
  const manager = createAiTaskManager({ heroes });
  const task = manager.createTask({ type: 'capture_mine', targetId: 'mine-1' });
  assert.equal(manager.assignTask(task.id, 'unknown'), false);
  assert.equal(manager.completeTask(task.id), false);
  assert.equal(manager.activateTask(task.id), false);
  assert.equal(manager.createTask({ type: 'wander', targetId: 'tile-1' }), null);
});


test('paused strategic task yields its hero to an urgent task and can resume', () => {
  const manager = createAiTaskManager({ heroes, day: 9 });
  const strategic = manager.createTask({ type: 'capture_mine', targetId: 'distant-mine' });
  assert.equal(manager.assignTask(strategic.id, 'hero-a'), true);
  assert.equal(manager.activateTask(strategic.id), true);
  assert.equal(manager.pauseTask(strategic.id), true);

  const defense = manager.createTask({ type: 'defend_town', targetId: 'home-town' });
  assert.equal(manager.assignTask(defense.id, 'hero-a'), true,
    'a paused strategic task must not prevent urgent defense assignment');
  assert.equal(manager.activateTask(defense.id), true);
  assert.equal(manager.getPausedHeroTask('hero-a').id, strategic.id);
  assert.equal(manager.getHeroTask('hero-a').id, defense.id);

  assert.equal(manager.completeTask(defense.id), true);
  assert.equal(manager.resumeTask(strategic.id), true);
  assert.equal(manager.getHeroTask('hero-a').id, strategic.id);
  assert.equal(manager.getTask(strategic.id).status, AI_TASK_STATUS.ACTIVE);
});

test('paused strategic task and its reservation survive save/load', () => {
  const manager = createAiTaskManager({ heroes, day: 9 });
  const strategic = manager.createTask({ type: 'capture_mine', targetId: 'distant-mine' });
  manager.assignTask(strategic.id, 'hero-a');
  manager.activateTask(strategic.id);
  manager.pauseTask(strategic.id);

  const restored = createAiTaskManager({
    heroes, day: 10, snapshot: manager.serialize()
  });
  assert.equal(restored.getPausedHeroTask('hero-a').id, strategic.id);
  assert.equal(restored.getReservedTargetIds().has('distant-mine'), true);
  assert.equal(restored.resumeTask(strategic.id), true);
  assert.equal(restored.getHeroTask('hero-a').targetId, 'distant-mine');
});
