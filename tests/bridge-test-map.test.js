import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { ASSET_MAP } from '../src/data/assetMap.js';
import {
  isBridgeTestEnabled,
  createBridgeTestMap,
  createBridgeTestState,
  analyzeBridgeTestMap,
  formatBridgeAtlasState
} from '../src/render/bridge-test-map.js';
import {
  AdventureView,
  collectBridgeDecks,
  selectBridgeTilePlan
} from '../src/render/adventure-view.js';
import { SAVE_VERSION } from '../src/core/save.js';
import { createDemoMap } from '../src/data/mapgen.js';

function makeRecordingCtx() {
  let depth = 0;
  const strokes = [];
  const draws = [];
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
    moveTo() {},
    lineTo() {},
    arc() {},
    stroke() { strokes.push({ strokeStyle: ctx.strokeStyle, lineWidth: ctx.lineWidth }); },
    fill() {},
    fillRect() {},
    strokeRect() {},
    drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh) {
      draws.push({ sx, sy, sw, sh, dx, dy, dw, dh });
    }
  };
  return { ctx, get depth() { return depth; }, strokes, draws };
}

test('3.3C6.1-1. Флаг ?bridgeTest=1 включается строго по точному значению параметра', () => {
  assert.equal(isBridgeTestEnabled(''), false);
  assert.equal(isBridgeTestEnabled('?bridgeTest=0'), false);
  assert.equal(isBridgeTestEnabled('?perf=1'), false);
  assert.equal(isBridgeTestEnabled('?bridgeTest=1'), true);
  assert.equal(isBridgeTestEnabled('?foo=bar&bridgeTest=1'), true);
});

test('3.3C7.1-02. Диагностическая карта содержит отдельные 135° bend, T-junction и crossroads', () => {
  const m = createBridgeTestMap();
  const analysis = analyzeBridgeTestMap(m);
  assert.equal(analysis.categories.horizontal, true, 'must include horizontal bridge');
  assert.equal(analysis.categories.vertical, true, 'must include vertical bridge');
  assert.equal(analysis.categories.diagonal, true, 'must include diagonal bridge');
  assert.equal(analysis.categories.diagonalPos45, true, 'must include +45 deg diagonal bridge');
  assert.equal(analysis.categories.diagonalNeg45, true, 'must include -45 deg diagonal bridge');
  assert.equal(analysis.categories.corner90, true, 'must include 90 deg bridge corner');
  assert.equal(analysis.categories.diagonalTurn, true, 'must include 135 deg diagonal bend');
  assert.equal(analysis.categories.junction, true, 'must include deg>=3 bridge junction');
  assert.equal(analysis.categories.plainRoad, true, 'must include plain road without water');
  assert.equal(analysis.categories.plainHoriz, true, 'must include horizontal plain road');
  assert.equal(analysis.categories.plainVert, true, 'must include vertical plain road');
  assert.equal(analysis.categories.plainDiag, true, 'must include diagonal plain road');
  assert.equal(analysis.categories.plainCrossroads, true, 'must include plain road crossroads (+)');
  assert.equal(analysis.categories.plainCorner90, true, `must include an isolated 90 deg plain-road turn; tiles=${JSON.stringify(analysis.plainRoadTileCounts)}`);
  assert.equal(analysis.categories.plainDiagonalTurns, true, 'must include separate 45 and 135 deg plain-road turns');
  assert.equal(analysis.categories.shorewalk, true, 'must include shorewalk along shoreline');
  assert.equal(analysis.categories.shorewalkHoriz, true, 'must include horizontal shorewalk');
  assert.equal(analysis.categories.shorewalkVert, true, 'must include vertical shorewalk');

  assert.equal(analysis.bridgeCount, 29);
  assert.equal(analysis.shorewalkCount, 9);
  assert.equal(analysis.plainRoadCount, 27);

  // Каждый специализированный тип узла имеет отдельный кадр.
  for (const k of ['bridge.bend_135', 'bridge.t_junction', 'bridge.crossroads']) {
    assert.ok(analysis.tileCountsByKey[k] > 0, `expected frame ${k} to be used at least once`);
  }
  assert.equal(analysis.plainRoadTileCounts['road.corner_90'], 1);
  assert.equal(analysis.plainRoadTileCounts['road.corner_diag'], 2);
});

