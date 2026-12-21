// @ts-check
// Детерминированная демо-карта: пятна ландшафта, озёра, дорога, кучи ресурсов и шахты.
import { createTileMap, tileIndex, isPassable, createHero, createTown, createCreatureStack } from './types.js';
import { TERRAIN } from './terrain.js';
import { RESOURCES } from './resources.js';
import { CREATURES } from './creatures.js';

export const DEMO_W = 28, DEMO_H = 20;
export const HERO_START = { x: 3, y: 3 }, TOWN_POS = { x: 24, y: 16 };
// Временные демонстрационные стартовые точки для CP-B1 (второй герой и второй город).
export const HERO2_START = { x: 4, y: 16 }, HERO3_START = { x: 21, y: 4 }, TOWN2_POS = { x: 22, y: 4 };

function rng(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Собирает все достижимые из старта проходимые тайлы (BFS). */
function reachableTiles(map, start) {
  const seen = new Uint8Array(map.width * map.height);
  const queue = [start];
  seen[tileIndex(map, start.x, start.y)] = 1;
  const out = [];
  for (let head = 0; head < queue.length; head++) {
    const cur = queue[head];
    out.push(cur);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (dx === 0 && dy === 0) continue;
      const nx = cur.x + dx, ny = cur.y + dy;
      if (!isPassable(map, nx, ny)) continue;
      const idx = tileIndex(map, nx, ny);
      if (seen[idx]) continue;
      seen[idx] = 1;
      queue.push({ x: nx, y: ny });
    }
  }
  return out;
}

export function createDemoMap(seed = 7) {
  const r = rng(seed), map = createTileMap(DEMO_W, DEMO_H, 0);
  const blob = (terrain, count, rmin, rmax) => {
    for (let k = 0; k < count; k++) {
      const cx = r() * DEMO_W, cy = r() * DEMO_H, rad = rmin + r() * (rmax - rmin);
      for (let y = 0; y < DEMO_H; y++) for (let x = 0; x < DEMO_W; x++)
        if (Math.hypot(x - cx, y - cy) < rad) map.terrain[tileIndex(map, x, y)] = terrain;
    }
  };
  blob(1, 7, 2, 4); blob(2, 4, 2, 4); blob(4, 4, 1.5, 3); blob(5, 6, 1.5, 3); blob(3, 3, 2, 3); blob(6, 5, 1.5, 3);
  const line = (a, b) => { // Брезенхем; вода на пути превращается в землю («мост»)
    let x = a.x, y = a.y; const dx = Math.abs(b.x - x), dy = -Math.abs(b.y - y), sx = x < b.x ? 1 : -1, sy = y < b.y ? 1 : -1;
    let err = dx + dy;
    for (;;) {
      const i = tileIndex(map, x, y); map.roads[i] = true;
      if (!TERRAIN[map.terrain[i]].passable) map.terrain[i] = 1;
      if (x === b.x && y === b.y) break;
      const e2 = 2 * err;
      if (e2 >= dy) { err += dy; x += sx; }
      if (e2 <= dx) { err += dx; y += sy; }
    }
  };
  const mid = { x: Math.round(10 + r() * 8), y: Math.round(5 + r() * 8) };
  line(HERO_START, mid); line(mid, TOWN_POS);
  line(HERO2_START, mid); line(TOWN2_POS, mid);
  for (const p of [HERO_START, TOWN_POS, HERO2_START, TOWN2_POS]) // чистая площадка 3x3 вокруг героев и городов
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const i = tileIndex(map, p.x + dx, p.y + dy);
      if (!TERRAIN[map.terrain[i]].passable) map.terrain[i] = 0;
    }
  map.objects.push({ type: 'town', id: 't1', x: TOWN_POS.x, y: TOWN_POS.y });
  map.objects.push({ type: 'town', id: 't2-demo', x: TOWN2_POS.x, y: TOWN2_POS.y });

  const occupied = new Set([
    `${HERO_START.x},${HERO_START.y}`,
    `${TOWN_POS.x},${TOWN_POS.y}`,
    `${HERO2_START.x},${HERO2_START.y}`,
    `${TOWN2_POS.x},${TOWN2_POS.y}`
  ]);
  const candidates = reachableTiles(map, HERO_START);
  const pickSpot = (minDist, maxDist, anchor = HERO_START) => {
    const filtered = candidates.filter(p => {
      if (occupied.has(`${p.x},${p.y}`)) return false;
      const d = Math.hypot(p.x - anchor.x, p.y - anchor.y);
      return d >= minDist && d <= maxDist;
    });
    const pool = filtered.length ? filtered : candidates.filter(p => !occupied.has(`${p.x},${p.y}`));
    const chosen = pool[Math.floor(r() * pool.length)];
    if (chosen) occupied.add(`${chosen.x},${chosen.y}`);
    return chosen;
  };

  /** @type {import('./types.js').ResourceId[]} */
  const mineSpecs = ['wood', 'ore', 'gold', 'crystal', 'mercury', 'sulfur', 'gems'];
  mineSpecs.forEach((res, idx) => {
    const nearStart = idx < 2;
    const pos = nearStart ? pickSpot(2, 6, HERO_START) : pickSpot(5, 30, HERO_START);
    if (!pos) return;
    map.objects.push({
      type: 'mine',
      id: `m_${res}_${idx + 1}`,
      x: pos.x,
      y: pos.y,
      resource: res,
      owner: null,
      dailyIncome: RESOURCES[res].dailyIncome
    });
  });

  /** @type {{resource: import('./types.js').ResourceId, amount: number, near?: boolean}[]} */
  const pileSpecs = [
    { resource: 'wood', amount: 6, near: true },
    { resource: 'ore', amount: 6, near: true },
    { resource: 'gold', amount: 750, near: true },
    { resource: 'crystal', amount: 3 },
    { resource: 'wood', amount: 8 },
    { resource: 'ore', amount: 8 },
    { resource: 'gold', amount: 1000 },
    { resource: 'mercury', amount: 4 },
    { resource: 'sulfur', amount: 4 },
    { resource: 'gems', amount: 4 },
    { resource: 'crystal', amount: 4 },
    { resource: 'gold', amount: 500 }
  ];
  pileSpecs.forEach((spec, idx) => {
    const pos = spec.near ? pickSpot(1.5, 5, HERO_START) : pickSpot(4, 30, HERO_START);
    if (!pos) return;
    map.objects.push({
      type: 'resource',
      id: `r_${spec.resource}_${idx + 1}`,
      x: pos.x,
      y: pos.y,
      resource: spec.resource,
      amount: spec.amount
    });
  });

  /** @type {{creatureId: string, count: number, near?: boolean}[]} */
  const monsterSpecs = [
    { creatureId: 'spearman', count: 10, near: true },
    { creatureId: 'archer', count: 7, near: true },
    { creatureId: 'spearman', count: 16 },
    { creatureId: 'archer', count: 11 },
    { creatureId: 'griffin', count: 5 },
    { creatureId: 'swordsman', count: 4 }
  ];
  monsterSpecs.forEach((spec, idx) => {
    const pos = spec.near ? pickSpot(2, 6, HERO_START) : pickSpot(7, 28, HERO_START);
    if (!pos) return;
    map.objects.push({
      type: 'monster',
      id: `mon_${spec.creatureId}_${idx + 1}`,
      x: pos.x,
      y: pos.y,
      creatureId: spec.creatureId,
      count: spec.count
    });
  });

  return map;
}

