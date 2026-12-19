import test from 'node:test';
import assert from 'node:assert/strict';
import { AdventureView } from '../src/render/adventure-view.js';
import { GameModeMachine, MODES } from '../src/core/state-machine.js';
import { createHero, createTileMap } from '../src/data/types.js';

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

function createCanvasMock({ w = 390, h = 700, hidden = false } = {}) {
  const listeners = new Map();
  const ctx = createMockCtx();
  return {
    clientWidth: w,
    clientHeight: h,
    width: w,
    height: h,
    hidden,
    style: {},
    listeners,
    getContext: () => ctx,
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const list = listeners.get(type);
      if (!list) return;
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    },
    emit(type, ev) {
      for (const fn of [...(listeners.get(type) ?? [])]) fn(ev);
    },
    getBoundingClientRect() {
      return { left: 0, top: 0, width: this.clientWidth, height: this.clientHeight };
    },
    setPointerCapture() {}
  };
}

/**
 * Запускает тест с изолированным детерминированным окружением RAF, setTimeout и document.
 */
function withMockEnv(fn, { reducedMotion = false, initialNow = 1000, docHidden = false } = {}) {
  const saved = {
    Path2D: globalThis.Path2D,
    requestAnimationFrame: globalThis.requestAnimationFrame,
    cancelAnimationFrame: globalThis.cancelAnimationFrame,
    setTimeout: globalThis.setTimeout,
    clearTimeout: globalThis.clearTimeout,
    matchMedia: globalThis.matchMedia,
    window: globalThis.window,
    document: globalThis.document,
    perfNow: performance.now
  };

  let now = initialNow;
  let nextId = 1;
  const rafs = new Map();
  const timers = new Map();
  const docListeners = new Map();
  let rafScheduleCalls = 0;

  const doc = {
    hidden: docHidden,
    addEventListener(type, cb) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(cb);
    },
    removeEventListener(type, cb) {
      const list = docListeners.get(type);
      if (!list) return;
      const idx = list.indexOf(cb);
      if (idx >= 0) list.splice(idx, 1);
    },
    emit(type) {
      for (const cb of [...(docListeners.get(type) ?? [])]) cb();
    }
  };

  globalThis.Path2D = MockPath2D;
  globalThis.window = { devicePixelRatio: 1 };
  globalThis.document = doc;
  globalThis.matchMedia = () => ({ matches: reducedMotion });
  performance.now = () => now;

  globalThis.requestAnimationFrame = (cb) => {
    rafScheduleCalls++;
    const id = nextId++;
    rafs.set(id, cb);
    return id;
  };
  globalThis.cancelAnimationFrame = (id) => {
    rafs.delete(id);
  };
  globalThis.setTimeout = (cb, delay = 0) => {
    const id = nextId++;
    timers.set(id, { cb, at: now + Math.max(0, delay) });
    return id;
  };
  globalThis.clearTimeout = (id) => {
    timers.delete(id);
  };

  const stepRaf = (dt = 16) => {
    now += dt;
    const entries = [...rafs.entries()];
    rafs.clear();
    for (const [, cb] of entries) cb(now);
    return entries.length;
  };

  const advanceTime = (ms) => {
    const target = now + ms;
    while (true) {
      let nextTimerId = null;
      let nextAt = Infinity;
      for (const [id, t] of timers.entries()) {
        if (t.at <= target && t.at < nextAt) {
          nextAt = t.at;
          nextTimerId = id;
        }
      }
      if (nextTimerId !== null) {
        now = Math.max(now, nextAt);
        const t = timers.get(nextTimerId);
        timers.delete(nextTimerId);
        t.cb();
      } else {
        now = target;
      }
      if (rafs.size > 0) {
        const entries = [...rafs.entries()];
        rafs.clear();
        for (const [, cb] of entries) cb(now);
      } else if (nextTimerId === null) {
        break;
      }
    }
  };

  const env = {
    get now() { return now; },
    set now(v) { now = v; },
    rafs,
    timers,
    doc,
    get rafScheduleCalls() { return rafScheduleCalls; },
    resetRafCalls() { rafScheduleCalls = 0; },
    stepRaf,
    advanceTime
  };

  try {
    return fn(env);
  } finally {
    globalThis.Path2D = saved.Path2D;
    globalThis.requestAnimationFrame = saved.requestAnimationFrame;
    globalThis.cancelAnimationFrame = saved.cancelAnimationFrame;
    globalThis.setTimeout = saved.setTimeout;
    globalThis.clearTimeout = saved.clearTimeout;
    globalThis.matchMedia = saved.matchMedia;
    globalThis.window = saved.window;
    globalThis.document = saved.document;
    performance.now = saved.perfNow;
  }
}

