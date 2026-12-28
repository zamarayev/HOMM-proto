import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildForceConcentrationPlan, chooseForcedTownAssaultTarget, getTownAssaultArrivalDays,
  shouldBeginForcedTownAssault, AI_FORCE_CONCENTRATION_RUNS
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


test('forced breakthrough starts on the last launch day needed to reach a town by crisis day seven', () => {
  const state = fixture();
  const hero = state.heroes[0];
  state.heroes = [hero];
  state.map = createTileMap(60, 60, 0);
  const target = createTown({ id: 'distant-town', owner: 0, name: 'Distant', x: 55, y: 55 });
  target.garrison[0] = createCreatureStack('spearman', 10, CREATURES.spearman.hp);
  state.towns = [target];
  hero.x = 1;
  hero.y = 1;
  hero.movementMax = 1500;
  hero.movementPoints = 1500;
  state.aiLastTownLossDays = { '1': 2 };

  const arrivalDays = getTownAssaultArrivalDays(state, hero, target);
  assert.ok(arrivalDays > 1);
  state.day = 2;
  assert.equal(shouldBeginForcedTownAssault(state, 1, state.day, target, [hero]), false,
    'do not enter emergency mode while there is still a spare day before the latest launch date');
  state.day = 2 + 6 - arrivalDays + 1;
  assert.equal(shouldBeginForcedTownAssault(state, 1, state.day, target, [hero]), true,
    'launch as soon as the remaining crisis days equal the travel time');
});

test('forced breakthrough retains its committed target while it remains reachable', () => {
  const state = fixture();
  const committedTown = state.towns[0];
  const newlyWeakerTown = createTown({
    id: 'newly-weaker-town', owner: 0, name: 'Newly weaker', x: 5, y: 4
  });
  newlyWeakerTown.garrison[0] = createCreatureStack('spearman', 1, CREATURES.spearman.hp);
  state.towns.push(newlyWeakerTown);

  const selected = chooseForcedTownAssaultTarget(state, 1, state.heroes, committedTown.id);
  assert.equal(selected?.id, committedTown.id,
    'a still-reachable committed target must win over a newly more attractive town');
});

test('forced breakthrough abandons its committed target only when it is no longer reachable', () => {
  const state = fixture();
  const unreachableTown = state.towns[0];
  unreachableTown.x = 99;
  unreachableTown.y = 99;
  const reachableTown = createTown({
    id: 'reachable-replacement', owner: 0, name: 'Replacement', x: 5, y: 4
  });
  state.towns.push(reachableTown);

  const selected = chooseForcedTownAssaultTarget(state, 1, state.heroes, unreachableTown.id);
  assert.equal(selected?.id, reachableTown.id);
});

test('forced target selection prefers an on-time town over a weaker town that cannot be reached by the deadline', () => {
  const state = fixture();
  const hero = state.heroes[0];
  state.heroes = [hero];
  state.map = createTileMap(60, 60, 0);
  hero.x = 1;
  hero.y = 1;
  hero.movementMax = 1500;
  hero.movementPoints = 1500;
  state.day = 5;
  state.aiLastTownLossDays = { '1': 2 };
  const tooFar = createTown({ id: 'weak-but-too-far', owner: 0, name: 'Far', x: 59, y: 59 });
  tooFar.garrison[0] = createCreatureStack('spearman', 1, CREATURES.spearman.hp);
  const reachable = createTown({ id: 'reachable', owner: 0, name: 'Near', x: 5, y: 1 });
  reachable.garrison[0] = createCreatureStack('spearman', 20, CREATURES.spearman.hp);
  state.towns = [tooFar, reachable];

  const selected = chooseForcedTownAssaultTarget(state, 1, [hero]);
  assert.equal(selected?.id, 'reachable');
});


test('arrival estimate counts whole tiles instead of dividing aggregate path cost', () => {
  const state = fixture();
  const hero = state.heroes[0];
  state.heroes = [hero];
  state.map = createTileMap(20, 3, 4);
  const target = createTown({ id: 'swamp-town', owner: 0, name: 'Swamp', x: 18, y: 1 });
  state.towns = [target];
  hero.x = 1;
  hero.y = 1;
  hero.movementMax = 1500;
  hero.movementPoints = 1500;

  // 17 swamp steps cost 2,975 movement points, but only 8 whole steps fit
  // into a 1,500-point day: the hero needs three turns, not two.
  assert.equal(getTownAssaultArrivalDays(state, hero, target), 3);
});

test('forced target selection uses the recorded loss day when the explicit timer field is absent', () => {
  const state = fixture();
  const hero = state.heroes[0];
  state.heroes = [hero];
  state.map = createTileMap(60, 5, 4);
  hero.x = 1;
  hero.y = 1;
  hero.movementMax = 1500;
  hero.movementPoints = 1500;
  state.day = 5;
  state.aiTownRecoveryRecords = { '1': { 'lost-town': { lostDay: 2 } } };
  const weakerButOnTime = createTown({ id: 'weaker-on-time', owner: 0, name: 'Weak', x: 20, y: 1 });
  weakerButOnTime.garrison[0] = createCreatureStack('spearman', 1, CREATURES.spearman.hp);
  const strongerAndNear = createTown({ id: 'stronger-near', owner: 0, name: 'Near', x: 5, y: 1 });
  strongerAndNear.garrison[0] = createCreatureStack('spearman', 20, CREATURES.spearman.hp);
  state.towns = [weakerButOnTime, strongerAndNear];

  const selected = chooseForcedTownAssaultTarget(state, 1, [hero]);
  assert.equal(selected?.id, 'weaker-on-time');
});
