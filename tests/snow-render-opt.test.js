import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createDemoMap } from '../src/data/mapgen.js';
import { createHero } from '../src/data/types.js';
import { TERRAIN_EXPANSION_BIOMES, TERRAIN_EXPANSION_VARIANTS } from '../src/data/assetMap.js';
import { TERRAIN } from '../src/data/terrain.js';
import { AdventureView, computeCellTransitions, getTransitionBlendConfig } from '../src/render/adventure-view.js';
import { SNOW_TINT_COLOR, createTintedTileCache, prepareTerrainAtlasFrame } from '../src/render/assets.js';

const BIOME_KEYS = TERRAIN.map(t => t.key);

class MockPath2D {
  moveTo() {}
  lineTo() {}
  bezierCurveTo() {}
  quadraticCurveTo() {}
  rect() {}
  closePath() {}
}

function makeMockDocument(createdCanvases, shouldThrow = false) {
  return {
    hidden: false,
    addEventListener() {},
    removeEventListener() {},
    createElement(tag) {
      assert.equal(tag, 'canvas');
      if (shouldThrow) throw new Error('canvas unavailable');
      const ops = [];
      const cv = {
        width: 0,
        height: 0,
        _ops: ops,
        getContext(type) {
          if (type !== '2d') return null;
          return {
            fillStyle: '',
            globalCompositeOperation: 'source-over',
            drawImage(...args) { ops.push(['drawImage', ...args]); },
            fillRect(x, y, w, h) { ops.push(['fillRect', this.globalCompositeOperation, this.fillStyle, x, y, w, h]); }
          };
        }
      };
      createdCanvases.push(cv);
      return cv;
    }
  };
}

function makeSpyCtx() {
  const counts = { save: 0, restore: 0, clip: 0, drawImage: 0, fillRect: 0, multiplyOps: 0, alphaLt1: 0, softSnowTinted: 0 };
  const drawnImgs = [];
  const stack = [];
  const ctx = {
    fillStyle: '', strokeStyle: '', lineWidth: 1, lineCap: 'butt', lineJoin: 'miter',
    globalAlpha: 1, globalCompositeOperation: 'source-over', font: '', textAlign: 'left', textBaseline: 'alphabetic',
    setTransform() {},
    save() { counts.save++; stack.push([this.globalAlpha, this.globalCompositeOperation]); },
    restore() { counts.restore++; const s = stack.pop(); if (s) { this.globalAlpha = s[0]; this.globalCompositeOperation = s[1]; } },
    beginPath() {}, clip() { counts.clip++; }, stroke() {}, fill() {},
    fillRect() { counts.fillRect++; if (this.globalCompositeOperation === 'multiply') counts.multiplyOps++; },
    strokeRect() {},
    drawImage(img) {
      counts.drawImage++;
      drawnImgs.push({ img, alpha: this.globalAlpha, comp: this.globalCompositeOperation });
      if (this.globalAlpha < 1) counts.alphaLt1++;
    },
    moveTo() {}, lineTo() {}, bezierCurveTo() {}, quadraticCurveTo() {}, rect() {}, closePath() {},
    arc() {}, ellipse() {}, translate() {}, scale() {}, rotate() {},
    setLineDash() {}, fillText() {}, measureText: t => ({ width: String(t).length * 7 })
  };
  return { ctx, counts, drawnImgs, getStack: () => stack.length };
}

test('3.3B4-1. createTintedTileCache создаёт предзапечённые Canvas один раз, использует exact multiply и очищается безопасно', () => {
  const savedDoc = globalThis.document;
  const created = [];
  globalThis.document = makeMockDocument(created);
  try {
    const cache = createTintedTileCache(2);
    const fakeImg = { tag: 'atlas', naturalWidth: 256, naturalHeight: 448 };
    const slot0 = { img: fakeImg, src: { x: 1, y: 193, w: 62, h: 62 } };
    const slot1 = { img: fakeImg, src: { x: 65, y: 193, w: 62, h: 62 } };
    const slot2 = { img: fakeImg, src: { x: 129, y: 193, w: 62, h: 62 } };

    const c0a = cache.getOrCreate('exp:0', slot0, SNOW_TINT_COLOR);
    const c0b = cache.getOrCreate('exp:0', slot0, SNOW_TINT_COLOR);
    assert.equal(c0a, c0b);
    assert.equal(created.length, 1);
    assert.equal(cache.size, 1);
    assert.deepEqual(c0a._ops[0], ['drawImage', fakeImg, 1, 193, 62, 62, 0, 0, 62, 62]);
    assert.deepEqual(c0a._ops[1], ['fillRect', 'multiply', SNOW_TINT_COLOR, 0, 0, 62, 62]);
    assert.equal(fakeImg.naturalWidth, 256);

    // Ограниченный размер кэша (eviction старейшего с обнулением буфера)
    cache.getOrCreate('exp:1', slot1, SNOW_TINT_COLOR);
    assert.equal(cache.size, 2);
    cache.getOrCreate('exp:2', slot2, SNOW_TINT_COLOR);
    assert.equal(cache.size, 2);
    assert.equal(c0a.width, 0);
    assert.equal(c0a.height, 0);

    // Полная очистка
    cache.clear();
    assert.equal(cache.size, 0);
    for (const cv of created) {
      assert.equal(cv.width, 0);
      assert.equal(cv.height, 0);
    }

    // Fallback при ошибке createElement
    globalThis.document = makeMockDocument([], true);
    assert.equal(cache.getOrCreate('exp:0', slot0, SNOW_TINT_COLOR), null);
    assert.equal(cache.size, 0);

    // Fallback при отсутствии document.createElement
    globalThis.document = { hidden: false };
    assert.equal(cache.getOrCreate('exp:0', slot0, SNOW_TINT_COLOR), null);
  } finally {
    globalThis.document = savedDoc;
  }
});

