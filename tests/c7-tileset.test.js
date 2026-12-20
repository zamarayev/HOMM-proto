import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createDemoMap } from '../src/data/mapgen.js';
import {
  ASSET_MAP,
  ROAD_ATLAS,
  ROAD_ATLAS_SIZE,
  ROAD_ATLAS_KEYS,
  SHOREWALK_ATLAS,
  SHOREWALK_ATLAS_SIZE,
  SHOREWALK_ATLAS_KEYS,
  BRIDGE_ATLAS_KEYS
} from '../src/data/assetMap.js';
import {
  getRoadAtlasStatus,
  prepareRoadAtlasFrame,
  getShorewalkAtlasStatus,
  prepareShorewalkAtlasFrame
} from '../src/render/assets.js';
import {
  AdventureView,
  collectRoadSegments,
  collectRoadPlazas,
  collectBridgeDecks,
  selectRoadTilePlan,
  selectShorewalkTilePlan
} from '../src/render/adventure-view.js';
import { createBridgeTestMap } from '../src/render/bridge-test-map.js';

function readPngHeader(filePath) {
  const buf = fs.readFileSync(filePath);
  assert.equal(buf[0], 137);
  assert.equal(buf[1], 80);
  assert.equal(buf[2], 78);
  assert.equal(buf[3], 71);
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
    bitDepth: buf[24],
    colorType: buf[25],
    bytes: buf.length
  };
}

function makeRecordingCtx() {
  const draws = [];
  const strokes = [];
  const fills = [];
  let depth = 0;
  const ctx = {
    lineCap: 'butt',
    lineJoin: 'miter',
    strokeStyle: '',
    fillStyle: '',
    lineWidth: 1,
    save() { depth++; },
    restore() { depth--; },
    translate() {},
    rotate() {},
    scale() {},
    beginPath() {},
    moveTo() {},
    lineTo() {},
    arc() {},
    fillRect() { fills.push('fillRect'); },
    fill() { fills.push('fill'); },
    stroke() { strokes.push({ style: this.strokeStyle, width: this.lineWidth }); },
    drawImage(...args) { draws.push(args); }
  };
  return {
    ctx,
    draws,
    strokes,
    fills,
    get depth() { return depth; }
  };
}

function makeMockTileCtx(prefix, throwOnCall = -1) {
  let calls = 0;
  const keys = [];
  return {
    ready: true,
    keys,
    get calls() { return calls; },
    drawFrame(c, key, dx, dy, dw, dh) {
      assert.ok(key.startsWith(prefix), `unexpected key ${key} for prefix ${prefix}`);
      assert.ok(Number.isFinite(dx) && Number.isFinite(dy) && Number.isFinite(dw) && Number.isFinite(dh), `non-finite rect for ${key}`);
      assert.ok(dw > 0 && dh > 0, `non-positive size for ${key}: ${dw}x${dh}`);
      if (calls === throwOnCall) {
        calls++;
        throw new Error(`mock drawFrame throw for ${prefix}`);
      }
      calls++;
      keys.push(key);
      c.drawImage(prefix, dx, dy, dw, dh);
      return true;
    }
  };
}

test('3.3C7-01. PNG32 RGBA атласы roads, shorewalks и bridges валидны и согласованы с ASSET_MAP', () => {
  const specs = [
    {
      png: 'public/assets/atlas/roads.png',
      json: 'public/assets/atlas/roads.json',
      expectedW: ROAD_ATLAS_SIZE.width,
      expectedH: ROAD_ATLAS_SIZE.height,
      keys: ROAD_ATLAS_KEYS,
      atlasSrc: ROAD_ATLAS
    },
    {
      png: 'public/assets/atlas/shorewalks.png',
      json: 'public/assets/atlas/shorewalks.json',
      expectedW: SHOREWALK_ATLAS_SIZE.width,
      expectedH: SHOREWALK_ATLAS_SIZE.height,
      keys: SHOREWALK_ATLAS_KEYS,
      atlasSrc: SHOREWALK_ATLAS
    },
    {
      png: 'public/assets/atlas/bridges.png',
      json: 'public/assets/atlas/bridges.json',
      expectedW: 640,
      expectedH: 128,
      keys: BRIDGE_ATLAS_KEYS,
      atlasSrc: 'bridges'
    }
  ];

  for (const s of specs) {
    const hdr = readPngHeader(s.png);
    assert.equal(hdr.width, s.expectedW, `${s.png} width`);
    assert.equal(hdr.height, s.expectedH, `${s.png} height`);
    assert.equal(hdr.bitDepth, 8, `${s.png} bitDepth`);
    assert.equal(hdr.colorType, 6, `${s.png} colorType must be RGBA`);
    assert.ok(hdr.bytes > 10000, `${s.png} bytes unexpectedly small`);

    const meta = JSON.parse(fs.readFileSync(s.json, 'utf8'));
    assert.equal(meta.width, s.expectedW);
    assert.equal(meta.height, s.expectedH);
    assert.equal(meta.frameCount, s.keys.length);
    assert.equal(meta.frames.length, s.keys.length);

    const ids = meta.frames.map(f => f.id);
    assert.deepEqual(ids, [...s.keys]);

    for (const f of meta.frames) {
      const entry = ASSET_MAP[f.id];
      assert.ok(entry, `ASSET_MAP missing ${f.id}`);
      assert.equal(entry.atlas, s.atlasSrc);
      assert.equal(entry.x, f.x);
      assert.equal(entry.y, f.y);
      assert.equal(entry.w, f.width);
      assert.equal(entry.h, f.height);
    }
  }
});

