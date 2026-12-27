// @ts-check
// Схемы данных и фабрики. Всё сериализуется в JSON (для localStorage/IndexedDB).
import { TERRAIN } from './terrain.js';

/** @typedef {'wood'|'ore'|'mercury'|'sulfur'|'crystal'|'gems'|'gold'} ResourceId */
/** Map feature ids: 0 none, 1 forest, 2 snowy forest, 3 mountain, 4 snowy mountain. */
export const MAP_FEATURE = Object.freeze({ NONE: 0, FOREST: 1, SNOW_FOREST: 2, MOUNTAIN: 3, SNOW_MOUNTAIN: 4 });
/** @typedef {Record<ResourceId, number>} ResourcePool */
/** @typedef {{creatureId: string, count: number, topHp: number}} CreatureStack */
/**
 * @typedef {Object} Hero
 * @property {string} id @property {string} name @property {number} owner
 * @property {'male'|'female'} [gender]
 * @property {number} x @property {number} y
 * @property {number} attack @property {number} defense @property {number} power @property {number} knowledge
 * @property {number} movementMax @property {number} movementPoints
 * @property {(CreatureStack|null)[]} army  7 слотов
 */
/**
 * @typedef {Object} TileMap
 * @property {number} width @property {number} height
 * @property {number[]} terrain  Индексы TERRAIN, построчно
 * @property {boolean[]} roads
 * @property {number[]} [features]  Optional blocking scenery layer; absent in legacy saves.
 * @property {{type: string, x: number, y: number, [k: string]: any}[]} objects  Ресурсы, шахты, нейтралы, города
 */
/**
 * @typedef {Object} Town
 * @property {string} id @property {string} name @property {number} owner @property {string} faction
 * @property {number} x @property {number} y
 * @property {Record<string, boolean>} buildings  Построенные здания
 * @property {boolean} builtToday  Лимит: 1 постройка в день
 * @property {Record<string, number>} dwellings  creatureId -> доступно для найма
 * @property {(CreatureStack|null)[]} garrison 7 независимых слотов гарнизона города
 */

export const RESOURCE_IDS = /** @type {ResourceId[]} */ (['wood', 'ore', 'mercury', 'sulfur', 'crystal', 'gems', 'gold']);

/** @param {Partial<ResourcePool>} [o] @returns {ResourcePool} */
export const createResourcePool = (o = {}) =>
  /** @type {ResourcePool} */ (Object.fromEntries(RESOURCE_IDS.map(id => [id, o[id] ?? 0])));

/** @param {ResourcePool} pool @param {Partial<ResourcePool>} cost */
export const canAfford = (pool, cost) => RESOURCE_IDS.every(id => pool[id] >= (cost[id] ?? 0));

/** @param {ResourcePool} pool @param {Partial<ResourcePool>} cost @returns {ResourcePool} */
export const spend = (pool, cost) => {
  if (!canAfford(pool, cost)) throw new Error('Недостаточно ресурсов');
  return createResourcePool(Object.fromEntries(RESOURCE_IDS.map(id => [id, pool[id] - (cost[id] ?? 0)])));
};

/** @param {Partial<ResourcePool>} a @param {Partial<ResourcePool>} b @returns {ResourcePool} */
export const addResources = (a, b) =>
  createResourcePool(Object.fromEntries(RESOURCE_IDS.map(id => [id, (a[id] ?? 0) + (b[id] ?? 0)])));

/** @param {string} creatureId @param {number} count @param {number} hp @returns {CreatureStack} */
export const createCreatureStack = (creatureId, count, hp) => ({ creatureId, count, topHp: hp });

/** @param {Partial<Hero> & {id: string, name: string}} o @returns {Hero} */
export const createHero = o => ({
  owner: 0, x: 0, y: 0, attack: 1, defense: 1, power: 1, knowledge: 1,
  movementMax: 1500, movementPoints: 1500, army: Array(7).fill(null), ...o
});

/** @param {number} width @param {number} height @param {number} [fill] @returns {TileMap} */
export const createTileMap = (width, height, fill = 0) => ({
  width, height,
  terrain: Array(width * height).fill(fill),
  features: Array(width * height).fill(0),
  roads: Array(width * height).fill(false),
  objects: []
});
export const tileIndex = (/** @type {TileMap} */ m, /** @type {number} */ x, /** @type {number} */ y) => y * m.width + x;
export const inBounds = (/** @type {TileMap} */ m, /** @type {number} */ x, /** @type {number} */ y) => x >= 0 && y >= 0 && x < m.width && y < m.height;
export const isPassable = (/** @type {TileMap} */ m, /** @type {number} */ x, /** @type {number} */ y) =>
  inBounds(m, x, y) && TERRAIN[m.terrain[tileIndex(m, x, y)]].passable && !(m.features?.[tileIndex(m, x, y)] > 0);

/** @param {Partial<Town> & {id: string, name: string}} o @returns {Town} */
export const createTown = o => ({
  owner: 0, faction: 'castle', x: 0, y: 0, buildings: {}, builtToday: false, dwellings: {}, garrison: Array(7).fill(null), ...o
});

/**
 * @typedef {Object} GameState
 * @property {number} version @property {number} day  Абсолютный день, начиная с 1
 * @property {{id: number, name: string, isAI: boolean, resources: ResourcePool}[]} players
 * @property {number} currentPlayer
 * @property {string} [scenarioId] Stable scenario identifier; absent on legacy saves.
 * @property {number} [scenarioVersion] Scenario definition version; saved map state remains authoritative.
 * @property {Hero[]} heroes @property {Town[]} towns @property {TileMap} map
 */
