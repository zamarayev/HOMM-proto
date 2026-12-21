import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  ASSET_MAP,
  BRIDGE_ATLAS,
  BRIDGE_ATLAS_KEYS,
  BRIDGE_ATLAS_SIZE,
  BRIDGE_JUNCTION_ATLAS,
  BRIDGE_JUNCTION_ATLAS_KEYS,
  BRIDGE_JUNCTION_ATLAS_SIZE
} from '../src/data/assetMap.js';
import {
  prepareBridgeAtlasFrame,
  getBridgeAtlasStatus
} from '../src/render/assets.js';
import {
  AdventureView,
  BRIDGE_TILE_STYLE,
  collectRoadSegments,
  collectRoadPlazas,
  collectBridgeDecks,
  selectBridgeTilePlan
} from '../src/render/adventure-view.js';
import { createDemoMap } from '../src/data/mapgen.js';

function makeMap(w, h, roadCoords, waterCoords = [], baseTerrain = 0) {
  const roads = new Array(w * h).fill(false);
  const terrain = new Uint8Array(w * h).fill(baseTerrain);
  for (const [x, y] of waterCoords) terrain[y * w + x] = 6;
  for (const [x, y] of roadCoords) roads[y * w + x] = true;
  return { width: w, height: h, roads, terrain };
}

function makeRecordingCtx({ throwOnDrawFrame = false } = {}) {
  let depth = 0;
  let path = [];
  const strokes = [];
  const fills = [];
  const draws = [];
  const ops = [];
  let transforms = 0;

  const ctx = {
    lineCap: '',
    lineJoin: '',
    strokeStyle: '',
    fillStyle: '',
    lineWidth: 0,
    save() { depth++; ops.push('save'); },
    restore() { depth--; ops.push('restore'); },
    translate(x, y) { transforms++; ops.push(['translate', x, y]); },
    rotate(a) { transforms++; ops.push(['rotate', a]); },
    scale(sx, sy) { transforms++; ops.push(['scale', sx, sy]); },
    beginPath() { path = []; },
    closePath() {},
    moveTo(x, y) { path.push(['M', x, y]); },
    lineTo(x, y) { path.push(['L', x, y]); },
    arc(x, y, r) { path.push(['A', x, y, r]); },
    stroke() {
      strokes.push({ strokeStyle: ctx.strokeStyle, lineWidth: ctx.lineWidth, count: path.length });
    },
    fill() { fills.push({ fillStyle: ctx.fillStyle, count: path.length }); },
    fillRect() {},
    strokeRect() {},
    drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh) {
      if (throwOnDrawFrame) throw new Error('boom');
      draws.push({ img, sx, sy, sw, sh, dx, dy, dw, dh });
    }
  };

  return {
    ctx,
    get depth() { return depth; },
    get transforms() { return transforms; },
    strokes,
    fills,
    draws,
    ops
  };
}

function makeMockBridgeCtx(throwOnDraw = false) {
  const calls = [];
  return {
    ready: true,
    calls,
    drawFrame(c, key, dx, dy, dw, dh) {
      if (throwOnDraw) throw new Error('drawFrame failure');
      const f = ASSET_MAP[key];
      if (!f) return false;
      calls.push({ key, dx, dy, dw, dh });
      c.drawImage({ tag: BRIDGE_ATLAS }, f.x, f.y, f.w, f.h, dx, dy, dw, dh);
      return true;
    }
  };
}