function makeDryState({ w = 12, h = 12, objects = [] } = {}) {
  const map = createTileMap(w, h, 0);
  map.objects = objects;
  return {
    map,
    heroes: [createHero({ id: 'h1', name: 'Орин', x: 2, y: 2 })],
    towns: []
  };
}

function instrumentDraw(view) {
  let count = 0;
  const orig = view.draw.bind(view);
  view.draw = function instrumentedDraw(now) {
    count++;
    return orig(now);
  };
  return {
    get count() { return count; },
    reset() { count = 0; }
  };
}

test('1. В состоянии покоя нет бесконечного RAF-цикла', () => {
  withMockEnv((env) => {
    const cv = createCanvasMock();
    const st = makeDryState();
    const view = new AdventureView(cv, () => st);
    const spy = instrumentDraw(view);

    // Первый кадр инициализации рисуется по RAF, затем цикл полностью останавливается
    assert.equal(env.rafs.size, 1);
    env.stepRaf(16);
    assert.equal(spy.count, 1);
    assert.equal(env.rafs.size, 0);
    assert.equal(env.timers.size, 0);

    spy.reset();
    env.advanceTime(2000);
    assert.equal(spy.count, 0);
    assert.equal(env.rafs.size, 0);
    assert.equal(env.timers.size, 0);
    view.destroy();
  });
});

test('2. Несколько быстрых событий объединяются в один запланированный кадр', () => {
  withMockEnv((env) => {
    const cv = createCanvasMock();
    const st = makeDryState();
    const view = new AdventureView(cv, () => st);
    env.stepRaf(16);
    const spy = instrumentDraw(view);
    env.resetRafCalls();

    view.centerOn(5, 5);
    view.setSelection({ type: 'hero', id: 'h1' });
    view.setPath({ tiles: [{ x: 3, y: 2 }] }, 1);
    view.setHeroFacing(-1);

    assert.equal(env.rafScheduleCalls, 1);
    assert.equal(env.rafs.size, 1);
    assert.equal(spy.count, 0);

    env.stepRaf(16);
    assert.equal(spy.count, 1);
    assert.equal(env.rafs.size, 0);
    view.destroy();
  });
});

test('3. Изменение состояния вызывает перерисовку (камера, зум, drag, путь, выделение, requestFrame)', () => {
  withMockEnv((env) => {
    const cv = createCanvasMock();
    const st = makeDryState({ w: 20, h: 20 });
    const view = new AdventureView(cv, () => st);
    env.stepRaf(16);
    const spy = instrumentDraw(view);

    view.centerOn(10, 10);
    assert.equal(env.stepRaf(), 1);
    assert.equal(spy.count, 1);

    view.setZoomAt(72, 100, 100);
    assert.equal(env.stepRaf(), 1);
    assert.equal(spy.count, 2);

    cv.emit('pointerdown', { pointerId: 1, clientX: 50, clientY: 50 });
    cv.emit('pointermove', { pointerId: 1, clientX: 80, clientY: 90 });
    cv.emit('pointerup', { pointerId: 1, clientX: 80, clientY: 90, type: 'pointerup' });
    assert.equal(env.stepRaf(), 1);
    assert.equal(spy.count, 3);

    view.requestFrame();
    assert.equal(env.stepRaf(), 1);
    assert.equal(spy.count, 4);

    assert.equal(env.rafs.size, 0);
    view.destroy();
  });
});

