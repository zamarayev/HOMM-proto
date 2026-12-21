import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import {
  AdventureView,
  BIOME_LAYER_ORDER,
  BIOME_RANK,
  VISUAL_SUBGRID,
  cornerDepth,
  getTerrainVariant,
  getTransitionBlendConfig,
  getTacticalGridEdgeStyle,
  cellNeighborhoodSig,
  computeCellTransitions,
  isWaterTile,
  computeDualVertexShore,
  buildCellWaterLandClip,
  computeWaterWaveStrokes
} from '../src/render/adventure-view.js';
import {
  ASSET_MAP,
  TERRAIN_EXPANSION_ATLAS,
  TERRAIN_EXPANSION_INSET,
  TERRAIN_EXPANSION_SIZE,
  getTerrainTileKey,
  registerTerrainAtlasFrames
} from '../src/data/assetMap.js';
import { resolveTileSourceRect } from '../src/render/assets.js';
import { TERRAIN } from '../src/data/terrain.js';
import { createDemoMap } from '../src/data/mapgen.js';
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
      if (i === 0 && j === n - 1) continue;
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
        if (b === 3 && a === 2) {
          // Стык песок -> снег не строит светлый ореол softPath
          assert.equal(resA.layers[0].softPath, null);
          assert.equal(resA.layers[0].softAlpha, 0);
        } else {
          assert.ok(resA.layers[0].softPath && resA.layers[0].softPath.ops.length > 0);
        }
      } else {
        assert.equal(resA.layers.length, 0);
      }
      for (const layer of [...resA.layers, ...resB.layers]) {
        for (const p of [layer.path, layer.softPath, layer.fringePath]) {
          if (!p) continue;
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

test('пары песок<->снег (без светлого ореола) и тёмный биом<->трава (с мягкой опушкой fringePath)', () => {
  const sandSnow = getTransitionBlendConfig(2, 3);
  assert.equal(sandSnow.softAlpha, 0);
  assert.equal(sandSnow.fringeAlpha, 0);

  for (const darkTid of [1, 4]) { // dirt, swamp
    const cfg = getTransitionBlendConfig(darkTid, 0); // grass on top
    assert.ok(cfg.softAlpha > 0 && cfg.fringeAlpha > 0);

    const m = { width: 3, height: 3, terrain: new Uint8Array(9).fill(darkTid) };
    m.terrain[0 * 3 + 1] = 0; // north = grass
    const res = computeCellTransitions(m, 1, 1, MockPath2D);
    assert.equal(res.layers.length, 1);
    assert.ok(res.layers[0].softPath);
    assert.ok(res.layers[0].fringePath);
  }
});

test('общие рёбра и углы соседних клеток стыкуются без расхождений и без резких лепестковых выбросов', () => {
  const m = { width: 6, height: 6, terrain: new Uint8Array(36).fill(1) }; // dirt
  for (let x = 0; x < 6; x++) m.terrain[2 * 6 + x] = 0; // row y=2 is grass
  const left = computeCellTransitions(m, 2, 3, MockPath2D);
  const right = computeCellTransitions(m, 3, 3, MockPath2D);
  const leftRightEndY = left.layers[0].path.ops[2][2];
  const rightLeftEndY = right.layers[0].path.ops[4][6];
  assert.ok(Math.abs(leftRightEndY - rightLeftEndY) < 1e-12);
  assert.ok(Math.abs(leftRightEndY - cornerDepth(3, 3)) < 1e-12);

  // Для любых (x, y) глубина углов и кромок сглажена (в [0.145, 0.28], без резких выбросов к 0.34)
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const cd = cornerDepth(x, y);
      assert.ok(cd >= 0.17 - 1e-9 && cd <= 0.26 + 1e-9);
    }
  }
});

test('все 256 масок 8 соседей: положительная площадь (CW) и отсутствие самопересечений для path, softPath и fringePath', () => {
  // Проверяем в 2 конфигурациях: (swamp -> grass с fringePath) и (sand -> snow)
  for (const [centerTid, edgeTid] of [[4, 0], [2, 3]]) {
    const m = { width: 3, height: 3, terrain: new Uint8Array(9) };
    for (let bits = 1; bits < 256; bits++) {
      m.terrain.fill(centerTid);
      const coords = [[1, 0], [2, 1], [1, 2], [0, 1], [0, 0], [2, 0], [2, 2], [0, 2]];
      for (let b = 0; b < 8; b++) {
        if (bits & (1 << b)) {
          const [nx, ny] = coords[b];
          m.terrain[ny * 3 + nx] = edgeTid;
        }
      }
      const res = computeCellTransitions(m, 1, 1, MockPath2D);
      assert.equal(res.layers.length, 1);
      for (const p of [res.layers[0].path, res.layers[0].softPath, res.layers[0].fringePath]) {
        if (!p) continue;
        const polys = flattenSubpaths(p.ops, 16);
        assert.ok(polys.length > 0);
        for (const poly of polys) {
          assert.ok(signedArea(poly) > 1e-6, `pair=${centerTid}->${edgeTid} mask=${bits} non-CW area=${signedArea(poly)}`);
          assert.equal(polySelfIntersects(poly), false, `pair=${centerTid}->${edgeTid} mask=${bits} self-intersects`);
        }
      }
    }
  }
});

