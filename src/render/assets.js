// @ts-check
// Загрузчик спрайтов из атласов. Публичный API не меняется:
//   drawAsset(c, key, cx, cy, size, facing) и onAssetReady(fn).
// Если атлас ещё не загрузился или ключа нет в карте, drawAsset вернёт false,
// и вызывающий код рисует процедурную графику как раньше.
import {
  ASSET_MAP,
  BRIDGE_ATLAS,
  BRIDGE_ATLAS_KEYS,
  BRIDGE_ATLAS_SIZE,
  BRIDGE_JUNCTION_ATLAS,
  BRIDGE_JUNCTION_ATLAS_KEYS,
  BRIDGE_JUNCTION_ATLAS_SIZE,
  ROAD_ATLAS,
  ROAD_ATLAS_KEYS,
  ROAD_ATLAS_SIZE,
  SHOREWALK_ATLAS,
  SHOREWALK_ATLAS_KEYS,
  SHOREWALK_ATLAS_SIZE,
  TERRAIN_EXPANSION_ATLAS,
  TERRAIN_EXPANSION_BIOMES,
  TERRAIN_EXPANSION_INSET,
  TERRAIN_EXPANSION_SIZE,
  TERRAIN_EXPANSION_VARIANTS,
  MOUNTAIN_ATLAS_SIZE,
  MOUNTAIN_ATLASES,
  registerTerrainAtlasFrames
} from '../data/assetMap.js';

/** @type {Map<string, { img: HTMLImageElement | null, ok: boolean, failed: boolean }>} */
const atlases = new Map();

/** @type {Map<string, { status: 'loading' | 'ready' | 'failed', meta: any }>} */
const atlasMeta = new Map();

/** @type {Array<() => void>} */
const readyListeners = [];

const TERRAIN_VARIANT_RE = /^tile\.(grass|dirt|sand|snow|swamp|rough|water)\.\d+$/;

export const SNOW_TINT_COLOR = '#d8e7f4';

/**
 * Создаёт ограниченное хранилище предзапечённых Canvas-вариантов тайлов
 * с точным Canvas2D multiply-композитингом (без мутации исходного атласа).
 * При отсутствии поддержки Canvas в среде возвращает null на getOrCreate.
 * @param {number} [maxEntries=8]
 */
export function createTintedTileCache(maxEntries = 8) {
  const limit = Math.max(1, maxEntries | 0);
  /** @type {Map<string, { img: any, sx: number, sy: number, sw: number, sh: number, tint: string, canvas: HTMLCanvasElement }>} */
  const map = new Map();

  const releaseCanvas = (/** @type {any} */ cv) => {
    if (!cv) return;
    try {
      cv.width = 0;
      cv.height = 0;
    } catch {
      // ignore read-only mock canvas
    }
  };

  return {
    get size() {
      return map.size;
    },
    /**
     * @param {string} key
     * @param {{ img: any, src: { x: number, y: number, w: number, h: number } }} slot
     * @param {string} tintColor
     * @returns {HTMLCanvasElement | null}
     */
    getOrCreate(key, slot, tintColor) {
      if (!slot || !slot.img || !slot.src) return null;
      const { x: sx, y: sy, w: sw, h: sh } = slot.src;
      if (!(sw > 0) || !(sh > 0)) return null;

      const existing = map.get(key);
      if (
        existing
        && existing.img === slot.img
        && existing.sx === sx
        && existing.sy === sy
        && existing.sw === sw
        && existing.sh === sh
        && existing.tint === tintColor
      ) {
        return existing.canvas;
      }

      if (typeof document !== 'object' || document === null || typeof document.createElement !== 'function') {
        return null;
      }

      try {
        const cv = document.createElement('canvas');
        if (!cv || typeof cv.getContext !== 'function') return null;
        cv.width = sw;
        cv.height = sh;
        const off = cv.getContext('2d');
        if (!off || typeof off.drawImage !== 'function' || typeof off.fillRect !== 'function') {
          releaseCanvas(cv);
          return null;
        }
        off.drawImage(slot.img, sx, sy, sw, sh, 0, 0, sw, sh);
        off.globalCompositeOperation = 'multiply';
        off.fillStyle = tintColor;
        off.fillRect(0, 0, sw, sh);
        off.globalCompositeOperation = 'source-over';

        if (existing) {
          releaseCanvas(existing.canvas);
          map.delete(key);
        } else if (map.size >= limit) {
          const oldestKey = map.keys().next().value;
          if (oldestKey !== undefined) {
            const oldest = map.get(oldestKey);
            if (oldest) releaseCanvas(oldest.canvas);
            map.delete(oldestKey);
          }
        }
        map.set(key, { img: slot.img, sx, sy, sw, sh, tint: tintColor, canvas: cv });
        return cv;
      } catch {
        return null;
      }
    },
    clear() {
      for (const entry of map.values()) releaseCanvas(entry.canvas);
      map.clear();
    }
  };
}

