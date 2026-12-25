import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildForceConcentrationPlan, chooseForcedTownAssaultTarget, AI_FORCE_CONCENTRATION_RUNS
} from '../src/core/ai-force-concentration.js';
import { createHero, createTown, createResourcePool, createCreatureStack, createTileMap } from '../src/data/types.js';
import { CREATURES } from '../src/data/creatures.js';

function army(count) {
  const result = Array(7).fill(null);
  result[0] = createCreatureStack('spearman', count, CREATURES.spearman.hp);
  return result;
}

function fixture() {
  const map = createTileMap(7, 5, 0);
  const first = createHero({ id: 'ai-a', owner: 1, x: 1, y: 1, attack: 5, defense: 5 });
  const second = createHero({ id: 'ai-b', owner: 1, x: 1, y: 3, attack: 5, defense: 5 });
  first.movementPoints = second.movementPoints = 1500;
  first.army = army(40);
  second.army = army(40);
  const enemyTown = createTown({ id: 'enemy-town', owner: 0, name: 'Enemy', faction: 'castle', x: 5, y: 2 });
  enemyTown.garrison[0] = createCreatureStack('spearman', 60, CREATURES.spearman.hp);
  return {
    day: 3,
    players: [
      { id: 0, isAI: false, resources: createResourcePool({ gold: 1000 }) },
      { id: 1, isAI: true, resources: createResourcePool({ gold: 1000 }) }
    ],
    heroes: [first, second],
    towns: [enemyTown],
    map
  };
}

test('force concentration uses the fixed 20-sample combat budget', () => {
  assert.equal(AI_FORCE_CONCENTRATION_RUNS, 20);
});

test('two eligible heroes can reserve one shared enemy town target deterministically', () => {
  const state = fixture();
  const before = structuredClone(state);
  const first = buildForceConcentrationPlan(state, 1, state.heroes);
  const second = buildForceConcentrationPlan(state, 1, state.heroes);
  assert.deepEqual(first, second);
  assert.equal(first.size, 2);
  assert.deepEqual([...new Set([...first.values()].map(value => value.targetId))], ['enemy-town']);
  assert.deepEqual(state, before, 'planning must not mutate game state');
});

test('force concentration rejects a target without two reachable participants', () => {
  const state = fixture();
  const plan = buildForceConcentrationPlan(state, 1, [state.heroes[0]]);
  assert.equal(plan.size, 0);
});

test('force concentration does not pull two heroes off separate objectives when one already wins alone', () => {
  const state = fixture();
  state.towns[0].garrison[0] = createCreatureStack('spearman', 1, CREATURES.spearman.hp);
  const plan = buildForceConcentrationPlan(state, 1, state.heroes);
  assert.equal(plan.size, 0);
});

test('heroes assigned to urgent defense are excluded from the shared plan', () => {
  const state = fixture();
  const excluded = new Set(['ai-b']);
  const plan = buildForceConcentrationPlan(state, 1, state.heroes, excluded);
  assert.equal(plan.size, 0);
});


test('force concentration leaves empty enemy towns to individual hero objectives', () => {
  const state = fixture();
  const emptyTown = createTown({ id: 'empty-enemy-town', owner: 0, name: 'Empty', x: 5, y: 2 });
  state.towns.push(emptyTown);
  const plan = buildForceConcentrationPlan(state, 1, state.heroes);
  assert.equal(plan.size, 2);
  assert.ok([...plan.values()].every(value => value.targetId === 'enemy-town'));
});

test('forced breakthrough selects the weakest reachable town and gathers multiple heroes despite poor odds', () => {
  const state = fixture();
  state.towns[0].garrison[0] = createCreatureStack('spearman', 1000, CREATURES.spearman.hp);
  const weakerTown = createTown({
    id: 'weaker-town', owner: 0, name: 'Weaker', faction: 'castle', x: 5, y: 4
  });
  weakerTown.garrison[0] = createCreatureStack('spearman', 120, CREATURES.spearman.hp);
  state.towns.push(weakerTown);

  const target = chooseForcedTownAssaultTarget(state, 1, state.heroes);
  assert.equal(target?.id, 'weaker-town');

  const plan = buildForceConcentrationPlan(
    state, 1, state.heroes, new Set(), target.id
  );
  assert.equal(plan.size, 2);
  assert.ok([...plan.values()].every(assignment => assignment.targetId === 'weaker-town'),
    'all reachable heroes must converge on the selected weakest town even when the assault is unlikely to win');
});
