// @ts-check
// Лёгкая опциональная диагностика производительности рендера (?perf=1).
// Не включается без URL-параметра ?perf=1, не меняет игровую логику,
// не создаёт постоянных таймеров и не добавляет нагрузку в обычном режиме.

export const PERF_MODES = /** @type {const} */ ([
  'idle',
  'camera',
  'zoom',
  'water',
  'land',
  'objects'
]);

/** @type {Record<typeof PERF_MODES[number], string>} */
export const PERF_MODE_LABELS = {
  idle: 'Простой (Idle)',
  camera: 'Камера (Pan)',
  zoom: 'Зум',
  water: 'Вода и берега',
  land: 'Суша',
  objects: 'Объекты и герои'
};

export const PERF_SUBSYSTEMS = /** @type {const} */ ([
  'terrain',
  'shoreGeometry',
  'shorelineDraw',
  'grid',
  'roads',
  'objects',
  'selection',
  'path',
  'heroes',
  'popups',
  'debugTap'
]);

/** @type {Record<typeof PERF_SUBSYSTEMS[number], string>} */
export const PERF_SUBSYSTEM_LABELS = {
  terrain: 'Terrain tiles',
  shoreGeometry: 'Shore geometry',
  shorelineDraw: 'Shoreline draw',
  grid: 'Tactical grid',
  roads: 'Roads & bridges',
  objects: 'Objects',
  selection: 'Selection',
  path: 'Path preview',
  heroes: 'Heroes',
  popups: 'Popups',
  debugTap: 'Debug tap'
};

export const DEFAULT_SAMPLE_LIMIT = 240;
export const DEFAULT_SESSION_SEC = 10;
export const UI_THROTTLE_MS = 400;
const MAX_ACTIVE_FRAME_INTERVAL_MS = 2000;

/**
 * Включается строго при наличии ?perf=1.
 * @param {string} [search]
 * @returns {boolean}
 */
export function isPerfEnabled(search) {
  const qs = typeof search === 'string'
    ? search
    : (typeof location === 'object' && location !== null && typeof location.search === 'string' ? location.search : '');
  if (!qs) return false;
  return new URLSearchParams(qs).get('perf') === '1';
}

/**
 * Ограниченный кольцевой буфер поверх Float64Array (без бесконечного роста и лишнего GC).
 * @param {number} [limit=DEFAULT_SAMPLE_LIMIT]
 */
export function createRingBuffer(limit = DEFAULT_SAMPLE_LIMIT) {
  const capacity = Math.max(1, Math.floor(limit));
  const data = new Float64Array(capacity);
  let head = 0;
  let size = 0;
  return {
    capacity,
    get length() { return size; },
    /** @param {number} value */
    push(value) {
      if (!Number.isFinite(value) || value < 0) return;
      data[head] = value;
      head = (head + 1) % capacity;
      if (size < capacity) size++;
    },
    clear() {
      head = 0;
      size = 0;
    },
    /** @returns {number[]} */
    toArray() {
      const out = new Array(size);
      const start = size < capacity ? 0 : head;
      for (let i = 0; i < size; i++) {
        out[i] = data[(start + i) % capacity];
      }
      return out;
    }
  };
}

/**
 * Вычисляет avg, p95 и max для массива чисел без мутации исходного буфера.
 * @param {number[]} values
 * @returns {{ count: number, avg: number, p95: number, max: number }}
 */
export function computeStats(values) {
  const count = values.length;
  if (count === 0) return { count: 0, avg: 0, p95: 0, max: 0 };
  let sum = 0;
  let max = 0;
  for (let i = 0; i < count; i++) {
    const v = values[i];
    sum += v;
    if (v > max) max = v;
  }
  const sorted = values.slice().sort((a, b) => a - b);
  const p95Idx = Math.min(count - 1, Math.max(0, Math.ceil(count * 0.95) - 1));
  return {
    count,
    avg: round2(sum / count),
    p95: round2(sorted[p95Idx]),
    max: round2(max)
  };
}

/** @param {number} v */
function round2(v) {
  return Math.round(v * 100) / 100;
}

/** @param {number} v */
function round3(v) {
  return Math.round(v * 1000) / 1000;
}

