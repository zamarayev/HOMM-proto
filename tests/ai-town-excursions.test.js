import test from 'node:test';
import assert from 'node:assert/strict';
import { chooseSafeTownExcursion } from '../src/core/ai-town-excursions.js';
import { runAiTurn } from '../src/core/ai-player.js';
import { assessTownThreat } from '../src/core/ai-town-defense.js';
import { createHero, createTown, createResourcePool, createCreatureStack, createTileMap } from '../src/data/types.js';
import { CREATURES } from '../src/data/creatures.js';

function makeHero(id, owner, x, y, count = 20) {
  const value = createHero({ id, owner, name: id, x, y, attack: 2, defense: 2 });
  value.army[0] = createCreatureStack('spearman', count, CREATURES.spearman.hp);
  return value;
}

function fixture() {
  const map = createTileMap(9, 5, 0);
  const town = createTown({ id: 'ai-town', owner: 1, name: 'AI town', x: 1, y: 2 });
  const defender = makeHero('defender', 1, 1, 2, 100);
  defender.movementPoints = 400;
  defender.movementMax = 1500;
  return {
    day: 3,
    map,
    towns: [town],
    heroes: [defender],
    players: [
      { id: 0, isAI: false, resources: createResourcePool({ gold: 1000 }) },
      { id: 1, isAI: true, resources: createResourcePool({ gold: 1000 }) }
    ],
    town,
    defender
  };
}

test('nearby enemy enters the five-step town threat zone before it can attack next turn', () => {
  const state = fixture();
  const enemy = makeHero('enemy', 0, 3, 2, 20);
  enemy.movementPoints = 0;
  enemy.movementMax = 100;
  state.heroes.push(enemy);

  const threat = assessTownThreat(state, state.town, 1);

  assert.equal(threat.level, 'watch');
  assert.equal(threat.threats[0].arrivalTurns, 2);
  assert.equal(threat.threats[0].distanceSteps, 2);
  assert.equal(threat.nearbyThreat, true);
});

test('enemy outside the five-step town zone does not trigger nearby caution', () => {
  const state = fixture();
  const enemy = makeHero('enemy-far', 0, 8, 2, 20);
  enemy.movementPoints = 0;
  enemy.movementMax = 200;
  state.heroes.push(enemy);

  const threat = assessTownThreat(state, state.town, 1);

  assert.equal(threat.nearbyThreat, false);
});

test('safe town excursion collects a nearby resource and returns to the same town', () => {
  const state = fixture();
  const resource = { type: 'resource', id: 'near-gold', x: 2, y: 2, resource: 'gold', amount: 500 };
  state.map.objects.push(resource);

  const excursion = chooseSafeTownExcursion(state, state.defender, state.town, 1);

  assert.ok(excursion);
  assert.equal(excursion.target.id, 'near-gold');
  assert.equal(excursion.path.tiles[0].x, resource.x);
  assert.equal(excursion.path.tiles[0].y, resource.y);
  const last = excursion.path.tiles.at(-1);
  assert.deepEqual({ x: last.x, y: last.y }, { x: state.town.x, y: state.town.y });
  assert.ok(excursion.outboundCost <= state.defender.movementPoints / 2);
  assert.ok(excursion.path.total <= state.defender.movementPoints);
});

test('defender does not leave town when a safe round trip exceeds the movement budget', () => {
  const state = fixture();
  state.defender.movementPoints = 150;
  state.map.objects.push({ type: 'resource', id: 'too-far-gold', x: 2, y: 2, resource: 'gold', amount: 500 });

  assert.equal(chooseSafeTownExcursion(state, state.defender, state.town, 1), null);
});

test('defender does not leave town for combat or enemy-owned objectives', () => {
  const state = fixture();
  state.map.objects.push(
    { type: 'monster', id: 'monster', x: 2, y: 2, creatureId: 'spearman', count: 1 },
    { type: 'mine', id: 'enemy-mine', x: 2, y: 3, resource: 'ore', owner: 0, dailyIncome: 5 }
  );

  assert.equal(chooseSafeTownExcursion(state, state.defender, state.town, 1), null);
});

test('AI completes a short resource excursion and ends the turn back in its threatened town', () => {
  const state = fixture();
  const enemy = makeHero('nearby-enemy', 0, 1, 1, 20);
  enemy.movementPoints = 0;
  enemy.movementMax = 1500;
  state.heroes.push(enemy);
  state.map.objects.push({ type: 'resource', id: 'town-gold', x: 2, y: 2, resource: 'gold', amount: 500 });

  const result = runAiTurn(state, 1);

  assert.equal(state.defender.x, state.town.x);
  assert.equal(state.defender.y, state.town.y);
  assert.equal(state.map.objects.some(object => object.id === 'town-gold'), false);
  assert.equal(result.moved, 2, 'the defender should step out to collect the resource and return');
});