/** @type {Map<string, boolean>} */
const terrainVariantKeyCache = new Map();

/** @type {Map<string, { entry: any, natW: number, natH: number, src: { x: number, y: number, w: number, h: number } }>} */
const tileSourceRectCache = new Map();

/** @param {string} key */
function isTerrainVariantKey(key) {
  let cached = terrainVariantKeyCache.get(key);
  if (cached === undefined) {
    cached = TERRAIN_VARIANT_RE.test(key);
    terrainVariantKeyCache.set(key, cached);
  }
  return cached;
}

/**
 * @param {string} key
 * @param {{ atlas: string, x: number, y: number, w: number, h: number }} entry
 * @param {number} atlasWidth
 * @param {number} atlasHeight
 */
function getCachedTileSourceRect(key, entry, atlasWidth, atlasHeight) {
  const cached = tileSourceRectCache.get(key);
  if (cached && cached.entry === entry && cached.natW === atlasWidth && cached.natH === atlasHeight) {
    return cached.src;
  }
  const src = resolveTileSourceRect(entry, atlasWidth, atlasHeight);
  tileSourceRectCache.set(key, { entry, natW: atlasWidth, natH: atlasHeight, src });
  return src;
}

function notifyReady() {
  for (const fn of readyListeners) fn();
}

/** @param {() => void} fn */
export function onAssetReady(fn) {
  readyListeners.push(fn);
}

/**
 * Проверяет структуру, 28 кадров и границы координат 256×448 в JSON-метаданных атласа.
 * @param {any} meta
 * @returns {boolean}
 */
export function validateTerrainExpansionMeta(meta) {
  if (!meta || typeof meta !== 'object') return false;
  if (meta.width !== TERRAIN_EXPANSION_SIZE.width || meta.height !== TERRAIN_EXPANSION_SIZE.height) return false;
  if (meta.tileWidth !== TERRAIN_EXPANSION_SIZE.tileWidth || meta.tileHeight !== TERRAIN_EXPANSION_SIZE.tileHeight) return false;
  if (!Array.isArray(meta.frames) || meta.frames.length !== TERRAIN_EXPANSION_SIZE.frameCount) return false;

  const seen = new Set();
  for (const f of meta.frames) {
    if (!f || typeof f !== 'object') return false;
    if (typeof f.id !== 'string' || !f.id) return false;
    if (!TERRAIN_EXPANSION_BIOMES.includes(f.biome)) return false;
    if (!Number.isInteger(f.variation) || f.variation < 0 || f.variation >= TERRAIN_EXPANSION_VARIANTS) return false;
    if (f.width !== TERRAIN_EXPANSION_SIZE.tileWidth || f.height !== TERRAIN_EXPANSION_SIZE.tileHeight) return false;
    if (!Number.isInteger(f.x) || !Number.isInteger(f.y) || f.x < 0 || f.y < 0) return false;
    if (f.x + f.width > meta.width || f.y + f.height > meta.height) return false;
    seen.add(`${f.biome}:${f.variation}`);
  }
  return seen.size === TERRAIN_EXPANSION_SIZE.frameCount;
}