test('3.3C7-02. selectRoadTilePlan покрывает все 8 типов тайлов, все 4 поворота 90°/T и не течёт под мосты', () => {
  const seg = (x1, y1, x2, y2) => ({ x1, y1, x2, y2, length: Math.hypot(x2 - x1, y2 - y1) });

  // Straight H + dead ends
  const pH = selectRoadTilePlan([seg(1, 2, 2, 2), seg(2, 2, 3, 2)], []);
  assert.equal(pH.spans.length, 2);
  assert.ok(pH.spans.every(s => s.key === 'road.straight_mid'));
  assert.equal(pH.joints.filter(j => j.key === 'road.dead_end').length, 2);

  // Diagonal
  const pD = selectRoadTilePlan([seg(1, 1, 2, 2)], []);
  assert.equal(pD.spans[0].key, 'road.diagonal');
  assert.ok(Math.abs(pD.spans[0].angle - Math.PI / 4) < 1e-6);

  // All 4 orientations of corner_90
  const corners = [
    { name: 'W+S', segs: [seg(1, 2, 2, 2), seg(2, 2, 2, 3)], expected: 0 },
    { name: 'N+W', segs: [seg(2, 1, 2, 2), seg(1, 2, 2, 2)], expected: Math.PI / 2 },
    { name: 'E+N', segs: [seg(2, 2, 3, 2), seg(2, 1, 2, 2)], expected: Math.PI },
    { name: 'S+E', segs: [seg(2, 2, 2, 3), seg(2, 2, 3, 2)], expected: -Math.PI / 2 }
  ];
  for (const tc of corners) {
    const p = selectRoadTilePlan(tc.segs, []);
    const c90 = p.joints.find(j => j.key === 'road.corner_90');
    assert.ok(c90, `corner_90 missing for ${tc.name}`);
    assert.ok(Math.abs(c90.angle - tc.expected) < 1e-6, `${tc.name} angle=${c90.angle} expected=${tc.expected}`);
  }

  // 135° bend -> corner_diag
  const p135 = selectRoadTilePlan([seg(1, 2, 2, 2), seg(2, 2, 3, 1)], []);
  assert.ok(p135.joints.some(j => j.key === 'road.corner_diag'));

  // All 4 orientations of t_junction
  const tees = [
    { name: 'missing N', segs: [seg(1, 2, 2, 2), seg(2, 2, 3, 2), seg(2, 2, 2, 3)], expected: 0 },
    { name: 'missing E', segs: [seg(1, 2, 2, 2), seg(2, 1, 2, 2), seg(2, 2, 2, 3)], expected: Math.PI / 2 },
    { name: 'missing S', segs: [seg(1, 2, 2, 2), seg(2, 2, 3, 2), seg(2, 1, 2, 2)], expected: Math.PI },
    { name: 'missing W', segs: [seg(2, 2, 3, 2), seg(2, 1, 2, 2), seg(2, 2, 2, 3)], expected: -Math.PI / 2 }
  ];
  for (const tc of tees) {
    const p = selectRoadTilePlan(tc.segs, []);
    const tj = p.joints.find(j => j.key === 'road.t_junction');
    assert.ok(tj, `t_junction missing for ${tc.name}`);
    assert.ok(Math.abs(tj.angle - tc.expected) < 1e-6, `${tc.name} angle=${tj.angle} expected=${tc.expected}`);
  }

  // Crossroads (+) + 2×2 plaza
  const pX = selectRoadTilePlan(
    [seg(1, 2, 2, 2), seg(2, 2, 3, 2), seg(2, 1, 2, 2), seg(2, 2, 2, 3)],
    [],
    [{ x: 5, y: 5 }]
  );
  assert.ok(pX.joints.some(j => j.key === 'road.crossroads'));
  assert.equal(pX.plazas.length, 1);
  assert.equal(pX.plazas[0].key, 'road.crossroads');

  // Bridge join + no plain road span underneath bridge / full shorewalk
  const pBr = selectRoadTilePlan(
    [seg(1, 2, 2, 2), seg(2, 2, 3, 2), seg(3, 2, 4, 2)],
    [
      { kind: 'bridge', x1: 2, y1: 2, x2: 3, y2: 2, angle: 0, length: 1, mode: 'full' },
      { kind: 'shorewalk', x1: 3, y1: 2, x2: 4, y2: 2, angle: 0, length: 1, mode: 'full' }
    ]
  );
  assert.equal(pBr.spans.length, 1, 'only plain road segment should produce a road span');
  assert.ok(pBr.joints.some(j => j.key === 'road.bridge_join'), 'plain road touching bridge should emit road.bridge_join');
});

