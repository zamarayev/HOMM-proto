import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createDemoMap } from '../src/data/mapgen.js';
import { createHero } from '../src/data/types.js';
import {
  AdventureView,
  computeDualVertexCurves,
  computeDualVertexShore,
  setPerfHook
} from '../src/render/adventure-view.js';

class MockPath2D {
  moveTo() {}
  lineTo() {}
  bezierCurveTo() {}
  quadraticCurveTo() {}
  rect() {}
  closePath() {}
}

function makeRecorderCtx() {
  const ops = [];
  let stack = 0;
  const ctx = {
    fillStyle: '', strokeStyle: '', lineWidth: 1, lineCap: 'butt', lineJoin: 'miter',
    globalAlpha: 1, globalCompositeOperation: 'source-over', font: '', textAlign: 'left', textBaseline: 'alphabetic',
    setTransform() {},
    save() { stack++; ops.push(['save']); },
    restore() { stack--; assert.ok(stack >= 0, 'restore underflow'); ops.push(['restore']); },
    beginPath() { ops.push(['beginPath']); },
    rect(x, y, w, h) { ops.push(['rect', x, y, w, h]); },
    moveTo(x, y) { ops.push(['moveTo', x, y]); },
    lineTo(x, y) { ops.push(['lineTo', x, y]); },
    bezierCurveTo(x1, y1, x2, y2, x, y) { ops.push(['bezierCurveTo', x1, y1, x2, y2, x, y]); },
    quadraticCurveTo(x1, y1, x, y) { ops.push(['quadraticCurveTo', x1, y1, x, y]); },
    closePath() { ops.push(['closePath']); },
    clip(rule) { ops.push(['clip', rule ?? 'nonzero']); },
    stroke() { ops.push(['stroke', this.strokeStyle, this.lineWidth, this.lineCap, this.lineJoin]); },
    fill() {}, fillRect() {}, strokeRect() {}, drawImage() {},
    arc() {}, ellipse() {}, translate() {}, scale() {}, rotate() {},
    setLineDash() {}, fillText() {}, measureText: t => ({ width: String(t).length * 7 })
  };
  return { ctx, ops, getStack: () => stack };
}

function refDrawShorelinesOld(view, c, m, x0, y0, x1, y1, T, cam) {
  const vxMin = Math.max(0, Math.floor(x0));
  const vxMax = Math.min(m.width, Math.ceil(x1) + 1);
  const vyMin = Math.max(0, Math.floor(y0));
  const vyMax = Math.min(m.height, Math.ceil(y1) + 1);
  const cxMin = Math.max(0, Math.floor(x0) - 1);
  const cxMax = Math.min(m.width - 1, Math.ceil(x1) + 1);
  const cyMin = Math.max(0, Math.floor(y0) - 1);
  const cyMax = Math.min(m.height - 1, Math.ceil(y1) + 1);
  let hasCurves = false;

  c.save();
  c.beginPath();
  c.rect(-cam.x, -cam.y, m.width * T, m.height * T);
  for (let cy = cyMin; cy <= cyMax; cy++) {
    for (let cx = cxMin; cx <= cxMax; cx++) {
      const cell = view.getCellTransitions(m, cx, cy);
      if (cell.shoreState === 'water' || cell.shoreLandPolys.length === 0) continue;
      for (let p = 0; p < cell.shoreLandPolys.length; p++) {
        const poly = cell.shoreLandPolys[p];
        if (poly.length < 3) continue;
        c.moveTo((cx + poly[0][0]) * T - cam.x, (cy + poly[0][1]) * T - cam.y);
        for (let k = 1; k < poly.length; k++) {
          c.lineTo((cx + poly[k][0]) * T - cam.x, (cy + poly[k][1]) * T - cam.y);
        }
        c.closePath();
      }
    }
  }
  c.clip('evenodd');
  c.beginPath();
  for (let vy = vyMin; vy <= vyMax; vy++) {
    for (let vx = vxMin; vx <= vxMax; vx++) {
      const dv = computeDualVertexShore(m, vx, vy);
      if (dv.curves.length === 0) continue;
      hasCurves = true;
      const bx = vx * T - cam.x;
      const by = vy * T - cam.y;
      for (let k = 0; k < dv.curves.length; k++) {
        const cv = dv.curves[k];
        c.moveTo(bx + cv.p0[0] * T, by + cv.p0[1] * T);
        if (cv.kind === 'Q') {
          c.quadraticCurveTo(bx + cv.p1[0] * T, by + cv.p1[1] * T, bx + cv.p2[0] * T, by + cv.p2[1] * T);
        } else {
          c.bezierCurveTo(
            bx + cv.p1[0] * T, by + cv.p1[1] * T,
            bx + cv.p2[0] * T, by + cv.p2[1] * T,
            bx + cv.p3[0] * T, by + cv.p3[1] * T
          );
        }
      }
    }
  }
  if (hasCurves) {
    c.lineCap = 'round';
    c.lineJoin = 'round';
    c.strokeStyle = 'rgba(126, 192, 214, 0.28)';
    c.lineWidth = Math.max(1.2, 0.08 * T);
    c.stroke();
    c.strokeStyle = 'rgba(214, 242, 252, 0.24)';
    c.lineWidth = Math.max(0.8, 0.036 * T);
    c.stroke();
  }
  c.restore();
}