/** @param {string} name */
function getAtlas(name) {
  let entry = atlases.get(name);
  if (!entry) {
    if (typeof Image === 'undefined') {
      entry = { img: null, ok: false, failed: true };
      atlases.set(name, entry);
      return entry;
    }
    const img = new Image();
    entry = { img, ok: false, failed: false };
    img.onload = () => {
      if (img.naturalWidth > 0 && img.naturalHeight > 0) {
        entry.ok = true;
        entry.failed = false;
        notifyReady();
      } else {
        entry.ok = false;
        entry.failed = true;
      }
    };
    img.onerror = () => {
      entry.ok = false;
      entry.failed = true;
    };
    const extension = name === BRIDGE_JUNCTION_ATLAS || name === 'forest' || name === 'snow_forest' ? 'svg' : 'png';
    img.src = `/assets/atlas/${name}.${extension}`;
    atlases.set(name, entry);
  }
  return entry;
}

/** @param {string} name */
function ensureAtlasMeta(name) {
  let state = atlasMeta.get(name);
  if (state) return state;

  if (typeof fetch !== 'function') {
    state = { status: 'failed', meta: null };
    atlasMeta.set(name, state);
    return state;
  }

  state = { status: 'loading', meta: null };
  atlasMeta.set(name, state);

  fetch(`/assets/atlas/${name}.json`)
    .then(res => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    })
    .then(meta => {
      if (!validateTerrainExpansionMeta(meta)) {
        state.status = 'failed';
        state.meta = null;
        return;
      }
      state.meta = meta;
      state.status = 'ready';
      registerTerrainAtlasFrames(name, meta.frames);
      notifyReady();
    })
    .catch(() => {
      state.status = 'failed';
      state.meta = null;
    });

  return state;
}

/**
 * Диагностический снимок состояния расширенного атласа (без побочных эффектов).
 */
export function getTerrainAtlasStatus() {
  const imgEntry = atlases.get(TERRAIN_EXPANSION_ATLAS);
  const metaEntry = atlasMeta.get(TERRAIN_EXPANSION_ATLAS);
  return {
    imageOk: Boolean(imgEntry?.ok && !imgEntry?.failed),
    imageFailed: Boolean(imgEntry?.failed),
    metaStatus: metaEntry?.status ?? 'idle',
    frameCount: metaEntry?.meta?.frames?.length ?? 0
  };
}

/** @type {Record<string, { x: number, y: number, w: number, h: number }>} */
const BRIDGE_FRAME_RECTS = Object.create(null);
for (const key of BRIDGE_ATLAS_KEYS) {
  const entry = ASSET_MAP[key];
  if (entry && entry.atlas === BRIDGE_ATLAS) {
    BRIDGE_FRAME_RECTS[key] = { x: entry.x, y: entry.y, w: entry.w, h: entry.h };
  }
}

/** @type {Record<string, { x: number, y: number, w: number, h: number }>} */
const BRIDGE_JUNCTION_FRAME_RECTS = Object.create(null);
for (const key of BRIDGE_JUNCTION_ATLAS_KEYS) {
  const entry = ASSET_MAP[key];
  if (entry && entry.atlas === BRIDGE_JUNCTION_ATLAS) {
    BRIDGE_JUNCTION_FRAME_RECTS[key] = { x: entry.x, y: entry.y, w: entry.w, h: entry.h };
  }
}

/**
 * Диагностический снимок состояния модульного атласа мостов (без побочных эффектов).
 */