/**
 * Создаёт второго героя игрока — Настеньку.
 * Временная демонстрационная сущность этапа CP-B1.
 * @param {{x: number, y: number}} [pos]
 */
export function createDemoHero2(pos = HERO2_START) {
  const hero = createHero({
    id: 'h2-demo-nastenka',
    name: 'Настенька',
    owner: 0,
    gender: 'female',
    x: pos.x,
    y: pos.y,
    attack: 4,
    defense: 4,
    power: 2,
    knowledge: 2
  });
  hero.army[0] = createCreatureStack('archer', 12, CREATURES.archer.hp);
  hero.army[1] = createCreatureStack('spearman', 10, CREATURES.spearman.hp);
  return hero;
}

/** Создаёт отдельного героя ИИ Варгарда. */
export function createDemoAiHero(pos = HERO3_START) {
  const hero = createHero({ id: 'h3-demo-vargard', name: 'Варгард', owner: 1, gender: 'male', x: pos.x, y: pos.y, attack: 4, defense: 4, power: 2, knowledge: 2 });
  hero.army[0] = createCreatureStack('shadebow', 8, CREATURES.shadebow.hp);
  hero.army[1] = createCreatureStack('duskguard', 12, CREATURES.duskguard.hp);
  return hero;
}

/**
 * Создаёт город ИИ — Сумрачная крепость с отдельной фракционной идентичностью.
 * Временная демонстрационная сущность этапа CP-B1.
 * @param {{x: number, y: number}} [pos]
 */
export function createDemoTown2(pos = TOWN2_POS) {
  return createTown({
    id: 't2-demo',
    name: 'Сумрачная крепость',
    owner: 1,
    faction: 'duskhold',
    x: pos.x,
    y: pos.y,
    buildings: { village_hall: true, dwelling_duskguard: true },
    dwellings: { duskguard: 12 }
  });
}

