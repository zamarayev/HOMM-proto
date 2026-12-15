import test from 'node:test';
import assert from 'node:assert/strict';
import { createCreatureStack, createHero, createTileMap, isPassable } from '../src/data/types.js';
import { CREATURES } from '../src/data/creatures.js';
import { createDemoMap, HERO_START, TOWN_POS } from '../src/data/mapgen.js';
import {
  canOccupy,
  chooseAction,
  computeLosses,
  createBattle,
  createSeededRng,
  getActiveUnit,
  getSurvivingAttackerStacks,
  getTurnQueue,
  reachableHexes,
  runToEnd,
  step,
  unitHexes
} from '../src/core/combat.js';
import { applyBattleResult, planMove, retreatFromEncounter, stepHero, visitTile } from '../src/core/adventure.js';

const stack = (id, count) => createCreatureStack(id, count, CREATURES[id].hp);

test('очередь ходов по Speed и фаза «Ждать» (обратный порядок)', () => {
  const b = createBattle(
    [stack('spearman', 10), stack('griffin', 5)], // speed 4 и 6
    [stack('archer', 8)],                         // speed 4
    () => 0.5
  );
  // Сначала Грифон (6), потом Копейщик (4, attacker), потом Стрелок (4, defender)
  assert.deepEqual(getTurnQueue(b).map(u => u.creatureId), ['griffin', 'spearman', 'archer']);

  // Грифон и Копейщик жмут «Ждать»; Стрелок защищается -> в фазе ожидания Копейщик (4) ходит раньше Грифона (6)
  assert.equal(step(b, { type: 'wait' }).ok, true);
  assert.equal(getActiveUnit(b).creatureId, 'spearman');
  assert.equal(step(b, { type: 'wait' }).ok, true);
  assert.equal(getActiveUnit(b).creatureId, 'archer');
  assert.equal(step(b, { type: 'defend' }).ok, true);
  assert.equal(b.inWaitPhase, true);
  assert.deepEqual(getTurnQueue(b).map(u => u.creatureId), ['spearman', 'griffin']);
});

test('крупное существо (size: 2) занимает 2 гекса и корректно двигается по BFS', () => {
  const b = createBattle([stack('griffin', 4)], [stack('spearman', 4)], () => 0.5);
  const griffin = b.units[0];
  assert.equal(griffin.size, 2);
  assert.equal(griffin.x, 1);
  assert.deepEqual(unitHexes(griffin), [{ x: 1, y: 5 }, { x: 0, y: 5 }]);

  // Голова не может встать на x=0, потому что хвост оказался бы в x=-1
  assert.equal(canOccupy(b, griffin, 0, 5), false);
  const reach = reachableHexes(b, griffin);
  assert.equal(reach.has('0,5'), false);
  assert.equal(reach.has('5,5'), true);

  assert.equal(step(b, { type: 'move', x: 5, y: 5 }).ok, true);
  assert.equal(griffin.x, 5);
  assert.deepEqual(unitHexes(griffin), [{ x: 5, y: 5 }, { x: 4, y: 5 }]);
});

test('ответный удар в ближнем бою происходит 1 раз за раунд и обновляется в новом раунде', () => {
  const b = createBattle(
    [stack('griffin', 10), stack('swordsman', 10)], // speed 6 и 5
    [stack('spearman', 20)],                         // speed 4
    () => 0.5
  );
  const griffin = b.units[0];
  const swordsman = b.units[1];
  const spearman = b.units[2];

  // Ставим оба отряда вплотную к копейщику (14,5): (13,5) и (14,4) (смежные в odd-r)
  spearman.x = 14; spearman.y = 5;
  griffin.x = 13; griffin.y = 5;
  swordsman.x = 14; swordsman.y = 4;

  // Первый удар (Грифон, speed 6) вызывает ответный удар копейщика
  const griffinBefore = griffin.count;
  assert.equal(step(b, { type: 'attack', targetId: spearman.id, moveTo: { x: 13, y: 5 } }).ok, true);
  assert.equal(b.lastEvent.retDmg > 0, true);
  assert.equal(spearman.retaliationsLeft, 0);
  assert.ok(griffin.count <= griffinBefore);

  // Второй удар в том же раунде (Мечник, speed 5) проходит БЕЗ ответа
  assert.equal(step(b, { type: 'attack', targetId: spearman.id, moveTo: { x: 14, y: 4 } }).ok, true);
  assert.equal(b.lastEvent.retDmg, 0);

  // Завершаем раунд 1 (ход копейщика) -> на раунде 2 ответ снова доступен
  assert.equal(step(b, { type: 'defend' }).ok, true);
  assert.equal(b.round, 2);
  assert.equal(spearman.retaliationsLeft, 1);
});