export function getBridgeAtlasStatus() {
  const imgEntry = atlases.get(BRIDGE_ATLAS);
  const img = imgEntry?.img ?? null;
  const ready = Boolean(
    imgEntry?.ok
    && !imgEntry?.failed
    && img
    && img.naturalWidth >= BRIDGE_ATLAS_SIZE.width
    && img.naturalHeight >= BRIDGE_ATLAS_SIZE.height
  );
  const junctionEntry = atlases.get(BRIDGE_JUNCTION_ATLAS);
  const junctionImg = junctionEntry?.img ?? null;
  const junctionAtlasReady = Boolean(
    junctionEntry?.ok
    && !junctionEntry?.failed
    && junctionImg
    && junctionImg.naturalWidth >= BRIDGE_JUNCTION_ATLAS_SIZE.width
    && junctionImg.naturalHeight >= BRIDGE_JUNCTION_ATLAS_SIZE.height
  );
  const junctionAtlasFailed = Boolean(
    junctionEntry?.failed
    || (junctionEntry?.ok && junctionImg && (
      junctionImg.naturalWidth < BRIDGE_JUNCTION_ATLAS_SIZE.width
      || junctionImg.naturalHeight < BRIDGE_JUNCTION_ATLAS_SIZE.height
    ))
  );
  return {
    ready,
    imageOk: Boolean(imgEntry?.ok && !imgEntry?.failed),
    imageFailed: Boolean(imgEntry?.failed),
    frameCount: BRIDGE_ATLAS_KEYS.length + BRIDGE_JUNCTION_ATLAS_KEYS.length,
    junctionAtlasRequested: atlases.has(BRIDGE_JUNCTION_ATLAS),
    junctionAtlasReady,
    junctionAtlasFailed
  };
}

const NOT_READY_BRIDGE_FRAME = Object.freeze({
  ready: false,
  img: null,
  drawFrame() {
    return false;
  }
});

/**
 * Подготавливает единый контекст отрисовки модульного атласа мостов на один кадр:
 * использует кэш getAtlas(BRIDGE_ATLAS), не создаёт Image/Canvas в draw-цикле.
 */
export function prepareBridgeAtlasFrame() {
  const entry = getAtlas(BRIDGE_ATLAS);
  const img = (entry.ok && !entry.failed && entry.img) ? entry.img : null;
  const ready = Boolean(
    img
    && img.naturalWidth >= BRIDGE_ATLAS_SIZE.width
    && img.naturalHeight >= BRIDGE_ATLAS_SIZE.height
  );
  if (!ready || !img) return NOT_READY_BRIDGE_FRAME;

  return {
    ready: true,
    img,
    /**
     * @param {CanvasRenderingContext2D} c
     * @param {string} key
     * @param {number} dx @param {number} dy @param {number} dw @param {number} dh
     * @returns {boolean}
     */
    drawFrame(c, key, dx, dy, dw, dh) {
      const junctionSrc = BRIDGE_JUNCTION_FRAME_RECTS[key];
      if (junctionSrc) {
        // Загружаем дополнительный SVG только когда карта действительно использует новый тип узла.
        const junctionEntry = atlases.get(BRIDGE_JUNCTION_ATLAS) || getAtlas(BRIDGE_JUNCTION_ATLAS);
        const junctionImg = junctionEntry.ok && !junctionEntry.failed ? junctionEntry.img : null;
        if (junctionImg && junctionImg.naturalWidth >= BRIDGE_JUNCTION_ATLAS_SIZE.width && junctionImg.naturalHeight >= BRIDGE_JUNCTION_ATLAS_SIZE.height) {
          c.drawImage(junctionImg, junctionSrc.x, junctionSrc.y, junctionSrc.w, junctionSrc.h, dx, dy, dw, dh);
        } else {
          const fallback = BRIDGE_FRAME_RECTS['bridge.junction_hub'];
          if (!fallback) return false;
          c.drawImage(img, fallback.x, fallback.y, fallback.w, fallback.h, dx, dy, dw, dh);
        }
        return true;
      }
      const src = BRIDGE_FRAME_RECTS[key];
      if (!src) return false;
      c.drawImage(img, src.x, src.y, src.w, src.h, dx, dy, dw, dh);
      return true;
    }
  };
}

/** @type {Record<string, { x: number, y: number, w: number, h: number }>} */
const ROAD_FRAME_RECTS = Object.create(null);
for (const key of ROAD_ATLAS_KEYS) {
  const entry = ASSET_MAP[key];
  if (entry && entry.atlas === ROAD_ATLAS) {
    ROAD_FRAME_RECTS[key] = { x: entry.x, y: entry.y, w: entry.w, h: entry.h };
  }
}

