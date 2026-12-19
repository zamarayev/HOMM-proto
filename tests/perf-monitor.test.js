import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PERF_MODES,
  computeStats,
  createPerfMonitor,
  createRingBuffer,
  initPerfDiagnostics,
  isPerfEnabled
} from '../src/render/perf-monitor.js';
import { AdventureView, setPerfHook } from '../src/render/adventure-view.js';
import { createDemoMap } from '../src/data/mapgen.js';
import { createHero } from '../src/data/types.js';

class MockPath2D {
  moveTo() {}
  lineTo() {}
  bezierCurveTo() {}
  quadraticCurveTo() {}
  rect() {}
  closePath() {}
}

function createMockCtx() {
  const noop = () => {};
  return {
    fillStyle: '', strokeStyle: '', lineWidth: 1, lineCap: 'butt', lineJoin: 'miter',
    globalAlpha: 1, globalCompositeOperation: 'source-over', font: '', textAlign: 'left', textBaseline: 'alphabetic',
    setTransform: noop, save: noop, restore: noop, beginPath: noop, clip: noop,
    stroke: noop, fill: noop, fillRect: noop, strokeRect: noop, drawImage: noop,
    moveTo: noop, lineTo: noop, bezierCurveTo: noop, quadraticCurveTo: noop, rect: noop,
    arc: noop, ellipse: noop, closePath: noop, translate: noop, scale: noop, rotate: noop,
    setLineDash: noop, fillText: noop,
    measureText: (t) => ({ width: String(t).length * 7 })
  };
}

function createCanvasMock(w = 390, h = 700) {
  const ctx = createMockCtx();
  return {
    clientWidth: w,
    clientHeight: h,
    width: w,
    height: h,
    hidden: false,
    style: {},
    getContext: () => ctx,
    addEventListener() {},
    removeEventListener() {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width: w, height: h }),
    setPointerCapture() {}
  };
}

test('1. Диагностика выключена по умолчанию и включается только через ?perf=1', () => {
  assert.equal(isPerfEnabled(''), false);
  assert.equal(isPerfEnabled('?debug=1'), false);
  assert.equal(isPerfEnabled('?tune=1'), false);
  assert.equal(isPerfEnabled('?perf=0'), false);
  assert.equal(isPerfEnabled('?perf=true'), false);
  assert.equal(isPerfEnabled('?perf=1'), true);
  assert.equal(isPerfEnabled('?debug=1&perf=1'), true);

  const savedLoc = globalThis.location;
  try {
    globalThis.location = /** @type {any} */ ({ search: '' });
    assert.equal(isPerfEnabled(), false);
    assert.equal(initPerfDiagnostics({ view: null }), null);
  } finally {
    globalThis.location = savedLoc;
  }
});

test('2. computeStats корректно вычисляет avg, p95 и max', () => {
  assert.deepEqual(computeStats([]), { count: 0, avg: 0, p95: 0, max: 0 });
  const vals = Array.from({ length: 20 }, (_, i) => i + 1); // 1..20
  const st = computeStats(vals);
  assert.equal(st.count, 20);
  assert.equal(st.avg, 10.5);
  assert.equal(st.p95, 19);
  assert.equal(st.max, 20);
  // Исходный массив не мутирован
  assert.equal(vals[0], 1);
  assert.equal(vals[19], 20);
});

test('3. Ограниченный кольцевой буфер не растёт бесконечно', () => {
  const buf = createRingBuffer(5);
  for (let i = 1; i <= 12; i++) buf.push(i);
  assert.equal(buf.capacity, 5);
  assert.equal(buf.length, 5);
  assert.deepEqual(buf.toArray(), [8, 9, 10, 11, 12]);
  buf.push(-5);
  buf.push(Number.NaN);
  assert.deepEqual(buf.toArray(), [8, 9, 10, 11, 12]);
  buf.clear();
  assert.equal(buf.length, 0);
  assert.deepEqual(buf.toArray(), []);
});

