// @ts-check
import { createTileMap, tileIndex, isPassable, MAP_FEATURE } from '../../data/types.js';
import { TERRAIN } from '../../data/terrain.js';
import { RESOURCES } from '../../data/resources.js';

export const LARGE_MAP_WIDTH = 56;
export const LARGE_MAP_HEIGHT = 40;
export const LARGE_STARTS = Object.freeze([
  { town: { x: 4, y: 4 }, hero: { x: 4, y: 4 }, owner: 0 },
  { town: { x: 4, y: 34 }, hero: { x: 4, y: 34 }, owner: 0 },
  { town: { x: 51, y: 4 }, hero: { x: 51, y: 4 }, owner: 1 },
  { town: { x: 51, y: 34 }, hero: { x: 51, y: 34 }, owner: 1 }
]);

function rng(seed) {
  let value = Number.isFinite(seed) ? seed | 0 : 29;
  return () => {
    value |= 0;
    value = (value + 0x6D2B79F5) | 0;
    let t = Math.imul(value ^ (value >>> 15), 1 | value);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** @param {any} map @param {{x:number,y:number}} start */
function reachableTiles(map, start) {
  const seen = new Uint8Array(map.width * map.height);
  const queue = [start];
  seen[tileIndex(map, start.x, start.y)] = 1;
  const out = [];
  for (let head = 0; head < queue.length; head++) {
    const cur = queue[head];
    out.push(cur);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      const nx = cur.x + dx, ny = cur.y + dy;
      if (!isPassable(map, nx, ny)) continue;
      // BFS должен соблюдать то же правило углов, что и A*, иначе объекты
      // могут размещаться в карманах, куда герой фактически не пройдёт.
      if (dx !== 0 && dy !== 0
        && (!isPassable(map, cur.x + dx, cur.y) || !isPassable(map, cur.x, cur.y + dy))) continue;
      const idx = tileIndex(map, nx, ny);
      if (seen[idx]) continue;
      seen[idx] = 1;
      queue.push({ x: nx, y: ny });
    }
  }
  return out;
}

/** @param {any} map @param {{x:number,y:number}} a @param {{x:number,y:number}} b */
function carveRoad(map, a, b) {
  let x = a.x, y = a.y;
  const dx = Math.abs(b.x - x), dy = -Math.abs(b.y - y);
  const sx = x < b.x ? 1 : -1, sy = y < b.y ? 1 : -1;
  let err = dx + dy;
  for (;;) {
    const idx = tileIndex(map, x, y);
    map.roads[idx] = true;
    if (!TERRAIN[map.terrain[idx]]?.passable) map.terrain[idx] = 1;
    if (x === b.x && y === b.y) break;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; x += sx; }
    if (e2 <= dx) { err += dx; y += sy; }
  }
}

/**
 * Большая карта: четыре разнесённые стартовые зоны, связанная сеть дорог и нейтральные цели.
 * Ценные шахты/ресурсы иногда размещаются под охраной нейтральных отрядов.
 * @param {number} [seed]
 */