/** @type {Record<string, { x: number, y: number, w: number, h: number }>} */
const SHOREWALK_FRAME_RECTS = Object.create(null);
for (const key of SHOREWALK_ATLAS_KEYS) {
  const entry = ASSET_MAP[key];
  if (entry && entry.atlas === SHOREWALK_ATLAS) {
    SHOREWALK_FRAME_RECTS[key] = { x: entry.x, y: entry.y, w: entry.w, h: entry.h };
  }
}

const NOT_READY_TILE_FRAME = Object.freeze({
  ready: false,
  img: null,
  drawFrame() {
    return false;
  }
});

/**
 * Диагностический снимок состояния атласа дорог (без побочных эффектов).
 */
export function getRoadAtlasStatus() {
  const imgEntry = atlases.get(ROAD_ATLAS);
  const img = imgEntry?.img ?? null;
  const ready = Boolean(
    imgEntry?.ok
    && !imgEntry?.failed
    && img
    && img.naturalWidth >= ROAD_ATLAS_SIZE.width
    && img.naturalHeight >= ROAD_ATLAS_SIZE.height
  );
  return {
    ready,
    imageOk: Boolean(imgEntry?.ok && !imgEntry?.failed),
    imageFailed: Boolean(imgEntry?.failed),
    frameCount: ROAD_ATLAS_KEYS.length
  };
}

/**
 * Подготавливает контекст отрисовки атласа дорог на один кадр (без аллокаций при !ready).
 */
export function prepareRoadAtlasFrame() {
  const entry = getAtlas(ROAD_ATLAS);
  const img = (entry.ok && !entry.failed && entry.img) ? entry.img : null;
  const ready = Boolean(
    img
    && img.naturalWidth >= ROAD_ATLAS_SIZE.width
    && img.naturalHeight >= ROAD_ATLAS_SIZE.height
  );
  if (!ready || !img) return NOT_READY_TILE_FRAME;
  return {
    ready: true,
    img,
    /**
     * @param {CanvasRenderingContext2D} c
     * @param {string} key
     * @param {number} dx @param {number} dy @param {number} dw @param {number} dh
     */
    drawFrame(c, key, dx, dy, dw, dh) {
      const src = ROAD_FRAME_RECTS[key];
      if (!src) return false;
      c.drawImage(img, src.x, src.y, src.w, src.h, dx, dy, dw, dh);
      return true;
    }
  };
}

/**
 * Диагностический снимок состояния атласа береговых настилов (без побочных эффектов).
 */
export function getShorewalkAtlasStatus() {
  const imgEntry = atlases.get(SHOREWALK_ATLAS);
  const img = imgEntry?.img ?? null;
  const ready = Boolean(
    imgEntry?.ok
    && !imgEntry?.failed
    && img
    && img.naturalWidth >= SHOREWALK_ATLAS_SIZE.width
    && img.naturalHeight >= SHOREWALK_ATLAS_SIZE.height
  );
  return {
    ready,
    imageOk: Boolean(imgEntry?.ok && !imgEntry?.failed),
    imageFailed: Boolean(imgEntry?.failed),
    frameCount: SHOREWALK_ATLAS_KEYS.length
  };
}

/**
 * Подготавливает контекст отрисовки атласа береговых настилов на один кадр (без аллокаций при !ready).
 */
export function prepareShorewalkAtlasFrame() {
  const entry = getAtlas(SHOREWALK_ATLAS);
  const img = (entry.ok && !entry.failed && entry.img) ? entry.img : null;
  const ready = Boolean(
    img
    && img.naturalWidth >= SHOREWALK_ATLAS_SIZE.width
    && img.naturalHeight >= SHOREWALK_ATLAS_SIZE.height
  );
  if (!ready || !img) return NOT_READY_TILE_FRAME;
  return {
    ready: true,
    img,
    /**
     * @param {CanvasRenderingContext2D} c
     * @param {string} key
     * @param {number} dx @param {number} dy @param {number} dw @param {number} dh
     */
    drawFrame(c, key, dx, dy, dw, dh) {
      const src = SHOREWALK_FRAME_RECTS[key];
      if (!src) return false;
      c.drawImage(img, src.x, src.y, src.w, src.h, dx, dy, dw, dh);
      return true;
    }
  };
}

