import test from 'node:test';
import assert from 'node:assert/strict';
import { assessTownRecoverability, assessTownThreat, chooseTownDefenseAssignment, chooseTownDefenseFallback } from '../src/core/ai-town-defense.js';
import { createHero, createTown, createCreatureStack, createTileMap } from '../src/data/types.js';
import { CREATURES } from '../src/data/creatures.js';
import { findPath } from '../src/core/pathfinding.js';
import { getAdventureBlockers } from '../src/core/adventure.js';

function hero(id, owner, x, y, count = 20) {
  const value = createHero({ id, name: id, owner, x, y, attack: 2, defense: 2 });
  value.army[0] = createCreatureStack('spearman', count, CREATURES.spearman.hp);
  return value;
}

test('owned town without defenders is critical when a reachable enemy can attack this turn', () => {
  const map = createTileMap(5, 3, 0);
  const town = createTown({ id: 'weak-town', owner: 1, name: 'Weak town', x: 3, y: 1 });
  const enemy = hero('enemy-near', 0, 1, 1, 100);
  const state = { day: 4, map, towns: [town], heroes: [enemy] };

  const result = assessTownThreat(state, town, 1);

  assert.equal(result.level, 'critical');
  assert.deepEqual(result.reachableEnemyHeroIds, ['enemy-near']);
  assert.equal(result.threats[0].arrivalTurns, 0);
  assert.equal(result.threats[0].attackWinRate, 100);
  assert.equal(result.stationedHeroId, null);
});

test('safe town has no threat and does not invent a distance-only enemy', () => {
  const map = createTileMap(5, 3, 0);
  const town = createTown({ id: 'safe-town', owner: 1, name: 'Safe town', x: 4, y: 1 });
  const state = { day: 4, map, towns: [town], heroes: [] };

  const result = assessTownThreat(state, town, 1);

  assert.equal(result.level, 'safe');
  assert.deepEqual(result.reachableEnemyHeroIds, []);
  assert.equal(result.strongestAttackWinRate, 0);
});

test('enemy with no reachable route is not counted as a town threat', () => {
  const map = createTileMap(5, 1, 0);
  const town = createTown({ id: 'blocked-town', owner: 1, name: 'Blocked town', x: 4, y: 0 });
  const blocker = createTown({ id: 'blocking-town', owner: 1, name: 'Blocking town', x: 2, y: 0 });
  const enemy = hero('enemy-blocked', 0, 0, 0, 100);
  const state = { day: 4, map, towns: [town, blocker], heroes: [enemy] };

  const result = assessTownThreat(state, town, 1);

  assert.equal(result.level, 'safe');
  assert.deepEqual(result.reachableEnemyHeroIds, []);
});

test('defense assessment includes a friendly hero on the town tile before its garrison', () => {
  const map = createTileMap(5, 3, 0);
  const town = createTown({ id: 'guarded-town', owner: 1, name: 'Guarded town', x: 3, y: 1 });
  town.garrison[0] = createCreatureStack('spearman', 10, CREATURES.spearman.hp);
  const stationed = hero('town-hero', 1, 3, 1, 10);
  const enemy = hero('enemy', 0, 1, 1, 20);
  const state = { day: 4, map, towns: [town], heroes: [enemy, stationed] };

  const result = assessTownThreat(state, town, 1);

  assert.equal(result.stationedHeroId, 'town-hero');
  assert.equal(result.threats.length, 1);
  assert.ok(result.threats[0].defenderWinRate >= 0 && result.threats[0].defenderWinRate <= 100);
  assert.equal(result.threats[0].attackWinRate + result.threats[0].defenderWinRate, 100);
});