function createEmptySubsystemMap() {
  /** @type {Record<string, { calls: number, totalMs: number, maxMs: number }>} */
  const map = {};
  for (let i = 0; i < PERF_SUBSYSTEMS.length; i++) {
    map[PERF_SUBSYSTEMS[i]] = { calls: 0, totalMs: 0, maxMs: 0 };
  }
  return map;
}

function createEmptyShoreStats() {
  return {
    dualVertexCalls: 0,
    waterLandClipCalls: 0,
    visibleVertices: 0,
    mixedShoreCells: 0,
    shoreGeometryMs: 0,
    pathsCreated: 0,
    transitionCacheHits: 0,
    transitionCacheMisses: 0
  };
}

function createEmptyViewport() {
  return {
    mapWidth: 0,
    mapHeight: 0,
    visibleTiles: 0,
    visibleWaterTiles: 0,
    visibleObjects: 0,
    canvasWidth: 0,
    canvasHeight: 0,
    cssWidth: 0,
    cssHeight: 0,
    zoomTile: 0,
    dpr: 1
  };
}

/**
 * Создаёт бакет агрегированных метрик для одного режима измерения.
 * @param {number} sampleLimit
 */
function createModeBucket(sampleLimit) {
  return {
    frameTimes: createRingBuffer(sampleLimit),
    drawTimes: createRingBuffer(sampleLimit),
    subsystems: createEmptySubsystemMap(),
    shore: createEmptyShoreStats(),
    viewport: createEmptyViewport(),
    framesRendered: 0,
    rafRequested: 0,
    rafExecuted: 0,
    ambientCallbacks: 0,
    currentFps: 0,
    firstFrameAt: 0,
    lastFrameAt: 0,
    activeElapsedMs: 0,
    sessionFrozen: false
  };
}

/**
 * Собирает безопасный снимок параметров устройства без внешних запросов.
 */
export function collectDeviceInfo() {
  const nav = typeof navigator === 'object' && navigator !== null ? navigator : null;
  const scr = typeof screen === 'object' && screen !== null ? screen : null;
  const win = typeof window === 'object' && window !== null ? window : null;
  return {
    userAgent: nav?.userAgent ?? 'unknown',
    platform: nav?.platform ?? 'unknown',
    hardwareConcurrency: typeof nav?.hardwareConcurrency === 'number' ? nav.hardwareConcurrency : null,
    deviceMemoryGb: typeof (/** @type {any} */ (nav)?.deviceMemory) === 'number' ? /** @type {any} */ (nav).deviceMemory : null,
    screenWidth: scr?.width ?? null,
    screenHeight: scr?.height ?? null,
    viewportWidth: win?.innerWidth ?? null,
    viewportHeight: win?.innerHeight ?? null,
    devicePixelRatio: win?.devicePixelRatio ?? 1
  };
}

/**
 * Создаёт экземпляр сборщика метрик производительности рендера.
 * @param {{ sampleLimit?: number, nowFn?: () => number, onSnapshot?: (snap: any) => void, uiThrottleMs?: number }} [options]
 */