test('4. Подсчёт FPS, frameTime, drawTime, scheduler и разделение режимов в отчёте', () => {
  let fakeNow = 1000;
  const mon = createPerfMonitor({ sampleLimit: 10, nowFn: () => fakeNow, uiThrottleMs: 0 });

  // Режим idle
  mon.setMode('idle');
  mon.recordRafRequest();
  mon.recordRafExecuted();
  mon.endFrame(1000, 4, { visibleTiles: 40 });
  mon.recordAmbientCallback();
  mon.endFrame(1100, 6, { visibleTiles: 40 }); // 100ms interval -> 10 FPS

  // Режим water
  mon.setMode('water');
  mon.endFrame(2000, 10, { visibleTiles: 60, visibleWaterTiles: 25 });
  mon.endFrame(2020, 12, { visibleTiles: 60, visibleWaterTiles: 25 }); // 20ms interval -> 50 FPS
  mon.endFrame(2040, 14, { visibleTiles: 60, visibleWaterTiles: 25 }); // 20ms interval -> 50 FPS

  const waterSnap = mon.getSnapshot();
  assert.equal(waterSnap.mode, 'water');
  assert.equal(waterSnap.framesRendered, 3);
  assert.equal(waterSnap.frameTimeMs.avg, 20);
  assert.equal(waterSnap.fps.avg, 50);
  assert.equal(waterSnap.drawTimeMs.avg, 12);
  assert.equal(waterSnap.drawTimeMs.max, 14);
  assert.equal(waterSnap.viewport.visibleWaterTiles, 25);

  // Сериализация отчёта содержит все 6 режимов и раздельные данные
  const report = mon.buildReport();
  const parsed = JSON.parse(JSON.stringify(report));
  assert.equal(parsed.schema, 'homm-proto-perf-report-v1');
  for (const m of PERF_MODES) assert.ok(m in parsed.modes);
  assert.equal(parsed.modes.idle.framesRendered, 2);
  assert.equal(parsed.modes.idle.fps.avg, 10);
  assert.equal(parsed.modes.idle.scheduler.rafRequested, 1);
  assert.equal(parsed.modes.idle.scheduler.rafExecuted, 1);
  assert.equal(parsed.modes.idle.scheduler.ambientCallbacks, 1);
  assert.equal(parsed.modes.water.framesRendered, 3);
  assert.equal(parsed.modes.land.framesRendered, 0);
  mon.destroy();
});

test('5. Агрегация подсистем и реальная интеграция с AdventureView + shore geometry', () => {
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
    const map = createDemoMap(7);
    const st = { map, heroes: [createHero({ id: 'h1', name: 'Орин', x: 5, y: 5 })], towns: [] };
    const cv = createCanvasMock(390, 700);
    const view = new AdventureView(cv, () => st);

    const mon = createPerfMonitor({ sampleLimit: 32, uiThrottleMs: 0 });
    view.attachPerf(mon);
    view.centerOn(Math.floor(map.width / 2), Math.floor(map.height / 2));

    // Первый кадр (прогрев кэша переходов)
    view.draw(1000);
    // Второй кадр (попадание в кэш переходов, но drawShorelines снова вызывает computeDualVertexShore)
    view.draw(1050);

    const snap = mon.getSnapshot();
    assert.equal(snap.framesRendered, 2);
    assert.ok(snap.viewport.visibleTiles > 0);
    assert.ok(snap.shore.dualVertexCalls > 0);
    assert.ok(snap.shore.waterLandClipCalls > 0);
    assert.ok(snap.shore.visibleVertices > 0);
    assert.ok(snap.shore.transitionCacheHits > 0);
    assert.ok(snap.shore.transitionCacheMisses > 0);
    assert.equal(snap.subsystems.terrain.calls, 2);
    assert.equal(snap.subsystems.shorelineDraw.calls, 2);
    assert.equal(snap.subsystems.grid.calls, 2);
    assert.equal(snap.subsystems.roads.calls, 2);
    assert.equal(snap.subsystems.objects.calls, 2);
    assert.equal(snap.subsystems.heroes.calls, 2);
    assert.equal(snap.viewport.dpr, 2);
    assert.equal(snap.viewport.canvasWidth, 780);
    assert.equal(snap.viewport.canvasHeight, 1400);

    view.destroy();
    mon.destroy();
  } finally {
    setPerfHook(null);
    globalThis.Path2D = saved.Path2D;
    globalThis.window = saved.window;
    globalThis.document = saved.document;
    globalThis.requestAnimationFrame = saved.raf;
    globalThis.cancelAnimationFrame = saved.caf;
    globalThis.matchMedia = saved.mm;
  }
});

