import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createCreatureStack,
  createHero,
  createResourcePool,
  createTown
} from '../src/data/types.js';
import { CREATURES } from '../src/data/creatures.js';
import {
  canRecruit,
  recruitCreature,
  transferArmyStack
} from '../src/core/town.js';
import {
  applyTownBattleResult
} from '../src/core/adventure.js';
import {
  createBattle,
  getSurvivingAttackerStacks,
  getSurvivingDefenderStacks,
  createSeededRng,
  runToEnd
} from '../src/core/combat.js';

const stack = (creatureId, count = 5, topHp = CREATURES[creatureId].hp) =>
  createCreatureStack(creatureId, count, topHp);

const emptyArmy = () => Array(7).fill(null);
const resources = () => createResourcePool({
  gold: 100000, wood: 100, ore: 100, mercury: 100,
  sulfur: 100, crystal: 100, gems: 100
});

test('P0-B7-01: a hero army can contain Duskhold-origin creatures alongside Castle-origin creatures', () => {
  const hero = createHero({ id: 'castle-hero', name: 'Castle hero' });
  hero.army[0] = stack('spearman');
  hero.army[1] = stack('duskguard');

  assert.deepEqual(hero.army.filter(Boolean).map(s => s.creatureId), ['spearman', 'duskguard']);
  assert.equal(CREATURES.spearman.faction, 'castle');
  assert.equal(CREATURES.duskguard.faction, 'duskhold');
});

test('P0-B7-02: a hero army can contain Castle-origin creatures alongside Duskhold-origin creatures', () => {
  const hero = createHero({ id: 'duskhold-hero', name: 'Duskhold hero' });
  hero.army[0] = stack('duskguard');
  hero.army[1] = stack('archer');

  assert.deepEqual(hero.army.filter(Boolean).map(s => s.creatureId), ['duskguard', 'archer']);
  assert.equal(CREATURES.duskguard.faction, 'duskhold');
  assert.equal(CREATURES.archer.faction, 'castle');
});

test('P0-B7-03: battle setup accepts mixed-origin armies on both sides', () => {
  const attackers = emptyArmy();
  const defenders = emptyArmy();
  attackers[0] = stack('spearman');
  attackers[3] = stack('wraith');
  defenders[1] = stack('duskguard');
  defenders[5] = stack('archer');

  const battle = createBattle(attackers, defenders, () => 0.5);
  const units = battle.units.map(unit => ({
    side: unit.side,
    slot: unit.slot,
    creatureId: unit.creatureId
  }));

  assert.deepEqual(units.filter(unit => unit.side === 'attacker'), [
    { side: 'attacker', slot: 0, creatureId: 'spearman' },
    { side: 'attacker', slot: 3, creatureId: 'wraith' }
  ]);
  assert.deepEqual(units.filter(unit => unit.side === 'defender'), [
    { side: 'defender', slot: 1, creatureId: 'duskguard' },
    { side: 'defender', slot: 5, creatureId: 'archer' }
  ]);
});

test('P0-B7-04: foreign-origin hero stack transfers into a friendly town garrison', () => {
  const heroArmy = emptyArmy();
  const garrison = emptyArmy();
  heroArmy[2] = stack('duskguard', 7, 11);

  const result = transferArmyStack(heroArmy, garrison, 2, 7);

  assert.equal(result.ok, true);
  assert.equal(heroArmy[2], null);
  assert.deepEqual(garrison[0], stack('duskguard', 7, 11));
  assert.equal(CREATURES.duskguard.faction, 'duskhold');
});

test('P0-B7-05: foreign-origin garrison stack transfers into a friendly hero army', () => {
  const heroArmy = emptyArmy();
  const garrison = emptyArmy();
  garrison[4] = stack('archer', 6, 8);

  const result = transferArmyStack(garrison, heroArmy, 4, 6);

  assert.equal(result.ok, true);
  assert.equal(garrison[4], null);
  assert.deepEqual(heroArmy[0], stack('archer', 6, 8));
  assert.equal(CREATURES.archer.faction, 'castle');
});

test('P0-B7-06: a town garrison can retain creatures from both factions', () => {
  const town = createTown({ id: 'mixed-garrison', name: 'Mixed garrison', faction: 'castle' });
  town.garrison[0] = stack('spearman');
  town.garrison[3] = stack('nightstalker');

  assert.deepEqual(
    town.garrison.filter(Boolean).map(s => s.creatureId),
    ['spearman', 'nightstalker']
  );
  assert.deepEqual(
    town.garrison.filter(Boolean).map(s => CREATURES[s.creatureId].faction),
    ['castle', 'duskhold']
  );
});

test('P0-B7-07: friendly heroes can exchange foreign-origin creatures in both directions', () => {
  const firstHero = createHero({ id: 'friendly-hero-a', name: 'Friendly hero A', owner: 0 });
  const secondHero = createHero({ id: 'friendly-hero-b', name: 'Friendly hero B', owner: 0 });
  firstHero.army[1] = stack('nightstalker', 3, 41);
  secondHero.army[5] = stack('griffin', 2, 20);

  const toSecond = transferArmyStack(firstHero.army, secondHero.army, 1, 3);
  const toFirst = transferArmyStack(secondHero.army, firstHero.army, 5, 2);

  assert.equal(toSecond.ok, true);
  assert.equal(toFirst.ok, true);
  assert.deepEqual(firstHero.army[0], stack('griffin', 2, 20));
  assert.deepEqual(secondHero.army[0], stack('nightstalker', 3, 41));
  assert.equal(CREATURES.nightstalker.faction, 'duskhold');
  assert.equal(CREATURES.griffin.faction, 'castle');
});

