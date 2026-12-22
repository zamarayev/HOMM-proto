import test from 'node:test';
import assert from 'node:assert/strict';
import { createTown, createResourcePool, createCreatureStack, createHero } from '../src/data/types.js';
import { visitTile, applyHeroBattleResult, applyTownBattleResult } from '../src/core/adventure.js';
import { CREATURES } from '../src/data/creatures.js';
import { createBattle, getSurvivingDefenderStacks } from '../src/core/combat.js';
import { canRecruit, recruitCreature, transferArmyStack, ensureTownGarrisons } from '../src/core/town.js';

const player = () => ({ resources: createResourcePool({ gold: 100000, wood: 100, ore: 100, mercury: 100, sulfur: 100, crystal: 100, gems: 100 }) });

test('town garrison is independent and always has seven slots', () => {
  const town = createTown({ id: 't1', name: 'Castle' });
  assert.equal(town.garrison.length, 7);
  assert.deepEqual(town.garrison, Array(7).fill(null));
});

test('legacy saves receive empty garrisons without changing existing towns', () => {
  const town = { id: 't1', name: 'Legacy', owner: 0 };
  const state = { towns: [town] };
  assert.equal(ensureTownGarrisons(state), state);
  assert.equal(town.garrison.length, 7);
  town.garrison[0] = createCreatureStack('spearman', 4, CREATURES.spearman.hp);
  ensureTownGarrisons(state);
  assert.equal(town.garrison[0].count, 4);
});

test('town can recruit directly into garrison without a hero present', () => {
  const town = createTown({ id: 't1', name: 'Castle', dwellings: { spearman: 10 } });
  const owner = player();
  const check = canRecruit(town, null, owner.resources, 'spearman', 4);
  assert.equal(check.ok, true);
  const result = recruitCreature(town, null, owner, 'spearman', 4);
  assert.equal(result.ok, true);
  assert.deepEqual(town.garrison[0], createCreatureStack('spearman', 4, CREATURES.spearman.hp));
  assert.equal(town.dwellings.spearman, 6);
});

test('recruitment merges same creature stacks in garrison', () => {
  const town = createTown({ id: 't1', name: 'Castle', dwellings: { spearman: 10 } });
  town.garrison[3] = createCreatureStack('spearman', 2, CREATURES.spearman.hp);
  const result = recruitCreature(town, null, player(), 'spearman', 3);
  assert.equal(result.ok, true);
  assert.equal(town.garrison[3].count, 5);
  assert.equal(town.garrison.filter(Boolean).length, 1);
});

test('army stack can be moved fully from hero to garrison', () => {
  const heroArmy = Array(7).fill(null), garrison = Array(7).fill(null);
  heroArmy[2] = createCreatureStack('spearman', 12, CREATURES.spearman.hp);
  const result = transferArmyStack(heroArmy, garrison, 2, 12);
  assert.equal(result.ok, true);
  assert.equal(heroArmy[2], null);
  assert.deepEqual(garrison[0], createCreatureStack('spearman', 12, CREATURES.spearman.hp));
});

test('partial transfer splits stack and preserves total HP', () => {
  const heroArmy = Array(7).fill(null), garrison = Array(7).fill(null);
  heroArmy[0] = createCreatureStack('spearman', 10, CREATURES.spearman.hp - 2);
  const totalBefore = (heroArmy[0].count - 1) * CREATURES.spearman.hp + heroArmy[0].topHp;
  const result = transferArmyStack(heroArmy, garrison, 0, 4);
  assert.equal(result.ok, true);
  assert.equal(heroArmy[0].count, 6);
  assert.equal(garrison[0].count, 4);
  const totalAfter = [heroArmy[0], garrison[0]].reduce((sum, s) => sum + (s.count - 1) * CREATURES.spearman.hp + s.topHp, 0);
  assert.equal(totalAfter, totalBefore);
});

test('transfer merges same creature stacks and preserves aggregate HP', () => {
  const heroArmy = Array(7).fill(null), garrison = Array(7).fill(null);
  heroArmy[0] = createCreatureStack('spearman', 4, CREATURES.spearman.hp - 2);
  garrison[2] = createCreatureStack('spearman', 3, CREATURES.spearman.hp - 1);
  const before = (heroArmy[0].count - 1) * CREATURES.spearman.hp + heroArmy[0].topHp
    + (garrison[2].count - 1) * CREATURES.spearman.hp + garrison[2].topHp;
  const result = transferArmyStack(heroArmy, garrison, 0, 4);
  assert.equal(result.ok, true);
  assert.equal(heroArmy[0], null);
  const after = (garrison[2].count - 1) * CREATURES.spearman.hp + garrison[2].topHp;
  assert.equal(after, before);
});

