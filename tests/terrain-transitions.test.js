import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  AdventureView,
  BIOME_LAYER_ORDER,
  BIOME_RANK,
  VISUAL_SUBGRID,
  cornerDepth,
  getTerrainVariant,
  cellNeighborhoodSig,
  computeCellTransitions
} from '../src/render/adventure-view.js';
import { TERRAIN } from '../src/data/terrain.js';
import { SAVE_VERSION } from '../src/core/save.js';

class MockPath2D {
  static createdCount = 0;
  constructor() {
    MockPath2D.createdCount++;
    this.ops = [];
  }
  moveTo(x, y) { this.ops.push(['M', x, y]); }
  lineTo(x, y) { this.ops.push(['L', x, y]); }
  bezierCurveTo(x1, y1, x2, y2, x, y) { this.ops.push(['C', x1, y1, x2, y2, x, y]); }
  quadraticCurveTo(x1, y1, x, y) { this.ops.push(['Q', x1, y1, x, y]); }
  closePath() { this.ops.push(['Z']); }
}

/** Разбивает MockPath2D на массив замкнутых полигонов путём дискретизации кривых Безье. */
function flattenSubpaths(ops, steps = 16) {
  const polys = [];
  let cur = null;
  let px = 0, py = 0;
  for (const op of ops) {
    if (op[0] === 'M') {
      cur = [[op[1], op[2]]];
      px = op[1]; py = op[2];
    } else if (op[0] === 'L' && cur) {
      cur.push([op[1], op[2]]);
      px = op[1]; py = op[2];
    } else if (op[0] === 'Q' && cur) {
      const [, cx, cy, x, y] = op;
      for (let i = 1; i <= steps; i++) {
        const t = i / steps, u = 1 - t;
        cur.push([
          u * u * px + 2 * u * t * cx + t * t * x,
          u * u * py + 2 * u * t * cy + t * t * y
        ]);
      }
      px = x; py = y;
    } else if (op[0] === 'C' && cur) {
      const [, x1, y1, x2, y2, x, y] = op;
      for (let i = 1; i <= steps; i++) {
        const t = i / steps, u = 1 - t;
        cur.push([
          u * u * u * px + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x,
          u * u * u * py + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y
        ]);
      }
      px = x; py = y;
    } else if (op[0] === 'Z' && cur) {
      polys.push(cur);
      cur = null;
    }
  }
  return polys;
}

function signedArea(poly) {
  let area2 = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x1, y1] = poly[i];
    const [x2, y2] = poly[(i + 1) % poly.length];
    area2 += x1 * y2 - x2 * y1;
  }
  return area2 * 0.5;
}

function segmentsProperlyIntersect(a, b, c, d) {
  const cross = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  const c1 = cross(a, b, c), c2 = cross(a, b, d);
  const c3 = cross(c, d, a), c4 = cross(c, d, b);
  return ((c1 > 1e-10 && c2 < -1e-10) || (c1 < -1e-10 && c2 > 1e-10))
    && ((c3 > 1e-10 && c4 < -1e-10) || (c3 < -1e-10 && c4 > 1e-10));
}

function polySelfIntersects(poly) {
  // Удаляем совпадающие подряд точки
  const pts = [];
  for (const p of poly) {
    const prev = pts[pts.length - 1];
    if (!prev || Math.hypot(p[0] - prev[0], p[1] - prev[1]) > 1e-9) pts.push(p);
  }
  if (pts.length > 1 && Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) < 1e-9) {
    pts.pop();
  }
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % n];
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue; // смежные рёбра
      const c = pts[j], d = pts[(j + 1) % n];
      if (segmentsProperlyIntersect(a, b, c, d)) return true;
    }
  }
  return false;
}

function pointInPoly(px, py, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0], yi = poly[i][1];
    const xj = poly[j][0], yj = poly[j][1];
    if (((yi > py) !== (yj > py)) && (px < ((xj - xi) * (py - yi)) / (yj - yi) + xi)) {
      inside = !inside;
    }
  }
  return inside;
}

