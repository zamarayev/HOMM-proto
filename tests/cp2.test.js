import test from 'node:test';
import assert from 'node:assert/strict';
import { createHero, createTown, createTileMap, createResourcePool, createCreatureStack, isPassable } from '../src/data/types.js';
import { createDemoMap, HERO_START, TOWN_POS } from '../src/data/mapgen.js';
import { findPath } from '../src/core/pathfinding.js';
import { visitTile } from '../src/core/adventure.js';
import { calcPlayerDailyIncome, endTurn } from '../src/core/turn-system.js';
import { canBuild, buildStructure, canRecruit, recruitCreature } from '../src/core/town.js';
import { GameModeMachine, MODES } from '../src/core/state-machine.js';

function makeBaseState() {
  const map = createTileMap(10, 10, 0);
  const hero = createHero({ id: 'h1', name: 'Орин', owner: 0, x: 1, y: 1 });
  const town = createTown({
    id: 't1', name: 'Старый Брод', owner: 0, x: 5, y: 5,
    buildings: { village_hall: true, dwelling_spearman: true },
    dwellings: { spearman: 14 }
  });
  map.objects.push({ type: 'town', id: 't1', x: 5, y: 5 });
  return {
    version: 3,
    day: 1,
    currentPlayer: 0,
    players: [
      { id: 0, name: 'Игрок', isAI: false, resources: createResourcePool({ gold: 5000, wood: 20, ore: 20 }) },
      { id: 1, name: 'ИИ', isAI: true, resources: createResourcePool({ gold: 1000 }) }
    ],
    heroes: [hero],
    towns: [town],
    map
  };
}

test('подбор кучи ресурсов увеличивает казну и удаляет объект с карты', () => {
  const state = makeBaseState();
  state.map.objects.push({ type: 'resource', id: 'r1', x: 2, y: 1, resource: 'wood', amount: 7 });
  const hero = state.heroes[0];
  hero.x = 2; hero.y = 1;

  const events = visitTile(state, hero);
  assert.equal(state.players[0].resources.wood, 27);
  assert.equal(state.map.objects.some(o => o.id === 'r1'), false);
  assert.deepEqual(events, [{ type: 'pickup', resource: 'wood', amount: 7, x: 2, y: 1 }]);
});

test('захват шахты меняет владельца и не дублируется при повторном входе', () => {
  const state = makeBaseState();
  state.map.objects.push({ type: 'mine', id: 'm1', x: 3, y: 1, resource: 'ore', owner: null, dailyIncome: 2 });
  const hero = state.heroes[0];
  hero.x = 3; hero.y = 1;

  const ev1 = visitTile(state, hero);
  assert.equal(ev1.length, 1);
  assert.equal(ev1[0].type, 'capture_mine');
  assert.equal(state.map.objects.find(o => o.id === 'm1').owner, 0);

  const ev2 = visitTile(state, hero);
  assert.equal(ev2.length, 0);
});

test('ежедневный доход считается от захваченных шахт и города', () => {
  const state = makeBaseState();
  state.map.objects.push(
    { type: 'mine', id: 'm_wood', x: 2, y: 2, resource: 'wood', owner: 0, dailyIncome: 2 },
    { type: 'mine', id: 'm_gold', x: 2, y: 3, resource: 'gold', owner: 0, dailyIncome: 1000 },
    { type: 'mine', id: 'm_free', x: 2, y: 4, resource: 'crystal', owner: null, dailyIncome: 1 },
    { type: 'mine', id: 'm_ai', x: 2, y: 5, resource: 'ore', owner: 1, dailyIncome: 2 }
  );

  const inc0 = calcPlayerDailyIncome(state, 0);
  assert.equal(inc0.gold, 1500); // 500 (город) + 1000 (шахта)
  assert.equal(inc0.wood, 2);
  assert.equal(inc0.crystal, 0);

  // Проходим полный цикл ходов (игрок 0 -> игрок 1 -> новый день)
  endTurn(state);
  assert.equal(state.currentPlayer, 1);
  endTurn(state);
  assert.equal(state.currentPlayer, 0);
  assert.equal(state.day, 2);
  assert.equal(state.players[0].resources.gold, 6500);
  assert.equal(state.players[0].resources.wood, 22);
  assert.equal(state.players[0].resources.crystal, 0);
  assert.equal(state.players[1].resources.ore, 2);
});

test('цитадель увеличивает недельный прирост на 50%', () => {
  const state = makeBaseState();
  state.day = 7;
  state.towns[0].buildings.fort = true;
  state.towns[0].buildings.citadel = true;
  state.towns[0].dwellings.spearman = 0;

  endTurn(state);
  endTurn(state);
  assert.equal(state.day, 8);
  assert.equal(state.towns[0].dwellings.spearman, 21); // 14 * 1.5
});

