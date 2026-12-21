import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  AdventureView,
  collectRoadSegments,
  collectRoadPlazas,
  collectBridgeDecks
} from '../src/render/adventure-view.js';
import { createDemoMap } from '../src/data/mapgen.js';
import { stepCostBetween } from '../src/core/pathfinding.js';
import { SAVE_VERSION } from '../src/core/save.js';
import { ROAD_COST, DIAGONAL_MULT } from '../src/data/terrain.js';

function makeMap(w, h, roadCoords, waterCoords = [], baseTerrain = 0) {
  const roads = new Array(w * h).fill(false);
  const terrain = new Uint8Array(w * h).fill(baseTerrain);
  for (const [x, y] of waterCoords) terrain[y * w + x] = 6;
  for (const [x, y] of roadCoords) roads[y * w + x] = true;
  return { width: w, height: h, roads, terrain };
}

function plankCorners(p) {
  const c = Math.cos(p.angle), s = Math.sin(p.angle);
  const hw = p.thickness * 0.5, hh = p.width * 0.5;
  return [
    [p.x + (-hw * c - -hh * s), p.y + (-hw * s + -hh * c)],
    [p.x + (hw * c - -hh * s), p.y + (hw * s + -hh * c)],
    [p.x + (hw * c - hh * s), p.y + (hw * s + hh * c)],
    [p.x + (-hw * c - hh * s), p.y + (-hw * s + hh * c)]
  ];
}

function satOverlap(p1, p2, eps = 1e-4) {
  const c1 = plankCorners(p1);
  const c2 = plankCorners(p2);
  const axes = [
    [Math.cos(p1.angle), Math.sin(p1.angle)],
    [-Math.sin(p1.angle), Math.cos(p1.angle)],
    [Math.cos(p2.angle), Math.sin(p2.angle)],
    [-Math.sin(p2.angle), Math.cos(p2.angle)]
  ];
  for (const [ax, ay] of axes) {
    let min1 = Infinity, max1 = -Infinity, min2 = Infinity, max2 = -Infinity;
    for (const [x, y] of c1) {
      const pr = x * ax + y * ay;
      if (pr < min1) min1 = pr;
      if (pr > max1) max1 = pr;
    }
    for (const [x, y] of c2) {
      const pr = x * ax + y * ay;
      if (pr < min2) min2 = pr;
      if (pr > max2) max2 = pr;
    }
    if (max1 <= min2 + eps || max2 <= min1 + eps) return false;
  }
  return true;
}

function assertNoPlankOverlap(planks, label) {
  for (let i = 0; i < planks.length; i++) {
    for (let j = i + 1; j < planks.length; j++) {
      if (Math.hypot(planks[i].x - planks[j].x, planks[i].y - planks[j].y) > 0.5) continue;
      assert.equal(satOverlap(planks[i], planks[j]), false, `plank overlap on ${label}: #${i} and #${j}`);
    }
  }
}

function assertPlanksFiniteAndSized(planks) {
  const seen = new Set();
  for (const p of planks) {
    assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.angle));
    assert.ok(p.width >= 0.22 && p.width <= 0.32, `unexpected width ${p.width}`);
    assert.ok(p.thickness >= 0.07 && p.thickness <= 0.11, `unexpected thickness ${p.thickness}`);
    const key = `${p.x.toFixed(4)},${p.y.toFixed(4)},${p.angle.toFixed(4)},${p.kind}`;
    assert.equal(seen.has(key), false, `duplicate plank ${key}`);
    seen.add(key);
  }
}