test('4 и 7. При cv.hidden === true draw() не вызывается, после возвращения рисуется первый кадр', () => {
  withMockEnv((env) => {
    const cv = createCanvasMock({ hidden: false });
    const st = makeDryState();
    const view = new AdventureView(cv, () => st);
    env.stepRaf(16);
    const spy = instrumentDraw(view);

    cv.hidden = true;
    view.suspend();
    view.requestFrame();
    view.resize();
    assert.equal(env.rafs.size, 0);
    assert.equal(env.timers.size, 0);
    assert.equal(spy.count, 0);

    // Прямой вызов draw тоже защищён от рендера скрытой карты
    view.draw(env.now);
    assert.equal(view.dirty, true);

    cv.hidden = false;
    view.resume();
    assert.equal(env.rafs.size, 1);
    env.stepRaf(16);
    assert.equal(spy.count, 2); // 1 ранний возврат без отрисовки + 1 реальный кадр после resume
    assert.equal(env.rafs.size, 0);
    view.destroy();
  });
});

test('5 и 8. При document.hidden === true draw() не вызывается и нет дублей RAF после возвращения', () => {
  withMockEnv((env) => {
    const cv = createCanvasMock();
    const st = makeDryState();
    const view = new AdventureView(cv, () => st);
    env.stepRaf(16);
    const spy = instrumentDraw(view);

    view.setHeroMoving(true);
    assert.equal(env.rafs.size, 1);

    // Уход вкладки в фон отменяет запланированный кадр
    env.doc.hidden = true;
    env.doc.emit('visibilitychange');
    assert.equal(env.rafs.size, 0);
    assert.equal(env.timers.size, 0);
    view.requestFrame();
    assert.equal(env.rafs.size, 0);
    assert.equal(spy.count, 0);

    // Возвращение из фоновой вкладки (даже при двойном событии) создаёт ровно один RAF
    env.resetRafCalls();
    env.doc.hidden = false;
    env.doc.emit('visibilitychange');
    env.doc.emit('visibilitychange');
    assert.equal(env.rafScheduleCalls, 1);
    assert.equal(env.rafs.size, 1);

    env.stepRaf(500);
    assert.equal(spy.count, 1);
    view.destroy();
  });
});

test('6. При нулевых размерах Canvas draw() не вызывается', () => {
  withMockEnv((env) => {
    const cv = createCanvasMock({ w: 0, h: 0 });
    const st = makeDryState();
    const view = new AdventureView(cv, () => st);
    const spy = instrumentDraw(view);

    assert.equal(view.w, 0);
    assert.equal(view.h, 0);
    assert.equal(env.rafs.size, 0);

    view.requestFrame();
    view.resize();
    assert.equal(spy.count, 0);
    assert.equal(env.rafs.size, 0);

    cv.clientWidth = 390;
    cv.clientHeight = 700;
    view.resize();
    assert.equal(env.rafs.size, 1);
    env.stepRaf(16);
    assert.equal(spy.count, 1);
    view.destroy();
  });
});

test('9. Движение героя продолжает анимироваться и останавливается после setHeroMoving(false)', () => {
  withMockEnv((env) => {
    const cv = createCanvasMock();
    const st = makeDryState();
    const view = new AdventureView(cv, () => st);
    env.stepRaf(16);
    const spy = instrumentDraw(view);

    const t0 = view.animTime;
    view.setHeroMoving(true);
    env.stepRaf(16);
    env.stepRaf(16);
    env.stepRaf(16);
    assert.equal(spy.count, 3);
    assert.ok(view.animTime > t0);
    assert.equal(env.rafs.size, 1);

    view.setHeroMoving(false);
    env.stepRaf(16); // финальный кадр остановки
    assert.equal(spy.count, 4);
    assert.equal(env.rafs.size, 0);
    assert.equal(env.timers.size, 0);
    view.destroy();
  });
});

