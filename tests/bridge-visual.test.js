import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  AdventureView,
  collectRoadSegments,
  collectRoadPlazas,
  collectBridgeDecks,
  buildBridgeRenderGeometry
} from '../src/render/adventure-view.js';
import { createDemoMap } from '../src/data/mapgen.js';

function makeMap(w, h, roadCoords, waterCoords = [], baseTerrain = 0) {
  const roads = new Array(w * h).fill(false);
  const terrain = new Uint8Array(w * h).fill(baseTerrain);
  for (const [x, y] of waterCoords) terrain[y * w + x] = 6;
  for (const [x, y] of roadCoords) roads[y * w + x] = true;
  return { width: w, height: h, roads, terrain };
}

function makeRecordingCtx() {
  let depth = 0;
  let path = [];
  const strokes = [];
  const fills = [];
  const arcs = [];
  const fillRects = [];
  const strokeRects = [];
  let transforms = 0;

  const ctx = {
    lineCap: '',
    lineJoin: '',
    strokeStyle: '',
    fillStyle: '',
    lineWidth: 0,
    save() { depth++; },
    restore() { depth--; },
    translate() { transforms++; },
    rotate() { transforms++; },
    beginPath() { path = []; },
    moveTo(x, y) { path.push({ op: 'moveTo', x, y }); },
    lineTo(x, y) { path.push({ op: 'lineTo', x, y }); },
    arc(x, y, r, a0, a1) {
      arcs.push({ x, y, r, a0, a1, fillStyle: ctx.fillStyle });
      path.push({ op: 'arc', x, y, r });
    },
    stroke() {
      strokes.push({
        strokeStyle: ctx.strokeStyle,
        lineWidth: ctx.lineWidth,
        lineCap: ctx.lineCap,
        lineJoin: ctx.lineJoin,
        path: path.slice()
      });
    },
    fill() {
      fills.push({
        fillStyle: ctx.fillStyle,
        path: path.slice()
      });
    },
    fillRect(x, y, w, h) { fillRects.push({ x, y, w, h, fillStyle: ctx.fillStyle }); },
    strokeRect(x, y, w, h) { strokeRects.push({ x, y, w, h, strokeStyle: ctx.strokeStyle }); }
  };

  return {
    ctx,
    get depth() { return depth; },
    get transforms() { return transforms; },
    strokes,
    fills,
    arcs,
    fillRects,
    strokeRects
  };
}

function segsIntersect(a, b, eps = 1e-6) {
  const cross = (ax, ay, bx, by) => ax * by - ay * bx;
  const rx = a.x2 - a.x1, ry = a.y2 - a.y1;
  const sx = b.x2 - b.x1, sy = b.y2 - b.y1;
  const denom = cross(rx, ry, sx, sy);
  const qpx = b.x1 - a.x1, qpy = b.y1 - a.y1;
  if (Math.abs(denom) <= eps) {
    // Коллинеарные / параллельные отрезки: проверяем наложение только если они на одной прямой
    if (Math.abs(cross(qpx, qpy, rx, ry)) > eps) return false;
    const rLen2 = rx * rx + ry * ry;
    if (rLen2 <= eps) return false;
    const t0 = (qpx * rx + qpy * ry) / rLen2;
    const t1 = ((b.x2 - a.x1) * rx + (b.y2 - a.y1) * ry) / rLen2;
    const minT = Math.min(t0, t1), maxT = Math.max(t0, t1);
    return maxT > eps && minT < 1 - eps;
  }
  const t = cross(qpx, qpy, sx, sy) / denom;
  const u = cross(qpx, qpy, rx, ry) / denom;
  return t >= -eps && t <= 1 + eps && u >= -eps && u <= 1 + eps;
}

function assertNoCrossingSeams(seams, label) {
  for (let i = 0; i < seams.length; i++) {
    for (let j = i + 1; j < seams.length; j++) {
      const a = seams[i], b = seams[j];
      const maxX1 = Math.max(a.x1, a.x2), minX1 = Math.min(a.x1, a.x2);
      const maxY1 = Math.max(a.y1, a.y2), minY1 = Math.min(a.y1, a.y2);
      if (Math.max(b.x1, b.x2) < minX1 - 1e-5 || Math.min(b.x1, b.x2) > maxX1 + 1e-5) continue;
      if (Math.max(b.y1, b.y2) < minY1 - 1e-5 || Math.min(b.y1, b.y2) > maxY1 + 1e-5) continue;
      assert.equal(segsIntersect(a, b), false, `crossing seams on ${label}: #${i} and #${j}`);
    }
  }
}