test('строительство: проверка пререквизитов, стоимости и лимита 1 постройка в день', () => {
  const state = makeBaseState();
  const town = state.towns[0];
  const player = state.players[0];

  // Без частокола (fort) и стрельбища (dwelling_archer) нельзя построить грифонов
  const prereqFail = canBuild(town, player.resources, 'dwelling_griffin');
  assert.equal(prereqFail.ok, false);
  assert.match(prereqFail.reason, /Требуется/);

  // Постройка стрельбища (требует dwelling_spearman, который уже есть)
  const res1 = buildStructure(town, player, 'dwelling_archer');
  assert.equal(res1.ok, true);
  assert.equal(town.buildings.dwelling_archer, true);
  assert.equal(town.builtToday, true);
  assert.equal(town.dwellings.archer, 9);
  assert.equal(player.resources.gold, 4000);
  assert.equal(player.resources.wood, 15);
  assert.equal(player.resources.ore, 15);

  // Вторая постройка в тот же день запрещена
  const second = buildStructure(town, player, 'tavern');
  assert.equal(second.ok, false);
  assert.match(second.reason, /Сегодня/);

  // После смены дня лимит сбрасывается, но при нехватке ресурсов строить нельзя
  endTurn(state);
  endTurn(state);
  assert.equal(town.builtToday, false);

  player.resources.gold = 100;
  const poor = canBuild(town, player.resources, 'tavern');
  assert.equal(poor.ok, false);
  assert.match(poor.reason, /ресурсов/);
});

test('найм существ идёт в 7 независимых слотов гарнизона без обязательного героя', () => {
  const state = makeBaseState();
  const town = state.towns[0];
  const hero = state.heroes[0];
  const player = state.players[0];

  // Герой может находиться где угодно: гарнизон города существует независимо.
  const away = canRecruit(town, hero, player.resources, 'spearman', 5);
  assert.equal(away.ok, true);

  hero.army[0] = createCreatureStack('spearman', 10, 10);
  for (let i = 1; i < 7; i++) town.garrison[i] = createCreatureStack('archer', 1, 10);

  // Найм объединяет одинаковые отряды в гарнизоне, не затрагивая армию героя.
  const mergeRes = recruitCreature(town, hero, player, 'spearman', 5);
  assert.equal(mergeRes.ok, true);
  assert.equal(mergeRes.slot, 0);
  assert.equal(town.garrison[0].count, 5);
  assert.equal(hero.army[0].count, 10);
  assert.equal(town.dwellings.spearman, 9);
  assert.equal(player.resources.gold, 4700); // 5000 - 5 * 60

  // Если все 7 слотов заняты, новый тип существа нанять нельзя.
  town.dwellings.griffin = 3;
  const fullFail = recruitCreature(town, hero, player, 'griffin', 1);
  assert.equal(fullFail.ok, false);
  assert.match(fullFail.reason, /слотов/);

  // Освобождаем слот 6 — нанимается грифон именно в гарнизон.
  town.garrison[6] = null;
  const newSlotRes = recruitCreature(town, hero, player, 'griffin', 2);
  assert.equal(newSlotRes.ok, true);
  assert.equal(newSlotRes.slot, 6);
  assert.equal(town.garrison[6].creatureId, 'griffin');
  assert.equal(town.garrison[6].count, 2);
});

test('переходы ADVENTURE_MAP <-> TOWN_SCREEN через GameModeMachine', () => {
  const log = [];
  const machine = new GameModeMachine(MODES.ADVENTURE_MAP)
    .register(MODES.ADVENTURE_MAP, { enter: () => log.push('enter:map'), exit: () => log.push('exit:map') })
    .register(MODES.TOWN_SCREEN, { enter: p => log.push(`enter:town:${p.townId}`), exit: () => log.push('exit:town') });

  machine.transition(MODES.TOWN_SCREEN, { townId: 't1' });
  assert.equal(machine.mode, MODES.TOWN_SCREEN);
  machine.transition(MODES.ADVENTURE_MAP);
  assert.equal(machine.mode, MODES.ADVENTURE_MAP);
  assert.deepEqual(log, ['exit:map', 'enter:town:t1', 'exit:town', 'enter:map']);
  assert.throws(() => machine.transition(MODES.ADVENTURE_MAP));
});

test('демо-карта содержит достижимые шахты и кучи ресурсов', () => {
  const map = createDemoMap();
  const mines = map.objects.filter(o => o.type === 'mine');
  const piles = map.objects.filter(o => o.type === 'resource');
  assert.ok(mines.length >= 5);
  assert.ok(piles.length >= 8);
  for (const obj of [...mines, ...piles]) {
    assert.ok(isPassable(map, obj.x, obj.y));
    assert.notDeepEqual({ x: obj.x, y: obj.y }, HERO_START);
    assert.notDeepEqual({ x: obj.x, y: obj.y }, TOWN_POS);
    assert.ok(findPath(map, HERO_START, { x: obj.x, y: obj.y }) !== null);
  }
});