test('threat assessment is deterministic and does not mutate game state', () => {
  const map = createTileMap(6, 4, 0);
  const town = createTown({ id: 'deterministic-town', owner: 1, name: 'Town', x: 4, y: 2 });
  town.garrison[0] = createCreatureStack('spearman', 5, CREATURES.spearman.hp);
  const enemy = hero('enemy-z', 0, 1, 2, 25);
  const state = { day: 9, map, towns: [town], heroes: [enemy] };
  const before = structuredClone(state);

  const first = assessTownThreat(state, town, 1);
  const second = assessTownThreat(state, town, 1);

  assert.deepEqual(first, second);
  assert.deepEqual(state, before);
});

test('reachable but not imminent enemy is classified as watch rather than emergency', () => {
  const map = createTileMap(8, 1, 0);
  const town = createTown({ id: 'distant-town', owner: 1, name: 'Distant town', x: 7, y: 0 });
  const enemy = hero('enemy-distant', 0, 0, 0, 100);
  enemy.movementPoints = 0;
  enemy.movementMax = 200;
  const state = { day: 4, map, towns: [town], heroes: [enemy] };

  const result = assessTownThreat(state, town, 1);

  assert.equal(result.level, 'watch');
  assert.equal(result.threats[0].arrivalTurns, 4);
});

test('approaching enemy with no movement remaining is high threat when attack is projected to succeed', () => {
  const map = createTileMap(5, 3, 0);
  const town = createTown({ id: 'approached-town', owner: 1, name: 'Approached town', x: 3, y: 1 });
  const enemy = hero('enemy-approaching', 0, 1, 1, 100);
  enemy.movementPoints = 0;
  const state = { day: 4, map, towns: [town], heroes: [enemy] };

  const result = assessTownThreat(state, town, 1);

  assert.equal(result.level, 'high');
  assert.equal(result.threats[0].arrivalTurns, 1);
});


test('eligible AI hero is assigned to a threatened town when it can arrive in time and materially improve defense', () => {
  const map = createTileMap(7, 3, 0);
  const town = createTown({ id: 'priority-town', owner: 1, name: 'Priority town', x: 4, y: 1 });
  const enemy = hero('approaching-enemy', 0, 3, 1, 30);
  enemy.movementPoints = 0;
  const defender = hero('available-defender', 1, 3, 0, 100);
  const state = { day: 8, map, towns: [town], heroes: [enemy, defender] };

  const assignment = chooseTownDefenseAssignment(state, defender, 1);

  assert.ok(assignment);
  assert.equal(assignment.town.id, town.id);
  assert.equal(assignment.arrivalTurns, 0);
  assert.ok(assignment.improvement >= 15);
});

test('two-turn town threat does not divert an available hero from normal objectives', () => {
  const map = createTileMap(8, 3, 0);
  const town = createTown({ id: 'two-turn-town', owner: 1, name: 'Two-turn town', x: 7, y: 1 });
  const enemy = hero('enemy-two-turns-away', 0, 3, 1, 100);
  enemy.movementPoints = 0;
  const defender = hero('available-defender', 1, 5, 1, 100);
  const state = { day: 8, map, towns: [town], heroes: [enemy, defender] };
  const path = findPath(map, { x: enemy.x, y: enemy.y }, town, getAdventureBlockers(state, enemy));
  enemy.movementMax = Math.ceil(path.total / 2);

  assert.equal(assessTownThreat(state, town, 1).level, 'watch');
  assert.equal(assessTownThreat(state, town, 1).threats[0].arrivalTurns, 2);
  assert.equal(chooseTownDefenseAssignment(state, defender, 1), null);
});

test('hero that cannot arrive before an imminent enemy attack is not assigned', () => {
  const map = createTileMap(8, 1, 0);
  const town = createTown({ id: 'urgent-town', owner: 1, name: 'Urgent town', x: 7, y: 0 });
  const enemy = hero('enemy-now', 0, 6, 0, 30);
  const defender = hero('too-far-defender', 1, 0, 0, 100);
  defender.movementPoints = 0;
  const state = { day: 8, map, towns: [town], heroes: [enemy, defender] };

  const assignment = chooseTownDefenseAssignment(state, defender, 1);

  assert.equal(assignment, null);
});

