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

function hexRgb(hex) {
  return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
}
function blendRgb(bg, fg, a) {
  return bg.map((v, i) => v * (1 - a) + fg[i] * a);
}
function relLum(rgb) {
  const c = rgb.map(v => {
    const n = v / 255;
    return n <= 0.03928 ? n / 12.92 : Math.pow((n + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
function contrastRatio(a, b) {
  const la = relLum(a), lb = relLum(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

test('3.3C5.1-1. Горизонтальный, вертикальный и диагональные (+45° / -45°) мосты: настил, балки, вторичные швы', () => {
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

    const ux = Math.cos(tc.angle), uy = Math.sin(tc.angle);
    const nx = -uy, ny = ux;
    // Поперечные швы строго перпендикулярны оси и утоплены внутрь настила (0.264 < 0.29)
    for (const s of geom.bridge.seams) {
      const dx = s.x2 - s.x1, dy = s.y2 - s.y1;
      const len = Math.hypot(dx, dy);
      const dot = Math.abs(dx * ux + dy * uy) / len;
      assert.ok(dot < 1e-6, `${tc.name} seam not perpendicular: dot=${dot}`);
      assert.ok(Math.abs(len - 0.264) < 1e-6, `${tc.name} seam length=${len}`);
    }
    // Блики продольных балок строго параллельны оси и расположены на центре балок (±0.185 T)
    for (const rh of geom.bridge.railHighlights) {
      const dx = rh.x2 - rh.x1, dy = rh.y2 - rh.y1;
      const len = Math.hypot(dx, dy);
      const cross = Math.abs(dx * uy - dy * ux) / len;
      assert.ok(cross < 1e-6, `${tc.name} rail highlight not parallel: cross=${cross}`);
    }
    // Болты расположены прямо на продольных балках (±0.185 T), а не в центре настила
    const span0 = geom.bridge.spans[0];
    for (const pt of geom.bridge.nails) {
      const dist = Math.abs((pt.x - span0.x1) * nx + (pt.y - span0.y1) * ny);
      assert.ok(Math.abs(dist - 0.185) < 1e-6, `${tc.name} bolt offset=${dist}`);
    }
    assertNoCrossingSeams(geom.bridge.seams, tc.name);
  }
});

test('3.3C5.1-2. Многоклеточный мост: непрерывность полотна и двух продольных балок без разрывов', () => {
  const m = makeMap(
    9, 5,
    [[1, 2], [2, 2], [3, 2], [4, 2], [5, 2], [6, 2], [7, 2]],
    [[2, 1], [3, 1], [4, 1], [5, 1], [6, 1], [2, 3], [3, 3], [4, 3], [5, 3], [6, 3]]
  );
  const { decks } = collectBridgeDecks(m);
  assert.equal(decks.length, 6);
  const geom = buildBridgeRenderGeometry(decks);
  assert.equal(geom.bridge.spans.length, 6);

  const sortedSpans = geom.bridge.spans.slice().sort((a, b) => a.x1 - b.x1);
  for (let i = 1; i < sortedSpans.length; i++) {
    const gap = Math.hypot(sortedSpans[i].x1 - sortedSpans[i - 1].x2, sortedSpans[i].y1 - sortedSpans[i - 1].y2);
    assert.ok(gap < 1e-9, `span gap at joint ${i}: ${gap}`);
  }

  for (const sideSign of [-1, 1]) {
    const rails = geom.bridge.railHighlights
      .filter(r => Math.sign(r.y1 - 2.5) === sideSign)
      .sort((a, b) => a.x1 - b.x1);
    assert.equal(rails.length, 6);
    for (let i = 1; i < rails.length; i++) {
      const gap = Math.hypot(rails[i].x1 - rails[i - 1].x2, rails[i].y1 - rails[i - 1].y2);
      assert.ok(gap < 1e-9, `rail highlight gap side=${sideSign} joint=${i}: ${gap}`);
    }
    for (const r of rails) {
      assert.ok(Math.abs(Math.abs(r.y1 - 2.5) - 0.185) < 1e-9);
    }
  }
  assertNoCrossingSeams(geom.bridge.seams, 'multi-tile');
});

test('3.3C5.1-3. Повороты 90°/135°, развилки deg=3/deg=4 и стык bridge + shorewalk без перекрестий', () => {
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

  const mixDecks = collectBridgeDecks(cases[4][1]).decks;
  assert.ok(mixDecks.some(d => d.kind === 'bridge'));
  assert.ok(mixDecks.some(d => d.kind === 'shorewalk'));
});

test('3.3C5.1-4. Визуальная иерархия bridge vs road vs shorewalk и батчевые слои без per-plank трансформаций', () => {
  const m = makeMap(7, 5, [[1, 2], [2, 2], [3, 2], [4, 2], [5, 2]], [[2, 1], [2, 3], [3, 1], [4, 1]]);
  const rec = makeRecordingCtx();
  AdventureView.prototype.drawRoads.call(null, rec.ctx, m, 0, 0, m.width - 1, m.height - 1, 72, { x: 0, y: 0 });

  assert.equal(rec.depth, 0);
  assert.equal(rec.transforms, 0, 'batched drawRoads must not call per-plank translate/rotate');
  assert.equal(rec.fillRects.length, 0, 'no legacy plank fillRects on non-plaza map');
  assert.equal(rec.strokeRects.length, 0, 'no legacy plank strokeRects');

  const expectedStyles = [
    // Обычная дорога (4 слоя)
    'rgba(54, 40, 24, 0.28)',
    'rgba(92, 68, 42, 0.42)',
    '#b99d6c',
    'rgba(224, 204, 162, 0.34)',
    // Shorewalk (простой береговой настил: шире обычной дороги, заметно проще капитального моста)
    'rgba(24, 16, 8, 0.22)',
    '#634124',
    '#9f7749',
    'rgba(50, 30, 14, 0.21)',
    // Bridge (тень, основание, балки, внутренний паз, основной настил, накат, вариация оттенков, деликатные швы, блик балок)
    'rgba(14, 9, 4, 0.34)',
    '#2c1a0d',
    '#5a371b',
    '#3e2512',
    '#a87442',
    'rgba(218, 174, 114, 0.22)',
    'rgba(212, 166, 108, 0.28)',
    'rgba(104, 66, 32, 0.24)',
    'rgba(46, 28, 12, 0.24)',
    'rgba(176, 126, 72, 0.72)'
  ];
  assert.deepEqual(rec.strokes.map(s => s.strokeStyle), expectedStyles);
  assert.equal(rec.fills.length, 1, 'beam bolts must be batched into one fill() call');
  assert.ok(rec.arcs.length > 0 && rec.arcs.every(a => a.fillStyle === 'rgba(30, 18, 8, 0.56)'));

  // Проверка иерархии контрастов при T=48: балки, внутренний паз и светлая грань балок > вариация досок > швы!
  const brDeck = hexRgb('#a87442');
  const brBeam = hexRgb('#5a371b');
  const brGroove = hexRgb('#3e2512');
  const brHi = blendRgb(brBeam, [176, 126, 72], 0.72);
  const brLight = blendRgb(brDeck, [212, 166, 108], 0.28);
  const brDark = blendRgb(brDeck, [104, 66, 32], 0.24);
  const brSeam48 = blendRgb(brDeck, [46, 28, 12], 0.19);
  const crGroove = contrastRatio(brDeck, brGroove);
  const crBeam = contrastRatio(brDeck, brBeam);
  const crHi = contrastRatio(brBeam, brHi);
  const crTint = contrastRatio(brLight, brDark);
  const crSeam = contrastRatio(brDeck, brSeam48);
  assert.ok(crGroove > crBeam && crBeam > crHi, 'groove and beams must anchor hierarchy');
  assert.ok(crBeam > crSeam && crHi > crSeam, 'beams must clearly outrank transverse seams');
  assert.ok(crTint > crSeam, 'plank tone variation must be softer-yet-stronger than dark seam stripes');
  assert.ok(crSeam < 1.35, `transverse seam contrast at T=48 too high: ${crSeam.toFixed(2)}`);

  // Трёхуровневая прогрессия ширин: ordinary road < shorewalk < bridge
  const roadShadow = rec.strokes.find(s => s.strokeStyle === 'rgba(54, 40, 24, 0.28)');
  const roadEdge = rec.strokes.find(s => s.strokeStyle === 'rgba(92, 68, 42, 0.42)');
  const roadDeck = rec.strokes.find(s => s.strokeStyle === '#b99d6c');
  const swShadow = rec.strokes.find(s => s.strokeStyle === 'rgba(24, 16, 8, 0.22)');
  const swBase = rec.strokes.find(s => s.strokeStyle === '#634124');
  const swDeck = rec.strokes.find(s => s.strokeStyle === '#9f7749');
  const brShadow = rec.strokes.find(s => s.strokeStyle === 'rgba(14, 9, 4, 0.34)');
  const brBase = rec.strokes.find(s => s.strokeStyle === '#2c1a0d');
  const brBeamSt = rec.strokes.find(s => s.strokeStyle === '#5a371b');
  const brDeckSt = rec.strokes.find(s => s.strokeStyle === '#a87442');
  assert.ok(swShadow.lineWidth > roadShadow.lineWidth, 'shorewalk shadow must extend outside ordinary road shadow');
  assert.ok(swBase.lineWidth > roadEdge.lineWidth * 1.2, 'shorewalk curb must clearly step outside ordinary road edge');
  assert.ok(swDeck.lineWidth > roadDeck.lineWidth * 1.15, 'shorewalk deck must be visibly wider than ordinary road');
  assert.ok(brBeamSt.lineWidth > roadShadow.lineWidth, 'bridge side beams must extend outside ordinary road shadow');
  assert.ok(brDeckSt.lineWidth > swDeck.lineWidth && swDeck.lineWidth > roadDeck.lineWidth, 'deck width must progress road < shorewalk < bridge');
  assert.ok(brBase.lineWidth > swBase.lineWidth * 1.4, 'bridge base must remain substantially heavier than shorewalk');
  assert.ok(brShadow.lineWidth > swShadow.lineWidth * 1.4, 'bridge shadow must remain substantially wider than shorewalk');

  // Контраст shorewalk vs ordinary road (обычная карта seed=7 содержит именно shorewalk!)
  const roadRgb = hexRgb('#b99d6c');
  const swRgb = hexRgb('#9f7749');
  const swBaseRgb = hexRgb('#634124');
  const swSeamRgb = blendRgb(swRgb, [50, 30, 14], 0.21);
  assert.ok(Math.hypot(roadRgb[0] - swRgb[0], roadRgb[1] - swRgb[1], roadRgb[2] - swRgb[2]) >= 50, 'shorewalk deck must differ clearly from ordinary road');
  assert.ok(contrastRatio(swRgb, swBaseRgb) > contrastRatio(swRgb, swSeamRgb), 'shorewalk curbs must outrank its seams');

  // Порядок слоёв в AdventureView сохраняется: shorelines -> grid -> roads
  const src = fs.readFileSync('src/render/adventure-view.js', 'utf8');
  const shorePos = src.indexOf('this.drawShorelines(c, m, x0, y0, x1, y1, T, cam);');
  const gridPos = src.indexOf('this.drawTacticalGrid(c, m, x0, y0, x1, y1, T, cam);');
  const roadPos = src.indexOf('this.drawRoads(c, m, x0, y0, x1, y1, T, cam');
  assert.ok(shorePos >= 0 && gridPos > shorePos && roadPos > gridPos, 'layer order must stay shorelines -> grid -> roads');
});

test('3.3C5.1-5. Масштабирование T = 24, 48, 72, 108: балки читаются с T=24, швы не доминируют', () => {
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

  // T = 24: верхние грани балок уже ВКЛЮЧЕНЫ, швы максимально мягкие (alpha=0.13), болты выключены
  assert.ok(r24.strokes.some(s => s.strokeStyle === 'rgba(176, 126, 72, 0.72)'), 'T=24 must show lit side beams');
  assert.ok(r24.strokes.some(s => s.strokeStyle === 'rgba(46, 28, 12, 0.13)'), 'T=24 must soften seams');
  assert.equal(r24.arcs.length, 0);

  // T = 48: балки видны, швы alpha=0.19, болты ещё выключены
  assert.ok(r48.strokes.some(s => s.strokeStyle === 'rgba(176, 126, 72, 0.72)'));
  assert.ok(r48.strokes.some(s => s.strokeStyle === 'rgba(46, 28, 12, 0.19)'));
  assert.equal(r48.arcs.length, 0);

  // T = 72 и T = 108: балки + болты на балках, швы остаются сдержанными (alpha=0.24)
  for (const [T, r] of [[72, r72], [108, r108]]) {
    assert.ok(r.strokes.some(s => s.strokeStyle === 'rgba(176, 126, 72, 0.72)'), `T=${T} highlight`);
    assert.ok(r.strokes.some(s => s.strokeStyle === 'rgba(46, 28, 12, 0.24)'), `T=${T} seam`);
    assert.ok(r.arcs.length > 0, `T=${T} beam bolts`);
    assert.ok(Math.abs(r.arcs[0].r - T * 0.013) < 1e-9, `T=${T} bolt radius`);
  }

  // Пропорции строго масштабируются с T и сохраняют убывающий порядок ширин
  const base48 = r48.strokes.find(s => s.strokeStyle === '#2c1a0d');
  const beam48 = r48.strokes.find(s => s.strokeStyle === '#5a371b');
  const groove48 = r48.strokes.find(s => s.strokeStyle === '#3e2512');
  const deck48 = r48.strokes.find(s => s.strokeStyle === '#a87442');
  assert.ok(Math.abs(base48.lineWidth - 48 * 0.48) < 1e-9);
  assert.ok(Math.abs(beam48.lineWidth - 48 * 0.43) < 1e-9);
  assert.ok(Math.abs(groove48.lineWidth - 48 * 0.31) < 1e-9);
  assert.ok(Math.abs(deck48.lineWidth - 48 * 0.29) < 1e-9);
  assert.ok(base48.lineWidth > beam48.lineWidth && beam48.lineWidth > groove48.lineWidth && groove48.lineWidth > deck48.lineWidth);
});

test('3.3C5.1-6. Default map (seed=7), seeds=1..100, неизменность C4, отсутствие мутаций и SW v34', () => {
  assert.equal(buildBridgeRenderGeometry([]).bridge.spans.length, 0);
  assert.equal(buildBridgeRenderGeometry(null).shorewalk.spans.length, 0);

  // Обычная стартовая карта createDemoMap() === seed=7 содержит ТОЛЬКО shorewalk (0 bridge)
  const mDefault = createDemoMap();
  const dDefault = collectBridgeDecks(mDefault);
  assert.equal(dDefault.decks.length, 6);
  assert.ok(dDefault.decks.every(d => d.kind === 'shorewalk'));
  const gDefault = buildBridgeRenderGeometry(dDefault.decks);
  assert.equal(gDefault.bridge.spans.length, 0);
  assert.equal(gDefault.shorewalk.spans.length, 6);

  // Проверяем реальный runtime-вызов drawRoads() на карте по умолчанию
  const recDef = makeRecordingCtx();
  AdventureView.prototype.drawRoads.call(null, recDef.ctx, mDefault, 0, 0, mDefault.width - 1, mDefault.height - 1, 48, { x: 0, y: 0 });
  assert.equal(recDef.strokes.length, 8, 'default map emits 4 road strokes + 4 shorewalk strokes');
  assert.equal(recDef.strokes.some(s => s.strokeStyle === '#5a371b'), false, 'default map has no bridge segments');
  assert.equal(recDef.strokes.some(s => s.strokeStyle === '#634124'), true, 'default map draws elevated shorewalk curb');
  assert.equal(recDef.strokes.some(s => s.strokeStyle === '#9f7749'), true, 'default map draws distinct shorewalk deck');
  assert.equal(recDef.arcs.length, 0, 'shorewalk must not draw bridge bolts');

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

  // Проверка SW cache >= homm-proto-v34 и отсутствие ?bridgePreview / showcase-карт
  const swSrc = fs.readFileSync('sw.js', 'utf8');
  const swMatch = swSrc.match(/const CACHE = 'homm-proto-v(\d+)';/);
  assert.ok(swMatch && Number(swMatch[1]) >= 34, `expected SW cache >= v34, got ${swMatch?.[0]}`);
  const advSrc = fs.readFileSync('src/render/adventure-view.js', 'utf8');
  assert.equal(/bridgePreview/i.test(advSrc), false);
});