test('BIOME_LAYER_ORDER и BIOME_RANK строго соответствуют water < swamp < sand < dirt < rough < grass < snow', () => {
  assert.equal(BIOME_LAYER_ORDER.join('<'), 'water<swamp<sand<dirt<rough<grass<snow');
  assert.equal(VISUAL_SUBGRID, 4);
  for (let i = 0; i < TERRAIN.length; i++) {
    assert.equal(BIOME_LAYER_ORDER[BIOME_RANK[i]], TERRAIN[i].key);
  }
});

test('все 21 уникальная / 42 направленные пары биомов корректно строят замкнутые переходы в [0..1]', () => {
  let activePairs = 0;
  for (let a = 0; a < 7; a++) {
    for (let b = 0; b < 7; b++) {
      if (a === b) continue;
      const m = { width: 3, height: 3, terrain: new Uint8Array([a, a, a, a, a, b, a, a, a]) };
      const resA = computeCellTransitions(m, 1, 1, MockPath2D);
      const resB = computeCellTransitions(m, 2, 1, MockPath2D);
      if (BIOME_RANK[b] > BIOME_RANK[a]) {
        activePairs++;
        assert.equal(resA.layers.length, 1);
        assert.equal(resA.layers[0].tid, b);
        assert.equal(resA.layers[0].mask.e, true);
        assert.ok(resA.layers[0].softPath && resA.layers[0].softPath.ops.length > 0);
      } else {
        assert.equal(resA.layers.length, 0);
      }
      for (const layer of [...resA.layers, ...resB.layers]) {
        for (const p of [layer.path, layer.softPath]) {
          assert.ok(p.ops.length > 0);
          assert.equal(p.ops[p.ops.length - 1][0], 'Z');
          for (const op of p.ops) {
            for (let k = 1; k < op.length; k++) {
              assert.ok(Number.isFinite(op[k]) && op[k] >= -1e-9 && op[k] <= 1 + 1e-9, `coord OOB: ${JSON.stringify(op)}`);
            }
          }
        }
      }
    }
  }
  assert.equal(activePairs, 21);
});

test('общие рёбра и углы соседних клеток стыкуются без расхождений по глобальным координатам', () => {
  const m = { width: 6, height: 6, terrain: new Uint8Array(36).fill(1) }; // dirt
  for (let x = 0; x < 6; x++) m.terrain[2 * 6 + x] = 0; // row y=2 is grass
  const left = computeCellTransitions(m, 2, 3, MockPath2D);
  const right = computeCellTransitions(m, 3, 3, MockPath2D);
  const leftRightEndY = left.layers[0].path.ops[2][2];
  const rightLeftEndY = right.layers[0].path.ops[4][6];
  assert.ok(Math.abs(leftRightEndY - rightLeftEndY) < 1e-12);
  assert.ok(Math.abs(leftRightEndY - cornerDepth(3, 3)) < 1e-12);
});

test('все 256 масок 8 соседей: положительная площадь (CW) и отсутствие самопересечений для path и softPath', () => {
  const m = { width: 3, height: 3, terrain: new Uint8Array(9) };
  for (let bits = 1; bits < 256; bits++) {
    m.terrain.fill(6); // center water (0)
    // Neighbor bits map: 0:N, 1:E, 2:S, 3:W, 4:NW, 5:NE, 6:SE, 7:SW
    const coords = [[1, 0], [2, 1], [1, 2], [0, 1], [0, 0], [2, 0], [2, 2], [0, 2]];
    for (let b = 0; b < 8; b++) {
      if (bits & (1 << b)) {
        const [nx, ny] = coords[b];
        m.terrain[ny * 3 + nx] = 3; // snow (rank 6)
      }
    }
    const res = computeCellTransitions(m, 1, 1, MockPath2D);
    assert.equal(res.layers.length, 1);
    for (const p of [res.layers[0].path, res.layers[0].softPath]) {
      const polys = flattenSubpaths(p.ops, 16);
      assert.ok(polys.length > 0);
      for (const poly of polys) {
        assert.ok(signedArea(poly) > 1e-6, `mask=${bits} non-CW area=${signedArea(poly)}`);
        assert.equal(polySelfIntersects(poly), false, `mask=${bits} self-intersects`);
      }
    }
  }
});