test('defense assignment respects turn-local town reservations and deterministic tie breaking', () => {
  const map = createTileMap(7, 4, 0);
  const first = createTown({ id: 'a-town', owner: 1, name: 'A town', x: 5, y: 1 });
  const second = createTown({ id: 'b-town', owner: 1, name: 'B town', x: 5, y: 2 });
  const enemyA = hero('enemy-a', 0, 4, 0, 30);
  const enemyB = hero('enemy-b', 0, 4, 2, 30);
  enemyA.movementPoints = 0;
  enemyB.movementPoints = 0;
  const defender = hero('shared-defender', 1, 4, 1, 100);
  const state = { day: 8, map, towns: [first, second], heroes: [enemyA, enemyB, defender] };

  const firstAssignment = chooseTownDefenseAssignment(state, defender, 1);
  const secondAssignment = chooseTownDefenseAssignment(state, defender, 1, new Set(['a-town']));

  assert.ok(firstAssignment);
  assert.ok(secondAssignment);
  assert.notEqual(firstAssignment.town.id, secondAssignment.town.id);
  assert.equal(firstAssignment.town.id, 'a-town');
  assert.equal(secondAssignment.town.id, 'b-town');
});


test('a second hero may reinforce a stationed defender when projected defense materially improves', () => {
  const map = createTileMap(7, 3, 0);
  const town = createTown({ id: 'guarded-priority-town', owner: 1, name: 'Guarded priority town', x: 4, y: 1 });
  const stationed = hero('stationed-defender', 1, 4, 1, 5);
  const enemy = hero('strong-enemy', 0, 3, 1, 60);
  enemy.movementPoints = 0;
  const incoming = hero('incoming-defender', 1, 3, 0, 100);
  const state = { day: 8, map, towns: [town], heroes: [enemy, stationed, incoming] };

  const assignment = chooseTownDefenseAssignment(state, incoming, 1);

  assert.ok(assignment);
  assert.equal(assignment.town.id, town.id);
  assert.ok(assignment.improvement >= 15);
});


test('watch-level town does not become a fallback destination for an otherwise idle hero', () => {
  const map = createTileMap(8, 3, 0);
  const town = createTown({ id: 'watch-town', owner: 1, name: 'Watch town', x: 6, y: 1 });
  town.garrison[0] = createCreatureStack('spearman', 100, CREATURES.spearman.hp);
  const enemy = hero('distant-enemy', 0, 1, 1, 1);
  enemy.movementPoints = 0;
  const defender = hero('idle-defender', 1, 4, 1, 20);
  const state = { day: 12, map, towns: [town], heroes: [enemy, defender] };

  assert.equal(assessTownThreat(state, town, 1).level, 'watch');
  const fallback = chooseTownDefenseFallback(state, defender, 1);

  assert.equal(fallback, null);
});

test('adequately defended watch-level town does not attract a normal defense assignment', () => {
  const map = createTileMap(8, 3, 0);
  const town = createTown({ id: 'adequate-town', owner: 1, name: 'Adequate town', x: 6, y: 1 });
  town.garrison[0] = createCreatureStack('spearman', 100, CREATURES.spearman.hp);
  const enemy = hero('small-enemy', 0, 1, 1, 1);
  enemy.movementPoints = 0;
  const defender = hero('available-defender', 1, 4, 1, 20);
  const state = { day: 12, map, towns: [town], heroes: [enemy, defender] };

  assert.equal(assessTownThreat(state, town, 1).level, 'watch');
  assert.equal(chooseTownDefenseAssignment(state, defender, 1), null);
  assert.equal(chooseTownDefenseFallback(state, defender, 1), null);
});

