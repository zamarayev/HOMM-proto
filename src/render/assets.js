// @ts-check
// Загрузчик спрайтов из атласов. Публичный API не меняется:
//   drawAsset(c, key, cx, cy, size, facing) и onAssetReady(fn).
// Если атлас ещё не загрузился или ключа нет в карте, drawAsset вернёт false,
// и вызывающий код рисует процедурную графику как раньше.
import { ASSET_MAP } from '../data/assetMap.js';

/** @type {Map<string, { img: HTMLImageElement, ok: boolean }>} */
const atlases = new Map();

/** @type {Array<() => void>} */
const readyListeners = [];

/** @param {() => void} fn */
export function onAssetReady(fn) {
  readyListeners.push(fn);
}

/** @param {string} name */
function getAtlas(name) {
  let entry = atlases.get(name);
  if (!entry) {
    const img = new Image();
    entry = { img, ok: false };
    img.onload = () => {
      entry.ok = true;
      for (const fn of readyListeners) fn();
    };
    img.src = `/assets/atlas/${name}.png`;
    atlases.set(name, entry);
  }
  return entry;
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
  if (!atlas.ok) return false;
  c.save();
  c.translate(cx, cy);
  c.scale(facing, 1);
  c.drawImage(atlas.img, f.x, f.y, f.w, f.h, -size / 2, -size / 2, size, size);
  c.restore();
  return true;
}

/**
 * Отрисовка тайла ландшафта по прямоугольной области с использованием кэшированного атласа.
 * @param {CanvasRenderingContext2D} c
 * @param {string} key
 * @param {number} dx @param {number} dy @param {number} dw @param {number} dh
 * @returns {boolean}
 */
export function drawTileAsset(c, key, dx, dy, dw, dh) {
  const f = ASSET_MAP[key];
  if (!f) return false;
  const atlas = getAtlas(f.atlas);
  if (!atlas.ok) return false;
  c.drawImage(atlas.img, f.x, f.y, f.w, f.h, dx, dy, dw, dh);
  return true;
}
