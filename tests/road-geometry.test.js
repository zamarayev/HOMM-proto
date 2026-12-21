import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { AdventureView, collectRoadSegments, collectRoadPlazas } from '../src/render/adventure-view.js';
import { createDemoMap } from '../src/data/mapgen.js';
import { stepCostBetween } from '../src/core/pathfinding.js';
import { SAVE_VERSION } from '../src/core/save.js';
import { ROAD_COST, DIAGONAL_MULT } from '../src/data/terrain.js';

function makeRoadMap(w, h, coords, terrainVal = 0) {
  const roads = new Array(w * h).fill(false);
  const terrain = new Uint8Array(w * h).fill(terrainVal);
  for (const [x, y] of coords) roads[y * w + x] = true;
  return { width: w, height: h, roads, terrain };
}

function edgeKey(s) {
  const a = `${s.x1},${s.y1}`;
  const b = `${s.x2},${s.y2}`;
  return a <= b ? `${a}|${b}` : `${b}|${a}`;
}

function segSet(segs) {
  return new Set(segs.map(edgeKey));
}

function countTriangles(segs) {
  const adj = new Map();
  for (const s of segs) {
    if (s.x1 === s.x2 && s.y1 === s.y2) continue;
    const a = `${s.x1},${s.y1}`;
    const b = `${s.x2},${s.y2}`;
    if (!adj.has(a)) adj.set(a, new Set());
    if (!adj.has(b)) adj.set(b, new Set());
    adj.get(a).add(b);
    adj.get(b).add(a);
  }
  const nodes = [...adj.keys()].sort();
  let count = 0;
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      if (!adj.get(nodes[i]).has(nodes[j])) continue;
      for (let k = j + 1; k < nodes.length; k++) {
        if (adj.get(nodes[i]).has(nodes[k]) && adj.get(nodes[j]).has(nodes[k])) count++;
      }
    }
  }
  return count;
}

function isConnected(m, segs) {
  const nodes = [];
  const adj = new Map();
  for (let y = 0; y < m.height; y++) {
    for (let x = 0; x < m.width; x++) {
      if (!m.roads[y * m.width + x]) continue;
      const id = `${x},${y}`;
      nodes.push(id);
      adj.set(id, []);
    }
  }
  if (nodes.length === 0) return true;
  for (const s of segs) {
    if (s.x1 === s.x2 && s.y1 === s.y2) continue;
    const a = `${s.x1},${s.y1}`;
    const b = `${s.x2},${s.y2}`;
    if (adj.has(a) && adj.has(b)) {
      adj.get(a).push(b);
      adj.get(b).push(a);
    }
  }
  const seen = new Set([nodes[0]]);
  const queue = [nodes[0]];
  for (let head = 0; head < queue.length; head++) {
    for (const next of adj.get(queue[head])) {
      if (seen.has(next)) continue;
      seen.add(next);
      queue.push(next);
    }
  }
  return seen.size === nodes.length;
}

function hasRedundantDiagonal(m, segs) {
  const hr = (x, y) => x >= 0 && y >= 0 && x < m.width && y < m.height && !!m.roads[y * m.width + x];
  for (const s of segs) {
    if (s.x1 !== s.x2 && s.y1 !== s.y2) {
      if (hr(s.x2, s.y1) || hr(s.x1, s.y2)) return true;
    }
  }
  return false;
}

function makeRecordingCtx() {
  const ops = [];
  return {
    ops,
    lineCap: '',
    lineJoin: '',
    strokeStyle: '',
    fillStyle: '',
    lineWidth: 0,
    save() { ops.push({ op: 'save' }); },
    restore() { ops.push({ op: 'restore' }); },
    translate() {},
    rotate() {},
    beginPath() { ops.push({ op: 'beginPath' }); },
    closePath() {},
    moveTo(x, y) { ops.push({ op: 'moveTo', x, y }); },
    lineTo(x, y) { ops.push({ op: 'lineTo', x, y }); },
    arc(x, y, r, a0, a1) { ops.push({ op: 'arc', x, y, r, a0, a1 }); },
    fill() { ops.push({ op: 'fill', style: this.fillStyle }); },
    stroke() { ops.push({ op: 'stroke', style: this.strokeStyle, width: this.lineWidth, cap: this.lineCap, join: this.lineJoin }); },
    fillRect(x, y, w, h) { ops.push({ op: 'fillRect', x, y, w, h, style: this.fillStyle }); },
    strokeRect(x, y, w, h) { ops.push({ op: 'strokeRect', x, y, w, h, style: this.strokeStyle, width: this.lineWidth }); }
  };
}