test('fallback does not duplicate a town already defended by a stationed hero', () => {
  const map = createTileMap(8, 3, 0);
  const town = createTown({ id: 'stationed-watch-town', owner: 1, name: 'Stationed watch town', x: 6, y: 1 });
  town.garrison[0] = createCreatureStack('spearman', 100, CREATURES.spearman.hp);
  const enemy = hero('distant-enemy', 0, 1, 1, 1);
  enemy.movementPoints = 0;
  const stationed = hero('stationed-defender', 1, 6, 1, 10);
  const incoming = hero('incoming-defender', 1, 4, 1, 20);
  const state = { day: 12, map, towns: [town], heroes: [enemy, stationed, incoming] };

  assert.equal(chooseTownDefenseFallback(state, incoming, 1), null);
});


test('a stationed hero may complete a short task and return before an imminent attack', () => {
  const map = createTileMap(8, 3, 0);
  const town = createTown({ id: 'home', owner: 1, name: 'Home', x: 1, y: 1 });
  const defender = hero('returning-hero', 1, 1, 1, 5);
  defender.movementPoints = 10000;
  const enemy = hero('incoming', 0, 3, 1, 100);
  enemy.movementPoints = 0;
  enemy.movementMax = 2000;
  const taskTarget = { id: 'nearby-resource', x: 2, y: 1 };
  const state = { day: 10, map, towns: [town], heroes: [defender, enemy] };

  const result = assessTownRecoverability({
    state, town, hero: defender, playerId: 1, taskTarget
  });

  assert.equal(result.decision, 'continue_expedition');
  assert.equal(result.reason, 'return_before_attack');
  assert.equal(result.returnEtaTurns, 0);
  assert.ok(result.enemyArrivalTurns >= 1);
});

test('a strategic expedition cannot assume an automatic same-day return after reaching its target', () => {
  const map = createTileMap(8, 3, 0);
  const town = createTown({ id: 'home-stay-away', owner: 1, name: 'Home', x: 1, y: 1 });
  const defender = hero('expedition-hero', 1, 1, 1, 20);
  defender.movementPoints = 1500;
  defender.movementMax = 1500;
  const enemy = hero('next-day-enemy', 0, 3, 1, 100);
  enemy.movementPoints = 0;
  enemy.movementMax = 200;
  const taskTarget = { id: 'nearby-town-or-mine', x: 2, y: 1 };
  const state = { day: 10, map, towns: [town], heroes: [defender, enemy] };

  const result = assessTownRecoverability({
    state, town, hero: defender, playerId: 1, taskTarget, taskActionTurns: 1
  });

  assert.equal(result.taskEtaTurns, 0,
    'the hero reaches and resolves the target interaction during the current turn');
  assert.equal(result.returnEtaTurns, 1,
    'the hero remains away after completing the task, but the action must not be double-counted after route travel');
  assert.equal(result.enemyArrivalTurns, 1);
});

test('a hero may finish a longer objective and retake a temporarily lost town', () => {
  const map = createTileMap(10, 3, 0);
  const town = createTown({ id: 'recoverable-home', owner: 1, name: 'Recoverable home', x: 2, y: 1 });
  const defender = hero('strong-returner', 1, 2, 1, 100);
  defender.attack = 10;
  defender.defense = 10;
  defender.movementPoints = 0;
  defender.movementMax = 500;
  const enemy = hero('town-taker', 0, 0, 1, 30);
  enemy.attack = 20;
  enemy.defense = 0;
  enemy.movementPoints = 0;
  enemy.movementMax = 2000;
  const taskTarget = { id: 'distant-objective', x: 9, y: 1 };
  const state = { day: 11, map, towns: [town], heroes: [defender, enemy] };

  const result = assessTownRecoverability({
    state, town, hero: defender, playerId: 1, taskTarget, taskActionTurns: 1
  });

  assert.ok(result.enemyArrivalTurns <= 1);
  assert.ok(result.returnEtaTurns > result.enemyArrivalTurns);
  assert.ok(result.retakeWinRate >= 45, JSON.stringify(result));
  assert.equal(result.decision, 'continue_expedition');
  assert.equal(result.reason, 'retake_is_viable');
  assert.ok(result.enemyOccupationTurns > 0);
});