export function createPerfMonitor(options = {}) {
  const sampleLimit = options.sampleLimit ?? DEFAULT_SAMPLE_LIMIT;
  const nowFn = options.nowFn ?? (() => performance.now());
  const uiThrottleMs = options.uiThrottleMs ?? UI_THROTTLE_MS;
  /** @type {((snap: any) => void) | null} */
  let onSnapshot = typeof options.onSnapshot === 'function' ? options.onSnapshot : null;

  /** @type {Record<string, ReturnType<typeof createModeBucket>>} */
  const buckets = {};
  for (let i = 0; i < PERF_MODES.length; i++) {
    buckets[PERF_MODES[i]] = createModeBucket(sampleLimit);
  }

  /** @type {typeof PERF_MODES[number]} */
  let currentMode = 'idle';
  let sessionRecording = false;
  let sessionDurationSec = DEFAULT_SESSION_SEC;
  let sessionStartedAt = 0;
  let sessionStoppedAt = 0;
  let sessionTimer = 0;
  let lastUiUpdateAt = 0;
  let destroyed = false;

  const getBucket = () => buckets[currentMode];

  const clearSessionTimer = () => {
    if (sessionTimer) {
      clearTimeout(sessionTimer);
      sessionTimer = 0;
    }
  };

  /** @param {ReturnType<typeof createModeBucket>} b */
  const aggregateBucket = (b) => {
    const frameStats = computeStats(b.frameTimes.toArray());
    const drawStats = computeStats(b.drawTimes.toArray());
    const avgFps = frameStats.avg > 0 ? round2(1000 / frameStats.avg) : 0;
    const elapsedSec = b.activeElapsedMs > 0
      ? b.activeElapsedMs / 1000
      : (b.lastFrameAt > b.firstFrameAt ? (b.lastFrameAt - b.firstFrameAt) / 1000 : 0);
    const drawsPerSec = elapsedSec > 0 ? round2(b.framesRendered / elapsedSec) : 0;

    /** @type {Record<string, { calls: number, totalMs: number, avgMs: number, maxMs: number }>} */
    const subsystems = {};
    let topName = 'none';
    let topTotalMs = 0;
    for (let i = 0; i < PERF_SUBSYSTEMS.length; i++) {
      const name = PERF_SUBSYSTEMS[i];
      const s = b.subsystems[name];
      const avgMs = s.calls > 0 ? round3(s.totalMs / s.calls) : 0;
      subsystems[name] = {
        calls: s.calls,
        totalMs: round2(s.totalMs),
        avgMs,
        maxMs: round2(s.maxMs)
      };
      // Для "самой дорогой подсистемы" не дублируем вложенный shoreGeometry поверх terrain,
      // но оставляем обе цифры в полной таблице.
      if (s.totalMs > topTotalMs) {
        topTotalMs = s.totalMs;
        topName = name;
      }
    }

    return {
      framesRendered: b.framesRendered,
      drawsPerSec,
      fps: {
        current: round2(b.currentFps),
        avg: avgFps
      },
      frameTimeMs: frameStats,
      drawTimeMs: drawStats,
      scheduler: {
        rafRequested: b.rafRequested,
        rafExecuted: b.rafExecuted,
        ambientCallbacks: b.ambientCallbacks
      },
      shore: {
        dualVertexCalls: b.shore.dualVertexCalls,
        waterLandClipCalls: b.shore.waterLandClipCalls,
        visibleVertices: b.shore.visibleVertices,
        mixedShoreCells: b.shore.mixedShoreCells,
        shoreGeometryMs: round2(b.shore.shoreGeometryMs),
        pathsCreated: b.shore.pathsCreated,
        transitionCacheHits: b.shore.transitionCacheHits,
        transitionCacheMisses: b.shore.transitionCacheMisses
      },
      viewport: { ...b.viewport },
      subsystems,
      topSubsystem: { name: topName, totalMs: round2(topTotalMs) }
    };
  };

  const emitSnapshot = (force = false) => {
    if (destroyed || !onSnapshot) return;
    const now = nowFn();
    if (!force && uiThrottleMs > 0 && now - lastUiUpdateAt < uiThrottleMs) return;
    lastUiUpdateAt = now;
    onSnapshot(getSnapshot());
  };

  /** @param {typeof PERF_MODES[number]} mode */
  const setMode = (mode) => {
    if (!PERF_MODES.includes(mode)) return;
    if (sessionRecording) stopSession();
    currentMode = mode;
    emitSnapshot(true);
  };

  /** @param {typeof PERF_MODES[number]} [mode] */
  const resetMode = (mode = currentMode) => {
    if (!PERF_MODES.includes(mode)) return;
    buckets[mode] = createModeBucket(sampleLimit);
    if (mode === currentMode) {
      sessionStartedAt = 0;
      sessionStoppedAt = 0;
    }
    emitSnapshot(true);
  };

  const resetAll = () => {
    clearSessionTimer();
    sessionRecording = false;
    sessionStartedAt = 0;
    sessionStoppedAt = 0;
    for (let i = 0; i < PERF_MODES.length; i++) {
      buckets[PERF_MODES[i]] = createModeBucket(sampleLimit);
    }
    emitSnapshot(true);
  };

  /**
   * Запускает фиксированный интервал сбора метрик для выбранного режима (без автодействий на карте).
   * @param {typeof PERF_MODES[number]} [mode=currentMode]
   * @param {number} [durationSec=DEFAULT_SESSION_SEC]
   */
  const startSession = (mode = currentMode, durationSec = DEFAULT_SESSION_SEC) => {
    if (destroyed) return;
    if (PERF_MODES.includes(mode)) currentMode = mode;
    clearSessionTimer();
    const sec = Math.max(1, Math.min(60, Number(durationSec) || DEFAULT_SESSION_SEC));
    sessionDurationSec = sec;
    buckets[currentMode] = createModeBucket(sampleLimit);
    sessionRecording = true;
    sessionStartedAt = nowFn();
    sessionStoppedAt = 0;
    sessionTimer = setTimeout(() => {
      sessionTimer = 0;
      stopSession();
    }, sec * 1000);
    emitSnapshot(true);
  };

  const stopSession = () => {
    clearSessionTimer();
    if (sessionRecording) {
      sessionRecording = false;
      sessionStoppedAt = nowFn();
      const b = getBucket();
      if (sessionStartedAt > 0 && sessionStoppedAt >= sessionStartedAt) {
        b.activeElapsedMs = sessionStoppedAt - sessionStartedAt;
      }
      b.sessionFrozen = true;
      emitSnapshot(true);
    }
  };

  /**
   * @param {string} name
   * @param {number} ms
   */
  const recordSubsystem = (name, ms) => {
    if (destroyed || !Number.isFinite(ms) || ms < 0) return;
    const b = getBucket();
    if (b.sessionFrozen) return;
    const entry = b.subsystems[name];
    if (!entry) return;
    entry.calls++;
    entry.totalMs += ms;
    if (ms > entry.maxMs) entry.maxMs = ms;
  };

  const recordRafRequest = () => {
    if (destroyed) return;
    const b = getBucket();
    if (b.sessionFrozen) return;
    b.rafRequested++;
  };

  const recordRafExecuted = () => {
    if (destroyed) return;
    const b = getBucket();
    if (b.sessionFrozen) return;
    b.rafExecuted++;
  };

  const recordAmbientCallback = () => {
    if (destroyed) return;
    const b = getBucket();
    if (b.sessionFrozen) return;
    b.ambientCallbacks++;
  };

  /** @param {number} ms */
  const recordShoreVertex = (ms) => {
    if (destroyed || !Number.isFinite(ms) || ms < 0) return;
    const b = getBucket();
    if (b.sessionFrozen) return;
    b.shore.dualVertexCalls++;
    b.shore.shoreGeometryMs += ms;
    recordSubsystem('shoreGeometry', ms);
  };

  /**
   * @param {number} ms
   * @param {number} pathsCreated
   * @param {boolean} isMixed
   */
  const recordWaterLandClip = (ms, pathsCreated = 0, isMixed = false) => {
    if (destroyed || !Number.isFinite(ms) || ms < 0) return;
    const b = getBucket();
    if (b.sessionFrozen) return;
    b.shore.waterLandClipCalls++;
    b.shore.shoreGeometryMs += ms;
    b.shore.pathsCreated += pathsCreated;
    if (isMixed) b.shore.mixedShoreCells++;
    recordSubsystem('shoreGeometry', ms);
  };

  /**
   * @param {boolean} hit
   * @param {number} [pathsCreated=0]
   */
  const recordTransitionCache = (hit, pathsCreated = 0) => {
    if (destroyed) return;
    const b = getBucket();
    if (b.sessionFrozen) return;
    if (hit) b.shore.transitionCacheHits++;
    else {
      b.shore.transitionCacheMisses++;
      b.shore.pathsCreated += pathsCreated;
    }
  };

  /** @param {number} count */
  const recordPathsCreated = (count) => {
    if (destroyed || !Number.isFinite(count) || count <= 0) return;
    const b = getBucket();
    if (b.sessionFrozen) return;
    b.shore.pathsCreated += count;
  };

  /** @param {number} count */
  const recordVisibleVertices = (count) => {
    if (destroyed || !Number.isFinite(count) || count < 0) return;
    const b = getBucket();
    if (b.sessionFrozen) return;
    b.shore.visibleVertices += count;
  };

  /**
   * Завершает учёт одного вызова AdventureView.draw().
   * @param {number} now
   * @param {number} drawMs
   * @param {Partial<ReturnType<typeof createEmptyViewport>>} [viewport]
   */
  const endFrame = (now, drawMs, viewport) => {
    if (destroyed) return;
    const b = getBucket();
    if (b.sessionFrozen) return;
    b.framesRendered++;
    if (b.firstFrameAt === 0) b.firstFrameAt = now;
    if (b.lastFrameAt > 0) {
      const interval = now - b.lastFrameAt;
      if (interval > 0 && interval <= MAX_ACTIVE_FRAME_INTERVAL_MS) {
        b.frameTimes.push(interval);
        const instFps = 1000 / interval;
        b.currentFps = b.currentFps > 0 ? b.currentFps * 0.75 + instFps * 0.25 : instFps;
      }
    }
    b.lastFrameAt = now;
    if (Number.isFinite(drawMs) && drawMs >= 0) {
      b.drawTimes.push(drawMs);
    }
    if (viewport) {
      b.viewport = { ...b.viewport, ...viewport };
    }
    emitSnapshot(false);
  };

  const getSnapshot = () => {
    const b = getBucket();
    const sessionElapsedMs = sessionRecording
      ? Math.max(0, nowFn() - sessionStartedAt)
      : (sessionStoppedAt > sessionStartedAt ? sessionStoppedAt - sessionStartedAt : b.activeElapsedMs);
    return {
      mode: currentMode,
      modeLabel: PERF_MODE_LABELS[currentMode],
      recording: sessionRecording,
      sessionDurationSec,
      sessionElapsedSec: round2(sessionElapsedMs / 1000),
      sampleLimit,
      ...aggregateBucket(b)
    };
  };

  const buildReport = () => {
    /** @type {Record<string, any>} */
    const modes = {};
    for (let i = 0; i < PERF_MODES.length; i++) {
      const key = PERF_MODES[i];
      modes[key] = {
        label: PERF_MODE_LABELS[key],
        ...aggregateBucket(buckets[key])
      };
    }
    return {
      schema: 'homm-proto-perf-report-v1',
      generatedAt: new Date().toISOString(),
      activeMode: currentMode,
      sampleLimit,
      notes: [
        'drawTimeMs измеряет только CPU-время выполнения AdventureView.draw() через performance.now().',
        'frameTimeMs отражает интервал между последовательными отрисовками (<= 2000 мс) и не включает простой без кадров.',
        'shoreGeometry является вложенным измерением вызовов computeDualVertexShore и buildCellWaterLandClip (включая вызовы внутри terrain и shorelineDraw).',
        'Реальное GPU-время композитинга и затраты драйвера напрямую из JS недоступны.'
      ],
      device: collectDeviceInfo(),
      modes
    };
  };

  /** @param {((snap: any) => void) | null} cb */
  const setSnapshotListener = (cb) => {
    onSnapshot = typeof cb === 'function' ? cb : null;
  };

  const destroy = () => {
    destroyed = true;
    clearSessionTimer();
    sessionRecording = false;
    onSnapshot = null;
  };

  return {
    get mode() { return currentMode; },
    get recording() { return sessionRecording; },
    get sampleLimit() { return sampleLimit; },
    setMode,
    startSession,
    stopSession,
    resetMode,
    resetAll,
    recordRafRequest,
    recordRafExecuted,
    recordAmbientCallback,
    recordSubsystem,
    recordShoreVertex,
    recordWaterLandClip,
    recordTransitionCache,
    recordPathsCreated,
    recordVisibleVertices,
    endFrame,
    getSnapshot,
    buildReport,
    setSnapshotListener,
    destroy
  };
}