test('3.3C6-1. Ориентация пролётов: H (0°), V (90°), NW-SE (+45°), NE-SW (-45°)', () => {
  const cases = [
    { name: 'H', map: makeMap(7, 5, [[1, 2], [2, 2], [3, 2], [4, 2]], [[2, 1], [2, 3], [3, 1], [3, 3]]), key: 'bridge.straight_mid', angle: 0, count: 3, len: 1 },
    { name: 'V', map: makeMap(5, 7, [[2, 1], [2, 2], [2, 3], [2, 4]], [[1, 2], [3, 2], [1, 3], [3, 3]]), key: 'bridge.straight_mid', angle: Math.PI / 2, count: 3, len: 1 },
    { name: 'NW-SE', map: makeMap(6, 6, [[1, 1], [2, 2], [3, 3]], [[2, 1], [1, 2], [3, 2], [2, 3]]), key: 'bridge.diagonal', angle: Math.PI / 4, count: 2, len: Math.SQRT2 },
    { name: 'NE-SW', map: makeMap(6, 6, [[1, 3], [2, 2], [3, 1]], [[1, 2], [2, 3], [2, 1], [3, 2]]), key: 'bridge.diagonal', angle: -Math.PI / 4, count: 2, len: Math.SQRT2 }
  ];

  for (const tc of cases) {
    const { decks } = collectBridgeDecks(tc.map);
    const plan = selectBridgeTilePlan(decks);
    assert.equal(plan.spans.length, tc.count, tc.name);
    assert.equal(plan.endpoints.length, 2, `${tc.name} must cap both ends`);
    assert.equal(plan.junctions.length, 0, `${tc.name} collinear spans need no hub`);
    for (const s of plan.spans) {
      assert.equal(s.key, tc.key, tc.name);
      assert.ok(Math.abs(s.angle - tc.angle) < 1e-9, `${tc.name} angle=${s.angle}`);
      assert.ok(Math.abs(s.length - tc.len) < 1e-9, `${tc.name} length=${s.length}`);
      if (tc.key === 'bridge.diagonal') {
        assert.ok(Math.abs(s.preRotate - Math.PI / 4) < 1e-9);
        assert.ok(Math.abs(s.scaleX * BRIDGE_TILE_STYLE.diagNormLen - Math.SQRT2) < 1e-9, 'diagonal span must fill full sqrt(2) length');
        assert.ok(Math.abs(s.scaleY * BRIDGE_TILE_STYLE.diagNormThick - BRIDGE_TILE_STYLE.deckWidth) < 1e-9, 'diagonal thickness must match straight_mid');
      } else {
        assert.equal(s.drawH, BRIDGE_TILE_STYLE.frameHeight);
        assert.equal(s.drawW, tc.len);
      }
    }
  }
});

test('3.3C6-2. Концевые опоры (straight_end) направлены наружу к берегу и перекрывают торец пролёта', () => {
  const m = makeMap(7, 5, [[1, 2], [2, 2], [3, 2], [4, 2]], [[2, 1], [2, 3], [3, 1], [3, 3]]);
  const plan = selectBridgeTilePlan(collectBridgeDecks(m).decks);
  assert.equal(plan.endpoints.length, 2);
  const west = plan.endpoints.find(e => e.cx === 1.5);
  const east = plan.endpoints.find(e => e.cx === 4.5);
  assert.ok(west && east);
  assert.equal(west.key, 'bridge.straight_end');
  assert.equal(east.key, 'bridge.straight_end');
  // Западный берег смотрит влево (±π), восточный — вправо (0)
  assert.ok(Math.abs(Math.abs(west.angle) - Math.PI) < 1e-9);
  assert.ok(Math.abs(east.angle) < 1e-9);
  assert.ok(west.anchorOffsetX < 0 && east.anchorOffsetX < 0, 'slight overlap prevents hairline gap');
  assert.equal(west.drawH, BRIDGE_TILE_STYLE.frameHeight, 'end seam thickness must match straight_mid');
});

