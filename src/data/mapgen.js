// @ts-check
// Детерминированная демо-карта: пятна ландшафта, озёра, дорога, кучи ресурсов и шахты.
import { createTileMap, tileIndex, isPassable } from './types.js';
import { TERRAIN } from './terrain.js';
import { RESOURCES } from './resources.js';

export const DEMO_W = 28, DEMO_H = 20;
export const HERO_START = { x: 3, y: 3 }, TOWN_POS = { x: 24, y: 16 };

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
  for (const p of [HERO_START, TOWN_POS]) // чистая площадка 3x3 вокруг старта и города
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const i = tileIndex(map, p.x + dx, p.y + dy);
      if (!TERRAIN[map.terrain[i]].passable) map.terrain[i] = 0;
    }
  map.objects.push({ type: 'town', id: 't1', x: TOWN_POS.x, y: TOWN_POS.y });

  const occupied = new Set([
    `${HERO_START.x},${HERO_START.y}`,
    `${TOWN_POS.x},${TOWN_POS.y}`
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