/**
 * @param {CanvasRenderingContext2D} c
 * @param {string} key
 * @param {number} cx @param {number} cy @param {number} size
 * @param {1 | -1} [facing=1]
 * @returns {boolean}
 */
export function drawAsset(c, key, cx, cy, size, facing = 1) {
  const f = ASSET_MAP[key];
  if (!f) return false;
  const atlas = getAtlas(f.atlas);
  if (!atlas.ok || atlas.failed || !atlas.img) return false;
  c.save();
  c.translate(cx, cy);
  c.scale(facing, 1);
  c.drawImage(atlas.img, f.x, f.y, f.w, f.h, -size / 2, -size / 2, size, size);
  c.restore();
  return true;
}

/**
 * Возвращает безопасный внутренний прямоугольник выборки из атласа:
 * для кадров расширенного атласа гарантирует внутренний inset >= TERRAIN_EXPANSION_INSET,
 * а также ограничивает координаты размерами изображения без двойного усечения.
 * @param {{ atlas: string, x: number, y: number, w: number, h: number }} entry
 * @param {number} [atlasWidth=0]
 * @param {number} [atlasHeight=0]
 * @returns {{ x: number, y: number, w: number, h: number }}
 */
export function resolveTileSourceRect(entry, atlasWidth = 0, atlasHeight = 0) {
  let sx = entry.x;
  let sy = entry.y;
  let sw = entry.w;
  let sh = entry.h;

  if (
    entry.atlas === TERRAIN_EXPANSION_ATLAS
    && sw >= TERRAIN_EXPANSION_SIZE.tileWidth
    && sh >= TERRAIN_EXPANSION_SIZE.tileHeight
    && TERRAIN_EXPANSION_INSET > 0
  ) {
    sx += TERRAIN_EXPANSION_INSET;
    sy += TERRAIN_EXPANSION_INSET;
    sw -= TERRAIN_EXPANSION_INSET * 2;
    sh -= TERRAIN_EXPANSION_INSET * 2;
  }

  if (atlasWidth > 0 && atlasHeight > 0) {
    sx = Math.max(0, Math.min(atlasWidth - 1, sx));
    sy = Math.max(0, Math.min(atlasHeight - 1, sy));
    sw = Math.max(1, Math.min(atlasWidth - sx, sw));
    sh = Math.max(1, Math.min(atlasHeight - sy, sh));
  }

  return { x: sx, y: sy, w: sw, h: sh };
}

/**
 * Подготавливает контекст одного из 4×4 атласов гор.
 * Индекс кадра 0..15 соответствует row-major порядку.
 * @param {boolean} snowy
 */
export function prepareMountainAtlasFrame(snowy = false) {
  const name = snowy ? MOUNTAIN_ATLASES.snow : MOUNTAIN_ATLASES.normal;
  const entry = getAtlas(name);
  const img = entry.ok && !entry.failed ? entry.img : null;
  const ready = Boolean(
    img
    && img.naturalWidth === MOUNTAIN_ATLAS_SIZE.width
    && img.naturalHeight === MOUNTAIN_ATLAS_SIZE.height
  );
  if (!ready || !img) return NOT_READY_TILE_FRAME;
  return {
    ready: true,
    img,
    /**
     * @param {CanvasRenderingContext2D} c
     * @param {number} frame
     * @param {number} dx @param {number} dy @param {number} dw @param {number} dh
     * @returns {boolean}
     */
    drawFrame(c, frame, dx, dy, dw, dh) {
      if (!Number.isInteger(frame) || frame < 0 || frame >= MOUNTAIN_ATLAS_SIZE.frameCount) return false;
      const sx = (frame % MOUNTAIN_ATLAS_SIZE.columns) * MOUNTAIN_ATLAS_SIZE.tileWidth;
      const sy = Math.floor(frame / MOUNTAIN_ATLAS_SIZE.columns) * MOUNTAIN_ATLAS_SIZE.tileHeight;
      c.drawImage(img, sx, sy, MOUNTAIN_ATLAS_SIZE.tileWidth, MOUNTAIN_ATLAS_SIZE.tileHeight, dx, dy, dw, dh);
      return true;
    }
  };
}


