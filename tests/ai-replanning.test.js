import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AI_OBJECTIVE_REPLAN_MARGIN_STEP,
  AI_OBJECTIVE_REPLAN_STALL_LIMIT,
  evaluateObjectiveReplanning
} from '../src/core/ai-replanning.js';

const commitment = {
  key: 'town:enemy-town',
  lastDay: 4,
  lastX: 2,
  lastY: 3,
  stalledTurns: 0
};

test('objective progress resets the stall counter and preserves the normal switch margin', () => {
  const result = evaluateObjectiveReplanning({
    commitment, hero: { x: 3, y: 3 }, day: 5,
    bestScore: 18, committedScore: 12, switchMargin: 8
  });

  assert.deepEqual(result, { stalledTurns: 0, effectiveMargin: 8, shouldSwitch: false });
});

test('one turn without progress reduces the switch margin but keeps hysteresis', () => {
  const result = evaluateObjectiveReplanning({
    commitment, hero: { x: 2, y: 3 }, day: 5,
    bestScore: 15, committedScore: 12, switchMargin: 8
  });

  assert.equal(result.stalledTurns, 1);
  assert.equal(result.effectiveMargin, 8 - AI_OBJECTIVE_REPLAN_MARGIN_STEP);
  assert.equal(result.shouldSwitch, false);
});

test('repeated no-progress turns allow a materially better target to replace a stale commitment', () => {
  const onceStalled = {
    ...commitment,
    lastDay: 5,
    stalledTurns: 1
  };
  const result = evaluateObjectiveReplanning({
    commitment: onceStalled, hero: { x: 2, y: 3 }, day: 6,
    bestScore: 13, committedScore: 12, switchMargin: 8
  });

  assert.equal(result.stalledTurns, AI_OBJECTIVE_REPLAN_STALL_LIMIT);
  assert.equal(result.effectiveMargin, 0);
  assert.equal(result.shouldSwitch, true);
});

test('a fresh commitment starts without accumulated stall and invalid commitments replan immediately', () => {
  const fresh = evaluateObjectiveReplanning({
    commitment: null, hero: { x: 2, y: 3 }, day: 5,
    bestScore: 10, committedScore: 10, switchMargin: 8
  });
  const missingScore = evaluateObjectiveReplanning({
    commitment, hero: { x: 2, y: 3 }, day: 5,
    bestScore: 13, committedScore: Number.NaN, switchMargin: 8
  });

  assert.deepEqual(fresh, { stalledTurns: 0, effectiveMargin: 8, shouldSwitch: true });
  assert.equal(missingScore.shouldSwitch, false);
});


test('movement that does not reduce route distance counts as a stall', () => {
  const result = evaluateObjectiveReplanning({
    commitment: { ...commitment, lastDistance: 12 },
    hero: { x: 3, y: 3 },
    day: 5,
    currentDistance: 12,
    bestScore: 15,
    committedScore: 12,
    switchMargin: 8
  });

  assert.equal(result.stalledTurns, 1);
  assert.equal(result.effectiveMargin, 4);
  assert.equal(result.shouldSwitch, false);
});

test('moving farther from the committed target counts as a stall', () => {
  const result = evaluateObjectiveReplanning({
    commitment: { ...commitment, lastDistance: 12 },
    hero: { x: 3, y: 3 },
    day: 5,
    currentDistance: 15,
    bestScore: 11,
    committedScore: 12,
    switchMargin: 8
  });

  assert.equal(result.stalledTurns, 1);
  assert.equal(result.shouldSwitch, false);
});

test('repeatedly moving farther forces a different best objective even when its score is lower', () => {
  const onceStalled = {
    ...commitment,
    lastDay: 5,
    lastDistance: 15,
    stalledTurns: 1
  };
  const result = evaluateObjectiveReplanning({
    commitment: onceStalled,
    hero: { x: 4, y: 3 },
    day: 6,
    currentDistance: 18,
    bestScore: 9,
    committedScore: 12,
    switchMargin: 8
  });

  assert.equal(result.stalledTurns, AI_OBJECTIVE_REPLAN_STALL_LIMIT);
  assert.equal(result.effectiveMargin, 0);
  assert.equal(result.shouldSwitch, true);
});

test('a shorter remaining route resets the stall counter even if the hero is on a different tile', () => {
  const result = evaluateObjectiveReplanning({
    commitment: { ...commitment, lastDistance: 12, stalledTurns: 1 },
    hero: { x: 3, y: 3 },
    day: 5,
    currentDistance: 8,
    bestScore: 18,
    committedScore: 12,
    switchMargin: 8
  });

  assert.equal(result.stalledTurns, 0);
  assert.equal(result.effectiveMargin, 8);
});


test('making progress toward an expedition increases resistance to marginal target switching', () => {
  const result = evaluateObjectiveReplanning({
    commitment: { ...commitment, initialDistance: 20, lastDistance: 15 },
    hero: { x: 4, y: 3 },
    day: 5,
    currentDistance: 10,
    bestScore: 22,
    committedScore: 12,
    switchMargin: 8
  });

  assert.equal(result.stalledTurns, 0);
  assert.equal(result.effectiveMargin, 12);
  assert.equal(result.shouldSwitch, false,
    'a small score advantage should not discard an expedition after meaningful progress');
});

test('a substantially better objective can still replace a progressing commitment', () => {
  const result = evaluateObjectiveReplanning({
    commitment: { ...commitment, initialDistance: 20, lastDistance: 15 },
    hero: { x: 4, y: 3 },
    day: 5,
    currentDistance: 10,
    bestScore: 25,
    committedScore: 12,
    switchMargin: 8
  });

  assert.equal(result.effectiveMargin, 12);
  assert.equal(result.shouldSwitch, true);
});

test('two consecutive stalled turns release the progress-based commitment cost', () => {
  const result = evaluateObjectiveReplanning({
    commitment: {
      ...commitment,
      initialDistance: 20,
      lastDistance: 10,
      stalledTurns: 1
    },
    hero: { x: 4, y: 3 },
    day: 6,
    currentDistance: 10,
    bestScore: 13,
    committedScore: 12,
    switchMargin: 8
  });

  assert.equal(result.stalledTurns, AI_OBJECTIVE_REPLAN_STALL_LIMIT);
  assert.equal(result.effectiveMargin, 0);
  assert.equal(result.shouldSwitch, true);
});

test('legacy commitments without an initial distance remain compatible', () => {
  const result = evaluateObjectiveReplanning({
    commitment,
    hero: { x: 3, y: 3 },
    day: 5,
    currentDistance: 8,
    bestScore: 18,
    committedScore: 12,
    switchMargin: 8
  });

  assert.equal(result.effectiveMargin, 8);
  assert.equal(result.shouldSwitch, false);
});
