import test from 'node:test';
import assert from 'node:assert/strict';
import { createDemoMap } from '../src/data/mapgen.js';
import { createHero } from '../src/data/types.js';
import {
  TERRAIN_EXPANSION_BIOMES,
  TERRAIN_EXPANSION_INSET,
  TERRAIN_EXPANSION_VARIANTS,
  ASSET_MAP
} from '../src/data/assetMap.js';
import { TERRAIN } from '../src/data/terrain.js';
import { AdventureView, cellNeighborhoodSig } from '../src/render/adventure-view.js';
import { prepareTerrainAtlasFrame, resolveTileSourceRect } from '../src/render/assets.js';

const BIOME_KEYS = TERRAIN.map(t => t.key);

class MockPath2D {
  moveTo() {}
  lineTo() {}
  bezierCurveTo() {}
  quadraticCurveTo() {}
  rect() {}
  closePath() {}
}

function refCellNeighborhoodSig(m, x, y) {
  if (!m || !Number.isFinite(m.width) || !Number.isFinite(m.height) || m.width <= 0 || m.height <= 0 || !m.terrain || m.terrain.length < m.width * m.height) {
    return 0;
  }
  if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0 || x >= m.width || y >= m.height) return 0;
  const at = (nx, ny) => {
    const cx = nx < 0 ? 0 : nx >= m.width ? m.width - 1 : (nx | 0);
    const cy = ny < 0 ? 0 : ny >= m.height ? m.height - 1 : (ny | 0);
    const v = m.terrain[cy * m.width + cx];
    return (Number.isInteger(v) && v >= 0 && v < TERRAIN.length) ? v : 0;
  };
  return ((at(x, y) & 7)
    | ((at(x, y - 1) & 7) << 3)
    | ((at(x + 1, y) & 7) << 6)
    | ((at(x, y + 1) & 7) << 9)
    | ((at(x - 1, y) & 7) << 12)
    | ((at(x - 1, y - 1) & 7) << 15)
    | ((at(x + 1, y - 1) & 7) << 18)
    | ((at(x + 1, y + 1) & 7) << 21)
    | ((at(x - 1, y + 1) & 7) << 24)) >>> 0;
}

test('P3-1. cellNeighborhoodSig идентичен эталону на всех клетках, границах и некорректных входах', () => {
  const m = createDemoMap(7);
  for (let y = 0; y < m.height; y++) {
    for (let x = 0; x < m.width; x++) {
      assert.equal(cellNeighborhoodSig(m, x, y), refCellNeighborhoodSig(m, x, y), `mismatch at (${x},${y})`);
    }
  }
  assert.equal(cellNeighborhoodSig(m, -1, 0), 0);
  assert.equal(cellNeighborhoodSig(m, m.width, 0), 0);
  assert.equal(cellNeighborhoodSig(m, Number.NaN, 0), 0);
  assert.equal(cellNeighborhoodSig(null, 0, 0), 0);

  const dirty = { width: 3, height: 3, terrain: [0, 99, -2, 3, 6, 1.5, 4, 5, 2] };
  for (let y = 0; y < 3; y++) {
    for (let x = 0; x < 3; x++) {
      assert.equal(cellNeighborhoodSig(dirty, x, y), refCellNeighborhoodSig(dirty, x, y));
    }
  }
});