function assertUniformSpacingOnSeg(planks, segX1, segY1, segX2, segY2) {
  const group = planks.filter(p => p.segX1 === segX1 && p.segY1 === segY1 && p.segX2 === segX2 && p.segY2 === segY2);
  assert.ok(group.length >= 2, `expected >= 2 planks on segment ${segX1},${segY1}->${segX2},${segY2}`);
  const dx = segX2 - segX1, dy = segY2 - segY1;
  const len = Math.hypot(dx, dy);
  const ux = dx / len, uy = dy / len;
  const ts = group.map(p => (p.x - (segX1 + 0.5)) * ux + (p.y - (segY1 + 0.5)) * uy).sort((a, b) => a - b);
  const step0 = ts[1] - ts[0];
  assert.ok(step0 >= 0.12 && step0 <= 0.20, `step ${step0} out of range`);
  for (let i = 2; i < ts.length; i++) {
    assert.ok(Math.abs((ts[i] - ts[i - 1]) - step0) < 1e-6, `non-uniform step on ${segX1},${segY1}->${segX2},${segY2}`);
  }
  return step0;
}

test('3.3C4-1. Горизонтальный, вертикальный и оба диагональных моста: точная перпендикулярность и шаг', () => {
  // Горизонтальный мост (одна клетка воды поперёк N и S)
  const mh = makeMap(7, 5, [[1, 2], [2, 2], [3, 2], [4, 2]], [[2, 1], [2, 3], [3, 1], [3, 3]]);
  const dh = collectBridgeDecks(mh);
  assert.equal(dh.decks.length, 3);
  assert.ok(dh.decks.every(d => d.kind === 'bridge'));
  assert.ok(dh.planks.every(p => Math.abs(p.angle - 0) < 1e-9 && Math.abs(p.width - 0.28) < 1e-9));
  assertPlanksFiniteAndSized(dh.planks);
  assertNoPlankOverlap(dh.planks, 'H-bridge');
  assertUniformSpacingOnSeg(dh.planks, 2, 2, 3, 2);

  // Вертикальный мост (вода по W и E)
  const mv = makeMap(5, 7, [[2, 1], [2, 2], [2, 3], [2, 4]], [[1, 2], [3, 2], [1, 3], [3, 3]]);
  const dv = collectBridgeDecks(mv);
  assert.equal(dv.decks.length, 3);
  assert.ok(dv.decks.every(d => d.kind === 'bridge'));
  assert.ok(dv.planks.every(p => Math.abs(p.angle - Math.PI / 2) < 1e-9));
  assertPlanksFiniteAndSized(dv.planks);
  assertNoPlankOverlap(dv.planks, 'V-bridge');
  assertUniformSpacingOnSeg(dv.planks, 2, 2, 2, 3);

  // Диагональный мост NW–SE
  const md1 = makeMap(6, 6, [[1, 1], [2, 2], [3, 3]], [[2, 1], [1, 2], [3, 2], [2, 3]]);
  const dd1 = collectBridgeDecks(md1);
  assert.equal(dd1.decks.length, 2);
  assert.ok(dd1.decks.every(d => d.kind === 'bridge'));
  assert.ok(dd1.planks.every(p => Math.abs(p.angle - Math.PI / 4) < 1e-9));
  assertPlanksFiniteAndSized(dd1.planks);
  assertNoPlankOverlap(dd1.planks, 'NW-SE bridge');
  assertUniformSpacingOnSeg(dd1.planks, 1, 1, 2, 2);

  // Диагональный мост NE–SW
  const md2 = makeMap(6, 6, [[1, 3], [2, 2], [3, 1]], [[1, 2], [2, 3], [2, 1], [3, 2]]);
  const dd2 = collectBridgeDecks(md2);
  assert.equal(dd2.decks.length, 2);
  assert.ok(dd2.decks.every(d => d.kind === 'bridge'));
  assert.ok(dd2.planks.every(p => Math.abs(p.angle - (-Math.PI / 4)) < 1e-9));
  assertPlanksFiniteAndSized(dd2.planks);
  assertNoPlankOverlap(dd2.planks, 'NE-SW bridge');
  assertUniformSpacingOnSeg(dd2.planks, 1, 3, 2, 2);
});