/**
 * Prepare one of the transparent 8-frame forest sprite atlases.
 * Each 256×256 frame is anchored at its bottom centre by the caller.
 * @param {boolean} snowy
 */
export function prepareForestAtlasFrame(snowy = false) {
  const name = snowy ? 'snow_forest' : 'forest';
  const entry = getAtlas(name);
  const img = entry.ok && !entry.failed ? entry.img : null;
  const ready = Boolean(img && img.naturalWidth === 1024 && img.naturalHeight === 512);
  if (!ready || !img) return NOT_READY_TILE_FRAME;
  return {
    ready: true,
    img,
    /**
     * @param {CanvasRenderingContext2D} c
     * @param {number} frame
     * @param {number} dx @param {number} dy @param {number} dw @param {number} dh
     * @returns {boolean}
     */
    drawFrame(c, frame, dx, dy, dw, dh) {
      if (!Number.isInteger(frame) || frame < 0 || frame >= 8) return false;
      const sx = (frame % 4) * 256;
      const sy = Math.floor(frame / 4) * 256;
      c.drawImage(img, sx, sy, 256, 256, dx, dy, dw, dh);
      return true;
    }
  };
}

/**
 * Подготавливает единый контекст отрисовки ландшафтных тайлов на один кадр:
 * проверяет готовность terrain_expansion и tiles ровно один раз за кадр
 * и предразрешает прямоугольники выборки без regex и повторных вызовов getAtlas/ensureAtlasMeta.
 * @param {readonly string[]} biomeKeys
 * @param {ReturnType<typeof createTintedTileCache> | null} [snowTintCache=null]
 */