function withViewEnv(fn) {
  const saved = {
    Path2D: globalThis.Path2D,
    window: globalThis.window,
    document: globalThis.document,
    raf: globalThis.requestAnimationFrame,
    caf: globalThis.cancelAnimationFrame,
    mm: globalThis.matchMedia
  };
  globalThis.Path2D = MockPath2D;
  globalThis.window = { devicePixelRatio: 2 };
  globalThis.document = { hidden: false, addEventListener() {}, removeEventListener() {} };
  globalThis.matchMedia = () => ({ matches: false });
  globalThis.requestAnimationFrame = () => 1;
  globalThis.cancelAnimationFrame = () => {};
  try {
    fn();
  } finally {
    setPerfHook(null);
    globalThis.Path2D = saved.Path2D;
    globalThis.window = saved.window;
    globalThis.document = saved.document;
    globalThis.requestAnimationFrame = saved.raf;
    globalThis.cancelAnimationFrame = saved.caf;
    globalThis.matchMedia = saved.mm;
  }
}

function makeView(map, ctx) {
  const st = { map, heroes: [createHero({ id: 'h1', name: 'Орин', x: 1, y: 1 })], towns: [] };
  const cv = {
    clientWidth: 390, clientHeight: 700, width: 390, height: 700, hidden: false, style: {},
    getContext: () => ctx, addEventListener() {}, removeEventListener() {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 390, height: 700 }), setPointerCapture() {}
  };
  return new AdventureView(cv, () => st);
}

test('3.3B2-Fix: computeDualVertexCurves совпадает с computeDualVertexShore для всех 16 состояний bits 0..15', () => {
  for (let bits = 0; bits < 16; bits++) {
    const tl = (bits & 8) ? 0 : 6;
    const tr = (bits & 4) ? 0 : 6;
    const br = (bits & 2) ? 0 : 6;
    const bl = (bits & 1) ? 0 : 6;
    const m = { width: 4, height: 4, terrain: new Uint8Array(16).fill(0) };
    m.terrain[1 * 4 + 1] = tl;
    m.terrain[1 * 4 + 2] = tr;
    m.terrain[2 * 4 + 2] = br;
    m.terrain[2 * 4 + 1] = bl;

    const full = computeDualVertexShore(m, 2, 2);
    const only = computeDualVertexCurves(m, 2, 2);
    assert.equal(full.bits, bits);
    assert.deepEqual([...only], full.curves, `curve mismatch for bits=${bits}`);
    if (bits === 0 || bits === 15) {
      assert.equal(only.length, 0);
      assert.ok(Object.isFrozen(only));
    }
  }
  assert.equal(computeDualVertexCurves(null, 1, 1).length, 0);
  assert.equal(computeDualVertexCurves({ width: 2, height: 2, terrain: null }, 1, 1).length, 0);
});