test('strategic objective value lowers the retake probability required to continue an expedition', () => {
  const map = createTileMap(10, 3, 0);
  const town = createTown({ id: 'scored-home', owner: 1, name: 'Scored home', x: 2, y: 1 });
  const defender = hero('scored-returner', 1, 2, 1, 100);
  defender.attack = 10;
  defender.defense = 10;
  defender.movementPoints = 0;
  defender.movementMax = 500;
  const enemy = hero('scored-town-taker', 0, 0, 1, 30);
  enemy.attack = 20;
  enemy.defense = 0;
  enemy.movementPoints = 0;
  enemy.movementMax = 2000;
  const taskTarget = { id: 'valuable-mine', x: 9, y: 1 };
  const state = { day: 11, map, towns: [town], heroes: [defender, enemy] };

  const valuable = assessTownRecoverability({
    state, town, hero: defender, playerId: 1, taskTarget,
    strategicTaskValue: 25
  });
  const premium = assessTownRecoverability({
    state, town, hero: defender, playerId: 1, taskTarget,
    strategicTaskValue: 35
  });
  const lowValue = assessTownRecoverability({
    state, town, hero: defender, playerId: 1, taskTarget,
    strategicTaskValue: 10
  });

  assert.equal(valuable.requiredRetakeWinRate, 35);
  assert.equal(premium.requiredRetakeWinRate, 25);
  assert.equal(lowValue.requiredRetakeWinRate, 55);
  assert.equal(valuable.decision, 'continue_expedition',
    'a valuable objective should remain viable when retaking the town is credible');
});

test('a hero holds position when it cannot return in time or retake the town', () => {
  const map = createTileMap(10, 3, 0);
  const town = createTown({ id: 'last-hope', owner: 1, name: 'Last hope', x: 2, y: 1 });
  const defender = hero('weak-returner', 1, 2, 1, 1);
  defender.movementPoints = 0;
  defender.movementMax = 500;
  const enemy = hero('overwhelming-enemy', 0, 0, 1, 500);
  enemy.movementPoints = 0;
  enemy.movementMax = 2000;
  const taskTarget = { id: 'distant-objective', x: 9, y: 1 };
  const state = { day: 12, map, towns: [town], heroes: [defender, enemy] };

  const result = assessTownRecoverability({
    state, town, hero: defender, playerId: 1, taskTarget
  });

  assert.ok(result.returnEtaTurns > result.enemyArrivalTurns);
  assert.ok(result.retakeWinRate < 45);
  assert.equal(result.canHoldWithoutHero, false);
  assert.equal(result.decision, 'hold_defense');
  assert.equal(result.reason, 'loss_not_recoverable');
});

test('a Watch threat blocks an expedition when the projected absence outlasts its arrival', () => {
  const map = createTileMap(10, 3, 0);
  const town = createTown({ id: 'watch-home', owner: 1, name: 'Watch home', x: 2, y: 1 });
  const defender = hero('weak-returner', 1, 2, 1, 1);
  defender.movementPoints = 0;
  defender.movementMax = 500;
  const enemy = hero('two-turn-enemy', 0, 0, 1, 500);
  enemy.movementPoints = 0;
  const enemyPath = findPath(map, { x: enemy.x, y: enemy.y }, town, getAdventureBlockers({
    map, towns: [town], heroes: [enemy]
  }, enemy));
  assert.ok(enemyPath);
  enemy.movementMax = Math.ceil(enemyPath.total / 2);
  const taskTarget = { id: 'long-expedition', x: 9, y: 1 };
  const state = { day: 16, map, towns: [town], heroes: [defender, enemy] };

  const threat = assessTownThreat(state, town, 1);
  assert.equal(threat.level, 'watch');
  assert.equal(threat.threats[0].arrivalTurns, 2);

  const result = assessTownRecoverability({
    state, town, hero: defender, playerId: 1, taskTarget, taskActionTurns: 1
  });

  assert.ok(result.returnEtaTurns > result.enemyArrivalTurns);
  assert.equal(result.canHoldWithoutHero, false);
  assert.equal(result.decision, 'hold_defense');
  assert.equal(result.reason, 'loss_not_recoverable');
});