test('full transfer of a damaged stack into an empty slot preserves its exact HP', () => {
  const source = Array(7).fill(null), target = Array(7).fill(null);
  const creatureHp = CREATURES.spearman.hp;
  source[5] = createCreatureStack('spearman', 4, creatureHp - 3);
  const before = (source[5].count - 1) * creatureHp + source[5].topHp;
  const result = transferArmyStack(source, target, 5, 4);
  assert.equal(result.ok, true);
  assert.equal(source[5], null);
  assert.deepEqual(target[0], createCreatureStack('spearman', 4, creatureHp - 3));
  assert.equal((target[0].count - 1) * creatureHp + target[0].topHp, before);
});

test('every partial garrison transfer split point conserves HP for damaged source stacks', () => {
  const creatureHp = CREATURES.spearman.hp;
  for (let count = 2; count <= 12; count++) {
    for (let topHp = 1; topHp <= creatureHp; topHp++) {
      for (let transferCount = 1; transferCount < count; transferCount++) {
        const source = Array(7).fill(null), target = Array(7).fill(null);
        source[6] = createCreatureStack('spearman', count, topHp);
        const before = (count - 1) * creatureHp + topHp;
        const result = transferArmyStack(source, target, 6, transferCount);
        assert.equal(result.ok, true, 'count=' + count + ', topHp=' + topHp + ', transferCount=' + transferCount);
        const after = [source[6], target[0]].reduce((sum, stack) => sum + (stack.count - 1) * creatureHp + stack.topHp, 0);
        assert.equal(after, before);
        assert.equal(target[0].topHp, creatureHp);
        assert.equal(source[6].topHp, topHp);
      }
    }
  }
});

test('full transfer rejects malformed HP without mutating either army', () => {
  const source = Array(7).fill(null), target = Array(7).fill(null);
  source[0] = { creatureId: 'spearman', count: 3, topHp: CREATURES.spearman.hp + 1 };
  const originalSource = structuredClone(source);
  const originalTarget = structuredClone(target);
  const result = transferArmyStack(source, target, 0, 3);
  assert.equal(result.ok, false);
  assert.deepEqual(source, originalSource);
  assert.deepEqual(target, originalTarget);
});

test('transfer rejects aliased source and target arrays without mutating them', () => {
  const army = Array(7).fill(null);
  army[0] = createCreatureStack('spearman', 3, CREATURES.spearman.hp - 2);
  const original = structuredClone(army);
  const result = transferArmyStack(army, army, 0, 3);
  assert.equal(result.ok, false);
  assert.deepEqual(army, original);
});
test('transfer refuses an eighth different stack when all seven slots are occupied', () => {
  const source = Array(7).fill(null), target = Array.from({ length: 7 }, (_, i) => createCreatureStack('spearman', i + 1, CREATURES.spearman.hp));
  source[0] = createCreatureStack('archer', 3, CREATURES.archer.hp);
  const result = transferArmyStack(source, target, 0, 3);
  assert.equal(result.ok, false);
  assert.equal(source[0].count, 3);
});


test('hostile town with a living garrison triggers battle and keeps its owner', () => {
  const town = createTown({ id: 'enemy', name: 'Enemy Castle', owner: 1, x: 2, y: 3 });
  town.garrison[0] = createCreatureStack('spearman', 5, CREATURES.spearman.hp);
  const hero = createHero({ id: 'attacker', name: 'Attacker', owner: 0, x: 2, y: 3 });
  const state = { players: [{ id: 0 }, { id: 1 }], towns: [town], map: { objects: [] } };
  const events = visitTile(state, hero);
  assert.ok(events.some(e => e.type === 'town_encounter' && e.townId === town.id));
  assert.equal(events.some(e => e.type === 'enter_town'), false);
  assert.equal(town.owner, 1);
});

test('hostile town with an empty garrison is captured immediately', () => {
  const town = createTown({ id: 'empty', name: 'Empty Castle', owner: 1, x: 2, y: 3 });
  const hero = createHero({ id: 'attacker', name: 'Attacker', owner: 0, x: 2, y: 3 });
  const state = { players: [{ id: 0 }, { id: 1 }], towns: [town], map: { objects: [] } };
  const events = visitTile(state, hero);
  assert.equal(town.owner, 0);
  assert.ok(events.some(e => e.type === 'capture_town'));
  assert.ok(events.some(e => e.type === 'enter_town'));
});

test('attacker victory captures town and clears defeated garrison', () => {
  const town = createTown({ id: 'enemy', name: 'Enemy Castle', owner: 1 });
  town.garrison[0] = createCreatureStack('spearman', 4, CREATURES.spearman.hp);
  const hero = createHero({ id: 'attacker', name: 'Attacker', owner: 0 });
  const survivors = Array(7).fill(null);
  survivors[0] = createCreatureStack('archer', 2, CREATURES.archer.hp - 1);
  const result = applyTownBattleResult({}, hero, town, { winner: 'attacker' }, survivors, Array(7).fill(null), { x: 1, y: 1 });
  assert.equal(result.captured, true);
  assert.equal(town.owner, 0);
  assert.deepEqual(town.garrison, Array(7).fill(null));
  assert.deepEqual(hero.army, survivors);
});

