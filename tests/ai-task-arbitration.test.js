import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateTaskInterruption,
  AI_TASK_SWITCH_BASE_COST,
  AI_TASK_SWITCH_PROGRESS_COST
} from '../src/core/ai-task-arbitration.js';

test('minor or watch-level threats do not interrupt an active expedition', () => {
  const result = evaluateTaskInterruption({
    taskStatus: 'active', reason: 'defense', threatLevel: 'watch',
    benefit: 100, progressRatio: 0.1
  });
  assert.equal(result.action, 'continue');
});

test('a high threat may interrupt early progress but not automatically cancel a near-complete task', () => {
  const early = evaluateTaskInterruption({
    taskStatus: 'active', reason: 'defense', threatLevel: 'high',
    benefit: 20, progressRatio: 0
  });
  const nearComplete = evaluateTaskInterruption({
    taskStatus: 'active', reason: 'defense', threatLevel: 'high',
    benefit: 20, progressRatio: 0.9
  });
  assert.equal(early.action, 'pause');
  assert.equal(nearComplete.action, 'continue');
  assert.equal(nearComplete.switchingCost,
    AI_TASK_SWITCH_BASE_COST + AI_TASK_SWITCH_PROGRESS_COST * 0.9);
});

test('a critical confirmed threat can override a strong strategic commitment', () => {
  const result = evaluateTaskInterruption({
    taskStatus: 'active', reason: 'defense', threatLevel: 'critical',
    benefit: 20, progressRatio: 1
  });
  assert.equal(result.action, 'pause');
  assert.ok(result.adjustedBenefit > result.switchingCost);
});

test('route blockage and changed combat viability pause rather than erase a valid task', () => {
  for (const reason of ['route_blocked', 'combat_unviable']) {
    assert.equal(evaluateTaskInterruption({
      taskStatus: 'active', reason
    }).action, 'pause');
  }
});

test('completed or unavailable targets are terminal rather than tactical pauses', () => {
  assert.equal(evaluateTaskInterruption({
    taskStatus: 'active', reason: 'target_completed'
  }).action, 'complete');
  assert.equal(evaluateTaskInterruption({
    taskStatus: 'active', reason: 'target_unavailable'
  }).action, 'invalidate');
});