test('конфигурации 8 соседей: 4 разных биома вокруг угла, 1x1 изолированный тайл, узкие полосы 1-2 клетки и границы карты', () => {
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

  // Одиночный 1x1 тайл болота среди травы сохраняет внутренний центр (0.5, 0.5) свободным даже с fringePath
  const isolated = { width: 3, height: 3, terrain: new Uint8Array(9).fill(0) };
  isolated.terrain[4] = 4; // swamp
  const isoRes = computeCellTransitions(isolated, 1, 1, MockPath2D);
  assert.equal(isoRes.layers.length, 1);
  assert.equal(isoRes.layers[0].key, 'grass');
  for (const poly of flattenSubpaths(isoRes.layers[0].fringePath.ops)) {
    assert.equal(pointInPoly(0.5, 0.5, poly), false);
  }

  // Узкий перешеек 1x3 (полоса песка шириной 1 клетка между снегом) сохраняет центр (0.5, 0.5)
  const strip = { width: 5, height: 5, terrain: new Uint8Array(25).fill(3) }; // snow
  strip.terrain[1 * 5 + 2] = 2;
  strip.terrain[2 * 5 + 2] = 2;
  strip.terrain[3 * 5 + 2] = 2;
  const stripMid = computeCellTransitions(strip, 2, 2, MockPath2D);
  assert.equal(stripMid.layers.length, 1);
  for (const poly of flattenSubpaths(stripMid.layers[0].path.ops)) {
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

  const countBeforePan = MockPath2D.createdCount;
  assert.equal(viewStub.getCellTransitions(m, 2, 2, MockPath2D), firstMid);
  assert.equal(viewStub.getCellTransitions(m, 3, 2, MockPath2D), firstNeighbor);
  assert.equal(viewStub.getCellTransitions(m, 0, 0, MockPath2D), firstFar);
  assert.equal(MockPath2D.createdCount, countBeforePan);

  const prevSigNeighbor = cellNeighborhoodSig(m, 3, 2);
  m.terrain[2 * 6 + 2] = 3;
  assert.notEqual(cellNeighborhoodSig(m, 3, 2), prevSigNeighbor);

  const afterMid = viewStub.getCellTransitions(m, 2, 2, MockPath2D);
  const afterNeighbor = viewStub.getCellTransitions(m, 3, 2, MockPath2D);
  const afterFar = viewStub.getCellTransitions(m, 0, 0, MockPath2D);

  assert.notEqual(afterMid, firstMid);
  assert.notEqual(afterNeighbor, firstNeighbor);
  assert.equal(afterNeighbor.layers[0].key, 'snow');
  assert.equal(afterFar, firstFar);
});

test('адаптивный стиль тактической сетки по биому, однопроходная отрисовка и отсутствие двойных рёбер', () => {
  const snowStyle = getTacticalGridEdgeStyle(3, 3);
  const sandStyle = getTacticalGridEdgeStyle(2, 2);
  const darkStyle = getTacticalGridEdgeStyle(4, 4);
  const grassStyle = getTacticalGridEdgeStyle(0, 0);
  assert.notEqual(snowStyle, grassStyle);
  assert.notEqual(sandStyle, grassStyle);
  assert.notEqual(darkStyle, grassStyle);
  // На тёмных биомах сетка использует светлый полупрозрачный тон (RGB >= 200), на снегу/песке — приглушённый
  assert.ok(darkStyle.includes('218'));
  assert.ok(snowStyle.includes('104'));

  // Регрессия однопроходности и уникальности рёбер на смешанной карте 3x3 с водой в (2,2)
  const seenEdges = new Set();
  const renderedEdges = [];
  let curStyle = '';
  let lastMove = null;
  let strokeCalls = 0;
  const ctxMock = {
    set strokeStyle(v) { curStyle = v; },
    get strokeStyle() { return curStyle; },
    lineWidth: 0,
    save() {},
    restore() {},
    beginPath() {},
    moveTo(x, y) { lastMove = [x, y]; },
    lineTo(x, y) {
      const key = `${lastMove[0]},${lastMove[1]}->${x},${y}`;
      assert.equal(seenEdges.has(key), false, `duplicate edge rendered: ${key}`);
      seenEdges.add(key);
      renderedEdges.push({ key, style: curStyle });
    },
    stroke() { strokeCalls++; }
  };
  // 3x3:
  // row0: grass(0), snow(3), snow(3)
  // row1: swamp(4), dirt(1), sand(2)
  // row2: swamp(4), water(6), sand(2)
  const m = {
    width: 3,
    height: 3,
    terrain: new Uint8Array([
      0, 3, 3,
      4, 1, 2,
      4, 6, 2
    ])
  };
  AdventureView.prototype.drawTacticalGrid.call(null, ctxMock, m, 0, 0, 2, 2, 48, { x: 0, y: 0 });
  // Всего в 3x3 (12 внутренних рёбер), из них 3 касаются воды (1,2) -> ровно 9 сухих внутренних рёбер
  assert.equal(renderedEdges.length, 9);
  assert.ok(strokeCalls >= 1 && strokeCalls <= 5);
});

test('порядок слоёв рендера, детерминированность (нет Math.random) и неизменность логики (SAVE_VERSION=4)', () => {
  const viewSrc = fs.readFileSync(new URL('../src/render/adventure-view.js', import.meta.url), 'utf8');
  const spritesSrc = fs.readFileSync(new URL('../src/render/sprites.js', import.meta.url), 'utf8');
  const idxTile = viewSrc.indexOf('this.drawTerrainTile(');
  const idxShore = viewSrc.indexOf('this.drawShorelines(');
  const idxGrid = viewSrc.indexOf('this.drawTacticalGrid(');
  const idxRoad = viewSrc.indexOf('this.drawRoads(');
  const idxPath = viewSrc.indexOf('this.drawPath(');
  assert.ok(idxTile > 0 && idxShore > idxTile && idxGrid > idxShore && idxRoad > idxGrid && idxPath > idxRoad);
  assert.equal(viewSrc.includes('Math.random('), false);
  assert.equal(spritesSrc.includes('Math.random('), false);
  assert.equal(SAVE_VERSION, 4);
});

// =========================================================================
// Package 3.3A: Геометрия воды и береговых переходов (Dual-Grid Marching Squares)
// =========================================================================

function evalDualCurveEndPoints(curve) {
  if (curve.kind === 'Q') return [curve.p0, curve.p2];
  return [curve.p0, curve.p3];
}

function pointInPolys(x, y, polys) {
  for (const poly of polys) {
    if (pointInPoly(x, y, poly)) return true;
  }
  return false;
}

test('3.3A инвариант Dual-Grid: все 512 комбинаций 3×3 Вода/Суша (CW, [0..1]^2, 0 самопересечений, 0 разрывов)', () => {
  const m = { width: 3, height: 3, terrain: new Uint8Array(9) };
  let mixedCount = 0;
  for (let mask = 0; mask < 512; mask++) {
    for (let i = 0; i < 9; i++) {
      m.terrain[i] = (mask & (1 << i)) ? 0 : 6; // 0 = grass (суша), 6 = water
    }
    const res = buildCellWaterLandClip(m, 1, 1, MockPath2D);
    assert.ok(['water', 'land', 'mixed'].includes(res.shoreState));
    if (res.shoreState === 'mixed') {
      mixedCount++;
      assert.ok(res.shoreLandPolys.length > 0);
      assert.ok(res.shoreLandPath && res.shoreLandPath.ops.length > 0);
      for (const poly of res.shoreLandPolys) {
        assert.ok(poly.length >= 3);
        assert.ok(signedArea(poly) > 1e-6, `mask=${mask} non-CW area=${signedArea(poly)}`);
        assert.equal(polySelfIntersects(poly), false, `mask=${mask} self-intersects`);
        for (const [px, py] of poly) {
          assert.ok(px >= -1e-6 && px <= 1 + 1e-6 && py >= -1e-6 && py <= 1 + 1e-6, `mask=${mask} OOB (${px},${py})`);
        }
      }
      // Совпадение всех стыковочных точек смежных двойственных ячеек до 1e-12
      const dNW = computeDualVertexShore(m, 1, 1);
      const dNE = computeDualVertexShore(m, 2, 1);
      const dSE = computeDualVertexShore(m, 2, 2);
      const dSW = computeDualVertexShore(m, 1, 2);
      const dualEndSet = (dv) => dv.curves.flatMap(evalDualCurveEndPoints).map(([lx, ly]) => [dv.vx + lx, dv.vy + ly]);
      const checkSharedSeam = (ptsA, ptsB, matchPred) => {
        const aOn = ptsA.filter(matchPred);
        const bOn = ptsB.filter(matchPred);
        assert.equal(aOn.length, bOn.length, `mask=${mask} unmatched dual seam points`);
        for (const pa of aOn) {
          assert.ok(bOn.some(pb => Math.hypot(pa[0] - pb[0], pa[1] - pb[1]) < 1e-12), `mask=${mask} gap at seam`);
        }
      };
      checkSharedSeam(dualEndSet(dNW), dualEndSet(dNE), p => Math.abs(p[0] - 1.5) < 1e-9);
      checkSharedSeam(dualEndSet(dNW), dualEndSet(dSW), p => Math.abs(p[1] - 1.5) < 1e-9);
      checkSharedSeam(dualEndSet(dNE), dualEndSet(dSE), p => Math.abs(p[1] - 1.5) < 1e-9);
      checkSharedSeam(dualEndSet(dSW), dualEndSet(dSE), p => Math.abs(p[0] - 1.5) < 1e-9);
    }
  }
  assert.ok(mixedCount >= 350);
});

test('3.3A 10 обязательных конфигураций воды/берега + защита от границ и некорректных данных', () => {
  const mk = (w, h, fill = 6) => ({ width: w, height: h, terrain: new Uint8Array(w * h).fill(fill) });
  const set = (m, x, y, tid) => { m.terrain[y * m.width + x] = tid; };

  // 1. 1 клетка воды в окружении суши -> мягкий овал без самопересечений, центр остаётся водой
  {
    const m = mk(3, 3, 0); set(m, 1, 1, 6);
    const r = buildCellWaterLandClip(m, 1, 1, MockPath2D);
    assert.equal(r.shoreState, 'mixed');
    assert.equal(pointInPolys(0.5, 0.5, r.shoreLandPolys), false);
    for (const poly of r.shoreLandPolys) {
      assert.ok(signedArea(poly) > 0);
      assert.equal(polySelfIntersects(poly), false);
    }
  }

  // 2. 1 клетка суши в окружении воды -> плавный остров, центр остаётся сушей
  {
    const m = mk(3, 3, 6); set(m, 1, 1, 0);
    const r = buildCellWaterLandClip(m, 1, 1, MockPath2D);
    assert.equal(r.shoreState, 'mixed');
    assert.equal(r.shoreLandPolys.length, 1);
    assert.equal(pointInPolys(0.5, 0.5, r.shoreLandPolys), true);
    assert.equal(polySelfIntersects(r.shoreLandPolys[0]), false);
  }

  // 3. Горизонтальная береговая линия (верх — суша, низ — вода) -> непрерывный переход по x, вода чиста в центре
  {
    const m = mk(6, 4, 6);
    for (let y = 0; y < 2; y++) for (let x = 0; x < 6; x++) set(m, x, y, 2); // sand
    for (let x = 1; x < 5; x++) {
      const topLand = buildCellWaterLandClip(m, x, 1, MockPath2D);
      const botWater = buildCellWaterLandClip(m, x, 2, MockPath2D);
      assert.equal(pointInPolys(0.5, 0.25, topLand.shoreLandPolys), true);
      assert.equal(pointInPolys(0.5, 0.75, botWater.shoreLandPolys), false);
      const dL = computeDualVertexShore(m, x, 2);
      const dR = computeDualVertexShore(m, x + 1, 2);
      assert.equal(dL.bits, 12);
      assert.equal(dR.bits, 12);
      assert.ok(Math.abs(dL.curves[0].p0[1] - dR.curves[0].p3[1]) < 1e-12);
    }
  }

  // 4. Вертикальная береговая линия (лево — суша, право — вода)
  {
    const m = mk(4, 6, 6);
    for (let y = 0; y < 6; y++) for (let x = 0; x < 2; x++) set(m, x, y, 0);
    for (let y = 1; y < 5; y++) {
      const dT = computeDualVertexShore(m, 2, y);
      const dB = computeDualVertexShore(m, 2, y + 1);
      assert.equal(dT.bits, 9);
      assert.equal(dB.bits, 9);
      assert.ok(Math.abs(dT.curves[0].p3[0] - dB.curves[0].p0[0]) < 1e-12);
    }
  }

  // 5. Диагональный контакт 45° (без лепестковых выбросов и чередующихся выступов/впадин > 0.55)
  {
    const m = mk(7, 7, 6);
    for (let y = 0; y < 7; y++) for (let x = 0; x < 7; x++) if (x + y < 6) set(m, x, y, 0);
    for (let k = 1; k < 5; k++) {
      // Для каждой водной клетки на 45° (x+y === 6) площадь суши в углу <= 0.35 (плавная фаска без "лепестков")
      const wCell = buildCellWaterLandClip(m, k, 6 - k, MockPath2D);
      assert.equal(pointInPolys(0.5, 0.5, wCell.shoreLandPolys), false);
      let area = 0;
      for (const poly of wCell.shoreLandPolys) area += signedArea(poly);
      assert.ok(area < 0.28, `diagonal overshoot on water tile: area=${area}`);
    }
  }

  // 6. Две диагонально соприкасающиеся водные клетки ([W L; L W] и [L W; W L]) -> седло без самопересечения
  {
    const m1 = mk(4, 4, 0);
    set(m1, 1, 1, 6); set(m1, 2, 2, 6); // [W L; L W] вокруг вершины (2, 2)
    const dv5 = computeDualVertexShore(m1, 2, 2);
    assert.equal(dv5.bits, 5);
    assert.equal(dv5.curves.length, 2);
    assert.equal(dv5.landPolys.length, 1);
    assert.ok(signedArea(dv5.landPolys[0]) > 0.5);
    assert.equal(polySelfIntersects(dv5.landPolys[0]), false);

    const m2 = mk(4, 4, 0);
    set(m2, 2, 1, 6); set(m2, 1, 2, 6); // [L W; W L] вокруг вершины (2, 2)
    const dv10 = computeDualVertexShore(m2, 2, 2);
    assert.equal(dv10.bits, 10);
    assert.equal(dv10.curves.length, 2);
    assert.equal(dv10.landPolys.length, 1);
    assert.ok(signedArea(dv10.landPolys[0]) > 0.5);
    assert.equal(polySelfIntersects(dv10.landPolys[0]), false);
  }

  // 7. Угол берега (внешний мыс и внутренняя бухта)
  {
    const m = mk(5, 5, 6);
    for (let y = 0; y < 3; y++) for (let x = 0; x < 3; x++) set(m, x, y, 1);
    const outerCap = computeDualVertexShore(m, 3, 3);
    assert.equal(outerCap.bits, 8);
    assert.equal(outerCap.curves.length, 1);
    assert.equal(polySelfIntersects(outerCap.landPolys[0]), false);

    const mBay = mk(5, 5, 0);
    for (let y = 2; y < 5; y++) for (let x = 2; x < 5; x++) set(mBay, x, y, 6);
    const innerBay = computeDualVertexShore(mBay, 2, 2);
    assert.equal(innerBay.bits, 13);
    assert.equal(innerBay.curves.length, 1);
    assert.equal(polySelfIntersects(innerBay.landPolys[0]), false);
  }

  // 8. Узкий водный канал шириной 1 клетка -> непрерывный открытый центр воды по всей длине
  {
    const m = mk(6, 5, 0);
    for (let x = 0; x < 6; x++) set(m, x, 2, 6);
    for (let x = 1; x < 5; x++) {
      const ch = buildCellWaterLandClip(m, x, 2, MockPath2D);
      assert.equal(pointInPolys(0.5, 0.5, ch.shoreLandPolys), false);
      assert.equal(pointInPolys(0.15, 0.5, ch.shoreLandPolys), false);
      assert.equal(pointInPolys(0.85, 0.5, ch.shoreLandPolys), false);
    }
  }

  // 9. Замкнутое озеро на стыке нескольких биомов (grass + dirt + sand + snow)
  {
    const m = mk(6, 6, 0);
    for (let y = 0; y < 3; y++) for (let x = 3; x < 6; x++) set(m, x, y, 3); // snow
    for (let y = 3; y < 6; y++) for (let x = 0; x < 3; x++) set(m, x, y, 1); // dirt
    for (let y = 3; y < 6; y++) for (let x = 3; x < 6; x++) set(m, x, y, 2); // sand
    for (let y = 2; y <= 3; y++) for (let x = 2; x <= 3; x++) set(m, x, y, 6); // 2x2 lake
    set(m, 1, 2, 1); // dirt на западном берегу у (2,2)
    set(m, 2, 4, 2); // sand на южном берегу у (2,3)
    const wTopRight = computeCellTransitions(m, 3, 2, MockPath2D);
    const wBotLeft = computeCellTransitions(m, 2, 3, MockPath2D);
    assert.equal(wTopRight.shoreState, 'mixed');
    assert.deepEqual(wTopRight.layers.map(l => l.key), ['sand', 'grass', 'snow']);
    assert.deepEqual(wBotLeft.layers.map(l => l.key), ['sand', 'dirt']);
    for (const poly of [...wTopRight.shoreLandPolys, ...wBotLeft.shoreLandPolys]) {
      assert.equal(polySelfIntersects(poly), false);
    }
  }

  // 10. Сложный извилистый берег + границы карты + пустые/некорректные данные без падений
  {
    const m = mk(5, 5, 6);
    // Полуостров с бухтой и диагональным проходом
    [[0,0],[1,0],[2,0],[0,1],[2,1],[3,2],[4,2],[4,3]].forEach(([x, y]) => set(m, x, y, 0));
    for (let y = 0; y < 5; y++) for (let x = 0; x < 5; x++) {
      const cell = computeCellTransitions(m, x, y, MockPath2D);
      for (const poly of cell.shoreLandPolys) assert.equal(polySelfIntersects(poly), false);
    }
    // Граница однородной воды и однородной суши
    assert.equal(buildCellWaterLandClip(mk(3, 3, 6), 0, 0, MockPath2D).shoreState, 'water');
    assert.equal(buildCellWaterLandClip(mk(3, 3, 0), 2, 2, MockPath2D).shoreState, 'land');
    // Защита от null, пустых и битых карт
    assert.equal(isWaterTile(null, 0, 0), false);
    assert.equal(cellNeighborhoodSig(null, 0, 0), 0);
    assert.equal(computeCellTransitions(null, 0, 0, MockPath2D).layers.length, 0);
    assert.equal(computeCellTransitions({ width: 0, height: 0, terrain: new Uint8Array(0) }, 0, 0, MockPath2D).layers.length, 0);
    assert.equal(computeCellTransitions({ width: 2, height: 2, terrain: new Uint8Array([99, 255, 0, 6]) }, -3, 9, MockPath2D).layers.length, 0);
    assert.equal(computeDualVertexShore({ width: 2, height: 2, terrain: null }, 1, 1).bits, 0);
  }
});

test('3.3A drawShorelines рисует единую кромку и один пакетный проход пены без дублей и тёмных обводок', () => {
  const m = createDemoMap(7);
  const segKeys = new Set();
  let curMove = [0, 0];
  let beginPathCalls = 0;
  let strokeCalls = 0;
  const strokeColors = [];
  const ctxMock = {
    strokeStyle: '',
    lineWidth: 0,
    lineCap: '',
    lineJoin: '',
    save() {},
    restore() {},
    rect() {},
    clip() {},
    beginPath() { beginPathCalls++; },
    moveTo(x, y) { curMove = [Math.round(x * 1e4), Math.round(y * 1e4)]; },
    lineTo() {},
    closePath() {},
    quadraticCurveTo(cx, cy, x, y) {
      const k = `Q:${curMove[0]},${curMove[1]}->${Math.round(cx * 1e4)},${Math.round(cy * 1e4)}->${Math.round(x * 1e4)},${Math.round(y * 1e4)}`;
      assert.equal(segKeys.has(k), false, `duplicate shore curve: ${k}`);
      segKeys.add(k);
      curMove = [Math.round(x * 1e4), Math.round(y * 1e4)];
    },
    bezierCurveTo(x1, y1, x2, y2, x, y) {
      const k = `C:${curMove[0]},${curMove[1]}->${Math.round(x * 1e4)},${Math.round(y * 1e4)}`;
      assert.equal(segKeys.has(k), false, `duplicate shore curve: ${k}`);
      segKeys.add(k);
      curMove = [Math.round(x * 1e4), Math.round(y * 1e4)];
    },
    stroke() { strokeCalls++; strokeColors.push(this.strokeStyle); }
  };
  AdventureView.prototype.drawShorelines.call(null, ctxMock, m, 0, 0, m.width - 1, m.height - 1, 48, { x: 0, y: 0 });
  assert.ok(segKeys.size > 40);
  // clip rect + единый контур берега + один пакетный путь пены; без stroke на каждый блик.
  assert.equal(beginPathCalls, 3);
  assert.equal(strokeCalls, 3);
  assert.ok(strokeColors.every(col => col.includes('rgba(')));
  assert.equal(strokeColors.some(col => col.includes('0, 0, 0')), false);
});

// =========================================================================
// Программный Canvas RGBA-растеризатор и регрессионный экспорт контрольных PNG
// =========================================================================

function parseRgbaCss(str) {
  if (typeof str !== 'string') return [0, 0, 0, 255];
  if (str.startsWith('#')) {
    const hex = str.slice(1);
    const n = hex.length === 3
      ? parseInt(hex[0] + hex[0] + hex[1] + hex[1] + hex[2] + hex[2], 16)
      : parseInt(hex.slice(0, 6), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 255];
  }
  const m = str.match(/rgba?\(([^)]+)\)/i);
  if (m) {
    const parts = m[1].split(',').map(v => Number(v.trim()));
    return [parts[0] | 0, parts[1] | 0, parts[2] | 0, parts[3] !== undefined ? Math.round(parts[3] * 255) : 255];
  }
  return [0, 0, 0, 255];
}