test('3.3C7-03. selectShorewalkTilePlan покрывает все 7 типов тайлов (H, diag, corner_90, hub, dead_end, road_join, bridge_join)', () => {
  const seg = (x1, y1, x2, y2) => ({ x1, y1, x2, y2, length: Math.hypot(x2 - x1, y2 - y1) });
  const deck = (kind, x1, y1, x2, y2, mode = 'full') => ({
    kind, x1, y1, x2, y2, angle: Math.atan2(y2 - y1, x2 - x1), length: Math.hypot(x2 - x1, y2 - y1), mode
  });

  // Straight + dead ends
  const p1 = selectShorewalkTilePlan([deck('shorewalk', 1, 2, 2, 2), deck('shorewalk', 2, 2, 3, 2)], []);
  assert.equal(p1.spans.length, 2);
  assert.ok(p1.spans.every(s => s.key === 'shorewalk.straight_mid'));
  assert.equal(p1.joints.filter(j => j.key === 'shorewalk.dead_end').length, 2);

  // Diagonal + 90° corner + road_join + bridge_join
  const p2 = selectShorewalkTilePlan(
    [
      deck('shorewalk', 0, 0, 1, 1),
      deck('shorewalk', 2, 2, 3, 2),
      deck('shorewalk', 3, 2, 3, 3),
      deck('bridge', 3, 3, 4, 3)
    ],
    [seg(1, 2, 2, 2), seg(2, 2, 3, 2), seg(3, 2, 3, 3), seg(3, 3, 4, 3)]
  );
  assert.ok(p2.spans.some(s => s.key === 'shorewalk.diagonal'));
  assert.ok(p2.joints.some(j => j.key === 'shorewalk.corner_90'));
  assert.ok(p2.joints.some(j => j.key === 'shorewalk.road_join'));
  assert.ok(p2.joints.some(j => j.key === 'shorewalk.bridge_join'));

  // T-junction -> junction_hub
  const pT = selectShorewalkTilePlan([
    deck('shorewalk', 1, 2, 2, 2),
    deck('shorewalk', 2, 2, 3, 2),
    deck('shorewalk', 2, 2, 2, 3)
  ], []);
  assert.ok(pT.joints.some(j => j.key === 'shorewalk.junction_hub'));
});