test('3.3C7.1-01. Узлы: отдельные тайлы поворота 135°, четырёх ориентаций T и перекрёстка', () => {
  // Синтетический 90° угол: все 4 ориентации
  const bends90 = [
    { name: 'W+S', decks: [
      { kind: 'bridge', x1: 1, y1: 2, x2: 2, y2: 2, angle: 0, length: 1, mode: 'full' },
      { kind: 'bridge', x1: 2, y1: 2, x2: 2, y2: 3, angle: Math.PI / 2, length: 1, mode: 'full' }
    ], rot: 0 },
    { name: 'N+W', decks: [
      { kind: 'bridge', x1: 2, y1: 1, x2: 2, y2: 2, angle: Math.PI / 2, length: 1, mode: 'full' },
      { kind: 'bridge', x1: 1, y1: 2, x2: 2, y2: 2, angle: 0, length: 1, mode: 'full' }
    ], rot: Math.PI / 2 },
    { name: 'E+N', decks: [
      { kind: 'bridge', x1: 2, y1: 2, x2: 3, y2: 2, angle: 0, length: 1, mode: 'full' },
      { kind: 'bridge', x1: 2, y1: 1, x2: 2, y2: 2, angle: Math.PI / 2, length: 1, mode: 'full' }
    ], rot: Math.PI },
    { name: 'S+E', decks: [
      { kind: 'bridge', x1: 2, y1: 2, x2: 2, y2: 3, angle: Math.PI / 2, length: 1, mode: 'full' },
      { kind: 'bridge', x1: 2, y1: 2, x2: 3, y2: 2, angle: 0, length: 1, mode: 'full' }
    ], rot: -Math.PI / 2 }
  ];
  for (const tc of bends90) {
    const plan = selectBridgeTilePlan(tc.decks);
    assert.equal(plan.junctions.length, 1, tc.name);
    assert.equal(plan.junctions[0].key, 'bridge.corner_90', tc.name);
    assert.ok(Math.abs(plan.junctions[0].angle - tc.rot) < 1e-9, `${tc.name} rot=${plan.junctions[0].angle}`);
  }

  // Тупой угол 135°
  const bend135 = [
    { kind: 'bridge', x1: 1, y1: 2, x2: 2, y2: 2, angle: 0, length: 1, mode: 'full' },
    { kind: 'bridge', x1: 2, y1: 2, x2: 3, y2: 3, angle: Math.PI / 4, length: Math.SQRT2, mode: 'full' }
  ];
  const p135 = selectBridgeTilePlan(bend135);
  assert.equal(p135.junctions.length, 1);
  assert.equal(p135.junctions[0].key, 'bridge.bend_135');
  assert.equal(p135.junctions[0].kind, 'bend_135');
  assert.ok(Math.abs(p135.junctions[0].angle + 3 * Math.PI / 4) < 1e-9, 'bend artwork must rotate to the actual W+SE orientation');

  const acute45 = selectBridgeTilePlan([
    { kind: 'bridge', x1: 2, y1: 2, x2: 3, y2: 2, length: 1, mode: 'full' },
    { kind: 'bridge', x1: 2, y1: 2, x2: 3, y2: 1, length: Math.SQRT2, mode: 'full' }
  ]);
  assert.equal(acute45.junctions[0].key, 'bridge.junction_hub', '45-degree acute bends must not use 135-degree artwork');

  // Развилки deg=3 и deg=4
  const deg3 = [
    { kind: 'bridge', x1: 1, y1: 2, x2: 2, y2: 2, angle: 0, length: 1, mode: 'full' },
    { kind: 'bridge', x1: 2, y1: 2, x2: 3, y2: 2, angle: 0, length: 1, mode: 'full' },
    { kind: 'bridge', x1: 2, y1: 2, x2: 2, y2: 3, angle: Math.PI / 2, length: 1, mode: 'full' }
  ];
  const p3 = selectBridgeTilePlan(deg3);
  assert.equal(p3.junctions.length, 1);
  assert.equal(p3.junctions[0].key, 'bridge.t_junction');
  assert.equal(p3.junctions[0].kind, 'tee');
  assert.equal(p3.junctions[0].angle, 0);
  assert.equal(p3.endpoints.length, 3);

  const tees = [
    { name: 'missing N', decks: deg3, angle: 0 },
    { name: 'missing E', decks: [
      { kind: 'bridge', x1: 1, y1: 2, x2: 2, y2: 2, length: 1, mode: 'full' },
      { kind: 'bridge', x1: 2, y1: 1, x2: 2, y2: 2, length: 1, mode: 'full' },
      { kind: 'bridge', x1: 2, y1: 2, x2: 2, y2: 3, length: 1, mode: 'full' }
    ], angle: Math.PI / 2 },
    { name: 'missing S', decks: [
      { kind: 'bridge', x1: 1, y1: 2, x2: 2, y2: 2, length: 1, mode: 'full' },
      { kind: 'bridge', x1: 2, y1: 2, x2: 3, y2: 2, length: 1, mode: 'full' },
      { kind: 'bridge', x1: 2, y1: 1, x2: 2, y2: 2, length: 1, mode: 'full' }
    ], angle: Math.PI },
    { name: 'missing W', decks: [
      { kind: 'bridge', x1: 2, y1: 2, x2: 3, y2: 2, length: 1, mode: 'full' },
      { kind: 'bridge', x1: 2, y1: 1, x2: 2, y2: 2, length: 1, mode: 'full' },
      { kind: 'bridge', x1: 2, y1: 2, x2: 2, y2: 3, length: 1, mode: 'full' }
    ], angle: -Math.PI / 2 }
  ];
  for (const tc of tees) {
    const p = selectBridgeTilePlan(tc.decks);
    assert.equal(p.junctions.length, 1, tc.name);
    assert.equal(p.junctions[0].key, 'bridge.t_junction', tc.name);
    assert.ok(Math.abs(p.junctions[0].angle - tc.angle) < 1e-9, tc.name);
  }

  const cross = [
    { kind: 'bridge', x1: 1, y1: 2, x2: 2, y2: 2, length: 1, mode: 'full' },
    { kind: 'bridge', x1: 2, y1: 2, x2: 3, y2: 2, length: 1, mode: 'full' },
    { kind: 'bridge', x1: 2, y1: 1, x2: 2, y2: 2, length: 1, mode: 'full' },
    { kind: 'bridge', x1: 2, y1: 2, x2: 2, y2: 3, length: 1, mode: 'full' }
  ];
  const p4 = selectBridgeTilePlan(cross);
  assert.equal(p4.junctions.length, 1);
  assert.equal(p4.junctions[0].key, 'bridge.crossroads');
  assert.equal(p4.junctions[0].kind, 'crossroads');
  assert.equal(p4.endpoints.length, 4);
});