test('3.3B2-Fix: fast-path полностью пропускает save/clip/beginPath/restore/getCellTransitions без береговых кривых', () => {
  withViewEnv(() => {
    for (const fillTid of [0, 6]) {
      const m = { width: 12, height: 12, terrain: new Uint8Array(144).fill(fillTid) };
      const rec = makeRecorderCtx();
      const view = makeView(m, rec.ctx);
      let cellTransitionCalls = 0;
      const origGet = view.getCellTransitions.bind(view);
      view.getCellTransitions = (...args) => { cellTransitionCalls++; return origGet(...args); };

      let visibleVerticesCalls = 0;
      let visibleVerticesTotal = 0;
      let vertexComputes = 0;
      setPerfHook({
        recordVisibleVertices(n) { visibleVerticesCalls++; visibleVerticesTotal += n; },
        recordShoreVertex() { vertexComputes++; },
        recordTransitionCache() {},
        recordRafRequest() {}, recordRafExecuted() {}, recordAmbientCallback() {}
      });

      rec.ops.length = 0;
      view.drawShorelines(rec.ctx, m, 1, 1, 9, 9, 48, { x: 0, y: 0 });
      assert.equal(rec.ops.length, 0, `expected 0 canvas ops for fillTid=${fillTid}`);
      assert.equal(rec.getStack(), 0);
      assert.equal(cellTransitionCalls, 0);
      assert.equal(visibleVerticesCalls, 1);
      assert.ok(visibleVerticesTotal > 0);
      assert.equal(vertexComputes, visibleVerticesTotal);

      // Повторный вызов полностью попадает в _shoreVertexCache
      vertexComputes = 0;
      view.drawShorelines(rec.ctx, m, 1, 1, 9, 9, 48, { x: 0, y: 0 });
      assert.equal(vertexComputes, 0);
      assert.equal(rec.ops.length, 0);
      view.destroy();
    }

    // Проверка fast-path на чистой области суши реальной demo-карты (3,3)
    const demo = createDemoMap(7);
    const rec = makeRecorderCtx();
    const view = makeView(demo, rec.ctx);
    view.centerOn(3, 3);
    const x0 = view.cam.x / view.tile;
    const y0 = view.cam.y / view.tile;
    const x1 = (view.cam.x + view.w) / view.tile;
    const y1 = (view.cam.y + view.h) / view.tile;
    let cellTransitionCalls = 0;
    const origGet = view.getCellTransitions.bind(view);
    view.getCellTransitions = (...args) => { cellTransitionCalls++; return origGet(...args); };
    rec.ops.length = 0;
    view.drawShorelines(rec.ctx, demo, x0, y0, x1, y1, view.tile, view.cam);
    assert.equal(rec.ops.length, 0);
    assert.equal(cellTransitionCalls, 0);
    assert.equal(rec.getStack(), 0);
    view.destroy();
  });
});