function assertAllFinite(geom, label) {
  for (const kind of ['bridge', 'shorewalk']) {
    const b = geom[kind];
    for (const k of ['spans', 'seams', 'tintLight', 'tintDark', 'railHighlights']) {
      for (const s of b[k]) {
        assert.ok(
          Number.isFinite(s.x1) && Number.isFinite(s.y1) && Number.isFinite(s.x2) && Number.isFinite(s.y2),
          `non-finite coord in ${label}.${kind}.${k}`
        );
      }
    }
    for (const n of b.nails) {
      assert.ok(Number.isFinite(n.x) && Number.isFinite(n.y), `non-finite nail in ${label}.${kind}`);
    }
  }
}

test('3.3C5-1. Горизонтальный, вертикальный и диагональные (+45° / -45°) мосты', () => {
  const cases = [
    {
      name: 'H',
      map: makeMap(7, 5, [[1, 2], [2, 2], [3, 2], [4, 2]], [[2, 1], [2, 3], [3, 1], [3, 3]]),
      angle: 0,
      count: 3
    },
    {
      name: 'V',
      map: makeMap(5, 7, [[2, 1], [2, 2], [2, 3], [2, 4]], [[1, 2], [3, 2], [1, 3], [3, 3]]),
      angle: Math.PI / 2,
      count: 3
    },
    {
      name: 'NW-SE (+45)',
      map: makeMap(6, 6, [[1, 1], [2, 2], [3, 3]], [[2, 1], [1, 2], [3, 2], [2, 3]]),
      angle: Math.PI / 4,
      count: 2
    },
    {
      name: 'NE-SW (-45)',
      map: makeMap(6, 6, [[1, 3], [2, 2], [3, 1]], [[1, 2], [2, 3], [2, 1], [3, 2]]),
      angle: -Math.PI / 4,
      count: 2
    }
  ];

  for (const tc of cases) {
    const { decks } = collectBridgeDecks(tc.map);
    assert.equal(decks.length, tc.count, tc.name);
    assert.ok(decks.every(d => d.kind === 'bridge'), tc.name);
    const geom = buildBridgeRenderGeometry(decks);
    assertAllFinite(geom, tc.name);
    assert.equal(geom.shorewalk.spans.length, 0, tc.name);
    assert.equal(geom.bridge.spans.length, tc.count, tc.name);
    assert.ok(geom.bridge.tintLight.length > 0 && geom.bridge.tintDark.length > 0, tc.name);
    assert.equal(geom.bridge.railHighlights.length, tc.count * 2, tc.name);
    assert.equal(geom.bridge.nails.length, (geom.bridge.tintLight.length + geom.bridge.tintDark.length) * 2, tc.name);

    // Проверка перпендикулярности поперечных швов оси моста и параллельности бликов балок
    const ux = Math.cos(tc.angle), uy = Math.sin(tc.angle);
    for (const s of geom.bridge.seams) {
      const dx = s.x2 - s.x1, dy = s.y2 - s.y1;
      const len = Math.hypot(dx, dy);
      const dot = Math.abs(dx * ux + dy * uy) / len;
      assert.ok(dot < 1e-6, `${tc.name} seam not perpendicular: dot=${dot}`);
      assert.ok(Math.abs(len - 0.208) < 1e-6, `${tc.name} seam length=${len}`);
    }
    for (const rh of geom.bridge.railHighlights) {
      const dx = rh.x2 - rh.x1, dy = rh.y2 - rh.y1;
      const len = Math.hypot(dx, dy);
      const cross = Math.abs(dx * uy - dy * ux) / len;
      assert.ok(cross < 1e-6, `${tc.name} rail highlight not parallel: cross=${cross}`);
    }
    assertNoCrossingSeams(geom.bridge.seams, tc.name);
  }
});

