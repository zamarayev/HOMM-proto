// @ts-check
// A* по тайловой карте: 8 направлений, цена шага зависит от ландшафта, дороги и диагонали.
import { tileIndex, isPassable } from '../data/types.js';
import { stepCost } from '../rules/formulas.js';
import { ROAD_COST, DIAGONAL_MULT } from '../data/terrain.js';

const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0], [1, -1], [1, 1], [-1, 1], [-1, -1]];

class MinHeap {
  constructor() { this.a = []; }
  get size() { return this.a.length; }
  push(item, pri) {
    const a = this.a; a.push([pri, item]);
    let i = a.length - 1;
    while (i > 0) { const p = (i - 1) >> 1; if (a[p][0] <= a[i][0]) break; [a[p], a[i]] = [a[i], a[p]]; i = p; }
  }
  pop() {
    const a = this.a, top = a[0], last = a.pop();
    if (a.length) {
      a[0] = last; let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1; let m = i;
        if (l < a.length && a[l][0] < a[m][0]) m = l;
        if (r < a.length && a[r][0] < a[m][0]) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]]; i = m;
      }
    }
    return top[1];
  }
}

/** Цена шага (x,y) -> (nx,ny). Бонус дороги действует, если дорога на обоих тайлах. */
export function stepCostBetween(map, x, y, nx, ny) {
  const ci = tileIndex(map, x, y), ni = tileIndex(map, nx, ny);
  return stepCost(map.terrain[ni], map.roads[ci] && map.roads[ni], x !== nx && y !== ny);
}

// Октильное расстояние с минимальной ценой шага (по дороге) — допустимая эвристика.
const heuristic = (x, y, tx, ty) => {
  const dx = Math.abs(x - tx), dy = Math.abs(y - ty), D = ROAD_COST, D2 = ROAD_COST * DIAGONAL_MULT;
  return D * (dx + dy) + (D2 - 2 * D) * Math.min(dx, dy);
};

/**
 * @returns {{tiles: {x:number,y:number,cost:number,total:number}[], total:number} | null}
 * tiles — шаги без стартового тайла; null, если пути нет.
 */
export function findPath(map, from, to, blocked = null) {
  if (!isPassable(map, from.x, from.y) || !isPassable(map, to.x, to.y)) return null;
  if (from.x === to.x && from.y === to.y) return { tiles: [], total: 0 };
  const w = map.width, n = w * map.height;
  const g = new Float64Array(n).fill(Infinity), prev = new Int32Array(n).fill(-1), closed = new Uint8Array(n);
  const start = tileIndex(map, from.x, from.y), goal = tileIndex(map, to.x, to.y);
  const heap = new MinHeap();
  g[start] = 0; heap.push(start, heuristic(from.x, from.y, to.x, to.y));
  while (heap.size) {
    const cur = heap.pop();
    if (closed[cur]) continue;
    closed[cur] = 1;
    if (cur === goal) break;
    const cx = cur % w, cy = (cur / w) | 0;
    for (const [dx, dy] of DIRS) {
      const nx = cx + dx, ny = cy + dy;
      if (!isPassable(map, nx, ny)) continue;
      // Запрещаем диагональное «протискивание» между двумя непроходимыми клетками.
      if (dx !== 0 && dy !== 0
        && (!isPassable(map, cx + dx, cy) || !isPassable(map, cx, cy + dy))) continue;
      const ni = ny * w + nx;
      if (blocked?.has(ni) && ni !== goal && ni !== start) continue;
      if (closed[ni]) continue;
      const c = g[cur] + stepCostBetween(map, cx, cy, nx, ny);
      if (c < g[ni]) { g[ni] = c; prev[ni] = cur; heap.push(ni, c + heuristic(nx, ny, to.x, to.y)); }
    }
  }
  if (!Number.isFinite(g[goal])) return null;
  const tiles = [];
  for (let i = goal; i !== start; i = prev[i]) tiles.push({ x: i % w, y: (i / w) | 0, cost: g[i] - g[prev[i]], total: g[i] });
  tiles.reverse();
  return { tiles, total: g[goal] };
}

/** Сколько шагов пути герой пройдёт сегодня (шаг разрешён, если очков хватает на него целиком). */
export function reachableSteps(tiles, movementPoints) {
  let left = movementPoints, n = 0;
  for (const t of tiles) { if (t.cost > left) break; left -= t.cost; n++; }
  return n;
}