test('3.3C6-4. Непрерывность многоклеточного пролёта без разрывов между тайлами', () => {
  const m = makeMap(
    9, 5,
    [[1, 2], [2, 2], [3, 2], [4, 2], [5, 2], [6, 2], [7, 2]],
    [[2, 1], [3, 1], [4, 1], [5, 1], [6, 1], [2, 3], [3, 3], [4, 3], [5, 3], [6, 3]]
  );
  const plan = selectBridgeTilePlan(collectBridgeDecks(m).decks);
  assert.equal(plan.spans.length, 6);
  const sorted = plan.spans.slice().sort((a, b) => a.cx - b.cx);
  for (let i = 1; i < sorted.length; i++) {
    const prevRight = sorted[i - 1].cx + sorted[i - 1].drawW * 0.5;
    const nextLeft = sorted[i].cx - sorted[i].drawW * 0.5;
    assert.ok(Math.abs(nextLeft - prevRight) < 1e-9, `gap at span ${i}: ${nextLeft - prevRight}`);
  }
});

test('3.3C6-5. Валидность PNG-атласа bridges.png, bridges.json и регистрация ASSET_MAP', () => {
  const pngPath = 'public/assets/atlas/bridges.png';
  const jsonPath = 'public/assets/atlas/bridges.json';
  const buf = fs.readFileSync(pngPath);
  // PNG signature
  assert.deepEqual([...buf.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  // IHDR width/height/bitDepth/colorType (RGBA = 6)
  const w = buf.readUInt32BE(16);
  const h = buf.readUInt32BE(20);
  const bitDepth = buf[24];
  const colorType = buf[25];
  assert.equal(w, BRIDGE_ATLAS_SIZE.width);
  assert.equal(h, BRIDGE_ATLAS_SIZE.height);
  assert.equal(bitDepth, 8);
  assert.equal(colorType, 6, 'atlas must be RGBA PNG');

  const meta = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
  assert.equal(meta.width, 640);
  assert.equal(meta.height, 128);
  assert.equal(meta.tileWidth, 128);
  assert.equal(meta.tileHeight, 128);
  assert.equal(meta.frameCount, 5);
  assert.equal(meta.frames.length, 5);

  assert.equal(BRIDGE_ATLAS, 'bridges');
  assert.equal(BRIDGE_ATLAS_KEYS.length, 5);
  for (const key of BRIDGE_ATLAS_KEYS) {
    const f = ASSET_MAP[key];
    const mf = meta.frames.find(x => x.id === key);
    assert.ok(f && mf, `missing key ${key}`);
    assert.equal(f.atlas, 'bridges');
    assert.equal(f.x, mf.x);
    assert.equal(f.y, mf.y);
    assert.equal(f.w, mf.width);
    assert.equal(f.h, mf.height);
    assert.ok(f.x >= 0 && f.y >= 0 && f.x + f.w <= w && f.y + f.h <= h);
  }
  assert.equal(BRIDGE_JUNCTION_ATLAS, 'bridge_junctions');
  assert.equal(BRIDGE_JUNCTION_ATLAS_SIZE.width, 384);
  assert.equal(BRIDGE_JUNCTION_ATLAS_SIZE.height, 128);
  const junctionMeta = JSON.parse(fs.readFileSync('public/assets/atlas/bridge_junctions.json', 'utf8'));
  const junctionSvg = fs.readFileSync('public/assets/atlas/bridge_junctions.svg', 'utf8');
  assert.equal(junctionMeta.frameCount, 3);
  assert.deepEqual(junctionMeta.frames.map(f => f.id), [...BRIDGE_JUNCTION_ATLAS_KEYS]);
  for (const key of BRIDGE_JUNCTION_ATLAS_KEYS) {
    const f = ASSET_MAP[key];
    const mf = junctionMeta.frames.find(x => x.id === key);
    assert.ok(f && mf, `missing dedicated bridge junction frame ${key}`);
    assert.equal(f.atlas, BRIDGE_JUNCTION_ATLAS);
    assert.equal(f.x, mf.x);
    assert.equal(f.y, mf.y);
    assert.equal(f.w, mf.width);
    assert.equal(f.h, mf.height);
    assert.ok(junctionSvg.includes(key.replace('bridge.', '')));
  }
});

test('3.3C6-6. Обычная дорога и shorewalk не получают тайлы моста; seed=7 не использует bridges.png', () => {
  const mRoad = makeMap(6, 5, [[1, 2], [2, 2], [3, 2], [4, 2]], []);
  const recRoad = makeRecordingCtx();
  const mockRoad = makeMockBridgeCtx();
  AdventureView.prototype.drawRoads.call(null, recRoad.ctx, mRoad, 0, 0, 5, 4, 48, { x: 0, y: 0 }, mockRoad);
  assert.equal(mockRoad.calls.length, 0);
  assert.equal(recRoad.draws.length, 0);
  assert.equal(recRoad.strokes.length, 7);

  const mDefault = createDemoMap(); // seed=7
  const recDef = makeRecordingCtx();
  const mockDef = makeMockBridgeCtx();
  AdventureView.prototype.drawRoads.call(null, recDef.ctx, mDefault, 0, 0, mDefault.width - 1, mDefault.height - 1, 48, { x: 0, y: 0 }, mockDef);
  assert.equal(mockDef.calls.length, 0, 'seed=7 has 0 bridge segments, only shorewalk');
  assert.equal(recDef.draws.length, 0);
  assert.equal(recDef.strokes.length, 17, '7 road + 10 shorewalk strokes');
  assert.ok(recDef.strokes.some(s => s.strokeStyle === '#3f2915'));
  assert.ok(recDef.strokes.some(s => s.strokeStyle === '#ab8050'));
  assert.ok(recDef.strokes.some(s => s.strokeStyle === '#6d4a28'));
});

test('3.3C6-7. Реальные seeds 1, 3, 23: модульные тайлы рисуются строго по C4-сегментам моста', () => {
  const expected = [
    { seed: 1, bridge: 5, shorewalk: 10 },
    { seed: 3, bridge: 3, shorewalk: 15 },
    { seed: 23, bridge: 3, shorewalk: 12 },
    { seed: 7, bridge: 0, shorewalk: 6 }
  ];

  for (const tc of expected) {
    const m = createDemoMap(tc.seed);
    const { decks } = collectBridgeDecks(m);
    const brCount = decks.filter(d => d.kind === 'bridge').length;
    const swCount = decks.filter(d => d.kind === 'shorewalk').length;
    assert.equal(brCount, tc.bridge, `seed=${tc.seed} bridge count`);
    assert.equal(swCount, tc.shorewalk, `seed=${tc.seed} shorewalk count`);

    const plan = selectBridgeTilePlan(decks);
    assert.equal(plan.spans.length, tc.bridge, `seed=${tc.seed} span tiles`);

    const rec = makeRecordingCtx();
    const mock = makeMockBridgeCtx();
    AdventureView.prototype.drawRoads.call(null, rec.ctx, m, 0, 0, m.width - 1, m.height - 1, 48, { x: 0, y: 0 }, mock);
    assert.equal(rec.depth, 0, `seed=${tc.seed} save/restore balanced`);
    assert.equal(mock.calls.length, plan.spans.length + plan.endpoints.length + plan.junctions.length);
    if (tc.bridge > 0) {
      // 7 road + 10 shorewalk + 1 shadow under modular bridge
      assert.equal(rec.strokes.length, 18, `seed=${tc.seed} batched strokes`);
      assert.equal(rec.strokes[17].strokeStyle, BRIDGE_TILE_STYLE.shadowColor);
    }
  }
});

test('3.3C6-8. Неизменность классификации C4 across seeds=1..100 (271 bridge, 853 shorewalk)', () => {
  let totalBridge = 0;
  let totalShorewalk = 0;
  let totalHubs = 0;
  let totalBends135 = 0;
  let totalTees = 0;
  let totalCorners = 0;
  let totalEnds = 0;

  for (let seed = 1; seed <= 100; seed++) {
    const m = createDemoMap(seed);
    const { decks } = collectBridgeDecks(m);
    const br = decks.filter(d => d.kind === 'bridge');
    const sw = decks.filter(d => d.kind === 'shorewalk');
    const plan = selectBridgeTilePlan(decks);
    assert.equal(plan.spans.length, br.length, `seed=${seed}`);
    totalBridge += br.length;
    totalShorewalk += sw.length;
    totalEnds += plan.endpoints.length;
    totalCorners += plan.junctions.filter(j => j.key === 'bridge.corner_90').length;
    totalHubs += plan.junctions.filter(j => j.key === 'bridge.junction_hub').length;
    totalBends135 += plan.junctions.filter(j => j.key === 'bridge.bend_135').length;
    totalTees += plan.junctions.filter(j => j.key === 'bridge.t_junction').length;
  }

  assert.equal(totalBridge, 271);
  assert.equal(totalShorewalk, 853);
  assert.equal(totalEnds, 210);
  assert.equal(totalCorners, 0);
  assert.equal(totalHubs, 4); // четыре острых 45° поворота сохраняют универсальный hub fallback
  assert.equal(totalBends135, 110);
  assert.equal(totalTees, 0); // реальные degree-3 узлы этих seeds диагональные/нерегулярные и остаются на hub fallback
});

test('3.3C6-9. Отсутствие мутации входных данных decks, map, segments и plazas', () => {
  const m = createDemoMap(1);
  const roadsBefore = [...m.roads];
  const terrainBefore = Array.from(m.terrain);
  const segsBefore = collectRoadSegments(m);
  const plazasBefore = collectRoadPlazas(m);
  const decks = collectBridgeDecks(m).decks;
  const snap = JSON.stringify(decks);
  const plan = selectBridgeTilePlan(decks);
  assert.ok(plan.spans.length > 0);
  assert.equal(JSON.stringify(decks), snap);
  assert.deepEqual(m.roads, roadsBefore);
  assert.deepEqual(Array.from(m.terrain), terrainBefore);
  assert.deepEqual(collectRoadSegments(m), segsBefore);
  assert.deepEqual(collectRoadPlazas(m), plazasBefore);
  assert.deepEqual(selectBridgeTilePlan([]), { spans: [], endpoints: [], junctions: [] });
  assert.deepEqual(selectBridgeTilePlan(null), { spans: [], endpoints: [], junctions: [] });
});

test('3.3C6-10. Fallback при !ready, кэширование prepareBridgeAtlasFrame и баланс save/restore при ошибке', () => {
  const f1 = prepareBridgeAtlasFrame();
  const f2 = prepareBridgeAtlasFrame();
  assert.equal(f1.ready, false);
  assert.equal(f1, f2, 'NOT_READY singleton must be reused without allocation');
  const status = getBridgeAtlasStatus();
  assert.equal(status.ready, false);
  assert.equal(status.frameCount, 8);

  const m = createDemoMap(1);
  // Fallback path (no bridgeCtx / not ready)
  const recFb = makeRecordingCtx();
  AdventureView.prototype.drawRoads.call(null, recFb.ctx, m, 0, 0, m.width - 1, m.height - 1, 48, { x: 0, y: 0 }, f1);
  assert.equal(recFb.depth, 0);
  assert.equal(recFb.draws.length, 0);
  assert.equal(recFb.strokes.length, 27, 'fallback renders full C5.1 batched bridge on top of C6.2 road & shorewalk');

  // Exception inside drawFrame must still leave save/restore depth balanced at 0
  const recErr = makeRecordingCtx();
  const badCtx = makeMockBridgeCtx(true);
  assert.throws(() => {
    AdventureView.prototype.drawRoads.call(null, recErr.ctx, m, 0, 0, m.width - 1, m.height - 1, 48, { x: 0, y: 0 }, badCtx);
  }, /drawFrame failure/);
  assert.equal(recErr.depth, 0, 'save/restore must stay balanced even when drawFrame throws');
});

test('3.3C6-11. Service Worker >= homm-proto-v35 содержит bridges.png и bridges.json, все ASSETS существуют', () => {
  const swSrc = fs.readFileSync('sw.js', 'utf8');
  const swMatch = swSrc.match(/const CACHE = 'homm-proto-v(\d+)';/);
  assert.ok(swMatch && Number(swMatch[1]) >= 35, `expected SW cache >= v35, got ${swMatch?.[0]}`);
  assert.ok(swSrc.includes("'./assets/atlas/bridges.png'"));
  assert.ok(swSrc.includes("'./assets/atlas/bridges.json'"));
  assert.ok(swSrc.includes("'./assets/atlas/bridge_junctions.svg'"));
  assert.ok(swSrc.includes("'./assets/atlas/bridge_junctions.json'"));

  const listMatch = swSrc.match(/const ASSETS = \[([\s\S]*?)\];/);
  assert.ok(listMatch);
  const entries = [...listMatch[1].matchAll(/'([^']+)'/g)].map(x => x[1]);
  const missing = [];
  for (const rel of entries) {
    if (rel === './') continue;
    const clean = rel.replace(/^\.\//, '');
    const candidateA = clean;
    const candidateB = `public/${clean}`;
    if (!fs.existsSync(candidateA) && !fs.existsSync(candidateB)) missing.push(rel);
  }
  assert.deepEqual(missing, [], `missing SW precache files: ${missing.join(', ')}`);
});

test('3.3C6-12. Отсутствие debug/preview параметров и сохранение порядка слоёв', () => {
  const advSrc = fs.readFileSync('src/render/adventure-view.js', 'utf8');
  assert.equal(/bridgePreview/i.test(advSrc), false);
  const shorePos = advSrc.indexOf('this.drawShorelines(c, m, x0, y0, x1, y1, T, cam);');
  const gridPos = advSrc.indexOf('this.drawTacticalGrid(c, m, x0, y0, x1, y1, T, cam);');
  const roadPos = advSrc.indexOf('this.drawRoads(c, m, x0, y0, x1, y1, T, cam, bridgeCtx, roadCtx, shorewalkCtx);');
  assert.ok(shorePos >= 0 && gridPos > shorePos && roadPos > gridPos);
});