test('a strong permanent garrison lets the hero continue even if it cannot return before attack', () => {
  const map = createTileMap(10, 3, 0);
  const town = createTown({ id: 'garrison-home', owner: 1, name: 'Garrison home', x: 2, y: 1 });
  town.garrison[0] = createCreatureStack('spearman', 500, CREATURES.spearman.hp);
  const defender = hero('free-hero', 1, 2, 1, 1);
  defender.movementPoints = 0;
  defender.movementMax = 500;
  const enemy = hero('incoming-enemy', 0, 0, 1, 50);
  enemy.movementPoints = 0;
  enemy.movementMax = 2000;
  const taskTarget = { id: 'distant-objective', x: 9, y: 1 };
  const state = { day: 13, map, towns: [town], heroes: [defender, enemy] };

  const result = assessTownRecoverability({
    state, town, hero: defender, playerId: 1, taskTarget
  });

  assert.ok(result.returnEtaTurns > result.enemyArrivalTurns);
  assert.equal(result.canHoldWithoutHero, true);
  assert.equal(result.decision, 'continue_expedition');
  assert.equal(result.reason, 'garrison_can_hold');
});

test('an imminent threat without an active strategic task keeps the hero available for defense', () => {
  const map = createTileMap(5, 3, 0);
  const town = createTown({ id: 'no-task-home', owner: 1, name: 'No task home', x: 3, y: 1 });
  const defender = hero('idle-hero', 1, 3, 1, 20);
  const enemy = hero('incoming-enemy', 0, 1, 1, 100);
  const state = { day: 14, map, towns: [town], heroes: [defender, enemy] };

  const result = assessTownRecoverability({
    state, town, hero: defender, playerId: 1
  });

  assert.equal(result.decision, 'hold_defense');
  assert.equal(result.reason, 'no_active_strategic_task');
});


test('high-value, progressed expeditions accept the established high-value retake risk band', () => {
  const map = createTileMap(10, 3, 0);
  const town = createTown({ id: 'valuable-home', owner: 1, name: 'Valuable home', x: 2, y: 1 });
  const defender = hero('committed-hero', 1, 2, 1, 100);
  defender.attack = 10;
  defender.defense = 10;
  defender.movementPoints = 0;
  defender.movementMax = 500;
  const enemy = hero('town-taker', 0, 0, 1, 30);
  enemy.attack = 20;
  enemy.defense = 0;
  enemy.movementPoints = 0;
  enemy.movementMax = 2000;
  const taskTarget = { id: 'valuable-objective', x: 9, y: 1 };
  const state = { day: 15, map, towns: [town], heroes: [defender, enemy] };

  const ordinary = assessTownRecoverability({
    state, town, hero: defender, playerId: 1, taskTarget
  });
  const committed = assessTownRecoverability({
    state, town, hero: defender, playerId: 1, taskTarget,
    strategicTaskValue: 35, taskProgressRatio: 0.8
  });

  assert.equal(ordinary.requiredRetakeWinRate, 55);
  assert.equal(committed.requiredRetakeWinRate, 25);
  assert.equal(committed.strategicTaskValue, 35);
  assert.equal(committed.taskProgressRatio, 0.8);
});