test('3.3C5-2. Многоклеточный мост: непрерывность полотна и продольных балок без разрывов', () => {
  const m = makeMap(
    9, 5,
    [[1, 2], [2, 2], [3, 2], [4, 2], [5, 2], [6, 2], [7, 2]],
    [[2, 1], [3, 1], [4, 1], [5, 1], [6, 1], [2, 3], [3, 3], [4, 3], [5, 3], [6, 3]]
  );
  const { decks } = collectBridgeDecks(m);
  assert.equal(decks.length, 6);
  const geom = buildBridgeRenderGeometry(decks);
  assert.equal(geom.bridge.spans.length, 6);

  // Каждый смежный пролёт состыкуется точно с нулевым зазором
  const sortedSpans = geom.bridge.spans.slice().sort((a, b) => a.x1 - b.x1);
  for (let i = 1; i < sortedSpans.length; i++) {
    const gap = Math.hypot(sortedSpans[i].x1 - sortedSpans[i - 1].x2, sortedSpans[i].y1 - sortedSpans[i - 1].y2);
    assert.ok(gap < 1e-9, `span gap at joint ${i}: ${gap}`);
  }

  // Продольные световые грани балок на обеих сторонах (верхняя/нижняя) также непрерывны на коллинеарных стыках
  for (const sideSign of [-1, 1]) {
    const rails = geom.bridge.railHighlights
      .filter(r => Math.sign(r.y1 - 2.5) === sideSign)
      .sort((a, b) => a.x1 - b.x1);
    assert.equal(rails.length, 6);
    for (let i = 1; i < rails.length; i++) {
      const gap = Math.hypot(rails[i].x1 - rails[i - 1].x2, rails[i].y1 - rails[i - 1].y2);
      assert.ok(gap < 1e-9, `rail highlight gap side=${sideSign} joint=${i}: ${gap}`);
    }
    // Проверяем отступ 0.135 T от оси y = 2.5
    for (const r of rails) {
      assert.ok(Math.abs(Math.abs(r.y1 - 2.5) - 0.135) < 1e-9);
    }
  }
  assertNoCrossingSeams(geom.bridge.seams, 'multi-tile');
});

test('3.3C5-3. Соединения 90°, 135°, deg=3, deg=4 и стык bridge + shorewalk без перекрестий швов', () => {
  const cases = [
    ['bend-90', makeMap(5, 5, [[1, 2], [2, 2], [2, 3]], [[2, 1]])],
    ['bend-135', makeMap(6, 5, [[1, 2], [2, 2], [3, 3]], [[2, 1], [3, 2]])],
    ['deg-3', makeMap(5, 5, [[1, 2], [2, 2], [3, 2], [2, 3]], [[2, 1]])],
    ['deg-4-x', makeMap(5, 5, [[1, 1], [3, 1], [2, 2], [1, 3], [3, 3]], [[2, 1]])],
    ['bridge-meets-shorewalk', makeMap(7, 5, [[1, 2], [2, 2], [3, 2], [4, 2], [5, 2]], [[2, 1], [2, 3], [3, 1], [4, 1]])]
  ];

  for (const [label, m] of cases) {
    const { decks } = collectBridgeDecks(m);
    assert.ok(decks.length >= 2, label);
    const geom = buildBridgeRenderGeometry(decks);
    assertAllFinite(geom, label);
    assertNoCrossingSeams([...geom.bridge.seams, ...geom.shorewalk.seams], label);
  }

  // На стыке bridge и shorewalk оба типа присутствуют и не имеют наложений швов
  const mMix = cases[4][1];
  const mixDecks = collectBridgeDecks(mMix).decks;
  assert.ok(mixDecks.some(d => d.kind === 'bridge'));
  assert.ok(mixDecks.some(d => d.kind === 'shorewalk'));
});