test('10. Активные попапы продолжают анимироваться до завершения и затем цикл останавливается', () => {
  withMockEnv((env) => {
    const cv = createCanvasMock();
    const st = makeDryState();
    const view = new AdventureView(cv, () => st);
    env.stepRaf(16);
    const spy = instrumentDraw(view);

    view.addPopup(2, 2, '+5 Д', '#fde047');
    env.stepRaf(100);
    assert.equal(spy.count, 1);
    assert.equal(view.popups.length, 1);
    assert.equal(env.rafs.size, 1);

    // После 1500 мс попап истекает, цикл останавливается без дополнительного кадра очистки
    env.stepRaf(1500);
    assert.equal(spy.count, 2);
    assert.equal(view.popups.length, 0);
    assert.equal(env.rafs.size, 0);
    assert.equal(env.timers.size, 0);
    view.destroy();
  });
});

test('11. Волны открытой воды и видимые шахты анимируются только при попадании во viewport', () => {
  withMockEnv((env) => {
    // 1) Пруд 1x1 (shoreState === 'mixed', волны подавлены) -> анимация НЕ запускается
    const cv = createCanvasMock({ w: 300, h: 300 });
    const stPond = makeDryState({ w: 12, h: 12 });
    stPond.map.terrain[3 * 12 + 3] = 6;
    const viewPond = new AdventureView(cv, () => stPond);
    env.stepRaf(16);
    assert.equal(viewPond._hasAmbientAnim, false);
    assert.equal(env.rafs.size, 0);
    assert.equal(env.timers.size, 0);
    viewPond.destroy();

    // 2) Открытая вода 6x6 во viewport -> анимируется шагом ~110 мс
    const stSea = makeDryState({ w: 24, h: 24 });
    for (let y = 1; y <= 6; y++) for (let x = 1; x <= 6; x++) stSea.map.terrain[y * 24 + x] = 6;
    const viewSea = new AdventureView(cv, () => stSea);
    const spySea = instrumentDraw(viewSea);
    env.stepRaf(16);
    assert.equal(viewSea._hasAmbientAnim, true);
    assert.equal(env.timers.size, 1);
    const prevAnim = viewSea.animTime;
    env.advanceTime(250);
    assert.ok(spySea.count >= 3);
    assert.ok(viewSea.animTime > prevAnim);

    // Перемещаем камеру далеко на сушу (вода за пределами viewport) -> цикл должен остановиться
    viewSea.cam.x = 14 * 48;
    viewSea.cam.y = 14 * 48;
    viewSea.requestFrame();
    env.stepRaf(16);
    assert.equal(viewSea._hasAmbientAnim, false);
    assert.equal(env.rafs.size, 0);
    assert.equal(env.timers.size, 0);
    viewSea.destroy();

    // 3) Шахта: за пределами экрана нет цикла; во viewport есть ambient-анимация флага
    const stMine = makeDryState({
      w: 24,
      h: 24,
      objects: [{ type: 'mine', id: 'm1', x: 20, y: 20, resource: 'gold', owner: 0 }]
    });
    const viewMine = new AdventureView(cv, () => stMine);
    env.stepRaf(16);
    assert.equal(viewMine._hasAmbientAnim, false);
    assert.equal(env.timers.size, 0);
    viewMine.centerOn(20, 20);
    env.stepRaf(16);
    assert.equal(viewMine._hasAmbientAnim, true);
    assert.equal(env.timers.size, 1);
    viewMine.destroy();
  });
});

test('12. При reducedMotion нет ненужной анимации даже с открытой водой, шахтами и движением', () => {
  withMockEnv((env) => {
    const cv = createCanvasMock();
    const st = makeDryState({
      w: 16,
      h: 16,
      objects: [{ type: 'mine', id: 'm1', x: 2, y: 2, resource: 'ore', owner: null }]
    });
    for (let y = 1; y <= 5; y++) for (let x = 1; x <= 5; x++) st.map.terrain[y * 16 + x] = 6;
    const view = new AdventureView(cv, () => st);
    const spy = instrumentDraw(view);
    env.stepRaf(16);
    spy.reset();

    assert.equal(view.reducedMotion, true);
    assert.equal(env.rafs.size, 0);
    assert.equal(env.timers.size, 0);

    view.setHeroMoving(true);
    env.stepRaf(16); // одиночный кадр смены состояния
    assert.equal(spy.count, 1);
    assert.equal(view.animTime, 0);
    assert.equal(env.rafs.size, 0);
    assert.equal(env.timers.size, 0);

    env.advanceTime(1000);
    assert.equal(spy.count, 1);
    view.destroy();
  }, { reducedMotion: true });
});

