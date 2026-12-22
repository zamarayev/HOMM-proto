import test from 'node:test';
import assert from 'node:assert/strict';
import { createTown, createResourcePool } from '../src/data/types.js';
import { canBuild, buildStructure, canRecruit, recruitCreature } from '../src/core/town.js';
import { CREATURES } from '../src/data/creatures.js';

const resources = () => createResourcePool({
  gold: 100000, wood: 100, ore: 100, mercury: 100, sulfur: 100, crystal: 100, gems: 100
});
const player = () => ({ resources: resources() });

test('common buildings remain available regardless of town faction', () => {
  const castle = createTown({ id: 'castle', name: 'Castle', faction: 'castle' });
  const duskhold = createTown({ id: 'duskhold', name: 'Duskhold', faction: 'duskhold' });
  assert.equal(canBuild(castle, resources(), 'village_hall').ok, true);
  assert.equal(canBuild(duskhold, resources(), 'village_hall').ok, true);
});

test('dwelling faction is derived from its creature and cannot be built in another faction town', () => {
  const castle = createTown({ id: 'castle', name: 'Castle', faction: 'castle' });
  const duskhold = createTown({ id: 'duskhold', name: 'Duskhold', faction: 'duskhold' });
  assert.equal(canBuild(castle, resources(), 'dwelling_duskguard').ok, false);
  assert.equal(canBuild(duskhold, resources(), 'dwelling_spearman').ok, false);
  assert.equal(canBuild(duskhold, resources(), 'dwelling_duskguard').ok, true);
});

test('building a native dwelling adds its creature growth to town stock', () => {
  const town = createTown({ id: 'duskhold', name: 'Duskhold', faction: 'duskhold' });
  const result = buildStructure(town, player(), 'dwelling_duskguard');
  assert.equal(result.ok, true);
  assert.equal(town.dwellings.duskguard, CREATURES.duskguard.growth);
  assert.equal(town.builtToday, true);
});

test('recruitment only accepts creatures native to the registered town faction', () => {
  const town = createTown({
    id: 'castle', name: 'Castle', faction: 'castle',
    dwellings: { spearman: 10, duskguard: 10 }
  });
  assert.equal(canRecruit(town, null, resources(), 'spearman', 2).ok, true);
  assert.equal(canRecruit(town, null, resources(), 'duskguard', 2).ok, false);
  assert.equal(canRecruit(town, null, resources(), 'nightstalker', 1).ok, false);
});

test('successful native recruitment still enters the independent town garrison', () => {
  const town = createTown({
    id: 'duskhold', name: 'Duskhold', faction: 'duskhold',
    dwellings: { duskguard: 12 }
  });
  const owner = player();
  const result = recruitCreature(town, null, owner, 'duskguard', 3);
  assert.equal(result.ok, true);
  assert.equal(town.garrison[0].creatureId, 'duskguard');
  assert.equal(town.garrison[0].count, 3);
  assert.equal(town.dwellings.duskguard, 9);
});

test('unknown town faction cannot recruit through an implicit fallback', () => {
  const town = createTown({
    id: 'unknown', name: 'Unknown', faction: 'unregistered',
    dwellings: { spearman: 10 }
  });
  assert.equal(canRecruit(town, null, resources(), 'spearman', 1).ok, false);
});