function encodePngRgba(width, height, data) {
  const crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    crcTable[n] = c >>> 0;
  }
  const crc32 = (buf) => {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, payload) => {
    const out = Buffer.alloc(12 + payload.length);
    out.writeUInt32BE(payload.length, 0);
    out.write(type, 4, 4, 'ascii');
    payload.copy(out, 8);
    out.writeUInt32BE(crc32(out.subarray(4, 8 + payload.length)), 8 + payload.length);
    return out;
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const raw = Buffer.alloc(height * (1 + width * 4));
  for (let y = 0; y < height; y++) {
    const rowOff = y * (1 + width * 4);
    raw[rowOff] = 0;
    Buffer.from(data.buffer, data.byteOffset + y * width * 4, width * 4).copy(raw, rowOff + 1);
  }
  const idat = zlib.deflateSync(raw);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', idat),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

class SoftwareCanvasCtx {
  constructor(width, height) {
    this.w = width;
    this.h = height;
    this.buf = new Uint8ClampedArray(width * height * 4);
    this.state = {
      sx: 1, sy: 1, tx: 0, ty: 0,
      alpha: 1, comp: 'source-over',
      clipMask: null
    };
    this.stack = [];
    this.fillStyle = '#000000';
    this.strokeStyle = '#000000';
    this.lineWidth = 1;
    this.lineCap = 'butt';
    this.lineJoin = 'miter';
    this._ops = [];
  }
  save() {
    this.stack.push({ ...this.state, fillStyle: this.fillStyle, strokeStyle: this.strokeStyle, lineWidth: this.lineWidth });
  }
  restore() {
    const s = this.stack.pop();
    if (!s) return;
    this.state.sx = s.sx; this.state.sy = s.sy; this.state.tx = s.tx; this.state.ty = s.ty;
    this.state.alpha = s.alpha; this.state.comp = s.comp; this.state.clipMask = s.clipMask;
    this.fillStyle = s.fillStyle; this.strokeStyle = s.strokeStyle; this.lineWidth = s.lineWidth;
  }
  get globalAlpha() { return this.state.alpha; }
  set globalAlpha(v) { this.state.alpha = v; }
  get globalCompositeOperation() { return this.state.comp; }
  set globalCompositeOperation(v) { this.state.comp = v; }
  translate(x, y) { this.state.tx += x * this.state.sx; this.state.ty += y * this.state.sy; }
  scale(sx, sy) { this.state.sx *= sx; this.state.sy *= sy; }
  _tp(x, y) { return [x * this.state.sx + this.state.tx, y * this.state.sy + this.state.ty]; }
  beginPath() { this._ops = []; }
  moveTo(x, y) { this._ops.push(['M', ...this._tp(x, y)]); }
  lineTo(x, y) { this._ops.push(['L', ...this._tp(x, y)]); }
  rect(x, y, w, h) {
    this.moveTo(x, y); this.lineTo(x + w, y); this.lineTo(x + w, y + h); this.lineTo(x, y + h); this.closePath();
  }
  quadraticCurveTo(cx, cy, x, y) {
    const [tcx, tcy] = this._tp(cx, cy), [tx, ty] = this._tp(x, y);
    this._ops.push(['Q', tcx, tcy, tx, ty]);
  }
  bezierCurveTo(x1, y1, x2, y2, x, y) {
    const [tx1, ty1] = this._tp(x1, y1), [tx2, ty2] = this._tp(x2, y2), [tx, ty] = this._tp(x, y);
    this._ops.push(['C', tx1, ty1, tx2, ty2, tx, ty]);
  }
  closePath() { this._ops.push(['Z']); }
  arc(cx, cy, r) { this.rect(cx - r, cy - r, r * 2, r * 2); }
  ellipse(cx, cy, rx, ry) { this.rect(cx - rx, cy - ry, rx * 2, ry * 2); }
  _opsFromArg(pathArg) {
    if (!pathArg) return this._ops;
    return pathArg.ops.map(op => {
      if (op[0] === 'Z') return op;
      const out = [op[0]];
      for (let i = 1; i < op.length; i += 2) out.push(...this._tp(op[i], op[i + 1]));
      return out;
    });
  }
  _blendPx(idx, rgba) {
    const a = (rgba[3] / 255) * this.state.alpha;
    if (a <= 0) return;
    if (this.state.comp === 'multiply') {
      this.buf[idx] = Math.round(this.buf[idx] * (1 - a + a * (rgba[0] / 255)));
      this.buf[idx + 1] = Math.round(this.buf[idx + 1] * (1 - a + a * (rgba[1] / 255)));
      this.buf[idx + 2] = Math.round(this.buf[idx + 2] * (1 - a + a * (rgba[2] / 255)));
      return;
    }
    const inv = 1 - a;
    this.buf[idx] = Math.round(this.buf[idx] * inv + rgba[0] * a);
    this.buf[idx + 1] = Math.round(this.buf[idx + 1] * inv + rgba[1] * a);
    this.buf[idx + 2] = Math.round(this.buf[idx + 2] * inv + rgba[2] * a);
    this.buf[idx + 3] = 255;
  }
  _rasterizeMask(ops, rule = 'nonzero') {
    const polys = flattenSubpaths(ops, 10);
    let minX = this.w, minY = this.h, maxX = -1, maxY = -1;
    for (const poly of polys) for (const [px, py] of poly) {
      if (px < minX) minX = px; if (px > maxX) maxX = px;
      if (py < minY) minY = py; if (py > maxY) maxY = py;
    }
    const x0 = Math.max(0, Math.floor(minX)), y0 = Math.max(0, Math.floor(minY));
    const x1 = Math.min(this.w - 1, Math.ceil(maxX)), y1 = Math.min(this.h - 1, Math.ceil(maxY));
    const mask = new Uint8Array(this.w * this.h);
    for (let y = y0; y <= y1; y++) {
      const py = y + 0.5;
      const hits = [];
      for (const poly of polys) {
        for (let i = 0; i < poly.length; i++) {
          const [ax, ay] = poly[i], [bx, by] = poly[(i + 1) % poly.length];
          if ((ay <= py && by > py) || (by <= py && ay > py)) {
            const ix = ax + ((py - ay) / (by - ay)) * (bx - ax);
            hits.push([ix, by > ay ? 1 : -1]);
          }
        }
      }
      hits.sort((a, b) => a[0] - b[0]);
      if (rule === 'evenodd') {
        for (let i = 0; i + 1 < hits.length; i += 2) {
          const sx = Math.max(x0, Math.ceil(hits[i][0] - 0.5));
          const ex = Math.min(x1, Math.floor(hits[i + 1][0] - 0.5));
          for (let x = sx; x <= ex; x++) mask[y * this.w + x] = 1;
        }
      } else {
        let wind = 0;
        for (let i = 0; i + 1 < hits.length; i++) {
          wind += hits[i][1];
          if (wind !== 0) {
            const sx = Math.max(x0, Math.ceil(hits[i][0] - 0.5));
            const ex = Math.min(x1, Math.floor(hits[i + 1][0] - 0.5));
            for (let x = sx; x <= ex; x++) mask[y * this.w + x] = 1;
          }
        }
      }
    }
    return { mask, x0, y0, x1, y1 };
  }
  clip(pathArg, fillRule = 'nonzero') {
    const ops = typeof pathArg === 'string' ? this._ops : this._opsFromArg(pathArg);
    const rule = typeof pathArg === 'string' ? pathArg : fillRule;
    const next = this._rasterizeMask(ops, rule);
    if (this.state.clipMask) {
      const merged = new Uint8Array(this.w * this.h);
      const prev = this.state.clipMask;
      const x0 = Math.max(prev.x0, next.x0), y0 = Math.max(prev.y0, next.y0);
      const x1 = Math.min(prev.x1, next.x1), y1 = Math.min(prev.y1, next.y1);
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const idx = y * this.w + x;
        merged[idx] = prev.mask[idx] & next.mask[idx];
      }
      this.state.clipMask = { mask: merged, x0, y0, x1, y1 };
    } else {
      this.state.clipMask = next;
    }
  }
  fillRect(x, y, w, h) {
    const [ax, ay] = this._tp(x, y), [bx, by] = this._tp(x + w, y + h);
    const x0 = Math.max(0, Math.floor(Math.min(ax, bx))), y0 = Math.max(0, Math.floor(Math.min(ay, by)));
    const x1 = Math.min(this.w - 1, Math.ceil(Math.max(ax, bx)) - 1), y1 = Math.min(this.h - 1, Math.ceil(Math.max(ay, by)) - 1);
    const rgba = parseRgbaCss(this.fillStyle);
    const cm = this.state.clipMask;
    for (let py = y0; py <= y1; py++) {
      for (let px = x0; px <= x1; px++) {
        const pIdx = py * this.w + px;
        if (cm && !cm.mask[pIdx]) continue;
        this._blendPx(pIdx * 4, rgba);
      }
    }
  }
  fill() {}
  stroke() {
    const ops = this._ops;
    const rgba = parseRgbaCss(this.strokeStyle);
    const halfW = Math.max(0.5, (this.lineWidth * Math.abs(this.state.sx)) * 0.5);
    const r2 = halfW * halfW;
    const cm = this.state.clipMask;
    const touched = new Set();
    let px = 0, py = 0;
    const drawSeg = (ax, ay, bx, by) => {
      const sx0 = Math.max(0, Math.floor(Math.min(ax, bx) - halfW));
      const sx1 = Math.min(this.w - 1, Math.ceil(Math.max(ax, bx) + halfW));
      const sy0 = Math.max(0, Math.floor(Math.min(ay, by) - halfW));
      const sy1 = Math.min(this.h - 1, Math.ceil(Math.max(ay, by) + halfW));
      const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
      for (let y = sy0; y <= sy1; y++) {
        for (let x = sx0; x <= sx1; x++) {
          const pIdx = y * this.w + x;
          if (touched.has(pIdx) || (cm && !cm.mask[pIdx])) continue;
          const cx = x + 0.5, cy = y + 0.5;
          const t = len2 > 1e-9 ? Math.max(0, Math.min(1, ((cx - ax) * dx + (cy - ay) * dy) / len2)) : 0;
          const dist2 = (cx - (ax + t * dx)) ** 2 + (cy - (ay + t * dy)) ** 2;
          if (dist2 <= r2) { touched.add(pIdx); this._blendPx(pIdx * 4, rgba); }
        }
      }
    };
    for (const op of ops) {
      if (op[0] === 'M') { px = op[1]; py = op[2]; }
      else if (op[0] === 'L') { drawSeg(px, py, op[1], op[2]); px = op[1]; py = op[2]; }
      else if (op[0] === 'Q') {
        const [, cx, cy, x, y] = op;
        let lx = px, ly = py;
        for (let i = 1; i <= 10; i++) {
          const t = i / 10, u = 1 - t;
          const nx = u * u * px + 2 * u * t * cx + t * t * x;
          const ny = u * u * py + 2 * u * t * cy + t * t * y;
          drawSeg(lx, ly, nx, ny); lx = nx; ly = ny;
        }
        px = x; py = y;
      } else if (op[0] === 'C') {
        const [, x1, y1, x2, y2, x, y] = op;
        let lx = px, ly = py;
        for (let i = 1; i <= 10; i++) {
          const t = i / 10, u = 1 - t;
          const nx = u ** 3 * px + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t ** 3 * x;
          const ny = u ** 3 * py + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t ** 3 * y;
          drawSeg(lx, ly, nx, ny); lx = nx; ly = ny;
        }
        px = x; py = y;
      }
    }
  }
}