test('13 и 14. Переключение ADVENTURE_MAP -> TOWN_SCREEN / COMBAT_SCREEN -> ADVENTURE_MAP останавливает и восстанавливает рендер', () => {
  withMockEnv((env) => {
    const cv = createCanvasMock();
    const st = makeDryState();
    for (let y = 1; y <= 5; y++) for (let x = 1; x <= 5; x++) st.map.terrain[y * 12 + x] = 6;
    const view = new AdventureView(cv, () => st);
    const spy = instrumentDraw(view);
    env.stepRaf(16);

    const machine = new GameModeMachine(MODES.ADVENTURE_MAP)
      .register(MODES.ADVENTURE_MAP, {
        enter: () => {
          cv.hidden = false;
          view.resize();
          view.resume();
        },
        exit: () => {
          cv.hidden = true;
          view.suspend();
        }
      })
      .register(MODES.TOWN_SCREEN, { enter: () => {}, exit: () => {} })
      .register(MODES.COMBAT_SCREEN, { enter: () => {}, exit: () => {} });

    // Входим в город -> карта скрыта, волны не рисуются в фоне
    machine.transition(MODES.TOWN_SCREEN);
    spy.reset();
    env.advanceTime(1000);
    assert.equal(spy.count, 0);
    assert.equal(env.rafs.size, 0);
    assert.equal(env.timers.size, 0);

    // Возвращаемся на карту -> resize() + resume() объединяются в 1 кадр, анимация волн восстановлена
    machine.transition(MODES.ADVENTURE_MAP);
    assert.equal(env.rafs.size, 1);
    env.stepRaf(16);
    assert.equal(spy.count, 1);
    assert.equal(env.timers.size, 1);

    // Входим в бой -> карта скрыта, рендер остановлен
    machine.transition(MODES.COMBAT_SCREEN);
    spy.reset();
    env.advanceTime(1000);
    assert.equal(spy.count, 0);
    assert.equal(env.rafs.size, 0);
    assert.equal(env.timers.size, 0);

    // Возвращаемся на карту -> ровно 1 восстановительный кадр
    machine.transition(MODES.ADVENTURE_MAP);
    assert.equal(env.rafs.size, 1);
    env.stepRaf(16);
    assert.equal(spy.count, 1);
    view.destroy();
  });
});

test('15. Review-fix: resize() через единый планировщик сохраняет анимацию воды/героя и не даёт двойного draw', () => {
  withMockEnv((env) => {
    const cv = createCanvasMock({ w: 300, h: 300 });
    const st = makeDryState({ w: 24, h: 24 });
    for (let y = 1; y <= 6; y++) for (let x = 1; x <= 6; x++) st.map.terrain[y * 24 + x] = 6;
    const view = new AdventureView(cv, () => st);
    const spy = instrumentDraw(view);
    env.stepRaf(16);
    assert.equal(env.timers.size, 1);

    // Одновременный RAF по изменению состояния + resize() дают ровно 1 draw
    spy.reset();
    env.resetRafCalls();
    view.centerOn(3, 3);
    cv.clientWidth = 420;
    cv.clientHeight = 760;
    view.resize();
    assert.equal(env.rafScheduleCalls, 1);
    assert.equal(env.rafs.size, 1);
    assert.equal(env.timers.size, 0);
    env.stepRaf(16);
    assert.equal(spy.count, 1);
    assert.equal(view.w, 420);
    assert.equal(view.h, 760);
    // После resize при видимой воде снова запланирован ambient timer
    assert.equal(env.timers.size, 1);

    // resize() во время активного heroMoving сохраняет продолжение RAF и не дублирует кадр
    spy.reset();
    view.setHeroMoving(true);
    cv.clientWidth = 440;
    cv.clientHeight = 780;
    view.resize();
    assert.equal(env.rafs.size, 1);
    env.stepRaf(16);
    assert.equal(spy.count, 1);
    assert.equal(env.rafs.size, 1);
    view.destroy();
  });
});