/**
 * Копирует строку в буфер обмена с запасным textarea-режимом для мобильных браузеров.
 * @param {string} text
 * @returns {Promise<'clipboard' | 'fallback' | 'manual'>}
 */
async function copyTextSafe(text) {
  if (typeof navigator === 'object' && navigator?.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return 'clipboard';
    } catch {}
  }
  if (typeof document === 'object' && document?.createElement && document.body) {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = typeof document.execCommand === 'function' && document.execCommand('copy');
      ta.remove();
      if (ok) return 'fallback';
    } catch {}
  }
  return 'manual';
}

/**
 * Скачивает JSON-отчёт файлом (если браузер поддерживает Blob/URL).
 * @param {string} json
 */
function downloadJsonReport(json) {
  if (typeof Blob !== 'function' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function' || typeof document === 'undefined') {
    return false;
  }
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `homm-perf-report-${Date.now()}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}

/**
 * Монтирует компактную мобильную панель диагностики поверх игры (только при ?perf=1).
 * @param {ReturnType<typeof createPerfMonitor>} monitor
 */
export function mountPerfOverlay(monitor) {
  if (typeof document !== 'object' || !document?.createElement || !document.body) {
    return { destroy() {} };
  }

  let expanded = false;
  let statusText = '';

  const root = document.createElement('div');
  root.id = 'perf-overlay';
  root.setAttribute('aria-label', 'Диагностика производительности');
  root.style.cssText = [
    'position:fixed',
    'top:calc(env(safe-area-inset-top, 0px) + 72px)',
    'right:6px',
    'z-index:35',
    'max-width:min(310px, calc(100vw - 12px))',
    'background:rgba(20,17,15,0.92)',
    'color:#f3ead5',
    'border:1px solid #c8a45a',
    'border-radius:8px',
    'font:11px/1.3 ui-monospace,SFMono-Regular,Menlo,monospace',
    'font-variant-numeric:tabular-nums',
    'box-shadow:0 4px 12px rgba(0,0,0,0.45)',
    'user-select:none'
  ].join(';');

  const head = document.createElement('button');
  head.type = 'button';
  head.style.cssText = [
    'display:flex',
    'align-items:center',
    'justify-content:space-between',
    'gap:8px',
    'width:100%',
    'min-height:30px',
    'padding:4px 8px',
    'border:0',
    'border-radius:7px',
    'background:transparent',
    'color:#fde68a',
    'font:inherit',
    'font-weight:700',
    'text-align:left',
    'cursor:pointer'
  ].join(';');

  const body = document.createElement('div');
  body.hidden = true;
  body.style.cssText = 'padding:6px 8px 8px;border-top:1px solid #3a322b;display:flex;flex-direction:column;gap:6px';

  const statsEl = document.createElement('div');
  statsEl.style.cssText = 'white-space:pre-wrap;color:#e8dcc0';

  const modeRow = document.createElement('div');
  modeRow.style.cssText = 'display:grid;grid-template-columns:repeat(3,1fr);gap:4px';

  /** @type {Map<string, HTMLButtonElement>} */
  const modeButtons = new Map();
  for (const mode of PERF_MODES) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = mode;
    btn.style.cssText = 'min-height:26px;padding:2px 4px;font:10px/1.1 inherit;border:1px solid #524334;border-radius:4px;background:#14110f;color:#cbbba0';
    btn.addEventListener('click', () => monitor.setMode(mode));
    modeButtons.set(mode, btn);
    modeRow.appendChild(btn);
  }

  const ctrlRow = document.createElement('div');
  ctrlRow.style.cssText = 'display:flex;flex-wrap:wrap;gap:4px';

  /** @param {string} label @param {() => void} onClick */
  const makeBtn = (label, onClick) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = label;
    btn.style.cssText = 'flex:1 1 auto;min-height:28px;padding:2px 6px;font:10px/1.1 inherit;border:1px solid #c8a45a;border-radius:4px;background:#2a2420;color:#fde68a';
    btn.addEventListener('click', onClick);
    return btn;
  };

  const btn10 = makeBtn('Запись 10с', () => monitor.startSession(monitor.mode, 10));
  const btn15 = makeBtn('15с', () => monitor.startSession(monitor.mode, 15));
  const btnStop = makeBtn('Стоп', () => monitor.stopSession());
  const btnReset = makeBtn('Сброс', () => monitor.resetMode());
  ctrlRow.append(btn10, btn15, btnStop, btnReset);

  const exportRow = document.createElement('div');
  exportRow.style.cssText = 'display:flex;gap:4px';

  const manualBox = document.createElement('textarea');
  manualBox.hidden = true;
  manualBox.readOnly = true;
  manualBox.rows = 5;
  manualBox.style.cssText = 'width:100%;font:10px/1.2 monospace;background:#0b0908;color:#f3ead5;border:1px solid #524334;border-radius:4px;user-select:text';

  const btnCopy = makeBtn('Copy Report', async () => {
    const json = JSON.stringify(monitor.buildReport(), null, 2);
    const res = await copyTextSafe(json);
    if (res === 'manual') {
      manualBox.hidden = false;
      manualBox.value = json;
      manualBox.select();
      statusText = 'Выделите и скопируйте текст ниже';
    } else {
      manualBox.hidden = true;
      statusText = 'Отчёт скопирован';
    }
    render(monitor.getSnapshot());
  });

  const btnDl = makeBtn('Download JSON', () => {
    const json = JSON.stringify(monitor.buildReport(), null, 2);
    statusText = downloadJsonReport(json) ? 'JSON сохранён' : 'Скачивание недоступно';
    render(monitor.getSnapshot());
  });
  exportRow.append(btnCopy, btnDl);

  const noteEl = document.createElement('div');
  noteEl.style.cssText = 'color:#9ca3af;font-size:10px;min-height:12px';

  body.append(statsEl, modeRow, ctrlRow, exportRow, noteEl, manualBox);
  root.append(head, body);
  document.body.appendChild(root);

  head.addEventListener('click', () => {
    expanded = !expanded;
    body.hidden = !expanded;
    render(monitor.getSnapshot());
  });

  /** @param {ReturnType<typeof monitor.getSnapshot>} snap */
  const render = (snap) => {
    const topName = snap.topSubsystem.name === 'none'
      ? '-'
      : `${snap.topSubsystem.name} ${snap.topSubsystem.totalMs}ms`;
    head.textContent = `${expanded ? '▾' : '▸'} ${snap.fps.avg || snap.fps.current}fps · f${snap.frameTimeMs.avg}/d${snap.drawTimeMs.avg}ms${snap.recording ? ' ●' : ''}`;

    for (const [m, btn] of modeButtons) {
      const active = m === snap.mode;
      btn.style.background = active ? '#c8a45a' : '#14110f';
      btn.style.color = active ? '#14110f' : '#cbbba0';
      btn.style.fontWeight = active ? '700' : '400';
    }

    if (!expanded) return;

    const subLines = PERF_SUBSYSTEMS
      .filter(k => snap.subsystems[k].calls > 0)
      .sort((a, b) => snap.subsystems[b].totalMs - snap.subsystems[a].totalMs)
      .slice(0, 5)
      .map(k => `  ${k}: ${snap.subsystems[k].avgMs}ms avg / ${snap.subsystems[k].maxMs}ms max (${snap.subsystems[k].calls})`)
      .join('\n');

    statsEl.textContent = [
      `Режим: ${snap.modeLabel}${snap.recording ? ` [${snap.sessionElapsedSec}/${snap.sessionDurationSec}s]` : ''}`,
      `FPS: ${snap.fps.current} cur / ${snap.fps.avg} avg | ${snap.drawsPerSec} draw/s`,
      `Frame: ${snap.frameTimeMs.avg} avg / ${snap.frameTimeMs.p95} p95 / ${snap.frameTimeMs.max} max`,
      `Draw (CPU): ${snap.drawTimeMs.avg} avg / ${snap.drawTimeMs.p95} p95 / ${snap.drawTimeMs.max} max`,
      `Топ: ${topName} | Кадров: ${snap.framesRendered}`,
      `Тайлы: ${snap.viewport.visibleTiles} (вода: ${snap.viewport.visibleWaterTiles}) | Объекты: ${snap.viewport.visibleObjects}`,
      `Canvas: ${snap.viewport.canvasWidth}x${snap.viewport.canvasHeight} DPR ${snap.viewport.dpr} z${Math.round(snap.viewport.zoomTile)}`,
      `Shore: dv=${snap.shore.dualVertexCalls} clip=${snap.shore.waterLandClipCalls} mixed=${snap.shore.mixedShoreCells} path=${snap.shore.pathsCreated}`,
      `Cache: hit=${snap.shore.transitionCacheHits} miss=${snap.shore.transitionCacheMisses}`,
      `RAF: ${snap.scheduler.rafExecuted}/${snap.scheduler.rafRequested} | amb: ${snap.scheduler.ambientCallbacks}`,
      subLines ? `Подсистемы:\n${subLines}` : 'Подсистемы: нет данных'
    ].join('\n');

    noteEl.textContent = statusText || 'CPU JS (без GPU). Нажмите Copy Report для полного JSON.';
  };

  monitor.setSnapshotListener(render);
  render(monitor.getSnapshot());

  return {
    render: () => render(monitor.getSnapshot()),
    destroy() {
      monitor.setSnapshotListener(null);
      root.remove();
    }
  };
}

/**
 * Единая точка подключения диагностики из src/main.js при ?perf=1.
 * @param {{ view: any }} deps
 */
export function initPerfDiagnostics({ view }) {
  if (!isPerfEnabled()) return null;
  const monitor = createPerfMonitor();
  view?.attachPerf?.(monitor);
  const overlay = mountPerfOverlay(monitor);
  return {
    monitor,
    overlay,
    destroy() {
      view?.attachPerf?.(null);
      overlay.destroy();
      monitor.destroy();
    }
  };
}