test('3.3A визуальный Canvas/PNG регрессионный тест: 10 конфигураций + озеро createDemoMap(7)', () => {
  const savedPath2D = globalThis.Path2D;
  globalThis.Path2D = MockPath2D;
  try {
    const T = 32;
    const renderMapRegion = (m, x0, y0, x1, y1) => {
      const vw = (x1 - x0 + 1) * T, vh = (y1 - y0 + 1) * T;
      const ctx = new SoftwareCanvasCtx(vw, vh);
      const stub = {
        animTime: 0,
        _terrainCacheMap: null, _terrainCacheTerrain: null, _terrainCacheW: 0, _terrainCacheH: 0,
        _terrainTransitionCache: new Map(),
        getCellTransitions: AdventureView.prototype.getCellTransitions,
        drawBiomeBase: AdventureView.prototype.drawBiomeBase
      };
      const cam = { x: x0 * T, y: y0 * T };
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        AdventureView.prototype.drawTerrainTile.call(stub, ctx, m, x, y, x * T - cam.x, y * T - cam.y, T);
      }
      AdventureView.prototype.drawShorelines.call(stub, ctx, m, x0, y0, x1, y1, T, cam);
      AdventureView.prototype.drawTacticalGrid.call(stub, ctx, m, x0, y0, x1, y1, T, cam);
      return { ctx, vw, vh };
    };

    // Карта 16x10 со всеми 10 конфигурациями воды и берегов
    const cfgMap = { width: 16, height: 10, terrain: new Uint8Array(160).fill(0) };
    const put = (x, y, t) => { cfgMap.terrain[y * 16 + x] = t; };
    put(1, 1, 6); // 1x1 water pond
    for (let y = 0; y < 3; y++) for (let x = 4; x < 7; x++) put(x, y, 6); put(5, 1, 0); // 1x1 land island
    for (let y = 0; y < 3; y++) for (let x = 8; x < 12; x++) put(x, y, y === 2 ? 6 : 2); // horizontal sand shore
    for (let y = 0; y < 4; y++) for (let x = 13; x < 16; x++) put(x, y, x >= 14 ? 6 : 3); // vertical snow shore
    // Diagonal 45° + [W L; L W] saddle + narrow 1-tile channel + multi-biome lake
    for (let y = 4; y < 9; y++) for (let x = 0; x < 5; x++) if (x + (y - 4) >= 4) put(x, y, 6);
    put(6, 5, 6); put(7, 6, 6); // [W L; L W] diagonal touch
    for (let x = 9; x < 15; x++) put(x, 5, 6); // 1-tile channel
    for (let y = 7; y <= 8; y++) for (let x = 10; x <= 12; x++) put(x, y, 6); // multi-biome lake
    for (let y = 6; y <= 9; y++) { put(9, y, 1); put(13, y, 2); }

    const cfgRender = renderMapRegion(cfgMap, 0, 0, 15, 9);
    const demo = createDemoMap(7);
    const demoRender = renderMapRegion(demo, 6, 4, 21, 15);

    const outDir = path.resolve(process.cwd(), 'tests/.out');
    fs.mkdirSync(outDir, { recursive: true });
    const cfgPng = encodePngRgba(cfgRender.vw, cfgRender.vh, cfgRender.ctx.buf);
    const demoPng = encodePngRgba(demoRender.vw, demoRender.vh, demoRender.ctx.buf);
    fs.writeFileSync(path.join(outDir, 'water-geometry-configs.png'), cfgPng);
    fs.writeFileSync(path.join(outDir, 'demo-map-lake.png'), demoPng);

    assert.ok(cfgPng.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])));
    assert.ok(demoPng.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])));

    // Пиксельные инварианты на буфере:
    const pxAt = (r, px, py) => {
      const i = (py * r.vw + px) * 4;
      return [r.ctx.buf[i], r.ctx.buf[i + 1], r.ctx.buf[i + 2], r.ctx.buf[i + 3]];
    };
    const isBlueWater = (rgb) => rgb[2] > rgb[0] + 15 && rgb[2] > rgb[1];
    // 1. В центре пруда (1,1), канала (11,5) и озера (11,7) — чистая синяя вода
    assert.ok(isBlueWater(pxAt(cfgRender, Math.round(1.5 * T), Math.round(1.5 * T))));
    assert.ok(isBlueWater(pxAt(cfgRender, Math.round(11.5 * T), Math.round(5.5 * T))));
    assert.ok(isBlueWater(pxAt(cfgRender, Math.round(11.5 * T), Math.round(7.5 * T))));
    // 2. В центре острова (5,1) — зелёная суша, а вокруг (4,1) — вода
    const islandCenter = pxAt(cfgRender, Math.round(5.5 * T), Math.round(1.5 * T));
    assert.ok(islandCenter[1] > islandCenter[2]);
    assert.ok(isBlueWater(pxAt(cfgRender, Math.round(4.2 * T), Math.round(1.5 * T))));
    // 3. Отсутствуют чёрные/тёмно-грязные контуры (R+G+B < 75 на воде/берегу)
    let darkPixels = 0;
    for (let i = 0; i < cfgRender.ctx.buf.length; i += 4) {
      if (cfgRender.ctx.buf[i] + cfgRender.ctx.buf[i + 1] + cfgRender.ctx.buf[i + 2] < 75) darkPixels++;
    }
    assert.equal(darkPixels, 0);
  } finally {
    globalThis.Path2D = savedPath2D;
  }
});