test('3.3C7.1-03. При READY drawRoads() вызывает drawFrame() для всех 50 тайлов и уведомляет слушатель диагностики', () => {
  const m = createBridgeTestMap();
  const rec = makeRecordingCtx();
  let drawFrameCalls = 0;
  const mockReady = {
    ready: true,
    drawFrame(c, key, dx, dy, dw, dh) {
      const f = ASSET_MAP[key];
      if (!f) return false;
      drawFrameCalls++;
      c.drawImage({ tag: 'bridges' }, f.x, f.y, f.w, f.h, dx, dy, dw, dh);
      return true;
    }
  };

  let reported = null;
  const fakeView = {
    _bridgeDiagListener(stats) { reported = stats; },
    _lastBridgeDiagStats: null
  };
  AdventureView.prototype.drawRoads.call(fakeView, rec.ctx, m, 0, 0, m.width - 1, m.height - 1, 48, { x: 0, y: 0 }, mockReady);

  const plan = selectBridgeTilePlan(collectBridgeDecks(m).decks);
  const expectedTiles = plan.spans.length + plan.endpoints.length + plan.junctions.length;
  assert.equal(rec.depth, 0);
  assert.equal(drawFrameCalls, expectedTiles);
  assert.equal(rec.draws.length, expectedTiles);
  assert.ok(reported && reported.usedModular === true);
  assert.equal(reported.drawFrameSuccess, expectedTiles);
  assert.equal(reported.bridgeSegments, 29);
  assert.equal(reported.shorewalkSegments, 9);
  assert.equal(reported.tileCounts['bridge.straight_mid'], 24);
  assert.equal(reported.tileCounts['bridge.straight_end'], 17);
  assert.equal(reported.tileCounts['bridge.diagonal'], 5);
  assert.equal(reported.tileCounts['bridge.corner_90'], 1);
  assert.equal(reported.tileCounts['bridge.bend_135'], 1);
  assert.equal(reported.tileCounts['bridge.t_junction'], 1);
  assert.equal(reported.tileCounts['bridge.crossroads'], 1);
});

test('3.3C6.1-4. При NOT_READY/ошибке сохраняется батчевый Canvas2D fallback (0 drawFrame)', () => {
  const m = createBridgeTestMap();
  const rec = makeRecordingCtx();
  const notReady = { ready: false, drawFrame() { throw new Error('must not be called'); } };

  let reported = null;
  const fakeView = {
    _bridgeDiagListener(stats) { reported = stats; },
    _lastBridgeDiagStats: null
  };
  AdventureView.prototype.drawRoads.call(fakeView, rec.ctx, m, 0, 0, m.width - 1, m.height - 1, 48, { x: 0, y: 0 }, notReady);

  assert.equal(rec.depth, 0);
  assert.equal(rec.draws.length, 0);
  assert.equal(rec.strokes.length, 27, '7 road + 10 shorewalk + 10 bridge fallback strokes');
  assert.ok(reported && reported.usedModular === false);
  assert.equal(reported.drawFrameSuccess, 0);
});

test('3.3C6.1-5. Статусы атласа, изоляция от сохранений и неизменность основной карты seed=7', () => {
  assert.equal(formatBridgeAtlasState({ ready: true, imageOk: true, imageFailed: false, junctionAtlasRequested: true, junctionAtlasReady: true, junctionAtlasFailed: false, frameCount: 8 }), 'READY');
  assert.equal(formatBridgeAtlasState({ ready: false, imageOk: false, imageFailed: false, junctionAtlasRequested: true, junctionAtlasReady: false, junctionAtlasFailed: false, frameCount: 8 }), 'LOADING');
  assert.equal(formatBridgeAtlasState({ ready: false, imageOk: false, imageFailed: true, junctionAtlasReady: false, junctionAtlasFailed: false, frameCount: 8 }), 'FAILED');
  assert.equal(formatBridgeAtlasState({ ready: false, imageOk: true, imageFailed: false, junctionAtlasReady: false, junctionAtlasFailed: false, frameCount: 8 }), 'FAILED');
  assert.equal(formatBridgeAtlasState({ ready: true, imageOk: true, imageFailed: false, junctionAtlasRequested: true, junctionAtlasReady: false, junctionAtlasFailed: false, frameCount: 8 }), 'LOADING');
  assert.equal(formatBridgeAtlasState({ ready: true, imageOk: true, imageFailed: false, junctionAtlasRequested: true, junctionAtlasReady: false, junctionAtlasFailed: true, frameCount: 8 }), 'FAILED');
  assert.equal(formatBridgeAtlasState({ ready: true, imageOk: true, imageFailed: false, junctionAtlasRequested: false, junctionAtlasReady: false, junctionAtlasFailed: false, frameCount: 8 }), 'READY');

  const st = createBridgeTestState();
  assert.equal(st.version, SAVE_VERSION);
  assert.equal(st.map.isBridgeTest, true);
  assert.equal(st.towns.length, 0);

  // Основная карта по умолчанию (seed=7) не затронута
  const m7 = createDemoMap();
  const d7 = collectBridgeDecks(m7).decks;
  assert.equal(d7.filter(d => d.kind === 'bridge').length, 0);
  assert.equal(d7.filter(d => d.kind === 'shorewalk').length, 6);

  // В main.js режим bridgeTest изолирован от load()/save() и динамически импортируется
  const mainSrc = fs.readFileSync('src/main.js', 'utf8');
  assert.ok(mainSrc.includes("import('./render/bridge-test-map.js')"));
  assert.ok(mainSrc.includes('bridgeTestMode ? createBridgeTestPlaceholderState()'));
  assert.ok(mainSrc.includes('persistGameState()'));

  // Атлас присутствует в public и dist
  assert.equal(fs.existsSync('public/assets/atlas/bridges.png'), true);
  assert.equal(fs.existsSync('public/assets/atlas/bridges.json'), true);
  assert.equal(fs.existsSync('public/assets/atlas/bridge_junctions.svg'), true);
  assert.equal(fs.existsSync('public/assets/atlas/bridge_junctions.json'), true);
  assert.equal(fs.existsSync('public/assets/atlas/bridge_junctions.svg'), true);
  assert.equal(fs.existsSync('public/assets/atlas/bridge_junctions.json'), true);
});