test('стрельба без ответа, штраф -50% вплотную и удаление погибшего стека из очереди', () => {
  const b = createBattle([stack('archer', 20)], [stack('spearman', 10), stack('archer', 5)], () => 0.5);
  const archer = b.units[0];
  const spear = b.units[1];
  const enemyArch = b.units[2];

  // Выстрел издалека: без ответа, полный урон
  assert.equal(step(b, { type: 'shoot', targetId: spear.id }).ok, true);
  const fullDmg = b.lastEvent.dmg;
  assert.equal(b.lastEvent.type, 'shoot');
  assert.equal(spear.retaliationsLeft, 1);

  // Завершаем раунд (ходы двух врагов) и ставим стрелка вплотную к копейщику
  assert.equal(step(b, { type: 'defend' }).ok, true);
  assert.equal(step(b, { type: 'defend' }).ok, true);
  assert.equal(b.round, 2);
  archer.x = 13; archer.y = 5;
  spear.x = 14; spear.y = 5;
  enemyArch.x = 0; enemyArch.y = 2;

  // Нельзя стрелять в дальнего врага, когда другой враг стоит вплотную
  const blocked = step(b, { type: 'shoot', targetId: enemyArch.id });
  assert.equal(blocked.ok, false);

  // Выстрел по стоящему вплотную врагу идёт со штрафом -50%
  const closeShot = step(b, { type: 'shoot', targetId: spear.id });
  assert.equal(closeShot.ok, true);
  assert.ok(b.lastEvent.dmg < fullDmg);

  // Добиваем стек (count = 0) и проверяем, что он исчез из очереди
  const b2 = createBattle([stack('archer', 50)], [stack('spearman', 2), stack('archer', 1)], () => 0.5);
  assert.equal(step(b2, { type: 'shoot', targetId: b2.units[1].id }).ok, true);
  assert.equal(b2.units[1].count, 0);
  assert.equal(getTurnQueue(b2).some(u => u.id === b2.units[1].id), false);
});

test('конец боя и запись потерь в армию героя (пустые стеки удаляются)', () => {
  const state = {
    map: createTileMap(6, 6, 0),
    players: [{ id: 0, resources: {} }],
    heroes: [createHero({ id: 'h1', name: 'Орин', x: 2, y: 2 })],
    towns: []
  };
  state.heroes[0].army[0] = stack('spearman', 20);
  state.heroes[0].army[2] = stack('archer', 5);
  const mon = { type: 'monster', id: 'mon1', x: 2, y: 2, creatureId: 'spearman', count: 8 };
  state.map.objects.push(mon);

  const b = createBattle(state.heroes[0].army, [stack('spearman', 8)], createSeededRng(7));
  const res = runToEnd(b);
  assert.equal(res.winner, 'attacker');

  // Имитируем гибель одного из стеков (slot 2)
  b.units.find(u => u.slot === 2).count = 0;
  const survivors = getSurvivingAttackerStacks(b);
  applyBattleResult(state, state.heroes[0], mon, res, survivors, HERO_START);

  assert.equal(state.heroes[0].army[2], null);
  assert.ok(state.heroes[0].army[0] !== null);
  assert.equal(state.map.objects.some(o => o.id === 'mon1'), false);

  // Поражение возвращает героя на старт без армии
  const mon2 = { type: 'monster', id: 'mon2', x: 4, y: 4, creatureId: 'swordsman', count: 10 };
  state.heroes[0].x = 4; state.heroes[0].y = 4;
  applyBattleResult(state, state.heroes[0], mon2, { winner: 'defender' }, Array(7).fill(null), HERO_START);
  assert.equal(state.heroes[0].x, HERO_START.x);
  assert.equal(state.heroes[0].y, HERO_START.y);
  assert.ok(state.heroes[0].army.every(s => s === null));
});