// =========================================================================
// Package 3.3B1: Water Polish (texel inset, bleed/clip, shoreline halo, waves)
// =========================================================================

function decodePngRgba(buf) {
  let pos = 8, w = 0, h = 0;
  const idat = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString('ascii', pos + 4, pos + 8);
    const data = buf.subarray(pos + 8, pos + 8 + len);
    if (type === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); }
    else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    pos += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = w * 4;
  const px = new Uint8Array(h * stride);
  const paeth = (a, b, c) => {
    const p = a + b - c;
    const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
    return (pa <= pb && pa <= pc) ? a : (pb <= pc ? b : c);
  };
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)];
    const src = y * (stride + 1) + 1;
    const dst = y * stride;
    for (let x = 0; x < stride; x++) {
      const v = raw[src + x];
      const a = x >= 4 ? px[dst + x - 4] : 0;
      const u = y > 0 ? px[dst - stride + x] : 0;
      const ul = (x >= 4 && y > 0) ? px[dst - stride + x - 4] : 0;
      px[dst + x] = f === 1 ? (v + a) & 255 : f === 2 ? (v + u) & 255 : f === 3 ? (v + ((a + u) >> 1)) & 255 : f === 4 ? (v + paeth(a, u, ul)) & 255 : v;
    }
  }
  return { w, h, px };
}

