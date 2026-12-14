// @ts-check
// Детерминированная демо-карта: пятна ландшафта, озёра и дорога от героя к городу.
import { createTileMap, tileIndex } from './types.js';
import { TERRAIN } from './terrain.js';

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
  return map;
}