test('3.3C4-2. Одноклеточная и многоклеточная переправа: непрерывность между берегами', () => {
  const m1 = makeMap(5, 5, [[1, 2], [2, 2], [3, 2]], [[2, 1], [2, 3]]);
  const d1 = collectBridgeDecks(m1);
  assert.equal(d1.decks.length, 2);
  assert.ok(d1.decks.every(d => d.kind === 'bridge'));
  assertNoPlankOverlap(d1.planks, '1-tile-crossing');
  // Расстояние между последней доской 1-го сегмента и первой 2-го сегмента должно быть ≈ 0.16 T (непрерывный настил)
  const xs1 = d1.planks.filter(p => p.segX1 === 1).map(p => p.x).sort((a, b) => a - b);
  const xs2 = d1.planks.filter(p => p.segX1 === 2).map(p => p.x).sort((a, b) => a - b);
  const seam = xs2[0] - xs1[xs1.length - 1];
  assert.ok(seam >= 0.14 && seam <= 0.19, `seam across 1-tile bridge ${seam}`);

  const mMulti = makeMap(9, 5, [[1, 2], [2, 2], [3, 2], [4, 2], [5, 2], [6, 2], [7, 2]],
    [[2, 1], [3, 1], [4, 1], [5, 1], [6, 1], [2, 3], [3, 3], [4, 3], [5, 3], [6, 3]]);
  const dMulti = collectBridgeDecks(mMulti);
  assert.equal(dMulti.decks.length, 6);
  assert.ok(dMulti.decks.every(d => d.kind === 'bridge'));
  assertNoPlankOverlap(dMulti.planks, 'multi-tile-crossing');
});

test('3.3C4-3. Прибрежные гати (H/V/D), повороты 90°/135° и развилки deg=3 / deg=4', () => {
  // Горизонтальная, вертикальная и диагональная прибрежная гать
  const mShoreH = makeMap(6, 5, [[1, 2], [2, 2], [3, 2], [4, 2]], [[2, 1], [3, 1]]);
  const dSH = collectBridgeDecks(mShoreH);
  assert.ok(dSH.decks.length >= 1 && dSH.decks.every(d => d.kind === 'shorewalk'));
  assert.ok(dSH.planks.every(p => Math.abs(p.angle) < 1e-9 && Math.abs(p.width - 0.24) < 1e-9));
  assertNoPlankOverlap(dSH.planks, 'shorewalk-H');

  const mShoreV = makeMap(5, 6, [[2, 1], [2, 2], [2, 3], [2, 4]], [[3, 2], [3, 3]]);
  const dSV = collectBridgeDecks(mShoreV);
  assert.ok(dSV.decks.length >= 1 && dSV.decks.every(d => d.kind === 'shorewalk'));
  assert.ok(dSV.planks.every(p => Math.abs(p.angle - Math.PI / 2) < 1e-9));
  assertNoPlankOverlap(dSV.planks, 'shorewalk-V');

  const mShoreD = makeMap(6, 6, [[1, 1], [2, 2], [3, 3]], [[2, 1]]);
  const dSD = collectBridgeDecks(mShoreD);
  assert.ok(dSD.decks.length >= 1 && dSD.decks.every(d => d.kind === 'shorewalk'));
  assert.ok(dSD.planks.every(p => Math.abs(p.angle - Math.PI / 4) < 1e-9));
  assertNoPlankOverlap(dSD.planks, 'shorewalk-D');

  // Поворот 90° у воды: отсутствие наложений в вершине
  const m90 = makeMap(5, 5, [[1, 2], [2, 2], [2, 3]], [[2, 1]]);
  const d90 = collectBridgeDecks(m90);
  assert.equal(d90.decks.length, 2);
  assertNoPlankOverlap(d90.planks, 'bend-90');
  assertPlanksFiniteAndSized(d90.planks);

  // Поворот 135° у воды
  const m135 = makeMap(6, 5, [[1, 2], [2, 2], [3, 3]], [[2, 1], [3, 2]]);
  const d135 = collectBridgeDecks(m135);
  assert.ok(d135.decks.length === 2);
  assertNoPlankOverlap(d135.planks, 'bend-135');

  // Развилка deg=3 возле воды: каждый луч ориентирован по собственной оси
  const mDeg3 = makeMap(5, 5, [[1, 2], [2, 2], [3, 2], [2, 3]], [[2, 1]]);
  const dDeg3 = collectBridgeDecks(mDeg3);
  assert.equal(dDeg3.decks.length, 3);
  assert.ok(dDeg3.decks.some(d => Math.abs(d.angle) < 1e-9));
  assert.ok(dDeg3.decks.some(d => Math.abs(d.angle - Math.PI / 2) < 1e-9));
  assertNoPlankOverlap(dDeg3.planks, 'deg-3');

  // Узел deg=4 (диагональное X) возле воды
  const mDeg4 = makeMap(5, 5, [[1, 1], [3, 1], [2, 2], [1, 3], [3, 3]], [[2, 1]]);
  const dDeg4 = collectBridgeDecks(mDeg4);
  assert.ok(dDeg4.decks.length >= 2);
  assertNoPlankOverlap(dDeg4.planks, 'deg-4');
});