test('конфигурации 8 соседей: 4 разных биома вокруг угла, 1x1 изолированный тайл, узкие полосы 1-2 клетки и границы карты', () => {
  // 4 разных биома вокруг (2, 2): TL=water(6), TR=sand(2), BL=dirt(1), BR=grass(0)
  const m = { width: 4, height: 4, terrain: new Uint8Array(16).fill(6) };
  m.terrain[0 * 4 + 2] = 2; m.terrain[0 * 4 + 3] = 2; m.terrain[1 * 4 + 2] = 2; m.terrain[1 * 4 + 3] = 2;
  m.terrain[2 * 4 + 0] = 1; m.terrain[2 * 4 + 1] = 1; m.terrain[3 * 4 + 0] = 1; m.terrain[3 * 4 + 1] = 1;
  m.terrain[2 * 4 + 2] = 0; m.terrain[2 * 4 + 3] = 0; m.terrain[3 * 4 + 2] = 0; m.terrain[3 * 4 + 3] = 0;

  const tl = computeCellTransitions(m, 1, 1, MockPath2D);
  const tr = computeCellTransitions(m, 2, 1, MockPath2D);
  const bl = computeCellTransitions(m, 1, 2, MockPath2D);
  const br = computeCellTransitions(m, 2, 2, MockPath2D);
  assert.deepEqual(tl.layers.map(l => l.key), ['sand', 'dirt', 'grass']);
  assert.deepEqual(tr.layers.map(l => l.key), ['dirt', 'grass']);
  assert.deepEqual(bl.layers.map(l => l.key), ['grass']);
  assert.equal(br.layers.length, 0);
  assert.ok(tl.shorePath && tl.shorePath.ops.length > 0);

  // Одиночный 1x1 тайл воды среди снега сохраняет внутренний центр (0.5, 0.5) свободным от переходов
  const isolated = { width: 3, height: 3, terrain: new Uint8Array(9).fill(3) };
  isolated.terrain[4] = 6;
  const isoRes = computeCellTransitions(isolated, 1, 1, MockPath2D);
  assert.equal(isoRes.layers.length, 1);
  assert.equal(isoRes.layers[0].key, 'snow');
  assert.ok(isoRes.shorePath && isoRes.shorePath.ops.length > 0);
  for (const poly of flattenSubpaths(isoRes.layers[0].softPath.ops)) {
    assert.equal(pointInPoly(0.5, 0.5, poly), false);
  }

  // Узкий перешеек 1x3 (полоса песка шириной 1 клетка между снегом) сохраняет свой центр [0.5, 0.5]
  const strip = { width: 5, height: 5, terrain: new Uint8Array(25).fill(3) }; // snow
  strip.terrain[1 * 5 + 2] = 2;
  strip.terrain[2 * 5 + 2] = 2;
  strip.terrain[3 * 5 + 2] = 2;
  const stripMid = computeCellTransitions(strip, 2, 2, MockPath2D);
  assert.equal(stripMid.layers.length, 1);
  for (const poly of flattenSubpaths(stripMid.layers[0].softPath.ops)) {
    assert.equal(pointInPoly(0.5, 0.5, poly), false);
  }

  // На границе однородной карты ложных переходов нет
  const uniformCorner = computeCellTransitions({ width: 3, height: 3, terrain: new Uint8Array(9).fill(2) }, 0, 0, MockPath2D);
  assert.equal(uniformCorner.layers.length, 0);

  // Детерминированность getTerrainVariant
  assert.equal(getTerrainVariant(12, 7), getTerrainVariant(12, 7));
});