test('3.3B1 texel inset устраняет bleed rough->water и швы между соседними водными кадрами при масштабах 24..108', () => {
  const meta = JSON.parse(fs.readFileSync(new URL('../public/assets/atlas/terrain_expansion.json', import.meta.url), 'utf8'));
  const atlasPng = decodePngRgba(fs.readFileSync(new URL('../public/assets/atlas/terrain_expansion.png', import.meta.url)));
  assert.equal(TERRAIN_EXPANSION_INSET, 1);

  // Регистрируем кадры (как при загрузке в браузере) и проверяем отсутствие влияния на старые ключи tiles.png
  registerTerrainAtlasFrames(TERRAIN_EXPANSION_ATLAS, meta.frames);
  assert.deepEqual(ASSET_MAP['tile.grass'], { atlas: 'tiles', x: 1, y: 1, w: 51, h: 51 });
  assert.deepEqual(ASSET_MAP['tile.water'], { atlas: 'tiles', x: 257, y: 140, w: 51, h: 51 });

  // Проверка water_0..water_3 и отсутствия двойного усечения в resolveTileSourceRect
  for (let v = 0; v < 4; v++) {
    const key = getTerrainTileKey('water', v);
    const entry = ASSET_MAP[key];
    assert.equal(entry.x, v * 64 + 1);
    assert.equal(entry.y, 384 + 1);
    assert.equal(entry.w, 62);
    assert.equal(entry.h, 62);

    const safe = resolveTileSourceRect(entry, TERRAIN_EXPANSION_SIZE.width, TERRAIN_EXPANSION_SIZE.height);
    assert.deepEqual(safe, { x: v * 64 + 1, y: 385, w: 62, h: 62 });

    // Даже если передать "сырой" 64x64 кадр, resolveTileSourceRect сам применяет безопасный inset
    const fromRaw = resolveTileSourceRect({ atlas: TERRAIN_EXPANSION_ATLAS, x: v * 64, y: 384, w: 64, h: 64 }, 256, 448);
    assert.deepEqual(fromRaw, { x: v * 64 + 1, y: 385, w: 62, h: 62 });

    // На масштабах 24, 48, 72, 108 крайний билинейный отсчёт строго далёк от строки rough (y=383, центр 383.5)
    for (const T of [24, 48, 72, 108]) {
      const topSampleY = safe.y + 0.5 * (safe.h / T);
      const botSampleY = safe.y + safe.h - 0.5 * (safe.h / T);
      const leftSampleX = safe.x + 0.5 * (safe.w / T);
      const rightSampleX = safe.x + safe.w - 0.5 * (safe.w / T);
      assert.ok(topSampleY > 384.5, `T=${T}: topSampleY=${topSampleY} touches row 383/384`);
      assert.ok(botSampleY < 447.5, `T=${T}: botSampleY=${botSampleY}`);
      assert.ok(leftSampleX > v * 64 + 0.5 && rightSampleX < (v + 1) * 64 - 0.5);
    }

    // Проверка самого PNG на стыке water_v right(62) и water_{v+1} left(1): плавная водяная палитра (B > R)
    const nextCol = ((v + 1) % 4) * 64 + 1;
    const prevCol = v * 64 + 62;
    for (let dy = 1; dy < 63; dy += 8) {
      const iL = ((384 + dy) * atlasPng.w + prevCol) * 4;
      const iR = ((384 + dy) * atlasPng.w + nextCol) * 4;
      assert.ok(atlasPng.px[iL + 2] > atlasPng.px[iL] + 20);
      assert.ok(atlasPng.px[iR + 2] > atlasPng.px[iR] + 20);
    }
  }
});