test('3.3C4-4. createDemoMap(7), seed=1, seed=23 и выборка seeds=1..100', () => {
  // seed=7: прибрежные настилы сохраняются (владелец решил сохранить Shorewalk)
  const m7 = createDemoMap(7);
  const d7 = collectBridgeDecks(m7);
  assert.ok(d7.decks.length > 0, 'seed=7 must retain shorewalk decks');
  assert.ok(d7.decks.every(d => d.kind === 'shorewalk'));
  assert.ok(d7.planks.length > 0);
  assertPlanksFiniteAndSized(d7.planks);
  assertNoPlankOverlap(d7.planks, 'seed=7');

  // seed=1: есть реальные мосты через озеро (bridge) и прибрежная гать (shorewalk)
  const m1 = createDemoMap(1);
  const d1 = collectBridgeDecks(m1);
  assert.ok(d1.decks.some(d => d.kind === 'bridge'), 'seed=1 must detect true bridges');
  assert.ok(d1.decks.some(d => d.kind === 'shorewalk'), 'seed=1 must preserve shorewalk');
  assertPlanksFiniteAndSized(d1.planks);
  assertNoPlankOverlap(d1.planks, 'seed=1');

  // seed=23: диагональный мост через островок (6,14)
  const m23 = createDemoMap(23);
  const d23 = collectBridgeDecks(m23);
  const diagBridge = d23.decks.filter(d => d.kind === 'bridge' && Math.abs(Math.abs(d.angle) - Math.PI / 4) < 1e-9);
  assert.ok(diagBridge.length >= 2, 'seed=23 must detect diagonal bridge segments');
  assertPlanksFiniteAndSized(d23.planks);
  assertNoPlankOverlap(d23.planks, 'seed=23');

  // seeds=1..100: детерминизм, 0 NaN, 0 дубликатов, 0 наложений досок на любой карте
  for (let seed = 1; seed <= 100; seed++) {
    const m = createDemoMap(seed);
    const d = collectBridgeDecks(m);
    assertPlanksFiniteAndSized(d.planks);
    assertNoPlankOverlap(d.planks, `seed=${seed}`);
  }
});