test('3.3C2-1. H: горизонтальная прямая', () => {
  const m = makeRoadMap(6, 5, [[1, 2], [2, 2], [3, 2], [4, 2]]);
  const segs = collectRoadSegments(m, 0, 0, 5, 4);
  assert.deepEqual(segSet(segs), new Set(['1,2|2,2', '2,2|3,2', '3,2|4,2']));
  assert.equal(segs.length, 3);
  assert.equal(countTriangles(segs), 0);
  assert.equal(isConnected(m, segs), true);
});

test('3.3C2-2. V: вертикальная прямая', () => {
  const m = makeRoadMap(5, 6, [[2, 1], [2, 2], [2, 3], [2, 4]]);
  const segs = collectRoadSegments(m, 0, 0, 4, 5);
  assert.deepEqual(segSet(segs), new Set(['2,1|2,2', '2,2|2,3', '2,3|2,4']));
  assert.equal(segs.length, 3);
  assert.equal(countTriangles(segs), 0);
  assert.equal(isConnected(m, segs), true);
});

test('3.3C2-3. D: чистая диагональ (оба направления)', () => {
  const m1 = makeRoadMap(6, 6, [[1, 1], [2, 2], [3, 3], [4, 4]]);
  const s1 = collectRoadSegments(m1);
  assert.deepEqual(segSet(s1), new Set(['1,1|2,2', '2,2|3,3', '3,3|4,4']));
  assert.equal(isConnected(m1, s1), true);

  const m2 = makeRoadMap(6, 6, [[1, 4], [2, 3], [3, 2], [4, 1]]);
  const s2 = collectRoadSegments(m2);
  assert.deepEqual(segSet(s2), new Set(['1,4|2,3', '2,3|3,2', '3,2|4,1']));
  assert.equal(isConnected(m2, s2), true);
});

test('3.3C2-4. L: поворот без диагональной хорды и треугольника', () => {
  const m = makeRoadMap(5, 5, [[1, 1], [2, 1], [2, 2]]);
  const segs = collectRoadSegments(m);
  assert.deepEqual(segSet(segs), new Set(['1,1|2,1', '2,1|2,2']));
  assert.equal(hasRedundantDiagonal(m, segs), false);
  assert.equal(countTriangles(segs), 0);
  assert.equal(isConnected(m, segs), true);
});

test('3.3C2-5. T: T-образный стык без треугольников', () => {
  const m = makeRoadMap(5, 5, [[1, 2], [2, 2], [3, 2], [2, 3]]);
  const segs = collectRoadSegments(m);
  assert.deepEqual(segSet(segs), new Set(['1,2|2,2', '2,2|3,2', '2,2|2,3']));
  assert.equal(hasRedundantDiagonal(m, segs), false);
  assert.equal(countTriangles(segs), 0);
  assert.equal(isConnected(m, segs), true);
});

test('3.3C2-6. "+": ортогональный крест без диагоналей и треугольников', () => {
  const m = makeRoadMap(5, 5, [[2, 1], [1, 2], [2, 2], [3, 2], [2, 3]]);
  const segs = collectRoadSegments(m);
  assert.deepEqual(segSet(segs), new Set(['2,1|2,2', '1,2|2,2', '2,2|3,2', '2,2|2,3']));
  assert.equal(hasRedundantDiagonal(m, segs), false);
  assert.equal(countTriangles(segs), 0);
  assert.equal(isConnected(m, segs), true);
});