test('6. В обычном режиме без ?perf=1 нет лишних вызовов performance.now() в draw()', () => {
  const saved = {
    Path2D: globalThis.Path2D,
    window: globalThis.window,
    document: globalThis.document,
    raf: globalThis.requestAnimationFrame,
    caf: globalThis.cancelAnimationFrame,
    mm: globalThis.matchMedia,
    perfNow: performance.now
  };
  let perfNowCalls = 0;
  globalThis.Path2D = MockPath2D;
  globalThis.window = { devicePixelRatio: 1 };
  globalThis.document = { hidden: false, addEventListener() {}, removeEventListener() {} };
  globalThis.matchMedia = () => ({ matches: false });
  globalThis.requestAnimationFrame = () => 1;
  globalThis.cancelAnimationFrame = () => {};
  performance.now = () => {
    perfNowCalls++;
    return 1000;
  };

  try {
    const map = createDemoMap(7);
    const st = { map, heroes: [createHero({ id: 'h1', name: 'Орин', x: 5, y: 5 })], towns: [] };
    const view = new AdventureView(createCanvasMock(390, 700), () => st);
    assert.equal(view._perf, null);

    perfNowCalls = 0;
    view.draw(1000);
    assert.equal(perfNowCalls, 0);
    view.destroy();
  } finally {
    setPerfHook(null);
    performance.now = saved.perfNow;
    globalThis.Path2D = saved.Path2D;
    globalThis.window = saved.window;
    globalThis.document = saved.document;
    globalThis.requestAnimationFrame = saved.raf;
    globalThis.cancelAnimationFrame = saved.caf;
    globalThis.matchMedia = saved.mm;
  }
});

test('7. Корректная очистка сессионных таймеров и слушателей при destroy()', () => {
  const savedSet = globalThis.setTimeout;
  const savedClear = globalThis.clearTimeout;
  const activeTimers = new Set();
  let nextId = 1;
  globalThis.setTimeout = (cb, ms) => {
    const id = nextId++;
    activeTimers.add(id);
    return id;
  };
  globalThis.clearTimeout = (id) => {
    activeTimers.delete(id);
  };

  try {
    let snapshots = 0;
    const mon = createPerfMonitor({
      uiThrottleMs: 0,
      onSnapshot: () => { snapshots++; }
    });
    mon.startSession('camera', 10);
    assert.equal(mon.recording, true);
    assert.equal(activeTimers.size, 1);
    const countBeforeDestroy = snapshots;

    mon.destroy();
    assert.equal(mon.recording, false);
    assert.equal(activeTimers.size, 0);
    mon.endFrame(2000, 5);
    assert.equal(snapshots, countBeforeDestroy);
  } finally {
    globalThis.setTimeout = savedSet;
    globalThis.clearTimeout = savedClear;
  }
});

test('8. Завершённая сессия замораживает бакет и не завышает drawsPerSec относительно fps.avg', () => {
  const savedSet = globalThis.setTimeout;
  const savedClear = globalThis.clearTimeout;
  let fakeNow = 1000;
  /** @type {Array<() => void>} */
  const cbs = [];
  globalThis.setTimeout = (cb) => { cbs.push(cb); return cbs.length; };
  globalThis.clearTimeout = () => {};

  try {
    const mon = createPerfMonitor({ sampleLimit: 240, nowFn: () => fakeNow, uiThrottleMs: 0 });
    mon.startSession('idle', 10);

    // 100 кадров за 10 с (интервал 100 мс => ~10 FPS и ~10 draw/s)
    for (let i = 0; i < 100; i++) {
      fakeNow = 1000 + i * 100;
      mon.recordRafRequest();
      mon.recordRafExecuted();
      mon.recordSubsystem('terrain', 5);
      mon.endFrame(fakeNow, 6);
    }

    // Таймер 10с срабатывает
    fakeNow = 11000;
    cbs[0]();
    const afterStop = mon.getSnapshot();
    assert.equal(afterStop.recording, false);
    assert.equal(afterStop.framesRendered, 100);
    assert.equal(afterStop.fps.avg, 10);
    assert.equal(afterStop.drawsPerSec, 10);

    // Дополнительные кадры после остановки не должны попадать в завершённый бакет
    for (let i = 0; i < 85; i++) {
      fakeNow = 10100 + i * 100;
      mon.recordRafRequest();
      mon.recordRafExecuted();
      mon.recordAmbientCallback();
      mon.recordSubsystem('terrain', 9);
      mon.endFrame(fakeNow, 12);
    }
    const afterWait = mon.getSnapshot();
    assert.equal(afterWait.framesRendered, 100);
    assert.equal(afterWait.drawsPerSec, 10);
    assert.equal(afterWait.fps.avg, 10);
    assert.equal(afterWait.scheduler.rafExecuted, 100);
    assert.equal(afterWait.scheduler.ambientCallbacks, 0);
    assert.equal(afterWait.subsystems.terrain.calls, 100);

    // resetMode размораживает бакет для пассивного live-режима
    mon.resetMode('idle');
    mon.endFrame(20000, 4);
    mon.endFrame(20050, 4);
    const liveSnap = mon.getSnapshot();
    assert.equal(liveSnap.framesRendered, 2);
    assert.equal(liveSnap.fps.avg, 20);

    mon.destroy();
  } finally {
    globalThis.setTimeout = savedSet;
    globalThis.clearTimeout = savedClear;
  }
});