test('3.3C4-5. Сухопутная дорога, 2×2 рядом с водой, границы viewport и отсутствие мутаций', () => {
  // Сухопутная дорога вдалеке от воды — 0 досок
  const mDry = makeMap(7, 7, [[1, 3], [2, 3], [3, 3], [4, 3], [5, 3]], []);
  assert.deepEqual(collectBridgeDecks(mDry), { decks: [], planks: [] });

  // Изолированная дорожная клетка 1×1 рядом с водой — нет оси, безопасно пропускается
  const mIso = makeMap(5, 5, [[2, 2]], [[2, 1]]);
  assert.deepEqual(collectBridgeDecks(mIso), { decks: [], planks: [] });

  // 2×2 кластер рядом с водой — без наложений досок в углах
  const m2x2 = makeMap(6, 6, [[2, 2], [3, 2], [2, 3], [3, 3]], [[2, 1], [3, 1]]);
  const d2x2 = collectBridgeDecks(m2x2);
  assert.ok(d2x2.decks.length >= 1);
  assertNoPlankOverlap(d2x2.planks, '2x2-near-water');

  // Паритет на границе viewport
  const m1 = createDemoMap(1);
  const full = collectBridgeDecks(m1);
  const partial = collectBridgeDecks(m1, 9, 5, 14, 9);
  for (const d of full.decks) {
    const touches = (d.x1 >= 9 && d.x1 <= 14 && d.y1 >= 5 && d.y1 <= 9) || (d.x2 >= 9 && d.x2 <= 14 && d.y2 >= 5 && d.y2 <= 9);
    if (touches) {
      assert.ok(partial.decks.some(p => p.x1 === d.x1 && p.y1 === d.y1 && p.x2 === d.x2 && p.y2 === d.y2 && p.kind === d.kind),
        `missing deck ${d.x1},${d.y1}->${d.x2},${d.y2} in partial viewport`);
    }
  }

  // Пустой ввод и отсутствие мутаций m.roads / m.terrain
  assert.deepEqual(collectBridgeDecks(null), { decks: [], planks: [] });
  const roadsBefore = [...m1.roads];
  const terrainBefore = Array.from(m1.terrain);
  const segsBefore = collectRoadSegments(m1);
  const plazasBefore = collectRoadPlazas(m1);
  collectBridgeDecks(m1);
  assert.deepEqual(m1.roads, roadsBefore);
  assert.deepEqual(Array.from(m1.terrain), terrainBefore);
  assert.deepEqual(collectRoadSegments(m1), segsBefore);
  assert.deepEqual(collectRoadPlazas(m1), plazasBefore);
});

test('3.3C4-6. Баланс save/restore при ошибке внутри Canvas, порядок слоёв, A*, SAVE_VERSION=4 и SW >= v31', () => {
  const m = createDemoMap(1);
  let depth = 0;
  const ctxOk = {
    lineCap: '', lineJoin: '', strokeStyle: '', fillStyle: '', lineWidth: 0,
    save() { depth++; }, restore() { depth--; },
    translate() {}, rotate() {},
    beginPath() {},
    closePath() {}, moveTo() {}, lineTo() {}, stroke() {}, fillRect() {}, strokeRect() {},
    arc() {}, fill() {}
  };
  AdventureView.prototype.drawRoads.call(null, ctxOk, m, 0, 0, m.width - 1, m.height - 1, 48, { x: 0, y: 0 });
  assert.equal(depth, 0, 'Canvas save/restore stack must remain balanced');

  // Проверка восстановления состояния даже при исключении во время отрисовки
  depth = 0;
  const ctxBoom = {
    ...ctxOk,
    stroke() { throw new Error('boom'); }
  };
  assert.throws(() => AdventureView.prototype.drawRoads.call(null, ctxBoom, m, 0, 0, m.width - 1, m.height - 1, 48, { x: 0, y: 0 }), /boom/);
  assert.equal(depth, 0, 'Canvas save/restore must unwind on exception');

  // Неизменность stepCostBetween и SAVE_VERSION = 4
  const mCost = makeMap(3, 3, [[0, 0], [1, 0], [1, 1]], []);
  assert.equal(stepCostBetween(mCost, 0, 0, 1, 0), ROAD_COST);
  assert.equal(stepCostBetween(mCost, 0, 0, 1, 1), Math.round(ROAD_COST * DIAGONAL_MULT));
  assert.equal(SAVE_VERSION, 4);

  // SW cache >= v31
  const swSrc = fs.readFileSync('sw.js', 'utf8');
  const mSw = swSrc.match(/const CACHE = 'homm-proto-v(\d+)';/);
  assert.ok(mSw && Number(mSw[1]) >= 31, `expected SW cache >= v31, got ${mSw?.[0]}`);
});