export function createLargeMap(seed = 29) {
  const random = rng(seed);
  const map = createTileMap(LARGE_MAP_WIDTH, LARGE_MAP_HEIGHT, 0);
  const blob = (terrain, count, minRadius, maxRadius) => {
    for (let k = 0; k < count; k++) {
      const cx = random() * LARGE_MAP_WIDTH;
      const cy = random() * LARGE_MAP_HEIGHT;
      const radius = minRadius + random() * (maxRadius - minRadius);
      for (let y = 0; y < LARGE_MAP_HEIGHT; y++) {
        for (let x = 0; x < LARGE_MAP_WIDTH; x++) {
          if (Math.hypot(x - cx, y - cy) < radius) {
            map.terrain[tileIndex(map, x, y)] = terrain;
          }
        }
      }
    }
  };
  blob(1, 16, 3, 7);
  blob(2, 9, 2, 5);
  blob(4, 8, 2, 4);
  blob(5, 10, 2, 4);
  blob(3, 6, 2, 4);
  blob(6, 12, 2, 5);

  const center = { x: 28, y: 19 };
  for (const start of LARGE_STARTS) carveRoad(map, start.hero, center);
  for (const start of LARGE_STARTS) {
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const x = start.hero.x + dx, y = start.hero.y + dy;
      if (x >= 0 && y >= 0 && x < map.width && y < map.height) {
        map.terrain[tileIndex(map, x, y)] = 0;
      }
    }
    map.terrain[tileIndex(map, start.town.x, start.town.y)] = 0;
  }

  // Природные массивы формируют обходы и узкие проходы. Дороги и стартовые площадки
  // остаются свободными, поэтому генерация не запирает стартовые зоны.
  const protectedStarts = LARGE_STARTS.map(s => s.hero);
  const protectedAt = (x, y) => protectedStarts.some(p => Math.hypot(p.x - x, p.y - y) < 4);
  const featureAt = (x, y) => map.features[tileIndex(map, x, y)] || 0;
  const placeFeature = (x, y, feature) => {
    if (x < 1 || y < 1 || x >= map.width - 1 || y >= map.height - 1) return;
    const idx = tileIndex(map, x, y);
    const terrain = map.terrain[idx];
    const isSnowFeature = feature === MAP_FEATURE.SNOW_FOREST || feature === MAP_FEATURE.SNOW_MOUNTAIN;
    // Природные препятствия размещаются только на суше и в подходящем биоме.
    // Раньше здесь проверялись лишь дороги/старты, поэтому горы и леса попадали в море.
    if (!TERRAIN[terrain]?.passable || map.roads[idx] || protectedAt(x, y) || featureAt(x, y)) return;
    if ((terrain === 3) !== isSnowFeature) return;
    map.features[idx] = feature;
  };
  // Центральный горный хребет с двумя естественными проходами. Дороги сохраняют
  // открытые коридоры и не дают хребту полностью разделить карту.
  for (let y = 6; y <= 33; y++) {
    if ((y >= 15 && y <= 17) || (y >= 25 && y <= 27)) continue;
    const bend = Math.round(Math.sin(y * 0.31) * 1.4);
    for (const dx of [-1, 0, 1]) {
      const x = 28 + bend + dx;
      const snow = map.terrain[tileIndex(map, x, y)] === 3;
      placeFeature(x, y, snow ? MAP_FEATURE.SNOW_MOUNTAIN : MAP_FEATURE.MOUNTAIN);
    }
  }
  // Несколько крупных лесных и горных массивов с мягкими, нерегулярными краями.
  const sceneryBlobs = [
    { x: 13, y: 10, rx: 5, ry: 4, kind: 'forest' },
    { x: 14, y: 29, rx: 5, ry: 4, kind: 'forest' },
    { x: 41, y: 10, rx: 5, ry: 4, kind: 'forest' },
    { x: 42, y: 29, rx: 5, ry: 4, kind: 'forest' },
    { x: 8, y: 20, rx: 3, ry: 5, kind: 'mountain' },
    { x: 48, y: 20, rx: 3, ry: 5, kind: 'mountain' }
  ];
  for (const blob of sceneryBlobs) {
    for (let y = Math.floor(blob.y - blob.ry); y <= blob.y + blob.ry; y++) {
      for (let x = Math.floor(blob.x - blob.rx); x <= blob.x + blob.rx; x++) {
        const dx = (x - blob.x) / blob.rx, dy = (y - blob.y) / blob.ry;
        const noise = ((x * 17 + y * 31 + x * y * 7) & 7) / 35;
        if (dx * dx + dy * dy > 0.78 + noise) continue;
        const snowy = map.terrain[tileIndex(map, x, y)] === 3;
        const feature = blob.kind === 'forest'
          ? (snowy ? MAP_FEATURE.SNOW_FOREST : MAP_FEATURE.FOREST)
          : (snowy ? MAP_FEATURE.SNOW_MOUNTAIN : MAP_FEATURE.MOUNTAIN);
        placeFeature(x, y, feature);
      }
    }
  }

  // Снежные массивы получают собственные типы препятствий, если в биоме есть свободные клетки.
  const snowCells = [];
  for (let y = 1; y < map.height - 1; y++) for (let x = 1; x < map.width - 1; x++) {
    const idx = tileIndex(map, x, y);
    if (map.terrain[idx] === 3 && !map.roads[idx] && !protectedAt(x, y) && !featureAt(x, y)) snowCells.push({ x, y });
  }
  const snowForest = snowCells[0];
  const snowMountain = snowCells.find(p => snowForest && Math.hypot(p.x - snowForest.x, p.y - snowForest.y) >= 6);
  if (snowForest) {
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (Math.abs(dx) + Math.abs(dy) <= 2) placeFeature(snowForest.x + dx, snowForest.y + dy, MAP_FEATURE.SNOW_FOREST);
    }
  }
  if (snowMountain) {
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (Math.abs(dx) + Math.abs(dy) <= 2) placeFeature(snowMountain.x + dx, snowMountain.y + dy, MAP_FEATURE.SNOW_MOUNTAIN);
    }
  }

  // Оставляем гарантированный коридор вокруг дорожной сети. Для диагональных
  // сегментов открываем оба ортогональных угла, чтобы A* не считал дорогу запертой.
  for (let y = 0; y < map.height; y++) for (let x = 0; x < map.width; x++) {
    if (!map.roads[tileIndex(map, x, y)]) continue;
    for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= map.width || ny >= map.height) continue;
      const corridorIndex = tileIndex(map, nx, ny);
      map.features[corridorIndex] = MAP_FEATURE.NONE;
      // Диагональная дорога должна иметь проходимые ортогональные клетки угла,
      // в том числе если исходный биом там был водой или другим непроходимым terrain.
      if (!TERRAIN[map.terrain[corridorIndex]]?.passable) map.terrain[corridorIndex] = 1;
    }
  }

  const occupied = new Set();
  const key = (p) => `${p.x},${p.y}`;
  for (const start of LARGE_STARTS) {
    occupied.add(key(start.town));
    occupied.add(key(start.hero));
    map.objects.push({
      type: 'town',
      id: start.owner === 0
        ? (start.town.y < 20 ? 'large-player-town-1' : 'large-player-town-2')
        : (start.town.y < 20 ? 'large-ai-town-1' : 'large-ai-town-2'),
      x: start.town.x,
      y: start.town.y
    });
  }

  const candidates = reachableTiles(map, LARGE_STARTS[0].hero);
  const pickSpot = (anchor, minDist, maxDist, predicate = () => true) => {
    const filtered = candidates.filter(p => {
      if (occupied.has(key(p))) return false;
      const d = Math.hypot(p.x - anchor.x, p.y - anchor.y);
      return d >= minDist && d <= maxDist && predicate(p);
    });
    const pool = filtered.length ? filtered : candidates.filter(p => !occupied.has(key(p)) && predicate(p));
    if (!pool.length) return null;
    const chosen = pool[Math.floor(random() * pool.length)];
    occupied.add(key(chosen));
    return chosen;
  };

  const addPoint = (object, position, guard = null) => {
    if (!position) return;
    Object.assign(object, { x: position.x, y: position.y });
    if (guard) object.guardDifficulty = guard.tier;
    map.objects.push(object);
    if (guard) {
      const guardId = `guard-${object.id}`;
      object.guardMonsterId = guardId;
      map.objects.push({
        type: 'monster',
        id: guardId,
        x: position.x,
        y: position.y,
        creatureId: guard.creatureId,
        count: guard.count,
        guardedObjectId: object.id,
        difficultyTier: guard.tier
      });
    }
  };

  const localMines = [
    ['wood', 0], ['ore', 0], ['wood', 1], ['ore', 1],
    ['wood', 2], ['ore', 2], ['wood', 3], ['ore', 3]
  ];
  localMines.forEach(([resource, anchorIndex], i) => {
    const start = LARGE_STARTS[anchorIndex].hero;
    const pos = pickSpot(start, 3, 9);
    addPoint({
      type: 'mine', id: `large-mine-${resource}-local-${i + 1}`,
      resource, owner: null, dailyIncome: RESOURCES[resource].dailyIncome
    }, pos);
  });

  // Each starting region gets a gold mine and both rare-resource mines assigned to its side.
  // Across the two castles per side this guarantees all four rare resource types for each player.
  const premiumMines = [
    { resource: 'gold', anchor: 0, guard: { creatureId: 'archer', count: 7, tier: 1 } },
    { resource: 'gold', anchor: 1, guard: { creatureId: 'spearman', count: 10, tier: 1 } },
    { resource: 'gold', anchor: 2, guard: { creatureId: 'archer', count: 7, tier: 1 } },
    { resource: 'gold', anchor: 3, guard: { creatureId: 'spearman', count: 10, tier: 1 } },
    { resource: 'crystal', anchor: 0, guard: { creatureId: 'swordsman', count: 4, tier: 2 } },
    { resource: 'sulfur', anchor: 0, guard: { creatureId: 'griffin', count: 3, tier: 2 } },
    { resource: 'mercury', anchor: 1, guard: { creatureId: 'archer', count: 9, tier: 2 } },
    { resource: 'gems', anchor: 1, guard: { creatureId: 'swordsman', count: 5, tier: 2 } },
    { resource: 'crystal', anchor: 2, guard: { creatureId: 'swordsman', count: 4, tier: 2 } },
    { resource: 'sulfur', anchor: 2, guard: { creatureId: 'griffin', count: 3, tier: 2 } },
    { resource: 'mercury', anchor: 3, guard: { creatureId: 'archer', count: 9, tier: 2 } },
    { resource: 'gems', anchor: 3, guard: { creatureId: 'swordsman', count: 5, tier: 2 } }
  ];
  premiumMines.forEach((spec, i) => {
    const anchor = LARGE_STARTS[spec.anchor].hero;
    const pos = pickSpot(anchor, 8, 16);
    addPoint({
      type: 'mine', id: `large-mine-${spec.resource}-premium-${i + 1}`,
      resource: spec.resource, owner: null, dailyIncome: RESOURCES[spec.resource].dailyIncome
    }, pos, spec.guard);
  });

  const pileSpecs = [
    { resource: 'wood', amount: 6, anchor: 0 },
    { resource: 'ore', amount: 6, anchor: 1 },
    { resource: 'wood', amount: 6, anchor: 2 },
    { resource: 'ore', amount: 6, anchor: 3 },
    { resource: 'gold', amount: 500, anchor: 0 },
    { resource: 'gold', amount: 500, anchor: 1 },
    { resource: 'gold', amount: 500, anchor: 2 },
    { resource: 'gold', amount: 500, anchor: 3 },
    { resource: 'gold', amount: 1500, anchor: 0, guard: { creatureId: 'archer', count: 8, tier: 2 } },
    { resource: 'gold', amount: 1500, anchor: 3, guard: { creatureId: 'swordsman', count: 5, tier: 2 } },
    { resource: 'crystal', amount: 5, anchor: 0, guard: { creatureId: 'spearman', count: 14, tier: 2 } },
    { resource: 'sulfur', amount: 4, anchor: 0, guard: { creatureId: 'archer', count: 7, tier: 2 } },
    { resource: 'mercury', amount: 4, anchor: 1, guard: { creatureId: 'spearman', count: 12, tier: 2 } },
    { resource: 'gems', amount: 5, anchor: 1, guard: { creatureId: 'griffin', count: 3, tier: 2 } },
    { resource: 'crystal', amount: 5, anchor: 2, guard: { creatureId: 'spearman', count: 14, tier: 2 } },
    { resource: 'sulfur', amount: 4, anchor: 2, guard: { creatureId: 'archer', count: 7, tier: 2 } },
    { resource: 'mercury', amount: 4, anchor: 3, guard: { creatureId: 'spearman', count: 12, tier: 2 } },
    { resource: 'gems', amount: 5, anchor: 3, guard: { creatureId: 'griffin', count: 3, tier: 2 } }
  ];
  pileSpecs.forEach((spec, i) => {
    const anchor = LARGE_STARTS[spec.anchor].hero;
    const pos = pickSpot(anchor, spec.guard ? 9 : 3, spec.guard ? 17 : 8);
    addPoint({
      type: 'resource', id: `large-resource-${spec.resource}-${i + 1}`,
      resource: spec.resource, amount: spec.amount
    }, pos, spec.guard);
  });

  const freeMonsterSpecs = [
    ['spearman', 9], ['archer', 6], ['spearman', 12], ['archer', 8],
    ['swordsman', 4], ['griffin', 3], ['spearman', 16], ['archer', 10],
    ['swordsman', 6], ['griffin', 4], ['spearman', 18], ['archer', 12]
  ];
  freeMonsterSpecs.forEach(([creatureId, count], i) => {
    const anchor = LARGE_STARTS[i % LARGE_STARTS.length].hero;
    const pos = pickSpot(anchor, 6, 14);
    if (!pos) return;
    map.objects.push({
      type: 'monster', id: `large-neutral-${i + 1}`,
      x: pos.x, y: pos.y, creatureId, count
    });
  });

  return map;
}