test('P0-B7-08: mixed-origin stacks resolve through combat and loss/survivor extraction', () => {
  const attackers = emptyArmy();
  const defenders = emptyArmy();
  attackers[2] = stack('duskguard', 100, 9);
  attackers[6] = stack('archer', 100, 7);
  defenders[1] = stack('wraith', 100, 18);
  defenders[4] = stack('spearman', 100, 6);

  const battle = createBattle(attackers, defenders, createSeededRng(731));
  const outcome = runToEnd(battle);
  const attackerSurvivors = getSurvivingAttackerStacks(battle);
  const defenderSurvivors = getSurvivingDefenderStacks(battle);

  assert.equal(battle.finished, true);
  assert.ok(['attacker', 'defender'].includes(outcome.winner));
  for (const [survivors, original, side] of [
    [attackerSurvivors, attackers, outcome.losses.attacker],
    [defenderSurvivors, defenders, outcome.losses.defender]
  ]) {
    const originalIds = new Set(original.filter(Boolean).map(s => s.creatureId));
    for (let slot = 0; slot < 7; slot++) {
      const survivor = survivors[slot];
      if (survivor) {
        assert.ok(originalIds.has(survivor.creatureId));
        assert.ok(survivor.count > 0);
        assert.ok(survivor.topHp > 0);
      }
    }
    for (const loss of side) {
      const initial = original.find(s => s?.creatureId === loss.creatureId);
      assert.ok(initial);
      assert.equal(loss.lost + loss.left, initial.count);
    }
  }
  assert.equal(attackerSurvivors[0], null);
  assert.equal(defenderSurvivors[0], null);
});

test('P0-B7-09: defender victory preserves a mixed-origin surviving garrison', () => {
  const town = createTown({
    id: 'defended-mixed-town',
    name: 'Defended mixed town',
    owner: 1,
    faction: 'castle'
  });
  const hero = createHero({ id: 'attacker', name: 'Attacker', owner: 0, x: 3, y: 3 });
  const defenders = emptyArmy();
  defenders[1] = stack('duskguard', 3, 12);
  defenders[5] = stack('archer', 2, 8);

  const result = applyTownBattleResult(
    { towns: [town] },
    hero,
    town,
    { winner: 'defender' },
    emptyArmy(),
    defenders,
    { x: 2, y: 3 }
  );

  assert.equal(result.captured, false);
  assert.equal(town.owner, 1);
  assert.equal(town.faction, 'castle');
  assert.deepEqual(town.garrison, defenders);
  assert.equal(CREATURES.duskguard.faction, 'duskhold');
  assert.equal(CREATURES.archer.faction, 'castle');
});

test('P0-B7-10: capturing a town changes its owner but not its faction or creature origins', () => {
  const town = createTown({
    id: 'captured-town',
    name: 'Captured Castle',
    owner: 0,
    faction: 'castle'
  });
  town.garrison[0] = stack('duskguard', 4, 10);
  const attacker = createHero({ id: 'duskhold-attacker', name: 'Attacker', owner: 1 });
  const attackerSurvivors = emptyArmy();
  attackerSurvivors[0] = stack('nightstalker', 2, 44);
  attackerSurvivors[3] = stack('spearman', 5, 9);

  const result = applyTownBattleResult(
    { towns: [town] },
    attacker,
    town,
    { winner: 'attacker' },
    attackerSurvivors,
    emptyArmy(),
    { x: 1, y: 1 }
  );

  assert.equal(result.captured, true);
  assert.equal(town.owner, 1);
  assert.equal(town.faction, 'castle');
  assert.deepEqual(attacker.army, attackerSurvivors);
  assert.equal(CREATURES.nightstalker.faction, 'duskhold');
  assert.equal(CREATURES.spearman.faction, 'castle');
  assert.deepEqual(town.garrison, emptyArmy());
});

test('P0-B7-11: recruitment after capture follows town faction, not new owner or mixed garrison', () => {
  const town = createTown({
    id: 'captured-castle',
    name: 'Captured Castle',
    owner: 1,
    faction: 'castle',
    dwellings: { spearman: 5, duskguard: 5 }
  });
  town.garrison[2] = stack('duskguard', 2, 11);
  const player = { resources: resources() };

  assert.equal(canRecruit(town, null, player.resources, 'spearman', 2).ok, true);
  assert.equal(canRecruit(town, null, player.resources, 'duskguard', 1).ok, false);

  const recruited = recruitCreature(town, null, player, 'spearman', 2);
  assert.equal(recruited.ok, true);
  assert.deepEqual(town.garrison[2], stack('duskguard', 2, 11));
  assert.deepEqual(town.garrison[0], stack('spearman', 2));
  assert.equal(CREATURES.duskguard.faction, 'duskhold');
});

test('P0-B7-12: transfer rejects unknown creature IDs without mutating either army', () => {
  const source = emptyArmy();
  const target = emptyArmy();
  source[0] = createCreatureStack('unknown_creature', 3, 1);
  const sourceBefore = structuredClone(source);
  const targetBefore = structuredClone(target);

  const result = transferArmyStack(source, target, 0, 2);

  assert.equal(result.ok, false);
  assert.match(result.reason, /Неизвестный тип существа/);
  assert.deepEqual(source, sourceBefore);
  assert.deepEqual(target, targetBefore);
});