test('3.3B1 bleed/clip и отсутствие светлого ореола суши: 6 пар биомов с водой, масштабы 24/48/72/108 и дробная камера', () => {
  const savedPath2D = globalThis.Path2D;
  globalThis.Path2D = MockPath2D;
  try {
    const landBiomes = [0, 1, 2, 3, 4, 5]; // grass, dirt, sand, snow, swamp, rough
    const scales = [24, 48, 72, 108];

    for (const T of scales) {
      // Дробная камера для проявки любых субпиксельных швов и рассинхрона bleed/clip
      const cam = { x: T * 0.4 + 0.35, y: T * 0.4 + 0.65 };
      const m = {
        width: 8,
        height: 4,
        terrain: new Uint8Array([
          // Верх (y=0,1): суша всех 6 биомов с переходами к воде (y=2,3)
          4, 1, 0, 2, 3, 5, 4, 0,
          4, 1, 0, 2, 3, 5, 4, 0,
          6, 6, 6, 6, 6, 6, 6, 6,
          6, 6, 6, 6, 6, 6, 6, 6
        ])
      };
      const vw = Math.ceil(6 * T);
      const vh = Math.ceil(3 * T);
      const ctx = new SoftwareCanvasCtx(vw, vh);
      const stub = {
        animTime: 0,
        _terrainCacheMap: null, _terrainCacheTerrain: null, _terrainCacheW: 0, _terrainCacheH: 0,
        _terrainTransitionCache: new Map(),
        getCellTransitions: AdventureView.prototype.getCellTransitions,
        drawBiomeBase: AdventureView.prototype.drawBiomeBase
      };

      for (let y = 0; y <= 3; y++) {
        for (let x = 0; x <= 7; x++) {
          AdventureView.prototype.drawTerrainTile.call(stub, ctx, m, x, y, x * T - cam.x, y * T - cam.y, T);
        }
      }

      // Снимок буфера ДО drawShorelines
      const beforeShore = new Uint8ClampedArray(ctx.buf);
      AdventureView.prototype.drawShorelines.call(stub, ctx, m, 0, 0, 7, 3, T, cam);

      // 1. В глубине суши (сухие верхние строки y ~ 0.65*T..1.15*T) и на самой границе суши pixel-by-pixel проверяем:
      // drawShorelines НИГДЕ не должна осветлять пиксели на стороне суши (изменения допустимы только там, где до этого была вода B > R)
      let darkenedOrLightenedLand = 0;
      let shorePixelsChanged = 0;
      for (let i = 0; i < ctx.buf.length; i += 4) {
        const dr = Math.abs(ctx.buf[i] - beforeShore[i]);
        const dg = Math.abs(ctx.buf[i + 1] - beforeShore[i + 1]);
        const db = Math.abs(ctx.buf[i + 2] - beforeShore[i + 2]);
        if (dr + dg + db === 0) continue;
        shorePixelsChanged++;
        // Проверяем, что изменение произошло на водной подложке (до drawShorelines синий канал доминировал либо смешан с кромкой)
        // Тёмные сухие участки (например, swamp [38,49,33] или dirt [92,62,38]) не должны меняться вообще
        if (beforeShore[i + 2] < beforeShore[i] - 5) {
          darkenedOrLightenedLand++;
        }
      }
      assert.ok(shorePixelsChanged > 20, `T=${T}: shoreline should paint water-side pixels`);
      assert.equal(darkenedOrLightenedLand, 0, `T=${T}: shoreline leaked halo onto dry warm land`);

      // 2. Отсутствие тёмных щелей (#0b0908) и водных протечек вдоль вертикальных стыков суши (y = 0.8..1.35 * T)
      for (let bIdx = 0; bIdx < landBiomes.length; bIdx++) {
        const seamPxX = Math.round((bIdx + 1) * T - cam.x);
        const testY = Math.round(1.0 * T - cam.y);
        if (seamPxX <= 1 || seamPxX >= vw - 1 || testY <= 1 || testY >= vh - 1) continue;
        const pIdx = (testY * vw + seamPxX) * 4;
        const r = ctx.buf[pIdx], g = ctx.buf[pIdx + 1], b = ctx.buf[pIdx + 2];
        assert.ok(r + g + b >= 75, `T=${T} seam x=${seamPxX} has dark background leak: ${r},${g},${b}`);
        // На сухом стыке (кроме snow с холодным оттенком #d8e7f4) не должно быть протечки синей воды
        const leftTid = m.terrain[1 * m.width + bIdx];
        const rightTid = m.terrain[1 * m.width + bIdx + 1];
        if (leftTid !== 3 && rightTid !== 3) {
          assert.ok(b <= Math.max(r, g) + 5, `T=${T} seam x=${seamPxX} leaked blue water: ${r},${g},${b}`);
        }
      }
    }
  } finally {
    globalThis.Path2D = savedPath2D;
  }
});

