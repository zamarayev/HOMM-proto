import test from 'node:test';
import assert from 'node:assert/strict';
import { createDemoHero2, createDemoAiHero, createDemoTown2, ensureDemoCpB1Entities, createDemoMap } from '../src/data/mapgen.js';
import { createHero, createTown, createResourcePool } from '../src/data/types.js';

test('player demo hero remains Nastenka and the AI has a separate Vargard', () => {
  const hero = createDemoHero2();
  const aiHero = createDemoAiHero();
  assert.equal(hero.name, 'Настенька');
  assert.equal(hero.gender, 'female');
  assert.equal(hero.owner, 0);
  assert.equal(aiHero.name, 'Варгард');
  assert.equal(aiHero.gender, 'male');
  assert.equal(aiHero.owner, 1);
  assert.notEqual(hero.id, aiHero.id);
});

test('AI demo town uses the Duskhold faction identity', () => {
  const town = createDemoTown2();
  assert.equal(town.name, 'Сумрачная крепость');
  assert.equal(town.faction, 'duskhold');
  assert.equal(town.owner, 1);
  assert.equal(town.buildings.dwelling_duskguard, true);
  assert.equal(town.dwellings.duskguard, 12);
});

test('existing saved demo entities receive identity updates without changing ownership', () => {
  const hero = createDemoHero2();
  const aiHero = createDemoAiHero();
  const town = createDemoTown2();
  town.name = 'Лазурный Шпиль';
  town.faction = 'tower';
  const state = {
    day: 3,
    currentPlayer: 0,
    players: [{ id: 0, resources: createResourcePool({ gold: 5000 }) }, { id: 1, isAI: true, resources: createResourcePool({ gold: 5000 }) }],
    heroes: [createHero({ id: 'h1', name: 'Орин', x: 3, y: 3 }), hero, aiHero],
    towns: [createTown({ id: 't1', name: 'Старый Брод', x: 24, y: 16 }), town],
    map: createDemoMap()
  };
  ensureDemoCpB1Entities(state);
  assert.equal(state.heroes.find(h => h.id === hero.id).name, 'Настенька');
  assert.equal(state.heroes.find(h => h.id === hero.id).owner, 0);
  assert.equal(state.heroes.find(h => h.id === aiHero.id).name, 'Варгард');
  assert.equal(state.heroes.find(h => h.id === aiHero.id).owner, 1);
  assert.equal(state.towns.find(t => t.id === town.id).name, 'Сумрачная крепость');
  assert.equal(state.towns.find(t => t.id === town.id).faction, 'duskhold');
  assert.equal(state.towns.find(t => t.id === town.id).owner, 1);
});