test('16. Review-fix: отмена устаревшего ambient timer при пользовательском событии и уходе с воды на сушу', () => {
  withMockEnv((env) => {
    const cv = createCanvasMock({ w: 300, h: 300 });
    const st = makeDryState({ w: 28, h: 28 });
    for (let y = 1; y <= 6; y++) for (let x = 1; x <= 6; x++) st.map.terrain[y * 28 + x] = 6;
    const view = new AdventureView(cv, () => st);
    env.stepRaf(16);
    const spy = instrumentDraw(view);

    // В ожидании ambient timer стоит ровно 1 таймер
    assert.equal(env.timers.size, 1);
    const [oldTimerId] = [...env.timers.keys()];

    // Событие зума во время ожидания немедленно отменяет старый таймер и выполняет внеочередной RAF
    view.setZoomAt(60, 100, 100);
    assert.equal(env.timers.has(oldTimerId), false);
    assert.equal(env.timers.size, 0);
    assert.equal(env.rafs.size, 1);
    env.stepRaf(16);
    assert.equal(spy.count, 1);
    assert.equal(env.timers.size, 1);

    // Перемещение камеры на сушу до срабатывания нового таймера -> отмена таймера и 0 лишних кадров
    view.centerOn(20, 20);
    assert.equal(env.timers.size, 0);
    env.stepRaf(16);
    assert.equal(spy.count, 2);
    assert.equal(view._hasAmbientAnim, false);
    assert.equal(env.timers.size, 0);
    assert.equal(env.rafs.size, 0);

    env.advanceTime(2000);
    assert.equal(spy.count, 2);
    view.destroy();
  });
});

test('17. Review-fix: повторные suspend/resume и сочетание resize() с visibilitychange', () => {
  withMockEnv((env) => {
    const cv = createCanvasMock({ w: 300, h: 300 });
    const st = makeDryState({ w: 16, h: 16 });
    for (let y = 1; y <= 5; y++) for (let x = 1; x <= 5; x++) st.map.terrain[y * 16 + x] = 6;
    const view = new AdventureView(cv, () => st);
    env.stepRaf(16);
    const spy = instrumentDraw(view);

    // 3x suspend подряд -> 0 RAF и 0 таймеров
    view.suspend();
    view.suspend();
    view.suspend();
    assert.equal(env.rafs.size, 0);
    assert.equal(env.timers.size, 0);

    // 3x resume подряд -> ровно 1 RAF
    env.resetRafCalls();
    view.resume();
    view.resume();
    view.resume();
    assert.equal(env.rafScheduleCalls, 1);
    assert.equal(env.rafs.size, 1);
    env.stepRaf(16);
    assert.equal(spy.count, 1);

    // Вкладка ушла в фон + вызван resize() -> размеры обновлены, но draw() и RAF не запускаются
    spy.reset();
    env.doc.hidden = true;
    env.doc.emit('visibilitychange');
    cv.clientWidth = 512;
    cv.clientHeight = 768;
    view.resize();
    assert.equal(view.w, 512);
    assert.equal(view.h, 768);
    assert.equal(env.rafs.size, 0);
    assert.equal(env.timers.size, 0);
    assert.equal(spy.count, 0);

    // Возвращение из фоновой вкладки -> 1 кадр с обновлёнными размерами и восстановление ambient
    env.resetRafCalls();
    env.doc.hidden = false;
    env.doc.emit('visibilitychange');
    assert.equal(env.rafScheduleCalls, 1);
    assert.equal(env.rafs.size, 1);
    env.stepRaf(16);
    assert.equal(spy.count, 1);
    assert.equal(env.timers.size, 1);
    view.destroy();
  });
});