test('3.3B2-Fix: evenodd-маска и исходные береговые stroke сохраняют эталон; пена добавляется одним пакетным проходом (LAKE/SNOW/остров/пролив)', () => {
  withViewEnv(() => {
    const demo = createDemoMap(7);
    const recNew = makeRecorderCtx();
    const recRef = makeRecorderCtx();
    const viewNew = makeView(demo, recNew.ctx);
    const viewRef = makeView(demo, recRef.ctx);

    for (const [cx, cy] of [[14, 10], [24, 16]]) {
      viewNew.centerOn(cx, cy);
      viewRef.centerOn(cx, cy);
      const x0 = viewNew.cam.x / viewNew.tile;
      const y0 = viewNew.cam.y / viewNew.tile;
      const x1 = (viewNew.cam.x + viewNew.w) / viewNew.tile;
      const y1 = (viewNew.cam.y + viewNew.h) / viewNew.tile;
      recNew.ops.length = 0;
      recRef.ops.length = 0;
      viewNew.drawShorelines(recNew.ctx, demo, x0, y0, x1, y1, viewNew.tile, viewNew.cam);
      refDrawShorelinesOld(viewRef, recRef.ctx, demo, x0, y0, x1, y1, viewRef.tile, viewRef.cam);
      assert.deepEqual(recNew.ops.slice(0, recRef.ops.length - 1), recRef.ops.slice(0, -1), `base shoreline mismatch at (${cx},${cy})`);
      const foamOps = recNew.ops.slice(recRef.ops.length - 1, -1);
      assert.ok(foamOps.length >= 1);
      assert.ok(foamOps.every(op => ['beginPath', 'moveTo', 'lineTo', 'stroke'].includes(op[0])));
      assert.ok(foamOps.filter(op => op[0] === 'stroke').length <= 1, 'foam must be rendered in at most one batched stroke');
      assert.equal(recNew.getStack(), 0);
      assert.ok(recNew.ops.some(op => op[0] === 'clip' && op[1] === 'evenodd'));
      assert.ok(recNew.ops.filter(op => op[0] === 'stroke').length <= 3);
    }

    // Остров, бухта, канал и диагональные перемычки (bits = 5, 10)
    const complex = {
      width: 8, height: 8,
      terrain: new Uint8Array([
        6,6,6,6,6,6,6,6,
        6,0,0,6,0,6,0,6,
        6,0,6,0,0,0,6,6,
        6,0,0,0,6,0,0,6,
        6,6,6,0,6,0,6,6,
        6,0,6,0,0,0,0,6,
        6,6,6,6,6,6,6,6,
        6,6,6,6,6,6,6,6
      ])
    };
    recNew.ops.length = 0;
    recRef.ops.length = 0;
    viewNew.drawShorelines(recNew.ctx, complex, 0, 0, 7, 7, 48, { x: 0, y: 0 });
    refDrawShorelinesOld(viewRef, recRef.ctx, complex, 0, 0, 7, 7, 48, { x: 0, y: 0 });
    assert.deepEqual(recNew.ops.slice(0, recRef.ops.length - 1), recRef.ops.slice(0, -1));
    assert.equal(recNew.ops.at(-1)[0], 'restore');
    assert.ok(recNew.ops.slice(recRef.ops.length - 1, -1).filter(op => op[0] === 'stroke').length <= 1);

    // Проверка крошечного масштаба T <= 1.2 (где чисто сухопутные клетки входят в глобальную evenodd-маску)
    recNew.ops.length = 0;
    recRef.ops.length = 0;
    viewNew.drawShorelines(recNew.ctx, complex, 0, 0, 7, 7, 1, { x: 0, y: 0 });
    refDrawShorelinesOld(viewRef, recRef.ctx, complex, 0, 0, 7, 7, 1, { x: 0, y: 0 });
    assert.deepEqual(recNew.ops.slice(0, recRef.ops.length - 1), recRef.ops.slice(0, -1));
    assert.equal(recNew.ops.at(-1)[0], 'restore');
    assert.ok(recNew.ops.slice(recRef.ops.length - 1, -1).filter(op => op[0] === 'stroke').length <= 1);

    viewNew.destroy();
    viewRef.destroy();
  });
});