export function prepareTerrainAtlasFrame(biomeKeys, snowTintCache = null) {
  const metaState = ensureAtlasMeta(TERRAIN_EXPANSION_ATLAS);
  const expAtlas = getAtlas(TERRAIN_EXPANSION_ATLAS);
  const expReady = metaState.status === 'ready'
    && !!metaState.meta
    && expAtlas.ok && !expAtlas.failed && !!expAtlas.img
    && expAtlas.img.naturalWidth === metaState.meta.width
    && expAtlas.img.naturalHeight === metaState.meta.height;
  const expImg = expReady ? expAtlas.img : null;
  const expW = expImg ? expImg.naturalWidth : 0;
  const expH = expImg ? expImg.naturalHeight : 0;

  const tilesAtlas = getAtlas('tiles');
  const tilesImg = (tilesAtlas.ok && !tilesAtlas.failed && tilesAtlas.img) ? tilesAtlas.img : null;
  const tilesW = tilesImg ? tilesImg.naturalWidth : 0;
  const tilesH = tilesImg ? tilesImg.naturalHeight : 0;

  const snowTid = biomeKeys.indexOf('snow');
  /** @type {Array<Array<{ img: HTMLImageElement, src: { x: number, y: number, w: number, h: number } } | null>>} */
  const byTidVariant = new Array(biomeKeys.length);
  for (let tid = 0; tid < biomeKeys.length; tid++) {
    const bKey = biomeKeys[tid];
    const fbKey = 'tile.' + bKey;
    const fbEntry = tilesImg ? ASSET_MAP[fbKey] : null;
    const fbSlot = (tilesImg && fbEntry && fbEntry.atlas === 'tiles')
      ? { img: tilesImg, src: getCachedTileSourceRect(fbKey, fbEntry, tilesW, tilesH) }
      : null;
    /** @type {Array<{ img: HTMLImageElement, src: { x: number, y: number, w: number, h: number } } | null>} */
    const variants = new Array(TERRAIN_EXPANSION_VARIANTS);
    for (let v = 0; v < TERRAIN_EXPANSION_VARIANTS; v++) {
      let slot = null;
      if (expImg) {
        const vKey = `tile.${bKey}.${v}`;
        const vEntry = ASSET_MAP[vKey];
        if (vEntry && vEntry.atlas === TERRAIN_EXPANSION_ATLAS) {
          slot = { img: expImg, src: getCachedTileSourceRect(vKey, vEntry, expW, expH) };
        }
      }
      variants[v] = slot || fbSlot;
    }
    byTidVariant[tid] = variants;
  }

  return {
    expReady,
    tilesReady: !!tilesImg,
    /**
     * @param {CanvasRenderingContext2D} c
     * @param {number} tid
     * @param {number} variant
     * @param {number} dx @param {number} dy @param {number} dw @param {number} dh
     * @returns {boolean}
     */
    drawBiome(c, tid, variant, dx, dy, dw, dh) {
      const row = byTidVariant[tid];
      const slot = row ? row[variant & 3] : null;
      if (!slot) return false;
      const src = slot.src;
      c.drawImage(slot.img, src.x, src.y, src.w, src.h, dx, dy, dw, dh);
      return true;
    },
    /**
     * Отрисовывает предзапечённый вариант снега с multiply #d8e7f4 без переключения blend-режима.
     * Возвращает false при недоступности оффскрин-канваса или атласа (вызывающий код использует fallback).
     * @param {CanvasRenderingContext2D} c
     * @param {number} variant
     * @param {number} dx @param {number} dy @param {number} dw @param {number} dh
     * @returns {boolean}
     */
    drawSnowTinted(c, variant, dx, dy, dw, dh) {
      if (!snowTintCache || snowTid < 0) return false;
      const row = byTidVariant[snowTid];
      const v = variant & 3;
      const slot = row ? row[v] : null;
      if (!slot) return false;
      const cacheKey = (expImg && slot.img === expImg) ? `exp:${v}` : 'fb';
      const tinted = snowTintCache.getOrCreate(cacheKey, slot, SNOW_TINT_COLOR);
      if (!tinted) return false;
      c.drawImage(tinted, 0, 0, tinted.width, tinted.height, dx, dy, dw, dh);
      return true;
    }
  };
}

/**
 * Отрисовка тайла ландшафта по прямоугольной области с использованием кэшированного атласа.
 * @param {CanvasRenderingContext2D} c
 * @param {string} key
 * @param {number} dx @param {number} dy @param {number} dw @param {number} dh
 * @returns {boolean}
 */
export function drawTileAsset(c, key, dx, dy, dw, dh) {
  let expAtlas = null;
  if (isTerrainVariantKey(key)) {
    const metaState = ensureAtlasMeta(TERRAIN_EXPANSION_ATLAS);
    expAtlas = getAtlas(TERRAIN_EXPANSION_ATLAS);
    if (metaState.status !== 'ready' || !metaState.meta) return false;
    if (!expAtlas.ok || expAtlas.failed || !expAtlas.img) return false;
    if (expAtlas.img.naturalWidth !== metaState.meta.width || expAtlas.img.naturalHeight !== metaState.meta.height) {
      return false;
    }
  }
  const f = ASSET_MAP[key];
  if (!f) return false;
  const atlas = (expAtlas && f.atlas === TERRAIN_EXPANSION_ATLAS) ? expAtlas : getAtlas(f.atlas);
  if (!atlas.ok || atlas.failed || !atlas.img) return false;
  const src = getCachedTileSourceRect(key, f, atlas.img.naturalWidth, atlas.img.naturalHeight);
  c.drawImage(atlas.img, src.x, src.y, src.w, src.h, dx, dy, dw, dh);
  return true;
}