test('18. Review-fix: завершение debugMarker через 3000 мс и popups при reducedMotion без бесконечного цикла', () => {
  // 1) debugMarker с 3000 мс: не крутит пустые 60 FPS RAF и полностью останавливается по истечении
  withMockEnv((env) => {
    const cv = createCanvasMock();
    const st = makeDryState();
    const view = new AdventureView(cv, () => st);
    env.stepRaf(16);
    const spy = instrumentDraw(view);

    view.debugTap = true;
    view.debugMarker = { sx: 50, sy: 50, tx: 1, ty: 1, until: env.now + 3000 };
    view.requestFrame();
    env.stepRaf(16);
    assert.equal(spy.count, 1);
    assert.equal(env.rafs.size, 0);
    assert.equal(env.timers.size, 1);

    // Через 3000 мс маркер сбрасывается за 1 очищающий кадр и больше не ставит ни RAF, ни таймер
    env.advanceTime(3000);
    assert.equal(spy.count, 2);
    assert.equal(view.debugMarker, null);
    assert.equal(env.rafs.size, 0);
    assert.equal(env.timers.size, 0);
    view.destroy();
  });

  // 2) popups при reducedMotion корректно удаляются по истечении duration без утечки таймера
  withMockEnv((env) => {
    const cv = createCanvasMock();
    const st = makeDryState();
    const view = new AdventureView(cv, () => st);
    env.stepRaf(16);
    const spy = instrumentDraw(view);

    view.addPopup(2, 2, '+100 З', '#facc15');
    env.stepRaf(16);
    assert.equal(spy.count, 1);
    assert.equal(view.popups.length, 1);
    assert.equal(env.rafs.size, 0);
    assert.equal(env.timers.size, 1);

    env.advanceTime(1500);
    assert.equal(spy.count, 2);
    assert.equal(view.popups.length, 0);
    assert.equal(env.rafs.size, 0);
    assert.equal(env.timers.size, 0);
    view.destroy();
  }, { reducedMotion: true });
});

test('19. Final verification: destroy() при активных задачах отменяет RAF, timer, visibilitychange, ResizeObserver и слушатели canvas', () => {
  const savedRO = globalThis.ResizeObserver;
  let roDisconnected = false;
  globalThis.ResizeObserver = class MockResizeObserver {
    constructor(cb) { this.cb = cb; }
    observe() {}
    disconnect() { roDisconnected = true; }
  };
  try {
    withMockEnv((env) => {
      const cv = createCanvasMock({ w: 300, h: 300 });
      const st = makeDryState({ w: 16, h: 16 });
      for (let y = 1; y <= 5; y++) for (let x = 1; x <= 5; x++) st.map.terrain[y * 16 + x] = 6;
      const view = new AdventureView(cv, () => st);
      env.stepRaf(16);
      const spy = instrumentDraw(view);

      // Активны ambient timer и отложенный RAF
      assert.equal(env.timers.size, 1);
      view.setHeroMoving(true);
      assert.equal(env.rafs.size, 1);

      view.destroy();

      assert.equal(env.rafs.size, 0);
      assert.equal(env.timers.size, 0);
      assert.equal(roDisconnected, true);
      for (const list of cv.listeners.values()) {
        assert.equal(list.length, 0);
      }

      // После destroy() ни один внешний вызов не планирует кадры и не меняет размеры canvas
      const wBefore = view.w;
      const hBefore = view.h;
      cv.clientWidth = 800;
      cv.clientHeight = 600;
      view.resize();
      view.requestFrame();
      view.resume();
      env.doc.emit('visibilitychange');
      env.advanceTime(2000);
      assert.equal(view.w, wBefore);
      assert.equal(view.h, hBefore);
      assert.equal(env.rafs.size, 0);
      assert.equal(env.timers.size, 0);
      assert.equal(spy.count, 0);
    });
  } finally {
    globalThis.ResizeObserver = savedRO;
  }
});