test('defender victory preserves town owner and surviving garrison', () => {
  const town = createTown({ id: 'enemy', name: 'Enemy Castle', owner: 1 });
  const hero = createHero({ id: 'attacker', name: 'Attacker', owner: 0, x: 3, y: 3 });
  hero.army[0] = createCreatureStack('archer', 2, CREATURES.archer.hp);
  const defenders = Array(7).fill(null);
  defenders[2] = createCreatureStack('spearman', 3, CREATURES.spearman.hp - 2);
  const result = applyTownBattleResult({}, hero, town, { winner: 'defender' }, Array(7).fill(null), defenders, { x: 2, y: 3 });
  assert.equal(result.captured, false);
  assert.equal(town.owner, 1);
  assert.deepEqual(town.garrison, defenders);
  assert.deepEqual(hero.army, Array(7).fill(null));
  assert.deepEqual({ x: hero.x, y: hero.y }, { x: 2, y: 3 });
});


test('town battle returns surviving defender stacks in their original garrison slots', () => {
  const attackers = Array(7).fill(null);
  const defenders = Array(7).fill(null);
  attackers[1] = createCreatureStack('archer', 4, CREATURES.archer.hp);
  defenders[4] = createCreatureStack('spearman', 6, CREATURES.spearman.hp - 3);
  const battle = createBattle(attackers, defenders, () => 0.5);
  const survivors = getSurvivingDefenderStacks(battle);
  assert.deepEqual(survivors[4], defenders[4]);
  assert.equal(survivors.filter(Boolean).length, 1);
});


test('hostile hero on a town tile triggers hero battle before capture or town entry', () => {
  const town = createTown({ id: 'enemy-town', name: 'Enemy Castle', owner: 1, x: 2, y: 3 });
  const attacker = createHero({ id: 'attacker', name: 'Attacker', owner: 0, x: 2, y: 3 });
  const defender = createHero({ id: 'defender', name: 'Defender', owner: 1, x: 2, y: 3 });
  const state = { players: [{ id: 0 }, { id: 1 }], towns: [town], heroes: [attacker, defender], map: { objects: [] } };
  const events = visitTile(state, attacker);
  assert.deepEqual(events.map(event => event.type), ['hero_encounter']);
  assert.equal(events[0].enemyHeroId, defender.id);
  assert.equal(town.owner, 1);
});

test('hero battle victory preserves winner survivors and removes defeated hero', () => {
  const attacker = createHero({ id: 'attacker', owner: 0, x: 2, y: 3 });
  const defender = createHero({ id: 'defender', owner: 1, x: 2, y: 3 });
  const attackers = Array(7).fill(null);
  const defenders = Array(7).fill(null);
  attackers[0] = createCreatureStack('archer', 3, CREATURES.archer.hp - 1);
  defenders[1] = createCreatureStack('spearman', 2, CREATURES.spearman.hp - 2);
  const state = { heroes: [attacker, defender] };
  const result = applyHeroBattleResult(state, attacker, defender, { winner: 'attacker' }, attackers, defenders, { x: 1, y: 3 }, { x: 2, y: 3 }, 1);
  assert.equal(result.winner, 'attacker');
  assert.deepEqual(attacker.army[0], attackers[0]);
  assert.deepEqual(defender.army, Array(7).fill(null));
  assert.deepEqual(state.heroes.map(hero => hero.id), [attacker.id]);
  assert.deepEqual({ x: attacker.x, y: attacker.y }, { x: 2, y: 3 });
});

test('hero battle defender victory removes the defeated attacking hero', () => {
  const attacker = createHero({ id: 'attacker', owner: 0, x: 2, y: 3 });
  const defender = createHero({ id: 'defender', owner: 1, x: 2, y: 3 });
  const attackers = Array(7).fill(null);
  const defenders = Array(7).fill(null);
  defenders[2] = createCreatureStack('spearman', 4, CREATURES.spearman.hp - 3);
  const state = { heroes: [attacker, defender] };
  const result = applyHeroBattleResult(state, attacker, defender, { winner: 'defender' }, attackers, defenders, { x: 1, y: 3 });
  assert.equal(result.winner, 'defender');
  assert.deepEqual(attacker.army, Array(7).fill(null));
  assert.deepEqual(defender.army[2], defenders[2]);
  assert.deepEqual(state.heroes.map(hero => hero.id), [defender.id]);
});