test('3.3B4-2. AdventureView: предзапечённый снег убирает multiply и фоновые fillRect на LAND/LAKE/SNOW, выравнивает softPath и очищается в destroy()', async () => {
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
  const created = [];
  const frames = [];
  TERRAIN_EXPANSION_BIOMES.forEach((biome, row) => {
    for (let v = 0; v < TERRAIN_EXPANSION_VARIANTS; v++) {
      frames.push({ id: `${biome}_${v}`, biome, variation: v, x: v * 64, y: row * 64, width: 64, height: 64 });
    }
  });

  globalThis.Path2D = MockPath2D;
  globalThis.window = { devicePixelRatio: 2 };
  globalThis.document = makeMockDocument(created);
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
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ width: 256, height: 448, tileWidth: 64, tileHeight: 64, frames }) });

  try {
    prepareTerrainAtlasFrame(BIOME_KEYS);
    await new Promise(r => setTimeout(r, 25));

    const map = createDemoMap(7);
    const st = { map, heroes: [createHero({ id: 'h1', name: 'Орин', x: 5, y: 5 })], towns: [] };
    const spy = makeSpyCtx();
    const cv = {
      clientWidth: 390, clientHeight: 700, width: 390, height: 700, hidden: false, style: {},
      getContext: () => spy.ctx, addEventListener() {}, removeEventListener() {},
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 390, height: 700 }), setPointerCapture() {}
    };
    const view = new AdventureView(cv, () => st);

    for (const [cx, cy] of [[14, 10], [3, 3], [24, 16]]) {
      Object.assign(spy.counts, { save: 0, restore: 0, clip: 0, drawImage: 0, fillRect: 0, multiplyOps: 0, alphaLt1: 0, softSnowTinted: 0 });
      spy.drawnImgs.length = 0;
      view.centerOn(cx, cy);
      view.draw(100);
      assert.equal(spy.getStack(), 0);
      assert.equal(spy.counts.save, spy.counts.restore);
      assert.equal(spy.counts.multiplyOps, 0, `expected 0 runtime multiply passes at (${cx},${cy})`);
      assert.ok(spy.counts.fillRect >= 1);
      // Проверяем строго 0 фоновых fillRect на всех видимых тайлах (когда атлас загружен)
      const tileCtxCheck = prepareTerrainAtlasFrame(BIOME_KEYS, view._snowTintCache);
      const x0 = Math.max(0, Math.floor(view.cam.x / view.tile));
      const y0 = Math.max(0, Math.floor(view.cam.y / view.tile));
      const x1 = Math.min(map.width - 1, Math.floor((view.cam.x + view.w) / view.tile));
      const y1 = Math.min(map.height - 1, Math.floor((view.cam.y + view.h) / view.tile));
      spy.counts.fillRect = 0;
      spy.counts.multiplyOps = 0;
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          view.drawTerrainTile(spy.ctx, map, x, y, x * view.tile - view.cam.x, y * view.tile - view.cam.y, view.tile, tileCtxCheck);
        }
      }
      assert.equal(spy.counts.fillRect, 0, `expected 0 terrain fillRect at (${cx},${cy})`);
      assert.equal(spy.counts.multiplyOps, 0, `expected 0 terrain multiplyOps at (${cx},${cy})`);
    }

    // Не более 4 запечённых вариантов снега из terrain_expansion
    const createdAfterFirstPass = created.length;
    assert.ok(createdAfterFirstPass >= 1 && createdAfterFirstPass <= 4);

    // Повторные кадры не создают новые Canvas
    view.draw(200);
    view.centerOn(3, 3);
    view.draw(300);
    assert.equal(created.length, createdAfterFirstPass);

    // На чистой снежной клетке: 1 drawImage, 0 fillRect, 0 save/restore, 0 clip
    const pureSnow = { width: 3, height: 3, terrain: new Uint8Array(9).fill(3) };
    const tileCtx = prepareTerrainAtlasFrame(BIOME_KEYS, view._snowTintCache);
    Object.assign(spy.counts, { save: 0, restore: 0, clip: 0, drawImage: 0, fillRect: 0, multiplyOps: 0, alphaLt1: 0, softSnowTinted: 0 });
    spy.drawnImgs.length = 0;
    view.drawTerrainTile(spy.ctx, pureSnow, 1, 1, 0, 0, 48, tileCtx);
    assert.equal(spy.counts.drawImage, 1);
    assert.equal(spy.counts.fillRect, 0);
    assert.equal(spy.counts.save, 0);
    assert.equal(spy.counts.restore, 0);
    assert.equal(spy.counts.clip, 0);
    assert.equal(spy.counts.multiplyOps, 0);
    const bakedSnowSet = new Set(created);
    assert.ok(bakedSnowSet.has(spy.drawnImgs[0].img), 'pure snow tile must draw baked tinted snow');

    // На границе трава <-> снег и softPath, и основной path используют запечённый снег (одинаковый оттенок!)
    const grassSnow = { width: 3, height: 3, terrain: new Uint8Array([0, 3, 0, 0, 0, 0, 0, 0, 0]) };
    spy.drawnImgs.length = 0;
    view.drawTerrainTile(spy.ctx, grassSnow, 1, 1, 0, 0, 48, tileCtx);
    assert.equal(spy.drawnImgs.length, 3); // база травы + softPath снега + path снега
    assert.ok(!bakedSnowSet.has(spy.drawnImgs[0].img));
    assert.ok(bakedSnowSet.has(spy.drawnImgs[1].img), 'snow softPath must use baked tinted snow');
    assert.equal(spy.drawnImgs[1].alpha, 0.14);
    assert.ok(bakedSnowSet.has(spy.drawnImgs[2].img), 'snow path must use baked tinted snow');
    assert.equal(spy.drawnImgs[2].alpha, 1);

    // Fallback при отсутствии атласа (пустой tileCtx) сохраняет fillRect и процедурную отрисовку + multiply для снега
    const noAtlasCtx = { expReady: false, tilesReady: false, drawBiome: () => false, drawSnowTinted: () => false };
    Object.assign(spy.counts, { save: 0, restore: 0, clip: 0, drawImage: 0, fillRect: 0, multiplyOps: 0, alphaLt1: 0, softSnowTinted: 0 });
    view.drawBiomeBase(spy.ctx, 3, 1, 1, 0, 0, 48, 0, noAtlasCtx);
    assert.ok(spy.counts.fillRect >= 2); // fallback цвет + multiply #d8e7f4
    assert.equal(spy.counts.multiplyOps, 1);
    assert.equal(spy.counts.save, 1);
    assert.equal(spy.counts.restore, 1);

    // Геометрия Dual-Grid, softAlpha и fringeAlpha не изменились
    assert.deepEqual(getTransitionBlendConfig(2, 3), { softAlpha: 0, fringeAlpha: 0 });
    assert.deepEqual(getTransitionBlendConfig(0, 3), { softAlpha: 0.14, fringeAlpha: 0 });
    assert.deepEqual(getTransitionBlendConfig(4, 0), { softAlpha: 0.42, fringeAlpha: 0.22 });
    const ct = computeCellTransitions(grassSnow, 1, 1, MockPath2D);
    assert.equal(ct.layers.length, 1);
    assert.ok(ct.layers[0].path);
    assert.ok(ct.layers[0].softPath);

    // destroy() освобождает все запечённые Canvas
    view.destroy();
    assert.equal(view._snowTintCache.size, 0);
    for (const cvItem of created) {
      assert.equal(cvItem.width, 0);
      assert.equal(cvItem.height, 0);
    }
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

test('3.3B4-3. sw.js использует homm-proto-v29 или новее', () => {
  const swSrc = fs.readFileSync('sw.js', 'utf8');
  const mCache = swSrc.match(/const CACHE = 'homm-proto-v(\d+)';/);
  assert.ok(mCache && Number(mCache[1]) >= 29, 'expected SW cache version >= homm-proto-v29');
});
