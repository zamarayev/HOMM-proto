import test from 'node:test';
import assert from 'node:assert/strict';
import { findPath, reachableSteps } from '../src/core/pathfinding.js';
import { planMove, stepHero } from '../src/core/adventure.js';
import { createTileMap, createHero, tileIndex, isPassable } from '../src/data/types.js';
import { createDemoMap, HERO_START, TOWN_POS } from '../src/data/mapgen.js';

const P = (x, y) => ({ x, y });

test('прямой путь по траве', () => {
  const r = findPath(createTileMap(6, 6), P(0, 0), P(3, 0));
  assert.equal(r.tiles.length, 3); assert.equal(r.total, 300);
});
test('диагональ дороже в 1.41 раза', () => {
  assert.equal(findPath(createTileMap(6, 6), P(0, 0), P(2, 2)).total, 282);
});
test('обход воды через проход', () => {
  const m = createTileMap(5, 6);
  for (let y = 0; y < 6; y++) if (y !== 4) m.terrain[tileIndex(m, 2, y)] = 6;
  const r = findPath(m, P(0, 0), P(4, 0));
  assert.ok(r.tiles.some(t => t.x === 2 && t.y === 4));
  assert.ok(r.tiles.every(t => isPassable(m, t.x, t.y)));
});
test('дорога дешевле: 75 за шаг', () => {
  const m = createTileMap(6, 3); for (let x = 0; x < 6; x++) m.roads[tileIndex(m, x, 0)] = true;
  assert.equal(findPath(m, P(0, 0), P(5, 0)).total, 375);
});
test('болото стоит 175; длинное болото обходят', () => {
  const m = createTileMap(5, 3); m.terrain[tileIndex(m, 2, 1)] = 4;
  assert.equal(findPath(m, P(0, 1), P(4, 1)).total, 475); // обход по диагоналям дороже (482)
  for (const x of [1, 3]) m.terrain[tileIndex(m, x, 1)] = 4;
  const r = findPath(m, P(0, 1), P(4, 1));
  assert.ok(!r.tiles.some(t => t.y === 1 && t.x >= 1 && t.x <= 3));
  assert.equal(r.total, 482);
});
test('недостижимая цель и вода как цель', () => {
  const m = createTileMap(5, 5); for (let y = 0; y < 5; y++) m.terrain[tileIndex(m, 2, y)] = 6;
  assert.equal(findPath(m, P(0, 0), P(4, 4)), null);
  assert.equal(findPath(m, P(0, 0), P(2, 2)), null);
});
test('очки хода ограничивают шаги и пересчитываются', () => {
  const state = { map: createTileMap(8, 3) };
  const hero = createHero({ id: 'h', name: 'H', x: 0, y: 0, movementPoints: 250 });
  const plan = planMove(state, hero, 5, 0);
  assert.equal(plan.reach, 2);
  for (let i = 0; i < plan.reach; i++) assert.ok(stepHero(hero, plan.tiles[i]));
  assert.equal(hero.movementPoints, 50); assert.equal(hero.x, 2);
  assert.equal(stepHero(hero, plan.tiles[2]), false);
  assert.equal(reachableSteps(plan.tiles.slice(2), 50), 0);
});
test('демо-карта: старт и город проходимы и связаны', () => {
  const m = createDemoMap();
  assert.ok(isPassable(m, HERO_START.x, HERO_START.y) && isPassable(m, TOWN_POS.x, TOWN_POS.y));
  const r = findPath(m, HERO_START, TOWN_POS);
  assert.ok(r && r.total > 0);
});

test('путь обходит шахты, монстров, города и других героев, но допускает выбранную цель', async () => {
  const { planMove } = await import('../src/core/adventure.js');
  const map = createTileMap(5, 3);
  map.objects.push({ id: 'mine', type: 'mine', x: 2, y: 1 });
  const hero = createHero({ id: 'h1', name: 'H1', x: 0, y: 1 });
  const other = createHero({ id: 'h2', name: 'H2', x: 4, y: 1 });
  const state = { map, towns: [{ id: 'town', x: 3, y: 1 }], heroes: [hero, other] };
  const route = planMove(state, hero, 4, 0);
  assert.ok(route);
  assert.ok(route.tiles.every(tile => !(tile.x === 2 && tile.y === 1) && !(tile.x === 3 && tile.y === 1) && !(tile.x === 4 && tile.y === 1)));
  const mineTarget = planMove(state, hero, 2, 1);
  assert.ok(mineTarget);
  assert.deepEqual(mineTarget.tiles.at(-1) && { x: mineTarget.tiles.at(-1).x, y: mineTarget.tiles.at(-1).y }, { x: 2, y: 1 });
});

test('лес и горы непроходимы, старые карты без слоя препятствий остаются совместимыми', () => {
  const map = createTileMap(5, 3);
  map.features[1 * map.width + 2] = 3;
  assert.equal(isPassable(map, 2, 1), false);
  assert.equal(findPath(map, P(0, 1), P(4, 1)).tiles.some(t => t.x === 2 && t.y === 1), false);
  const legacy = { width: 3, height: 3, terrain: Array(9).fill(0), roads: Array(9).fill(false), objects: [] };
  assert.equal(isPassable(legacy, 1, 1), true);
});

test('герой не протискивается по диагонали между двумя непроходимыми клетками', () => {
  const map = createTileMap(4, 4);
  map.features[1 * map.width + 2] = 3;
  map.features[2 * map.width + 1] = 1;
  const route = findPath(map, P(1, 1), P(2, 2));
  assert.ok(route, 'a longer route around the corner remains available');
  assert.notDeepEqual({ x: route.tiles[0].x, y: route.tiles[0].y }, { x: 2, y: 2 });
});