test('3.3C2-7. "X": диагональный крест сохраняет все 4 луча', () => {
  const m = makeRoadMap(5, 5, [[1, 1], [3, 1], [2, 2], [1, 3], [3, 3]]);
  const segs = collectRoadSegments(m);
  assert.deepEqual(segSet(segs), new Set(['1,1|2,2', '2,2|3,1', '1,3|2,2', '2,2|3,3']));
  assert.equal(countTriangles(segs), 0);
  assert.equal(isConnected(m, segs), true);
});

test('3.3C2-8. 2×2 кластер: без диагоналей/треугольников и с бесшовным заполнением площадки', () => {
  const m = makeRoadMap(6, 6, [[2, 2], [3, 2], [2, 3], [3, 3]]);
  const segs = collectRoadSegments(m);
  assert.deepEqual(segSet(segs), new Set(['2,2|3,2', '2,2|2,3', '3,2|3,3', '2,3|3,3']));
  assert.equal(hasRedundantDiagonal(m, segs), false);
  assert.equal(countTriangles(segs), 0);
  assert.equal(isConnected(m, segs), true);

  const plazas = collectRoadPlazas(m);
  assert.deepEqual(plazas, [{ x: 2, y: 2 }]);

  const ctx = makeRecordingCtx();
  const T = 48;
  AdventureView.prototype.drawRoads.call(null, ctx, m, 0, 0, 5, 5, T, { x: 0, y: 0 });
  const strokes = ctx.ops.filter(o => o.op === 'stroke');
  assert.equal(strokes.length, 7);
  assert.equal(strokes[0].style, 'rgba(48, 36, 20, 0.24)');
  assert.equal(strokes[1].style, 'rgba(88, 64, 36, 0.58)');
  assert.equal(strokes[2].style, 'rgba(66, 48, 26, 0.26)');
  assert.equal(strokes[3].style, 'rgba(138, 108, 66, 0.46)');
  assert.equal(strokes[4].style, '#be9f6a');
  assert.equal(strokes[5].style, 'rgba(96, 70, 38, 0.28)');
  assert.equal(strokes[6].style, 'rgba(232, 210, 166, 0.34)');

  // Заливка внутренней полости площадки должна идти строго между основным полотном (#be9f6a) и гребнем
  const idxDeck = ctx.ops.findIndex(o => o.op === 'stroke' && o.style === '#be9f6a');
  const idxCrown = ctx.ops.findIndex(o => o.op === 'stroke' && o.style === 'rgba(232, 210, 166, 0.34)');
  const fills = ctx.ops.filter(o => o.op === 'fillRect');
  assert.equal(fills.length, 1);
  assert.deepEqual(fills[0], { op: 'fillRect', x: 2 * T + T / 2, y: 2 * T + T / 2, w: T, h: T, style: '#be9f6a' });
  const idxFill = ctx.ops.indexOf(fills[0]);
  assert.ok(idxFill > idxDeck && idxFill < idxCrown);

  // Частичный viewport, касающийся только правого нижнего угла 2×2 (3,3), тоже должен включать площадку
  assert.deepEqual(collectRoadPlazas(m, 3, 3, 5, 5), [{ x: 2, y: 2 }]);
  assert.deepEqual(collectRoadPlazas(m, 4, 4, 5, 5), []);
});

test('3.3C2-9. 1×1: изолированная дорожная клетка сохраняется', () => {
  const m = makeRoadMap(5, 5, [[2, 2]]);
  const segs = collectRoadSegments(m);
  assert.deepEqual(segs, [{ x1: 2, y1: 2, x2: 2, y2: 2 }]);
  assert.equal(isConnected(m, segs), true);
  assert.deepEqual(collectRoadPlazas(m), []);
});

