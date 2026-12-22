import test from 'node:test';
import assert from 'node:assert/strict';
import { FACTIONS, validateFactionRegistry } from '../src/data/factions.js';
import { CREATURES } from '../src/data/creatures.js';
import { BUILDINGS } from '../src/data/buildings.js';

test('Castle and Duskhold expose localized identity and visual metadata', () => {
  assert.deepEqual(Object.keys(FACTIONS).sort(), ['castle', 'duskhold']);
  for (const faction of Object.values(FACTIONS)) {
    for (const locale of ['ru', 'uk', 'en']) assert.ok(faction.identity.name[locale]);
    for (const field of ['town', 'panorama', 'interfaceTheme', 'flagColor']) assert.ok(faction.visuals[field]);
  }
});

test('all eight current creatures have an explicit registered faction', () => {
  const counts = { castle: 0, duskhold: 0 };
  for (const creature of Object.values(CREATURES)) {
    assert.ok(FACTIONS[creature.faction], `Unknown faction for ${creature.id}`);
    counts[creature.faction] += 1;
  }
  assert.deepEqual(counts, { castle: 4, duskhold: 4 });
});

test('faction AI building priorities resolve against the current building registry', () => {
  for (const faction of Object.values(FACTIONS)) {
    assert.ok(faction.ai.buildingPriority.length > 0);
    for (const id of faction.ai.buildingPriority) assert.ok(BUILDINGS[id], id);
  }
});

test('approved recruitment and cross-faction army/garrison rules are declarative', () => {
  for (const faction of Object.values(FACTIONS)) {
    assert.equal(faction.rules.recruitment, 'native_roster_only');
    assert.equal(faction.rules.mixedArmies, true);
    assert.equal(faction.rules.mixedGarrisons, true);
    assert.deepEqual(faction.handlers, []);
  }
});

test('current registries pass faction validation', () => {
  assert.deepEqual(validateFactionRegistry(), []);
});

test('validation rejects missing and unknown creature faction IDs', () => {
  const missing = { ...CREATURES, spearman: { ...CREATURES.spearman, faction: '' } };
  assert.ok(validateFactionRegistry({ creatures: missing }).some(message => message.includes('spearman') && message.includes('missing an explicit faction')));
  const unknown = { ...CREATURES, spearman: { ...CREATURES.spearman, faction: 'not_registered' } };
  assert.ok(validateFactionRegistry({ creatures: unknown }).some(message => message.includes('unknown faction "not_registered"')));
});

test('validation rejects unknown AI building references and inconsistent dwelling factions', () => {
  const invalidFactions = { ...FACTIONS, duskhold: { ...FACTIONS.duskhold, ai: { buildingPriority: ['missing_building'] } } };
  assert.ok(validateFactionRegistry({ factions: invalidFactions }).some(message => message.includes('unknown AI building')));
  const invalidBuildings = { ...BUILDINGS, dwelling_duskguard: { ...BUILDINGS.dwelling_duskguard, faction: 'castle' } };
  assert.ok(validateFactionRegistry({ buildings: invalidBuildings }).some(message => message.includes('does not match creature "duskguard"')));
});

test('validation rejects unknown dwelling creature references', () => {
  const invalidBuildings = {
    ...BUILDINGS,
    dwelling_unknown: { id: 'dwelling_unknown', name: 'Unknown', desc: '', requires: [], cost: {}, creatureId: 'missing_creature' }
  };
  assert.ok(validateFactionRegistry({ buildings: invalidBuildings }).some(message => message.includes('references unknown creature "missing_creature"')));
});