test('P3-2. prepareTerrainAtlasFrame предразрешает кадры с точным inset и сбалансированным Canvas state', async () => {
  const saved = {
    Path2D: globalThis.Path2D,
    window: globalThis.window,
    document: globalThis.document,
    raf: globalThis.requestAnimationFrame,
    caf: globalThis.cancelAnimationFrame,
    mm: globalThis.matchMedia,
    Image: globalThis.Image,
    fetch: globalThis.fetch
  };

  const frames = [];
  TERRAIN_EXPANSION_BIOMES.forEach((biome, row) => {
    for (let v = 0; v < TERRAIN_EXPANSION_VARIANTS; v++) {
      frames.push({ id: `${biome}_${v}`, biome, variation: v, x: v * 64, y: row * 64, width: 64, height: 64 });
    }
  });
  let fetchCalls = 0;

  globalThis.Path2D = MockPath2D;
  globalThis.window = { devicePixelRatio: 2 };
  globalThis.document = { hidden: false, addEventListener() {}, removeEventListener() {} };
  globalThis.matchMedia = () => ({ matches: false });
  globalThis.requestAnimationFrame = () => 1;
  globalThis.cancelAnimationFrame = () => {};
  globalThis.Image = class {
    constructor() { this.onload = null; this.onerror = null; this.naturalWidth = 0; this.naturalHeight = 0; }
    set src(u) {
      if (u.includes('terrain_expansion')) { this.naturalWidth = 256; this.naturalHeight = 448; }
      else { this.naturalWidth = 512; this.naturalHeight = 448; }
      if (this.onload) queueMicrotask(() => this.onload());
    }
  };
  globalThis.fetch = async () => {
    fetchCalls++;
    return { ok: true, json: async () => ({ width: 256, height: 448, tileWidth: 64, tileHeight: 64, frames }) };
  };

  try {
    // Запускаем загрузку атласов и дожидаемся готовности
    prepareTerrainAtlasFrame(BIOME_KEYS);
    await new Promise(r => setTimeout(r, 25));

    const tileCtx = prepareTerrainAtlasFrame(BIOME_KEYS);
    assert.equal(tileCtx.expReady, true);
    assert.equal(tileCtx.tilesReady, true);
    assert.equal(fetchCalls, 1);

    // Проверяем точное совпадение src rect с resolveTileSourceRect (с учётом inset = 1)
    const drawCalls = [];
    const spyCtx = {
      fillStyle: '', strokeStyle: '', lineWidth: 1, lineCap: 'butt', lineJoin: 'miter',
      globalAlpha: 1, globalCompositeOperation: 'source-over', font: '', textAlign: 'left', textBaseline: 'alphabetic',
      setTransform() {}, save() { stack++; saves++; }, restore() { stack--; restores++; assert.ok(stack >= 0, 'restore underflow'); },
      beginPath() {}, clip() {}, stroke() {}, fill() {}, fillRect() {}, strokeRect() {},
      drawImage(...args) { drawCalls.push(args); },
      moveTo() {}, lineTo() {}, bezierCurveTo() {}, quadraticCurveTo() {}, rect() {},
      arc() {}, ellipse() {}, closePath() {}, translate() {}, scale() {}, rotate() {},
      setLineDash() {}, fillText() {}, measureText: t => ({ width: String(t).length * 7 })
    };
    let stack = 0, saves = 0, restores = 0;

    for (let tid = 0; tid < TERRAIN.length; tid++) {
      const ok = tileCtx.drawBiome(spyCtx, tid, 2, 10, 20, 48.6, 48.6);
      assert.equal(ok, true);
      const last = drawCalls[drawCalls.length - 1];
      const key = `tile.${TERRAIN[tid].key}.2`;
      const expected = resolveTileSourceRect(ASSET_MAP[key], 256, 448);
      assert.deepEqual(
        { x: last[1], y: last[2], w: last[3], h: last[4] },
        expected
      );
      assert.equal(last[3], 64 - TERRAIN_EXPANSION_INSET * 2);
      assert.equal(last[4], 64 - TERRAIN_EXPANSION_INSET * 2);
    }

    // Проверяем баланс save/restore и отсутствие лишних save/restore на чистой суше без слоёв
    const map = createDemoMap(7);
    const st = { map, heroes: [createHero({ id: 'h1', name: 'Орин', x: 5, y: 5 })], towns: [] };
    const cv = {
      clientWidth: 390, clientHeight: 700, width: 390, height: 700, hidden: false, style: {},
      getContext: () => spyCtx, addEventListener() {}, removeEventListener() {},
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 390, height: 700 }), setPointerCapture() {}
    };
    const view = new AdventureView(cv, () => st);

    for (const [cx, cy] of [[14, 10], [3, 3], [24, 16]]) {
      saves = 0; restores = 0; stack = 0;
      view.centerOn(cx, cy);
      view.draw(100);
      assert.equal(stack, 0, `unbalanced save/restore at center (${cx},${cy})`);
      assert.equal(saves, restores);
    }

    // На чистой клетке суши (0 слоёв, не снег) drawTerrainTile не вызывает save()/restore() вообще
    const plainMap = { width: 3, height: 3, terrain: new Uint8Array(9).fill(0) }; // вся трава
    saves = 0; restores = 0; stack = 0;
    view.drawTerrainTile(spyCtx, plainMap, 1, 1, 0, 0, 48, tileCtx);
    assert.equal(saves, 0);
    assert.equal(restores, 0);

    // На снегу (tid = 3, 0 слоёв) сохраняется ровно 1 пара save/restore для multiply-фильтра #d8e7f4
    const snowMap = { width: 3, height: 3, terrain: new Uint8Array(9).fill(3) };
    saves = 0; restores = 0; stack = 0;
    view.drawTerrainTile(spyCtx, snowMap, 1, 1, 0, 0, 48, tileCtx);
    assert.equal(saves, 1);
    assert.equal(restores, 1);
    assert.equal(stack, 0);

    view.destroy();
  } finally {
    globalThis.Path2D = saved.Path2D;
    globalThis.window = saved.window;
    globalThis.document = saved.document;
    globalThis.requestAnimationFrame = saved.raf;
    globalThis.cancelAnimationFrame = saved.caf;
    globalThis.matchMedia = saved.mm;
    globalThis.Image = saved.Image;
    globalThis.fetch = saved.fetch;
  }
});