test('3.3C2-10. createDemoMap(7): устранены оба треугольника в узле (15,11), связность сохранена', () => {
  const m = createDemoMap(7);
  const segs = collectRoadSegments(m);
  const keys = segSet(segs);
  assert.equal(keys.has('13,10|14,11'), false, 'redundant diagonal (13,10)->(14,11) must be suppressed');
  assert.equal(keys.has('14,10|15,11'), false, 'redundant diagonal (14,10)->(15,11) must be suppressed');
  assert.equal(keys.has('13,10|14,10'), true);
  assert.equal(keys.has('14,10|14,11'), true);
  assert.equal(keys.has('14,11|15,11'), true);
  assert.equal(keys.has('15,11|16,10'), true);
  assert.equal(keys.has('15,11|16,12'), true);
  assert.equal(segs.length, 39);
  assert.equal(hasRedundantDiagonal(m, segs), false);
  assert.equal(countTriangles(segs), 0);
  assert.equal(isConnected(m, segs), true);
  assert.deepEqual(collectRoadPlazas(m), []);
});

test('3.3C2-11. Seeds 1–100: 0 избыточных диагоналей, 0 треугольников, 0 дубликатов, 100% связность', () => {
  for (let seed = 1; seed <= 100; seed++) {
    const m = createDemoMap(seed);
    const segs = collectRoadSegments(m);
    const keys = segSet(segs);
    assert.equal(keys.size, segs.length, `duplicate segments on seed ${seed}`);
    assert.equal(hasRedundantDiagonal(m, segs), false, `redundant diagonal on seed ${seed}`);
    assert.equal(countTriangles(segs), 0, `triangle pocket on seed ${seed}`);
    assert.equal(isConnected(m, segs), true, `disconnected road graph on seed ${seed}`);
  }
  // Контрольный случай 3×2 узла на seed = 3
  const m3 = createDemoMap(3);
  assert.deepEqual(collectRoadPlazas(m3), [{ x: 16, y: 12 }, { x: 17, y: 12 }]);
});

test('3.3C2-12. Границы карты и viewport: паритет видимых рёбер и защита от пустого ввода', () => {
  assert.deepEqual(collectRoadSegments(null), []);
  assert.deepEqual(collectRoadSegments({ width: 0, height: 0, roads: [] }), []);
  assert.deepEqual(collectRoadPlazas(null), []);

  const m = createDemoMap(7);
  const full = segSet(collectRoadSegments(m, 0, 0, m.width - 1, m.height - 1));
  const windows = [
    [0, 0, 8, 8],
    [11, 8, 17, 13],
    [14, 10, 15, 11],
    [20, 12, 27, 19],
    [-5, -5, 3, 3]
  ];
  for (const [x0, y0, x1, y1] of windows) {
    const partial = segSet(collectRoadSegments(m, x0, y0, x1, y1));
    for (const k of partial) {
      assert.equal(full.has(k), true, `unexpected segment ${k} in window ${x0},${y0}..${x1},${y1}`);
    }
    for (const k of full) {
      const [a, b] = k.split('|');
      const [ax, ay] = a.split(',').map(Number);
      const [bx, by] = b.split(',').map(Number);
      const touches = (ax >= x0 && ax <= x1 && ay >= y0 && ay <= y1) || (bx >= x0 && bx <= x1 && by >= y0 && by <= y1);
      if (touches) assert.equal(partial.has(k), true, `missing visible segment ${k} in window ${x0},${y0}..${x1},${y1}`);
    }
  }

  // На границе карты (угол 0,0) и диагональный луч в угол не выходят за пределы [0..w-1]x[0..h-1]
  const cornerMap = makeRoadMap(3, 3, [[0, 0], [1, 0], [0, 1], [2, 2]]);
  const cSegs = collectRoadSegments(cornerMap);
  assert.deepEqual(segSet(cSegs), new Set(['0,0|1,0', '0,0|0,1', '2,2|2,2']));
});