test('blocked task return route is not treated as a recoverable expedition', () => {
  const map = createTileMap(5, 1, 0);
  const town = createTown({ id: 'blocked-home', owner: 1, name: 'Blocked home', x: 4, y: 0 });
  const blocker = createTown({ id: 'route-blocker', owner: 1, name: 'Route blocker', x: 2, y: 0 });
  const defender = hero('blocked-hero', 1, 0, 0, 20);
  defender.movementPoints = 0;
  const enemy = hero('nearby-enemy', 0, 3, 0, 100);
  enemy.movementPoints = 0;
  enemy.movementMax = 1000;
  const taskTarget = { id: 'nearby-objective', x: 1, y: 0 };
  const state = { day: 16, map, towns: [town, blocker], heroes: [defender, enemy] };

  const result = assessTownRecoverability({
    state, town, hero: defender, playerId: 1, taskTarget
  });

  assert.equal(result.decision, 'hold_defense');
  assert.equal(result.reason, 'task_route_blocked');
  assert.equal(result.canRetake, false);
});


test('a high-confidence task against the incoming attacker can neutralize the town threat', () => {
  const map = createTileMap(7, 3, 0);
  const town = createTown({ id: 'intercept-home', owner: 1, name: 'Intercept home', x: 4, y: 1 });
  const defender = hero('interceptor', 1, 4, 1, 100);
  defender.movementPoints = 1500;
  defender.attack = 10;
  defender.defense = 10;
  const enemy = hero('incoming-target', 0, 3, 1, 30);
  enemy.movementPoints = 0;
  enemy.movementMax = 1000;
  const state = { day: 17, map, towns: [town], heroes: [defender, enemy] };

  const result = assessTownRecoverability({
    state, town, hero: defender, playerId: 1,
    taskTarget: enemy, taskActionTurns: 1, strategicTaskValue: 35
  });

  assert.equal(result.enemyArrivalTurns, 1);
  assert.ok(result.taskWinRate >= 30);
  assert.equal(result.taskNeutralizesThreat, true);
  assert.equal(result.decision, 'continue_expedition');
  assert.equal(result.reason, 'intercepting_attacker');
});


test('the garrison is not considered safe when it cannot stop every imminent attacker', () => {
  const map = createTileMap(8, 3, 0);
  const town = createTown({ id: 'multi-threat-home', owner: 1, name: 'Multi threat home', x: 4, y: 1 });
  town.garrison[0] = createCreatureStack('spearman', 100, CREATURES.spearman.hp);
  const defender = hero('expedition-hero', 1, 4, 1, 1);
  defender.movementPoints = 0;
  defender.movementMax = 500;
  const weakEnemy = hero('weak-intruder', 0, 3, 1, 1);
  weakEnemy.movementPoints = 0;
  weakEnemy.movementMax = 2000;
  const strongEnemy = hero('strong-intruder', 0, 2, 1, 500);
  strongEnemy.movementPoints = 0;
  strongEnemy.movementMax = 2000;
  const taskTarget = { id: 'distant-goal', x: 7, y: 1 };
  const state = { day: 18, map, towns: [town], heroes: [defender, weakEnemy, strongEnemy] };

  const result = assessTownRecoverability({
    state, town, hero: defender, playerId: 1, taskTarget
  });

  assert.equal(result.garrisonAttackWinRates.length, 2);
  assert.equal(result.canHoldWithoutHero, false);
  assert.equal(result.decision, 'hold_defense');
});


