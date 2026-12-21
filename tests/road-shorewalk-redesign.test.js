import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  AdventureView,
  ROAD_VISUAL_STYLE,
  collectRoadSegments,
  collectBridgeDecks,
  buildRoadRenderGeometry,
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
  const strokes = [];
  const fills = [];
  const arcs = [];
  const fillRects = [];
  const ctx = {
    lineCap: '',
    lineJoin: '',
    strokeStyle: '',
    fillStyle: '',
    lineWidth: 0,
    save() { depth++; },
    restore() { depth--; },
    translate() {},
    rotate() {},
    scale() {},
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    arc(x, y, r) { arcs.push({ x, y, r, fillStyle: ctx.fillStyle }); },
    stroke() {
      strokes.push({
        strokeStyle: ctx.strokeStyle,
        lineWidth: ctx.lineWidth,
        lineCap: ctx.lineCap,
        lineJoin: ctx.lineJoin
      });
    },
    fill() { fills.push({ fillStyle: ctx.fillStyle }); },
    fillRect(x, y, w, h) { fillRects.push({ x, y, w, h, fillStyle: ctx.fillStyle }); },
    strokeRect() {},
    drawImage() {}
  };
  return { ctx, get depth() { return depth; }, strokes, fills, arcs, fillRects };
}

test('3.3C6.2-1. Обычная грунтовая дорога не просвечивает под bridge и полными shorewalk-участками', () => {
  // Горизонтальная дорога с полным мостом посередине
  const mBridge = makeMap(7, 5, [[1, 2], [2, 2], [3, 2], [4, 2], [5, 2]], [[2, 1], [2, 3], [3, 1], [3, 3], [4, 1], [4, 3]]);
  const segB = collectRoadSegments(mBridge);
  const { decks: decksB } = collectBridgeDecks(mBridge, 0, 0, mBridge.width - 1, mBridge.height - 1, segB);
  const roadB = buildRoadRenderGeometry(segB, decksB);
  for (const s of roadB.spans) {
    for (const d of decksB) {
      if (d.kind === 'bridge' || d.mode === 'full') {
        const mx = (s.x1 + s.x2) * 0.5;
        const my = (s.y1 + s.y2) * 0.5;
        const dmx = (d.x1 + d.x2) * 0.5 + 0.5;
        const dmy = (d.y1 + d.y2) * 0.5 + 0.5;
        assert.ok(Math.hypot(mx - dmx, my - dmy) > 0.25, 'plain dirt road must not bleed under bridge');
      }
    }
  }

  // Горизонтальный shorewalk с частичными start/end подходами
  const mSw = makeMap(7, 5, [[1, 2], [2, 2], [3, 2], [4, 2], [5, 2]], [[2, 3], [3, 3], [4, 3]]);
  const segS = collectRoadSegments(mSw);
  const { decks: decksS } = collectBridgeDecks(mSw, 0, 0, mSw.width - 1, mSw.height - 1, segS);
  const fullSw = decksS.filter(d => d.kind === 'shorewalk' && d.mode === 'full');
  const partSw = decksS.filter(d => d.kind === 'shorewalk' && (d.mode === 'start' || d.mode === 'end'));
  assert.ok(fullSw.length > 0 && partSw.length > 0);
  const roadS = buildRoadRenderGeometry(segS, decksS);
  for (const s of roadS.spans) {
    for (const d of fullSw) {
      const mx = (s.x1 + s.x2) * 0.5, my = (s.y1 + s.y2) * 0.5;
      const dmx = (d.x1 + d.x2) * 0.5 + 0.5, dmy = (d.y1 + d.y2) * 0.5 + 0.5;
      assert.ok(Math.hypot(mx - dmx, my - dmy) > 0.25, 'plain dirt road must not bleed under full shorewalk');
    }
  }
  // На частичных сегментах длина грунтовки должна быть аккуратно подрезана (<= 0.52)
  assert.ok(roadS.spans.some(s => Math.hypot(s.x2 - s.x1, s.y2 - s.y1) <= 0.521), 'partial shorewalk junction trims dirt road');
});

test('3.3C6.2-2. Обычная дорога: органические края, колеи, гребень, зерно грунта и LOD по T', () => {
  const m = makeMap(8, 7, [
    [1, 3], [2, 3], [3, 3], [4, 3], [5, 3], // H
    [3, 1], [3, 2], [3, 4], [3, 5]          // V (перекрёсток +)
  ]);
  const segs = collectRoadSegments(m);
  const geom = buildRoadRenderGeometry(segs, []);
  assert.equal(geom.spans.length, segs.length);
  assert.ok(geom.scuffLight.length > 0 && geom.scuffDark.length > 0);
  assert.equal(geom.ruts.length, segs.length * 2);
  assert.equal(geom.pebblesDark.length + geom.pebblesLight.length, 0, 'subpixel pebble dots remain disabled');
  assert.ok(geom.stonesDark.length > 0 && geom.stonesLight.length > 0, 'large faceted stones replace flickering pebbles');
  // Детерминированность
  assert.deepEqual(buildRoadRenderGeometry(segs, []), geom);

  // T = 24 and T = 48: faceted stone batches are enabled without subpixel pebble dots
  const r24 = makeRecordingCtx();
  AdventureView.prototype.drawRoads.call(null, r24.ctx, m, 0, 0, m.width - 1, m.height - 1, 24, { x: 0, y: 0 });
  assert.equal(r24.fills.length, 2);
  assert.equal(r24.strokes.length, 7);

  const r48 = makeRecordingCtx();
  AdventureView.prototype.drawRoads.call(null, r48.ctx, m, 0, 0, m.width - 1, m.height - 1, 48, { x: 0, y: 0 });
  assert.equal(r48.fills.length, 2);
  assert.ok(r48.fills.some(f => f.fillStyle === 'rgba(91, 67, 39, 0.54)'));
  assert.ok(r48.fills.some(f => f.fillStyle === 'rgba(222, 197, 151, 0.62)'));
  assert.equal(r48.strokes.find(s => s.strokeStyle === ROAD_VISUAL_STYLE.deckColor).lineWidth, 48 * ROAD_VISUAL_STYLE.deckWidth);
});