test('3.3B1 волны воды: детерминизм, отсутствие повторов, подавление на берегах/протоках и сохранение fallback', () => {
  // 1. Детерминированность при равных координатах и animTime
  const a1 = computeWaterWaveStrokes(14, 15, 'water', true, 1.25);
  const a2 = computeWaterWaveStrokes(14, 15, 'water', true, 1.25);
  assert.deepEqual(a1, a2);

  // 2. Подавление волн на любых смешанных берегах, узких протоках 1xN, 1x1 прудах и диагоналях
  const narrowChannel = { width: 5, height: 5, terrain: new Uint8Array(25).fill(0) };
  for (let x = 0; x < 5; x++) narrowChannel.terrain[2 * 5 + x] = 6; // 1-tile channel
  const channelMid = buildCellWaterLandClip(narrowChannel, 2, 2, MockPath2D);
  assert.equal(channelMid.shoreState, 'mixed');
  assert.deepEqual(computeWaterWaveStrokes(2, 2, channelMid.shoreState, true, 0), []);
  assert.deepEqual(computeWaterWaveStrokes(2, 2, channelMid.shoreState, false, 0), []);

  const pond1x1 = { width: 3, height: 3, terrain: new Uint8Array(9).fill(0) };
  pond1x1.terrain[4] = 6;
  const pondState = buildCellWaterLandClip(pond1x1, 1, 1, MockPath2D).shoreState;
  assert.equal(pondState, 'mixed');
  assert.deepEqual(computeWaterWaveStrokes(1, 1, pondState, true, 0), []);

  // 3. В открытой воде нет одинакового парного рисунка скобок в каждой клетке и все штрихи строго внутри [0.08..0.90]
  const signatures = new Set();
  let atlasActiveCells = 0;
  let fallbackActiveCells = 0;
  for (let y = 10; y < 16; y++) {
    for (let x = 10; x < 16; x++) {
      const wsAtlas = computeWaterWaveStrokes(x, y, 'water', true, 0);
      const wsFallback = computeWaterWaveStrokes(x, y, 'water', false, 0);
      if (wsAtlas.length > 0) atlasActiveCells++;
      if (wsFallback.length > 0) fallbackActiveCells++;
      for (const wv of [...wsAtlas, ...wsFallback]) {
        assert.ok(wv.x0 >= 3.5 && wv.x1 <= 44.5, `wave X out of safe tile bounds: ${wv.x0}..${wv.x1}`);
        assert.ok(wv.y0 >= 8 && wv.y1 <= 40 && wv.cy >= 8 && wv.cy <= 40);
      }
      if (wsAtlas.length > 0) {
        signatures.add(wsAtlas.map(w => `${w.x0.toFixed(1)},${w.y0.toFixed(1)},${w.x1.toFixed(1)}`).join(';'));
      }
    }
  }
  // Умеренная плотность на текстуре воды, но выше плотность на fallback (чтобы вода без атласа не была пустой)
  assert.ok(atlasActiveCells >= 6 && atlasActiveCells < 30, `unexpected atlas wave count: ${atlasActiveCells}/36`);
  assert.ok(fallbackActiveCells >= atlasActiveCells && fallbackActiveCells >= 18, `fallback too sparse: ${fallbackActiveCells}/36`);
  assert.ok(signatures.size >= atlasActiveCells - 1, 'waves must vary across cells instead of repeating identical pairs');
});