test('3.3C5-4. Батчевые слои drawRoads: без двойных контуров, без per-plank трансформаций, порядок слоёв', () => {
  // Карта с одновременно shorewalk и bridge
  const m = makeMap(7, 5, [[1, 2], [2, 2], [3, 2], [4, 2], [5, 2]], [[2, 1], [2, 3], [3, 1], [4, 1]]);
  const rec = makeRecordingCtx();
  AdventureView.prototype.drawRoads.call(null, rec.ctx, m, 0, 0, m.width - 1, m.height - 1, 72, { x: 0, y: 0 });

  assert.equal(rec.depth, 0);
  assert.equal(rec.transforms, 0, 'C5 batched drawRoads must not call per-plank translate/rotate');
  assert.equal(rec.fillRects.length, 0, 'no legacy plank fillRects on non-plaza map');
  assert.equal(rec.strokeRects.length, 0, 'no legacy plank strokeRects');

  // Проверяем точный порядок слоёв по цветам:
  // 4 базовых слоя дороги -> 4 слоя shorewalk -> 8 слоёв bridge (+ 1 fill для гвоздей при T=72)
  const expectedStyles = [
    // Дорога
    'rgba(54, 40, 24, 0.28)',
    'rgba(92, 68, 42, 0.42)',
    '#b99d6c',
    'rgba(224, 204, 162, 0.34)',
    // Shorewalk (проще: тень, край, полотно, мягкие швы)
    'rgba(30, 19, 9, 0.16)',
    '#5e3f22',
    '#9e7b51',
    'rgba(54, 34, 16, 0.26)',
    // Bridge (полный: тень, основание, балки, полотно, tintLight, tintDark, швы, блик балок)
    'rgba(20, 12, 6, 0.26)',
    '#3f2713',
    '#613c1d',
    '#9b7143',
    'rgba(176, 136, 86, 0.34)',
    'rgba(116, 80, 44, 0.22)',
    'rgba(48, 28, 12, 0.46)',
    'rgba(125, 82, 44, 0.72)'
  ];
  assert.deepEqual(rec.strokes.map(s => s.strokeStyle), expectedStyles);
  assert.equal(rec.fills.length, 1, 'nails must be batched into one fill() call');
  assert.ok(rec.arcs.length > 0 && rec.arcs.every(a => a.fillStyle === 'rgba(42, 24, 10, 0.48)'));

  // В методе отрисовки сохраняется порядок drawShorelines < drawTacticalGrid < drawRoads
  const src = fs.readFileSync('src/render/adventure-view.js', 'utf8');
  const shorePos = src.indexOf('this.drawShorelines(c, m, x0, y0, x1, y1, T, cam);');
  const gridPos = src.indexOf('this.drawTacticalGrid(c, m, x0, y0, x1, y1, T, cam);');
  const roadPos = src.indexOf('this.drawRoads(c, m, x0, y0, x1, y1, T, cam);');
  assert.ok(shorePos >= 0 && gridPos > shorePos && roadPos > gridPos, 'layer order must stay shorelines -> grid -> roads');
});

test('3.3C5-5. Масштабирование T = 24, 48, 72, 108: zoom-gating деталей и мягкость швов', () => {
  const m = makeMap(7, 5, [[1, 2], [2, 2], [3, 2], [4, 2]], [[2, 1], [2, 3], [3, 1], [3, 3]]);

  const runAt = (T) => {
    const rec = makeRecordingCtx();
    AdventureView.prototype.drawRoads.call(null, rec.ctx, m, 0, 0, m.width - 1, m.height - 1, T, { x: 0, y: 0 });
    return rec;
  };

  const r24 = runAt(24);
  const r48 = runAt(48);
  const r72 = runAt(72);
  const r108 = runAt(108);

  // T = 24: без бликов балок и без гвоздей; смягчённые швы alpha=0.24
  assert.ok(!r24.strokes.some(s => s.strokeStyle === 'rgba(125, 82, 44, 0.72)'));
  assert.ok(r24.strokes.some(s => s.strokeStyle === 'rgba(48, 28, 12, 0.24)'));
  assert.equal(r24.arcs.length, 0);

  // T = 48: блики балок включены, гвозди ещё выключены; швы alpha=0.38
  assert.ok(r48.strokes.some(s => s.strokeStyle === 'rgba(125, 82, 44, 0.72)'));
  assert.ok(r48.strokes.some(s => s.strokeStyle === 'rgba(48, 28, 12, 0.38)'));
  assert.equal(r48.arcs.length, 0);

  // T = 72 и T = 108: блики балок и гвозди включены; швы alpha=0.46
  for (const [T, r] of [[72, r72], [108, r108]]) {
    assert.ok(r.strokes.some(s => s.strokeStyle === 'rgba(125, 82, 44, 0.72)'), `T=${T} highlight`);
    assert.ok(r.strokes.some(s => s.strokeStyle === 'rgba(48, 28, 12, 0.46)'), `T=${T} seam`);
    assert.ok(r.arcs.length > 0, `T=${T} nails`);
    assert.ok(Math.abs(r.arcs[0].r - T * 0.013) < 1e-9, `T=${T} nail radius`);
  }

  // Ширина слоёв масштабируется строго пропорционально T
  const base48 = r48.strokes.find(s => s.strokeStyle === '#3f2713');
  const beam48 = r48.strokes.find(s => s.strokeStyle === '#613c1d');
  const deck48 = r48.strokes.find(s => s.strokeStyle === '#9b7143');
  assert.ok(Math.abs(base48.lineWidth - 48 * 0.35) < 1e-9);
  assert.ok(Math.abs(beam48.lineWidth - 48 * 0.325) < 1e-9);
  assert.ok(Math.abs(deck48.lineWidth - 48 * 0.215) < 1e-9);
  assert.ok(base48.lineWidth > beam48.lineWidth && beam48.lineWidth > deck48.lineWidth);
});