test('intercepting one attacker does not ignore a second imminent force the garrison cannot stop', () => {
  const map = createTileMap(8, 3, 0);
  const town = createTown({ id: 'double-threat-home', owner: 1, name: 'Double threat home', x: 4, y: 1 });
  town.garrison[0] = createCreatureStack('spearman', 1, CREATURES.spearman.hp);
  const defender = hero('interceptor', 1, 4, 1, 100);
  defender.movementPoints = 1500;
  defender.attack = 10;
  defender.defense = 10;
  const targetEnemy = hero('target-enemy', 0, 3, 1, 30);
  targetEnemy.movementPoints = 0;
  targetEnemy.movementMax = 2000;
  const secondEnemy = hero('second-enemy', 0, 2, 1, 500);
  secondEnemy.movementPoints = 0;
  secondEnemy.movementMax = 2000;
  const state = { day: 19, map, towns: [town], heroes: [defender, targetEnemy, secondEnemy] };

  const result = assessTownRecoverability({
    state, town, hero: defender, playerId: 1,
    taskTarget: targetEnemy, taskActionTurns: 1, strategicTaskValue: 35
  });

  assert.equal(result.taskNeutralizesThreat, false);
  assert.equal(result.canHoldWithoutHero, false);
  assert.equal(result.decision, 'hold_defense');
});


test('expected casualties from the active combat objective reduce the force used for town recovery', () => {
  const map = createTileMap(12, 3, 0);
  const town = createTown({ id: 'attrition-home', owner: 1, name: 'Attrition home', x: 2, y: 1 });
  const defender = hero('attrition-hero', 1, 2, 1, 200);
  defender.attack = 10;
  defender.defense = 10;
  defender.movementPoints = 0;
  defender.movementMax = 500;
  const homeThreat = hero('home-threat', 0, 0, 1, 80);
  homeThreat.movementPoints = 0;
  homeThreat.movementMax = 2000;
  const taskEnemy = hero('task-enemy', 0, 10, 1, 100);
  taskEnemy.movementPoints = 0;
  taskEnemy.movementMax = 100;
  const state = { day: 20, map, towns: [town], heroes: [defender, homeThreat, taskEnemy] };
  const taskTarget = taskEnemy;

  const withCombatLosses = assessTownRecoverability({
    state, town, hero: defender, playerId: 1, taskTarget,
    taskActionTurns: 1, strategicTaskValue: 35
  });
  const withoutCombatModel = assessTownRecoverability({
    state, town, hero: defender, playerId: 1,
    taskTarget: { id: taskEnemy.id, x: taskEnemy.x, y: taskEnemy.y },
    taskActionTurns: 1, strategicTaskValue: 35
  });

  assert.ok(withCombatLosses.taskWinRate >= 30);
  assert.ok(withCombatLosses.taskExpectedLossRatio > 0);
  assert.ok(withCombatLosses.retakeWinRate <= withoutCombatModel.retakeWinRate);
});

test('a town objective resolves its stationed enemy hero as the intercepted threat', () => {
  const map = createTileMap(8, 3, 0);
  const home = createTown({ id: 'intercept-home-town', owner: 1, name: 'Home', x: 4, y: 1 });
  const targetTown = createTown({ id: 'enemy-town-objective', owner: 0, name: 'Enemy town', x: 3, y: 1 });
  const defender = hero('town-interceptor', 1, 4, 1, 100);
  defender.movementPoints = 1500;
  defender.attack = 10;
  defender.defense = 10;
  const stationedEnemy = hero('town-stationed-enemy', 0, 3, 1, 120);
  stationedEnemy.movementPoints = 0;
  stationedEnemy.movementMax = 2000;
  const state = {
    day: 21, map, towns: [home, targetTown],
    heroes: [defender, stationedEnemy]
  };

  const result = assessTownRecoverability({
    state, town: home, hero: defender, playerId: 1,
    taskTarget: targetTown, taskActionTurns: 1, strategicTaskValue: 35
  });

  assert.equal(result.enemyArrivalTurns, 1);
  assert.ok(result.taskWinRate >= result.requiredRetakeWinRate);
  assert.equal(result.taskNeutralizesThreat, true,
    'capturing the enemy town includes defeating the hero stationed on it');
  assert.equal(result.retakeWinRate, null,
    'the defeated town defender must not be counted again as a future attacker');
  assert.equal(result.decision, 'continue_expedition');
  assert.equal(result.reason, 'intercepting_attacker');
});