test('3.3B2-Fix: _shoreVertexCache инвалидируется по 4 соседям, не сбрасывается от дальних клеток и ограничен (w+1)*(h+1)', () => {
  withViewEnv(() => {
    const m = { width: 6, height: 6, terrain: new Uint8Array(36).fill(0) };
    const rec = makeRecorderCtx();
    const view = makeView(m, rec.ctx);
    let vertexComputes = 0;
    setPerfHook({
      recordVisibleVertices() {},
      recordShoreVertex() { vertexComputes++; },
      recordTransitionCache() {},
      recordRafRequest() {}, recordRafExecuted() {}, recordAmbientCallback() {}
    });

    // Первое обращение — промах
    const c0 = view.getDualVertexCurves(m, 3, 3);
    assert.equal(vertexComputes, 1);
    assert.equal(c0.length, 0);
    // Повторное — попадание
    const c1 = view.getDualVertexCurves(m, 3, 3);
    assert.equal(vertexComputes, 1);
    assert.equal(c1, c0);

    // Изменение дальней клетки не инвалидирует вершину (3,3)
    m.terrain[0] = 6;
    const cFar = view.getDualVertexCurves(m, 3, 3);
    assert.equal(vertexComputes, 1);
    assert.equal(cFar, c0);

    // Изменение каждой из 4 смежных клеток (вода↔суша) инвалидирует (3,3)
    const neighbors = [[2, 2], [3, 2], [3, 3], [2, 3]];
    for (const [nx, ny] of neighbors) {
      const before = vertexComputes;
      m.terrain[ny * m.width + nx] = 6;
      const after = view.getDualVertexCurves(m, 3, 3);
      assert.equal(vertexComputes, before + 1, `neighbor (${nx},${ny}) did not invalidate vertex (3,3)`);
      assert.ok(after.length > 0);
      m.terrain[ny * m.width + nx] = 0;
      const restored = view.getDualVertexCurves(m, 3, 3);
      assert.equal(vertexComputes, before + 2);
      assert.equal(restored.length, 0);
    }

    // Граничные вершины и верхняя граница размера кэша
    for (let vy = 0; vy <= m.height; vy++) {
      for (let vx = 0; vx <= m.width; vx++) {
        view.getDualVertexCurves(m, vx, vy);
      }
    }
    assert.equal(view._shoreVertexCache.size, (m.width + 1) * (m.height + 1));

    // Координаты вне границ и нецелые не засоряют кэш
    view.getDualVertexCurves(m, -1, 0);
    view.getDualVertexCurves(m, m.width + 1, 0);
    view.getDualVertexCurves(m, 1.5, 2);
    assert.equal(view._shoreVertexCache.size, (m.width + 1) * (m.height + 1));

    // Смена terrain-буфера сбрасывает кэш
    m.terrain = new Uint8Array(36).fill(0);
    view.getDualVertexCurves(m, 0, 0);
    assert.equal(view._shoreVertexCache.size, 1);

    // Смена объекта карты сбрасывает кэш
    const m2 = { width: 6, height: 6, terrain: new Uint8Array(36).fill(6) };
    view.getDualVertexCurves(m2, 1, 1);
    assert.equal(view._shoreVertexCache.size, 1);

    // invalidateTerrainCache() / destroy() очищают кэш
    view.invalidateTerrainCache();
    assert.equal(view._shoreVertexCache.size, 0);
    view.getDualVertexCurves(m2, 2, 2);
    assert.equal(view._shoreVertexCache.size, 1);
    view.destroy();
    assert.equal(view._shoreVertexCache.size, 0);
  });
});

test('3.3B2-Fix: drawShorelines не вызывает computeDualVertexShore напрямую и sw.js использует homm-proto-v28', () => {
  const viewSrc = fs.readFileSync('src/render/adventure-view.js', 'utf8');
  const start = viewSrc.indexOf('drawShorelines(c, m, x0, y0, x1, y1, T, cam)');
  assert.ok(start >= 0);
  const body = viewSrc.slice(start, viewSrc.indexOf('drawTacticalGrid(', start));
  assert.ok(!body.includes('computeDualVertexShore('));
  assert.ok(body.includes('this.getDualVertexCurves('));
  assert.ok(body.includes('computeDualVertexCurves('));

  const swSrc = fs.readFileSync('sw.js', 'utf8');
  const mCache = swSrc.match(/const CACHE = 'homm-proto-v(\d+)';/);
  assert.ok(mCache && Number(mCache[1]) >= 28, 'expected SW cache version >= homm-proto-v28');
});