test('3.3C5-6. seeds=1..100, отсутствие мутаций, некорректный ввод, сохранение классификации C4 и SW v32', () => {
  // Некорректный/пустой ввод
  const empty = buildBridgeRenderGeometry([]);
  assert.equal(empty.bridge.spans.length, 0);
  assert.equal(empty.shorewalk.spans.length, 0);
  const nil = buildBridgeRenderGeometry(null);
  assert.equal(nil.bridge.spans.length, 0);
  assert.equal(nil.shorewalk.spans.length, 0);

  // Существующие игровые карты: seed=7 сохраняет shorewalk, seed=1 и seed=23 сохраняют bridge
  const m7 = createDemoMap(7);
  const d7 = collectBridgeDecks(m7);
  assert.ok(d7.decks.length > 0 && d7.decks.every(d => d.kind === 'shorewalk'));
  const g7 = buildBridgeRenderGeometry(d7.decks);
  assert.ok(g7.shorewalk.spans.length > 0 && g7.bridge.spans.length === 0);

  const m1 = createDemoMap(1);
  const roadsBefore = [...m1.roads];
  const terrainBefore = Array.from(m1.terrain);
  const segsBefore = collectRoadSegments(m1);
  const plazasBefore = collectRoadPlazas(m1);
  const d1 = collectBridgeDecks(m1);
  const decksSnapshot = JSON.stringify(d1.decks);
  const g1 = buildBridgeRenderGeometry(d1.decks);
  assert.ok(g1.bridge.spans.length > 0 && g1.shorewalk.spans.length > 0);
  assert.equal(JSON.stringify(d1.decks), decksSnapshot, 'must not mutate decks input');
  assert.deepEqual(m1.roads, roadsBefore);
  assert.deepEqual(Array.from(m1.terrain), terrainBefore);
  assert.deepEqual(collectRoadSegments(m1), segsBefore);
  assert.deepEqual(collectRoadPlazas(m1), plazasBefore);

  const m23 = createDemoMap(23);
  const d23 = collectBridgeDecks(m23);
  assert.ok(d23.decks.some(d => d.kind === 'bridge' && Math.abs(Math.abs(d.angle) - Math.PI / 4) < 1e-9));

  // Проверка seeds=1..100: конечные координаты, отсутствие перекрестий швов
  let totalBridgeSpans = 0, totalShorewalkSpans = 0;
  for (let seed = 1; seed <= 100; seed++) {
    const m = createDemoMap(seed);
    const { decks } = collectBridgeDecks(m);
    const geom = buildBridgeRenderGeometry(decks);
    assertAllFinite(geom, `seed=${seed}`);
    assertNoCrossingSeams([...geom.bridge.seams, ...geom.shorewalk.seams], `seed=${seed}`);
    totalBridgeSpans += geom.bridge.spans.length;
    totalShorewalkSpans += geom.shorewalk.spans.length;
  }
  assert.equal(totalBridgeSpans, 271, 'must preserve exact C4 bridge count across seeds 1..100');
  assert.equal(totalShorewalkSpans, 853, 'must preserve exact C4 shorewalk count across seeds 1..100');

  // Проверка SW cache === homm-proto-v32 и отсутствие ?bridgePreview / showcase карт
  const swSrc = fs.readFileSync('sw.js', 'utf8');
  assert.match(swSrc, /const CACHE = 'homm-proto-v32';/);
  const advSrc = fs.readFileSync('src/render/adventure-view.js', 'utf8');
  assert.equal(/bridgePreview/i.test(advSrc), false);
});