test('3.3C6.2-3. Shorewalk: плоские торцы (butt), лаги, торцевые брусья, площадки на поворотах и гвозди при T>=40', () => {
  // L-образный shorewalk с водой в углу — проверяет плоские концы, лаги и квадратную узловую площадку
  const m = makeMap(
    7, 7,
    [[1, 2], [2, 2], [3, 2], [3, 3], [3, 4]],
    [[2, 1], [3, 1], [4, 1], [4, 2], [4, 3]]
  );
  const segs = collectRoadSegments(m);
  const { decks } = collectBridgeDecks(m, 0, 0, m.width - 1, m.height - 1, segs);
  const swDecks = decks.filter(d => d.kind === 'shorewalk');
  assert.ok(swDecks.length >= 2);
  const bg = buildBridgeRenderGeometry(decks);
  assert.ok(bg.shorewalk.rails.length === bg.shorewalk.spans.length * 2);
  assert.ok(bg.shorewalk.railHighlights.length === bg.shorewalk.spans.length * 2);
  assert.ok(bg.shorewalk.endCaps.length >= 2, 'free ends must have timber end caps');
  assert.ok(bg.shorewalk.junctions.length >= 1, 'non-collinear shorewalk turn must emit square junction pad');
  assert.ok(bg.shorewalk.nails.length > 0);

  // T = 28: гвозди выключены, швы мягче (0.30), все слои строго lineCap='butt'
  const r28 = makeRecordingCtx();
  AdventureView.prototype.drawRoads.call(null, r28.ctx, m, 0, 0, m.width - 1, m.height - 1, 28, { x: 0, y: 0 });
  const sw28 = r28.strokes.filter(s => s.strokeStyle === '#3f2915' || s.strokeStyle === '#ab8050' || s.strokeStyle === '#6d4a28' || s.strokeStyle === '#4c321a');
  assert.equal(sw28.length, 4);
  assert.ok(sw28.every(s => s.lineCap === 'butt'), 'shorewalk must never use rounded worm caps');
  assert.ok(r28.strokes.some(s => s.strokeStyle === 'rgba(48, 28, 12, 0.3)'), 'softened seams at T<=28');
  assert.equal(r28.arcs.some(a => a.fillStyle === 'rgba(42, 26, 12, 0.58)'), false, 'nails hidden at T<40');

  // T = 48: гвозди включены, швы чётче (0.42), квадратные площадки нарисованы fillRect
  const r48 = makeRecordingCtx();
  AdventureView.prototype.drawRoads.call(null, r48.ctx, m, 0, 0, m.width - 1, m.height - 1, 48, { x: 0, y: 0 });
  assert.ok(r48.strokes.some(s => s.strokeStyle === 'rgba(48, 28, 12, 0.42)'));
  assert.ok(r48.arcs.some(a => a.fillStyle === 'rgba(42, 26, 12, 0.58)'), 'nails visible at T>=40');
  assert.ok(r48.fillRects.some(f => f.fillStyle === '#3f2915'), 'outer square junction pad');
  assert.ok(r48.fillRects.some(f => f.fillStyle === '#ab8050'), 'inner square junction deck');
});

test('3.3C6.2-4. Seeds 1..100: отсутствие NaN/дублей геометрии дороги, сохранность 271/853 и изоляция SW v37', () => {
  let totalBridge = 0;
  let totalShorewalk = 0;
  for (let seed = 1; seed <= 100; seed++) {
    const m = createDemoMap(seed);
    const segs = collectRoadSegments(m);
    const { decks } = collectBridgeDecks(m, 0, 0, m.width - 1, m.height - 1, segs);
    const rg = buildRoadRenderGeometry(segs, decks);
    for (const k of ['spans', 'scuffLight', 'scuffDark', 'ruts']) {
      for (const s of rg[k]) {
        assert.ok(Number.isFinite(s.x1) && Number.isFinite(s.y1) && Number.isFinite(s.x2) && Number.isFinite(s.y2), `seed=${seed} road.${k}`);
      }
    }
    for (const k of ['pebblesDark', 'pebblesLight']) {
      for (const p of rg[k]) {
        assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y), `seed=${seed} road.${k}`);
      }
    }
    totalBridge += decks.filter(d => d.kind === 'bridge').length;
    totalShorewalk += decks.filter(d => d.kind === 'shorewalk').length;
  }
  assert.equal(totalBridge, 271);
  assert.equal(totalShorewalk, 853);

  const swSrc = fs.readFileSync('sw.js', 'utf8');
  const mCache = swSrc.match(/const CACHE = 'homm-proto-v(\d+)';/);
  assert.ok(mCache && Number(mCache[1]) >= 37, `expected SW cache >= v37, got ${mCache?.[0]}`);
  assert.equal(swSrc.includes('bridge-test-map'), false, 'diagnostic map must not be in mandatory SW precache');
});