/**
 * Идемпотентно добавляет героя ИИ (Варгард) и второй город (t2-demo) в загруженное сохранение
 * без изменения SAVE_VERSION и без дублирования или наложения на занятые клетки.
 * @param {any} state
 */
export function ensureDemoCpB1Entities(state) {
  if (!state?.map || !Array.isArray(state.heroes) || !Array.isArray(state.towns)) return state;
  const map = state.map;
  map.objects = Array.isArray(map.objects) ? map.objects : [];

  const isOccupied = (x, y) =>
    state.heroes.some((/** @type {any} */ h) => h.x === x && h.y === y) ||
    state.towns.some((/** @type {any} */ t) => t.x === x && t.y === y) ||
    map.objects.some((/** @type {any} */ o) => o.x === x && o.y === y);

  /** @param {{x: number, y: number}} pref */
  const pickFreePassable = (pref) => {
    if (isPassable(map, pref.x, pref.y) && !isOccupied(pref.x, pref.y)) return pref;
    const anchor = state.heroes[0] && isPassable(map, state.heroes[0].x, state.heroes[0].y)
      ? { x: state.heroes[0].x, y: state.heroes[0].y }
      : HERO_START;
    const pool = isPassable(map, anchor.x, anchor.y) ? reachableTiles(map, anchor) : [];
    const freeReach = pool.filter(p => !isOccupied(p.x, p.y));
    if (freeReach.length) {
      freeReach.sort((a, b) => Math.hypot(a.x - pref.x, a.y - pref.y) - Math.hypot(b.x - pref.x, b.y - pref.y));
      return freeReach[0];
    }
    for (let y = 0; y < map.height; y++) {
      for (let x = 0; x < map.width; x++) {
        if (isPassable(map, x, y) && !isOccupied(x, y)) return { x, y };
      }
    }
    return pref;
  };

  let town2 = state.towns.find((/** @type {any} */ t) => t.id === 't2-demo');
  if (!town2) {
    const pos = pickFreePassable(TOWN2_POS);
    town2 = createDemoTown2(pos);
    town2.owner = 1;
    state.towns.push(town2);
  } else {
    town2.name = 'Сумрачная крепость';
    town2.faction = 'duskhold';
    town2.buildings = { ...(town2.buildings ?? {}), village_hall: true, dwelling_duskguard: true };
    town2.dwellings = { ...(town2.dwellings ?? {}), duskguard: Math.max(12, town2.dwellings?.duskguard ?? 0) };
  }
  if (!map.objects.some((/** @type {any} */ o) => o.type === 'town' && o.id === town2.id)) {
    map.objects.push({ type: 'town', id: town2.id, x: town2.x, y: town2.y });
  }

  let hero2 = state.heroes.find((/** @type {any} */ h) => h.id === 'h2-demo-nastenka');
  if (!hero2) {
    const pos = pickFreePassable(HERO2_START);
    hero2 = createDemoHero2(pos);
    hero2.owner = 1;
    state.heroes.push(hero2);
  } else {
    hero2.name = 'Настенька';
    hero2.gender = 'female';
    hero2.owner = 0;
  }

  let hero3 = state.heroes.find((/** @type {any} */ h) => h.id === 'h3-demo-vargard');
  if (!hero3) {
    const pos = pickFreePassable(HERO3_START);
    hero3 = createDemoAiHero(pos);
    state.heroes.push(hero3);
  } else {
    hero3.name = 'Варгард'; hero3.owner = 1; hero3.gender = 'male';
  }

  hero2.name = 'Настенька';
  hero2.gender = 'female';
  hero2.owner = 0;

  // One-time semantic migration only when the complete day-one starting state is intact.
  // This avoids taking ownership back from a progressed/captured save.
  const humanHero = state.heroes.find((/** @type {any} */ h) => h.id === 'h1') ?? state.heroes[0];
  const humanPlayer = state.players?.find((/** @type {any} */ p, /** @type {number} */ i) => (p.id ?? i) === 0);
  const r = humanPlayer?.resources;
  const initialResources = !!r && r.gold === 10000 && r.wood === 20 && r.ore === 20
    && ['mercury', 'sulfur', 'crystal', 'gems'].every(id => (r[id] ?? 0) === 0);
  const untouchedStart = state.day === 1 && state.currentPlayer === 0
    && humanHero?.x === HERO_START.x && humanHero?.y === HERO_START.y
    && humanHero.movementPoints === humanHero.movementMax
    && initialResources
    && hero2.x === HERO2_START.x && hero2.y === HERO2_START.y
    && hero3.x === HERO3_START.x && hero3.y === HERO3_START.y
    && town2.x === TOWN2_POS.x && town2.y === TOWN2_POS.y;
  if (untouchedStart && town2.owner === 0) town2.owner = 1;

  return state;
}