test('runToEnd всегда завершается, в том числе при тупиковой расстановке (лимит 100 раундов)', () => {
  // Стена препятствий полностью разделяет два пеших стека
  const obstacles = [];
  for (let y = 0; y < 11; y++) obstacles.push({ x: 7, y });

  const b = createBattle([stack('spearman', 10)], [stack('spearman', 10)], createSeededRng(123), {
    obstacles,
    maxRounds: 100
  });
  const res = runToEnd(b, 100);
  assert.equal(b.finished, true);
  assert.equal(res.timedOut, true);
  assert.equal(res.winner, 'defender'); // при превышении лимита 100 раундов атакующий проигрывает
});

test('одинаковый rng и армии дают идентичный исход при Авто и Быстром бое', () => {
  const heroArmy = [stack('spearman', 15), stack('archer', 8), stack('griffin', 4)];
  const enemyArmy = [stack('swordsman', 6), stack('archer', 10)];

  // 1. Быстрый бой (runToEnd)
  const quickBattle = createBattle(heroArmy, enemyArmy, createSeededRng(999), { attackerAttack: 5, attackerDefense: 4 });
  const quickRes = runToEnd(quickBattle);

  // 2. Автобой (пошагово chooseAction + step как в UI при нажатии «Авто»)
  const autoBattle = createBattle(heroArmy, enemyArmy, createSeededRng(999), { attackerAttack: 5, attackerDefense: 4 });
  while (!autoBattle.finished) {
    const u = getActiveUnit(autoBattle);
    const act = chooseAction(autoBattle, u.side);
    assert.equal(step(autoBattle, act).ok, true);
  }
  const autoLosses = computeLosses(autoBattle);

  assert.equal(autoBattle.winner, quickRes.winner);
  assert.equal(autoBattle.round, quickRes.rounds);
  assert.deepEqual(autoLosses, quickRes.losses);
  assert.deepEqual(getSurvivingAttackerStacks(autoBattle), getSurvivingAttackerStacks(quickBattle));
});

test('отступление при встрече с монстром возвращает на предыдущий тайл без возврата ОД', () => {
  const map = createTileMap(6, 6, 0);
  const mon = { type: 'monster', id: 'm1', x: 2, y: 1, creatureId: 'spearman', count: 10 };
  map.objects.push(mon);
  const state = { map, players: [{ id: 0, resources: {} }], heroes: [], towns: [] };
  const hero = createHero({ id: 'h1', name: 'Орин', x: 1, y: 1, movementPoints: 500 });
  state.heroes.push(hero);

  const plan = planMove(state, hero, 2, 1);
  const prevPos = { x: hero.x, y: hero.y };
  assert.equal(stepHero(hero, plan.tiles[0]), true);
  assert.equal(hero.movementPoints, 400);
  const events = visitTile(state, hero);
  assert.equal(events[0].type, 'encounter');

  retreatFromEncounter(hero, prevPos);
  assert.equal(hero.x, 1);
  assert.equal(hero.y, 1);
  assert.equal(hero.movementPoints, 400); // очки хода не возвращаются
  assert.equal(state.map.objects.some(o => o.id === 'm1'), true); // монстр остался на карте
});

test('демо-карта содержит достижимых нейтральных монстров', () => {
  const map = createDemoMap();
  const monsters = map.objects.filter(o => o.type === 'monster');
  assert.ok(monsters.length >= 4);
  for (const m of monsters) {
    assert.ok(isPassable(map, m.x, m.y));
    assert.notDeepEqual({ x: m.x, y: m.y }, HERO_START);
    assert.notDeepEqual({ x: m.x, y: m.y }, TOWN_POS);
    assert.ok(CREATURES[m.creatureId]);
    assert.ok(m.count > 0);
  }
});