test('3.3C2-13. Отсутствие дублирующихся сегментов и детерминированность', () => {
  const m = makeRoadMap(5, 5, [[1, 1], [2, 1], [3, 1], [1, 2], [2, 2], [3, 2], [1, 3], [2, 3], [3, 3]]);
  const a = collectRoadSegments(m);
  const b = collectRoadSegments(m);
  assert.deepEqual(a, b);
  assert.equal(segSet(a).size, a.length);
  assert.equal(hasRedundantDiagonal(m, a), false);
  assert.equal(countTriangles(a), 0);
  assert.deepEqual(collectRoadPlazas(m), [{ x: 1, y: 1 }, { x: 2, y: 1 }, { x: 1, y: 2 }, { x: 2, y: 2 }]);
});

test('3.3C2-14. Отсутствие мутации исходных дорожных данных и карты', () => {
  const m = createDemoMap(7);
  const roadsBefore = [...m.roads];
  const terrainBefore = Array.from(m.terrain);
  collectRoadSegments(m, 0, 0, m.width - 1, m.height - 1);
  collectRoadPlazas(m, 0, 0, m.width - 1, m.height - 1);
  const ctx = makeRecordingCtx();
  AdventureView.prototype.drawRoads.call(null, ctx, m, 0, 0, m.width - 1, m.height - 1, 48, { x: 0, y: 0 });
  assert.deepEqual(m.roads, roadsBefore);
  assert.deepEqual(Array.from(m.terrain), terrainBefore);
});

test('3.3C2-15. Порядок слоёв отрисовки, сохранность прибрежных настилов и Service Worker >= homm-proto-v30', () => {
  const viewSrc = fs.readFileSync('src/render/adventure-view.js', 'utf8');
  const idxTile = viewSrc.indexOf('this.drawTerrainTile(');
  const idxShore = viewSrc.indexOf('this.drawShorelines(');
  const idxGrid = viewSrc.indexOf('this.drawTacticalGrid(');
  const idxRoad = viewSrc.indexOf('this.drawRoads(');
  const idxPath = viewSrc.indexOf('this.drawPath(');
  assert.ok(idxTile > 0 && idxShore > idxTile && idxGrid > idxShore && idxRoad > idxGrid && idxPath > idxRoad);

  // На seed=7 (0 площадок 2×2) прибрежные деревянные настилы сохраняются в батчевом виде (Package 3.3C6.2)
  const m = createDemoMap(7);
  const ctx = makeRecordingCtx();
  AdventureView.prototype.drawRoads.call(null, ctx, m, 0, 0, m.width - 1, m.height - 1, 48, { x: 0, y: 0 });
  const strokes = ctx.ops.filter(o => o.op === 'stroke');
  assert.ok(strokes.length > 7, 'expected batched shorewalk strokes on seed=7');
  // На seed=7 нет 2×2 дорожных площадок (#be9f6a), а fillRect относятся только к квадратным узлам shorewalk
  const fillRects = ctx.ops.filter(o => o.op === 'fillRect');
  assert.equal(fillRects.some(f => f.style === '#be9f6a'), false, 'no 2x2 road plazas on seed=7');
  assert.ok(fillRects.every(f => f.style === '#3f2915' || f.style === '#ab8050'), 'only square shorewalk junction pads on seed=7');

  const swSrc = fs.readFileSync('sw.js', 'utf8');
  const mCache = swSrc.match(/const CACHE = 'homm-proto-v(\d+)';/);
  assert.ok(mCache && Number(mCache[1]) >= 30, 'expected SW cache version >= homm-proto-v30');
});

test('3.3C2-16. Неизменность stepCostBetween (ортогональная и диагональная дорога)', () => {
  const m = makeRoadMap(3, 3, [[0, 0], [1, 0], [1, 1]], 0);
  assert.equal(stepCostBetween(m, 0, 0, 1, 0), ROAD_COST);
  assert.equal(stepCostBetween(m, 0, 0, 1, 1), Math.round(ROAD_COST * DIAGONAL_MULT));
  assert.equal(stepCostBetween(m, 0, 0, 0, 1), 100);
});

test('3.3C2-17. Неизменность SAVE_VERSION = 4', () => {
  assert.equal(SAVE_VERSION, 4);
});