test('in-place мутация m.terrain точечно инвалидирует кэш клетки и её 8 соседей; при панорамировании кэш стабилен', () => {
  const m = { width: 6, height: 6, terrain: new Uint8Array(36).fill(0) }; // grass
  const viewStub = {
    _terrainCacheMap: null,
    _terrainCacheTerrain: null,
    _terrainCacheW: 0,
    _terrainCacheH: 0,
    _terrainTransitionCache: new Map(),
    getCellTransitions: AdventureView.prototype.getCellTransitions
  };

  MockPath2D.createdCount = 0;
  const firstMid = viewStub.getCellTransitions(m, 2, 2, MockPath2D);
  const firstNeighbor = viewStub.getCellTransitions(m, 3, 2, MockPath2D);
  const firstFar = viewStub.getCellTransitions(m, 0, 0, MockPath2D);

  // Повторный вызов (имитация пана/зума) не пересоздаёт объекты
  const countBeforePan = MockPath2D.createdCount;
  assert.equal(viewStub.getCellTransitions(m, 2, 2, MockPath2D), firstMid);
  assert.equal(viewStub.getCellTransitions(m, 3, 2, MockPath2D), firstNeighbor);
  assert.equal(viewStub.getCellTransitions(m, 0, 0, MockPath2D), firstFar);
  assert.equal(MockPath2D.createdCount, countBeforePan);

  // In-place мутация (2, 2) на снег(3) — ссылка на массив m.terrain остаётся прежней!
  const prevSigNeighbor = cellNeighborhoodSig(m, 3, 2);
  m.terrain[2 * 6 + 2] = 3;
  assert.notEqual(cellNeighborhoodSig(m, 3, 2), prevSigNeighbor);

  const afterMid = viewStub.getCellTransitions(m, 2, 2, MockPath2D);
  const afterNeighbor = viewStub.getCellTransitions(m, 3, 2, MockPath2D);
  const afterFar = viewStub.getCellTransitions(m, 0, 0, MockPath2D);

  assert.notEqual(afterMid, firstMid);
  assert.notEqual(afterNeighbor, firstNeighbor);
  assert.equal(afterNeighbor.layers[0].key, 'snow');
  // Дальняя клетка (0, 0) сохранила тот же экземпляр в кэше без перестроения
  assert.equal(afterFar, firstFar);
});

test('drawTacticalGrid рисует внутренние сухие рёбра однократно и не рассекает береговую линию воды', () => {
  const moves = [];
  let strokeCalls = 0;
  const ctxMock = {
    strokeStyle: '',
    lineWidth: 0,
    save() {},
    restore() {},
    beginPath() {},
    moveTo(x, y) { moves.push([x, y]); },
    lineTo(x, y) { moves.push(['L', x, y]); },
    stroke() { strokeCalls++; }
  };
  // 2x2: (0,0)=grass, (1,0)=grass, (0,1)=grass, (1,1)=water
  const m = { width: 2, height: 2, terrain: new Uint8Array([0, 0, 0, 6]) };
  AdventureView.prototype.drawTacticalGrid.call(null, ctxMock, m, 0, 0, 1, 1, 48, { x: 0, y: 0 });
  assert.equal(strokeCalls, 1);
  // В 2x2 с водой в (1,1) только 2 внутренних сухих ребра: (0,0)-(1,0) и (0,0)-(0,1) -> 4 точки в moves
  assert.equal(moves.length, 4);
});

test('порядок слоёв рендера и неизменность логики (SAVE_VERSION=4, пути, сетка 48px)', () => {
  const src = fs.readFileSync(new URL('../src/render/adventure-view.js', import.meta.url), 'utf8');
  const idxTile = src.indexOf('this.drawTerrainTile(');
  const idxGrid = src.indexOf('this.drawTacticalGrid(');
  const idxRoad = src.indexOf('this.drawRoads(');
  const idxPath = src.indexOf('this.drawPath(');
  assert.ok(idxTile > 0 && idxGrid > idxTile && idxRoad > idxGrid && idxPath > idxRoad);
  assert.equal(SAVE_VERSION, 4);
});