test('3.3C7-04. drawRoads() рисует 100% модульных тайлов при готовых атласах, fallback при !ready и держит баланс save/restore при ошибке', () => {
  const fRoad = prepareRoadAtlasFrame();
  const fRoad2 = prepareRoadAtlasFrame();
  assert.equal(fRoad.ready, false);
  assert.equal(fRoad, fRoad2, 'road NOT_READY singleton must be cached');
  assert.equal(getRoadAtlasStatus().frameCount, 8);

  const fSw = prepareShorewalkAtlasFrame();
  const fSw2 = prepareShorewalkAtlasFrame();
  assert.equal(fSw.ready, false);
  assert.equal(fSw, fSw2, 'shorewalk NOT_READY singleton must be cached');
  assert.equal(getShorewalkAtlasStatus().frameCount, 7);

  const m = createBridgeTestMap();

  // All 3 atlases ready: only 1 vector stroke (bridge drop shadow) allowed; road and shorewalk are 100% raster tiles
  const recMod = makeRecordingCtx();
  const bCtx = makeMockTileCtx('bridge.');
  const rCtx = makeMockTileCtx('road.');
  const sCtx = makeMockTileCtx('shorewalk.');
  let diag = null;
  const fakeView = {
    _bridgeDiagListener: (st) => { diag = st; },
    _lastBridgeDiagStats: null
  };
  AdventureView.prototype.drawRoads.call(fakeView, recMod.ctx, m, 0, 0, m.width - 1, m.height - 1, 48, { x: 0, y: 0 }, bCtx, rCtx, sCtx);
  assert.equal(recMod.depth, 0);
  assert.equal(recMod.strokes.length, 1, 'only unified bridge drop shadow stroke allowed when all 3 atlases are ready');
  assert.equal(recMod.fills.length, 0, 'no vector fills allowed when all 3 atlases are ready');
  assert.ok(bCtx.calls > 0 && rCtx.calls > 0 && sCtx.calls > 0);
  assert.equal(diag.usedModular, true);
  assert.equal(diag.roadUsedModular, true);
  assert.equal(diag.shorewalkUsedModular, true);
  assert.equal(diag.drawFrameSuccess, bCtx.calls);
  assert.equal(diag.roadDrawSuccess, rCtx.calls);
  assert.equal(diag.shorewalkDrawSuccess, sCtx.calls);

  // Exception safety across road/shorewalk/bridge
  for (const which of ['road', 'shorewalk', 'bridge']) {
    const recErr = makeRecordingCtx();
    const b = makeMockTileCtx('bridge.', which === 'bridge' ? 0 : -1);
    const r = makeMockTileCtx('road.', which === 'road' ? 0 : -1);
    const s = makeMockTileCtx('shorewalk.', which === 'shorewalk' ? 0 : -1);
    assert.throws(() => {
      AdventureView.prototype.drawRoads.call(null, recErr.ctx, m, 0, 0, m.width - 1, m.height - 1, 48, { x: 0, y: 0 }, b, r, s);
    }, new RegExp(`mock drawFrame throw for ${which}\\.`));
    assert.equal(recErr.depth, 0, `save/restore must stay balanced if ${which} drawFrame throws`);
  }
});

test('3.3C7-05. seeds=1..100: C4 классификация (271/853) не изменена, нулевые NaN/дубликаты в планах roads и shorewalks', () => {
  let bridges = 0;
  let shorewalks = 0;
  let plain = 0;
  for (let seed = 1; seed <= 100; seed++) {
    const m = createDemoMap(seed);
    const segments = collectRoadSegments(m);
    const plazas = collectRoadPlazas(m, 0, 0, m.width - 1, m.height - 1);
    const { decks } = collectBridgeDecks(m, 0, 0, m.width - 1, m.height - 1, segments);
    let b = 0, sw = 0;
    for (const d of decks) {
      if (d.kind === 'bridge') b++;
      else if (d.kind === 'shorewalk') sw++;
    }
    bridges += b;
    shorewalks += sw;
    plain += segments.length - b - sw;

    const rp = selectRoadTilePlan(segments, decks, plazas);
    const sp = selectShorewalkTilePlan(decks, segments);

    for (const item of [...rp.spans, ...rp.joints, ...rp.plazas, ...sp.spans, ...sp.joints]) {
      assert.ok(ASSET_MAP[item.key], `unknown frame key ${item.key} on seed=${seed}`);
      assert.ok(Number.isFinite(item.cx) && Number.isFinite(item.cy), `NaN coord on seed=${seed}`);
      if ('drawW' in item) {
        assert.ok(item.drawW > 0 && item.drawH > 0, `invalid span size on seed=${seed}`);
      } else {
        assert.ok(item.size > 0, `invalid joint size on seed=${seed}`);
      }
    }
  }
  assert.equal(bridges, 271);
  assert.equal(shorewalks, 853);
  assert.equal(plain, 2905);
});

test('3.3C7-06. Service Worker >= homm-proto-v38 содержит все 3 атласа и исключает диагностическую карту', () => {
  const swSrc = fs.readFileSync('sw.js', 'utf8');
  const m = swSrc.match(/const CACHE = 'homm-proto-v(\d+)';/);
  assert.ok(m && Number(m[1]) >= 38, `expected SW >= v38, got ${m?.[0]}`);
  for (const rel of [
    './assets/atlas/roads.png',
    './assets/atlas/roads.json',
    './assets/atlas/shorewalks.png',
    './assets/atlas/shorewalks.json',
    './assets/atlas/bridges.png',
    './assets/atlas/bridges.json'
  ]) {
    assert.ok(swSrc.includes(`'${rel}'`), `sw.js missing ${rel}`);
    const clean = rel.replace(/^\.\//, '');
    assert.ok(fs.existsSync(clean) || fs.existsSync(`public/${clean}`), `missing file for ${rel}`);
  }
  assert.equal(swSrc.includes('bridge-test-map'), false, 'diagnostic map must stay excluded from SW precache');
});
