import test from 'node:test';
import assert from 'node:assert/strict';
import { createDemoHero2, createDemoTown2, ensureDemoCpB1Entities, createDemoMap } from '../src/data/mapgen.js';
import { createHero, createTown, createResourcePool } from '../src/data/types.js';

test('AI demo hero is Vargard, not the temporary Nastenka character', () => {
  const hero = createDemoHero2();
  assert.equal(hero.name, 'Варгард');
  assert.equal(hero.gender, 'male');
  assert.equal(hero.owner, 0);
});

test('AI demo town uses the original Duskhold faction identity', () => {
  const town = createDemoTown2();
  assert.equal(town.name, 'Сумрачная крепость');
  assert.equal(town.faction, 'duskhold');
  assert.equal(town.buildings.dwelling_duskguard, true);
  assert.equal(town.dwellings.duskguard, 12);
});

test('existing saved demo entities receive the new identity without changing their ownership', () => {
  const hero = createDemoHero2();
  hero.owner = 1;
  const town = createDemoTown2();
  town.owner = 1;
  town.name = 'Лазурный Шпиль';
  town.faction = 'tower';
  const state = {
    day: 3,
    currentPlayer: 0,
    players: [{ id: 0, resources: createResourcePool({ gold: 5000 }) }, { id: 1, isAI: true, resources: createResourcePool({ gold: 5000 }) }],
    heroes: [createHero({ id: 'h1', name: 'Орин', x: 3, y: 3 }), hero],
    towns: [createTown({ id: 't1', name: 'Старый Брод', x: 24, y: 16 }), town],
    map: createDemoMap()
  };
  ensureDemoCpB1Entities(state);
  assert.equal(state.heroes.find(h => h.id === hero.id).name, 'Варгард');
  assert.equal(state.heroes.find(h => h.id === hero.id).owner, 1);
  assert.equal(state.towns.find(t => t.id === town.id).name, 'Сумрачная крепость');
  assert.equal(state.towns.find(t => t.id === town.id).faction, 'duskhold');
  assert.equal(state.towns.find(t => t.id === town.id).owner, 1);
});
