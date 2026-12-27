// @ts-check
/**
 * Connected natural feature groups for the adventure map renderer.
 * Feature IDs: 1/2 = forest, 3/4 = mountains; snow variants stay separate.
 */
import { prepareForestAtlasFrame, prepareMountainAtlasFrame } from './assets.js';

/** @typedef {{ feature:number, cells:number[], minX:number, minY:number, maxX:number, maxY:number }} FeatureComponent */

/**
 * Extract four-way connected components without merging normal and snowy features.
 * @param {ArrayLike<number>} features
 * @param {number} width
 * @param {number} height
 * @returns {FeatureComponent[]}
 */
export function buildFeatureComponents(features, width, height) {
  if (!features || !Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) return [];
  const size = width * height;
  const visited = new Uint8Array(size);
  /** @type {FeatureComponent[]} */
  const components = [];
  for (let start = 0; start < size; start++) {
    const feature = Number(features[start]) || 0;
    if (visited[start] || feature < 1 || feature > 4) continue;
    const queue = [start];
    visited[start] = 1;
    const cells = [];
    let minX = width, minY = height, maxX = -1, maxY = -1;
    for (let head = 0; head < queue.length; head++) {
      const index = queue[head];
      const x = index % width;
      const y = Math.floor(index / width);
      cells.push(index);
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      const neighbors = [x > 0 ? index - 1 : -1, x + 1 < width ? index + 1 : -1,
        y > 0 ? index - width : -1, y + 1 < height ? index + width : -1];
      for (const next of neighbors) {
        if (next < 0 || visited[next] || Number(features[next]) !== feature) continue;
        visited[next] = 1;
        queue.push(next);
      }
    }
    components.push({ feature, cells, minX, minY, maxX, maxY });
  }
  return components;
}

const componentCache = new WeakMap();

/**
 * Cache component topology by the immutable feature-array identity and map dimensions.
 * @param {ArrayLike<number>} features
 * @param {number} width
 * @param {number} height
 * @returns {FeatureComponent[]}
 */
export function getFeatureComponents(features, width, height) {
  if (!features || (typeof features !== 'object' && typeof features !== 'function')) {
    return buildFeatureComponents(features, width, height);
  }
  const cached = componentCache.get(/** @type {object} */ (features));
  if (cached && cached.width === width && cached.height === height) return cached.components;
  const components = buildFeatureComponents(features, width, height);
  componentCache.set(/** @type {object} */ (features), { width, height, components });
  return components;
}

/** Stable integer hash for decorative variation. @param {number} x @param {number} y */
function featureHash(x, y) {
  return ((x * 73856093) ^ (y * 19349663) ^ (x * y * 83492791)) >>> 0;
}

/**
 * Build stable tree placements for a connected forest. Coordinates are in tile units;
 * anchorY is the bottom/root point used for painter's-order sorting.
 * @param {ArrayLike<number>} features
 * @param {number} width
 * @param {FeatureComponent} group
 * @returns {Array<{frame:number,x:number,y:number,size:number,anchorY:number,cellIndex:number}>}
 */
export function buildForestPlacements(features, width, group) {
  if (!features || !Number.isInteger(width) || width <= 0 || !group || !Array.isArray(group.cells)) return [];
  const placements = [];
  for (const index of group.cells) {
    const x = index % width;
    const y = Math.floor(index / width);
    const h = featureHash(x + 71, y + 113);
    const roll = h % 16;
    const frame = roll < 4 ? 0 : roll < 7 ? 1 : roll < 9 ? 2 : roll < 11 ? 3 : roll < 13 ? 4 : roll === 13 ? 5 : 6;
    const jitter = (((h >>> 5) & 31) / 31 - 0.5) * 0.22;
    const size = 1.45 + ((h >>> 10) & 7) * 0.045;
    const anchorY = y + 0.94 + (((h >>> 17) & 7) / 7) * 0.035;
    placements.push({ frame, x: x + 0.5 + jitter, y: anchorY, size, anchorY, cellIndex: index });
    if (((h >>> 21) & 3) === 0) {
      const side = (h & 1) ? 1 : -1;
      const shrubY = y + 0.98;
      placements.push({
        frame: 7,
        cellIndex: index,
        x: x + 0.5 + jitter + side * (0.27 + ((h >>> 23) & 7) * 0.012),
        y: shrubY,
        size: 0.52 + ((h >>> 26) & 3) * 0.055,
        anchorY: shrubY
      });
    }
  }
  placements.sort((a, b) => a.anchorY - b.anchorY || a.x - b.x || a.frame - b.frame);
  return placements;
}

const forestPlacementCache = new WeakMap();
/** @param {FeatureComponent} group */
function getCachedForestPlacements(group) {
  let placementsByCell = forestPlacementCache.get(group);
  if (!placementsByCell) {
    placementsByCell = new Map();
    forestPlacementCache.set(group, placementsByCell);
  }
  return placementsByCell;
}


const forestCanvasCache = new WeakMap();
const MAX_FOREST_CACHE_PIXELS = 4 * 1024 * 1024;

/**
 * Reuse a rasterized forest viewport while its visible cells and zoom remain unchanged.
 * This avoids issuing one drawImage call per tree on every animation frame.
 * @param {FeatureComponent} group
 * @param {number[]} visibleCells
 * @param {any} map
 * @param {number} tileSize
 * @param {boolean} snowy
 * @param {{ready:boolean,drawFrame:(c:CanvasRenderingContext2D,frame:number,dx:number,dy:number,dw:number,dh:number)=>boolean}} atlas
 * @returns {{canvas:HTMLCanvasElement,left:number,top:number}|null}
 */
export function getForestCanvasCache(group, visibleCells, map, tileSize, snowy, atlas) {
  if (!group || !Array.isArray(visibleCells) || visibleCells.length === 0
    || !(tileSize > 0) || !atlas?.ready
    || typeof document !== 'object' || !document || typeof document.createElement !== 'function') return null;

  let minX = map.width, minY = map.height, maxX = -1, maxY = -1;
  for (const index of visibleCells) {
    const x = index % map.width, y = Math.floor(index / map.width);
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const left = Math.max(0, minX - 1), top = Math.max(0, minY - 1);
  const right = Math.min(map.width - 1, maxX + 1), bottom = Math.min(map.height - 1, maxY + 1);
  const width = Math.ceil((right - left + 1) * tileSize);
  const height = Math.ceil((bottom - top + 1) * tileSize);
  if (!(width > 0) || !(height > 0) || width * height > MAX_FOREST_CACHE_PIXELS) return null;

  const cached = forestCanvasCache.get(group);
  if (cached && cached.tileSize === tileSize && cached.snowy === snowy
    && cached.left === left && cached.top === top && cached.right === right && cached.bottom === bottom
    && cached.visibleCells.length === visibleCells.length
    && cached.visibleCells.every((index, i) => index === visibleCells[i])) return cached;

  let canvas;
  try {
    canvas = document.createElement('canvas');
    if (!canvas || typeof canvas.getContext !== 'function') return null;
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx || typeof ctx.drawImage !== 'function') return null;

    const T = tileSize;
    ctx.fillStyle = snowy ? 'rgba(63, 91, 101, .48)' : 'rgba(28, 61, 29, .48)';
    ctx.beginPath();
    for (const index of visibleCells) {
      const x = index % map.width, y = Math.floor(index / map.width);
      const h = featureHash(x + 31, y + 79);
      const ox = (((h >>> 3) & 15) / 15 - 0.5) * T * 0.16;
      const oy = (((h >>> 7) & 15) / 15 - 0.5) * T * 0.08;
      ctx.ellipse((x - left + .5) * T + ox, (y - top + .69) * T + oy,
        T * (.61 + ((h >>> 12) & 7) * .018), T * (.34 + ((h >>> 16) & 7) * .012), 0, 0, Math.PI * 2);
    }
    ctx.fill();

    const placementsByCell = getCachedForestPlacements(group);
    const placements = [];
    for (const index of visibleCells) {
      let cellPlacements = placementsByCell.get(index);
      if (!cellPlacements) {
        cellPlacements = buildForestPlacements(map.features, map.width, { ...group, cells: [index] });
        placementsByCell.set(index, cellPlacements);
      }
      placements.push(...cellPlacements);
    }
    placements.sort((a, b) => a.anchorY - b.anchorY || a.x - b.x || a.frame - b.frame);
    for (const item of placements) {
      const size = T * item.size;
      const x = (item.x - left) * T;
      const y = (item.y - top) * T;
      atlas.drawFrame(ctx, item.frame, x - size * .5, y - size, size, size);
    }
  } catch {
    return null;
  }

  const result = { canvas, left, top, right, bottom, tileSize, snowy, visibleCells: visibleCells.slice() };
  forestCanvasCache.set(group, result);
  return result;
}



/**
 * Stable frame families for the 4×4 mountain atlas.
 * Every source frame belongs to one family; neighboring families describe
 * the local topology rather than requiring pixel-perfect edge-matched tiles.
 */
export const MOUNTAIN_FRAME_FAMILIES = Object.freeze({
  core: Object.freeze([0, 5, 9, 15]),
  horizontal: Object.freeze([1, 2, 10]),
  vertical: Object.freeze([3, 4, 8, 12, 14]),
  corner: Object.freeze([6, 7, 11, 13])
});

/**
 * Select a deterministic atlas frame from the four-way neighborhood of a mountain cell.
 * Bit order: N=1, E=2, S=4, W=8. Different feature types never connect.
 * @param {ArrayLike<number>} features
 * @param {number} width
 * @param {number} height
 * @param {number} index
 * @returns {number}
 */
export function getMountainFrameIndex(features, width, height, index) {
  if (!features || !Number.isInteger(width) || width <= 0 || !Number.isInteger(height) || height <= 0
    || !Number.isInteger(index) || index < 0 || index >= width * height) return 0;
  const feature = Number(features[index]) || 0;
  if (feature !== 3 && feature !== 4) return 0;
  const x = index % width;
  const y = Math.floor(index / width);
  let mask = 0;
  if (y > 0 && Number(features[index - width]) === feature) mask |= 1;
  if (x + 1 < width && Number(features[index + 1]) === feature) mask |= 2;
  if (y + 1 < height && Number(features[index + width]) === feature) mask |= 4;
  if (x > 0 && Number(features[index - 1]) === feature) mask |= 8;

  const degree = ((mask & 1) ? 1 : 0) + ((mask & 2) ? 1 : 0)
    + ((mask & 4) ? 1 : 0) + ((mask & 8) ? 1 : 0);
  let family = MOUNTAIN_FRAME_FAMILIES.core;
  if (degree === 1) {
    family = (mask & 10) ? MOUNTAIN_FRAME_FAMILIES.horizontal : MOUNTAIN_FRAME_FAMILIES.vertical;
  } else if (degree === 2) {
    family = mask === 10 ? MOUNTAIN_FRAME_FAMILIES.horizontal
      : mask === 5 ? MOUNTAIN_FRAME_FAMILIES.vertical
        : MOUNTAIN_FRAME_FAMILIES.corner;
  }
  const hash = featureHash(x + 137, y + 251);
  return family[hash % family.length];
}

const visibleCellSetCache = new WeakMap();
/**
 * Return only component cells inside an inclusive viewport rectangle.
 * The viewport is expanded by the caller for sprite overhang. Membership is cached,
 * so work is proportional to the visible rectangle rather than the full component.
 * @param {FeatureComponent} group
 * @param {number} width
 * @param {number} left @param {number} top @param {number} right @param {number} bottom
 * @returns {number[]}
 */
export function getVisibleFeatureCells(group, width, left, top, right, bottom) {
  if (!group || !Array.isArray(group.cells) || !Number.isInteger(width) || width <= 0
    || ![left, top, right, bottom].every(Number.isFinite) || right < left || bottom < top) return [];
  let cellSet = visibleCellSetCache.get(group);
  if (!cellSet) {
    cellSet = new Set(group.cells);
    visibleCellSetCache.set(group, cellSet);
  }
  const visible = [];
  const minX = Math.max(0, Math.ceil(left));
  const minY = Math.max(0, Math.ceil(top));
  const maxX = Math.min(width - 1, Math.floor(right));
  const maxY = Math.floor(bottom);
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const index = y * width + x;
      if (cellSet.has(index)) visible.push(index);
    }
  }
  return visible;
}

/**
 * Draw each connected forest or mountain group as a single visual mass.
 * @param {CanvasRenderingContext2D} c
 * @param {any} map
 * @param {number} x0 @param {number} y0 @param {number} x1 @param {number} y1
 * @param {number} tileSize
 * @param {{x:number,y:number}} camera
 */
export function drawConnectedFeatureComponents(c, map, x0, y0, x1, y1, tileSize, camera) {
  if (!Array.isArray(map?.features) || !(tileSize > 0)) return;
  const components = getFeatureComponents(map.features, map.width, map.height);
  const margin = 1;
  const viewLeft = Math.max(0, x0 - margin), viewTop = Math.max(0, y0 - margin);
  const viewRight = Math.min(map.width - 1, x1 + margin), viewBottom = Math.min(map.height - 1, y1 + margin);
  for (const group of components) {
    if (group.maxX < viewLeft || group.minX > viewRight || group.maxY < viewTop || group.minY > viewBottom) continue;
    const visibleCells = getVisibleFeatureCells(group, map.width, viewLeft, viewTop, viewRight, viewBottom);
    if (visibleCells.length === 0) continue;
    const snowy = group.feature === 2 || group.feature === 4;
    const forest = group.feature === 1 || group.feature === 2;
    const T = tileSize;
    c.save();
    if (forest) {
      const forestAtlas = prepareForestAtlasFrame(snowy);
      if (forestAtlas.ready) {
        const cachedForest = getForestCanvasCache(group, visibleCells, map, T, snowy, forestAtlas);
        if (cachedForest) {
          c.drawImage(cachedForest.canvas,
            cachedForest.left * T - camera.x,
            cachedForest.top * T - camera.y);
          c.restore();
          continue;
        }
      }

      // Safe procedural fallback if raster caching is unavailable or too large.
      c.fillStyle = snowy ? 'rgba(63, 91, 101, .48)' : 'rgba(28, 61, 29, .48)';
      c.beginPath();
      for (const index of visibleCells) {
        const x = index % map.width, y = Math.floor(index / map.width);
        const h = featureHash(x + 31, y + 79);
        const ox = (((h >>> 3) & 15) / 15 - 0.5) * T * 0.16;
        const oy = (((h >>> 7) & 15) / 15 - 0.5) * T * 0.08;
        c.ellipse((x + .5) * T - camera.x + ox, (y + .69) * T - camera.y + oy,
          T * (.61 + ((h >>> 12) & 7) * .018), T * (.34 + ((h >>> 16) & 7) * .012), 0, 0, Math.PI * 2);
      }
      c.fill();
      if (forestAtlas.ready) {
        const placementsByCell = getCachedForestPlacements(group);
        const visiblePlacements = [];
        for (const index of visibleCells) {
          let cellPlacements = placementsByCell.get(index);
          if (!cellPlacements) {
            cellPlacements = buildForestPlacements(map.features, map.width, { ...group, cells: [index] });
            placementsByCell.set(index, cellPlacements);
          }
          visiblePlacements.push(...cellPlacements);
        }
        visiblePlacements.sort((a, b) => a.anchorY - b.anchorY || a.x - b.x || a.frame - b.frame);
        for (const item of visiblePlacements) {
          const size = T * item.size;
          const cx = item.x * T - camera.x;
          const baseY = item.y * T - camera.y;
          forestAtlas.drawFrame(c, item.frame, cx - size * .5, baseY - size, size, size);
        }
        c.restore();
        continue;
      }

      // Keep the established procedural renderer as a safe fallback if an atlas fails to load.
      c.fillStyle = snowy ? 'rgba(63, 91, 101, .64)' : 'rgba(17, 43, 22, .72)';
      c.beginPath();
      for (const index of visibleCells) {
        const x = index % map.width, y = Math.floor(index / map.width);
        c.ellipse((x + .5) * T - camera.x, (y + .57) * T - camera.y, T * .69, T * .49, 0, 0, Math.PI * 2);
      }
      c.fill();
      c.save();
      c.beginPath();
      c.rect(group.minX * T - camera.x - T * .24, group.minY * T - camera.y - T * .24,
        (group.maxX - group.minX + 1) * T + T * .48, (group.maxY - group.minY + 1) * T + T * .48);
      c.clip();
      for (const index of visibleCells) {
        const x = index % map.width, y = Math.floor(index / map.width);
        const h = featureHash(x + 71, y + 113);
        const cx = (x + .5 + ((h & 15) / 100 - .075)) * T - camera.x;
        const baseY = (y + .86) * T - camera.y;
        const count = 2 + ((h >>> 5) & 1);
        for (let n = 0; n < count; n++) {
          const dx = (n - (count - 1) / 2) * T * .27;
          const size = T * (.76 + ((h >>> (8 + n * 3)) & 7) * .035);
          const top = baseY - size;
          c.fillStyle = snowy ? ['#294751', '#355963', '#456b73'][n] : ['#153a20', '#24502a', '#315f31'][n];
          c.beginPath();
          c.moveTo(cx + dx, top);
          c.lineTo(cx + dx - size * .36, baseY - size * .42);
          c.lineTo(cx + dx - size * .23, baseY - size * .43);
          c.lineTo(cx + dx - size * .43, baseY - size * .12);
          c.quadraticCurveTo(cx + dx, baseY + size * .04, cx + dx + size * .43, baseY - size * .12);
          c.lineTo(cx + dx + size * .23, baseY - size * .43);
          c.lineTo(cx + dx + size * .36, baseY - size * .42);
          c.closePath();
          c.fill();
          c.fillStyle = snowy ? 'rgba(218, 238, 241, .78)' : 'rgba(105, 148, 73, .62)';
          c.beginPath();
          c.moveTo(cx + dx, top + size * .05);
          c.lineTo(cx + dx - size * .19, baseY - size * .48);
          c.lineTo(cx + dx - size * .04, baseY - size * .53);
          c.lineTo(cx + dx + size * .13, baseY - size * .45);
          c.closePath();
          c.fill();
        }
      }
      c.restore();
      c.strokeStyle = snowy ? 'rgba(205, 229, 234, .34)' : 'rgba(93, 125, 61, .42)';
      c.lineWidth = Math.max(1, T * .055);
      c.beginPath();
      for (const index of visibleCells) {
        const x = index % map.width, y = Math.floor(index / map.width);
        const px = x * T - camera.x, py = y * T - camera.y;
        if (x === 0 || Number(map.features[index - 1]) !== group.feature) { c.moveTo(px, py + T * .2); c.lineTo(px, py + T * .8); }
        if (x + 1 === map.width || Number(map.features[index + 1]) !== group.feature) { c.moveTo(px + T, py + T * .2); c.lineTo(px + T, py + T * .8); }
        if (y === 0 || Number(map.features[index - map.width]) !== group.feature) { c.moveTo(px + T * .2, py); c.lineTo(px + T * .8, py); }
        if (y + 1 === map.height || Number(map.features[index + map.width]) !== group.feature) { c.moveTo(px + T * .2, py + T); c.lineTo(px + T * .8, py + T); }
      }
      c.stroke();
    } else {
      const mountainAtlas = prepareMountainAtlasFrame(snowy);
      if (mountainAtlas.ready) {
        // A shared low rock/snow apron joins overlapping illustrated peaks into one landform.
        c.fillStyle = snowy ? 'rgba(91, 119, 132, .46)' : 'rgba(69, 65, 57, .48)';
        c.beginPath();
        for (const index of visibleCells) {
          const x = index % map.width, y = Math.floor(index / map.width);
          c.ellipse((x + .5) * T - camera.x, (y + .56) * T - camera.y, T * .68, T * .39, 0, 0, Math.PI * 2);
        }
        c.fill();

        // Draw back-to-front in stable map order; overlap hides seams between individual illustrations.
        const orderedCells = visibleCells.slice().sort((a, b) => {
          const ay = Math.floor(a / map.width), by = Math.floor(b / map.width);
          return ay - by || (a % map.width) - (b % map.width);
        });
        for (const index of orderedCells) {
          const x = index % map.width, y = Math.floor(index / map.width);
          const frame = getMountainFrameIndex(map.features, map.width, map.height, index);
          const size = T * 1.66;
          const cx = (x + .5) * T - camera.x;
          const cy = (y + .5) * T - camera.y;
          mountainAtlas.drawFrame(c, frame, cx - size * .5, cy - size * .92, size, size);
        }
        c.restore();
        continue;
      }

      // Procedural fallback remains available until the PNG atlas has loaded.
      // A continuous foothill and ridge spanning the component bounds.
      const left = group.minX * T - camera.x - T * .12;
      const right = (group.maxX + 1) * T - camera.x + T * .12;
      const base = (group.maxY + 1) * T - camera.y;
      const span = Math.max(1, group.maxX - group.minX + 1);
      const peaks = [];
      const peakCount = Math.max(2, Math.ceil(span * .72));
      for (let i = 0; i <= peakCount; i++) {
        const x = left + (right - left) * i / peakCount;
        const seed = featureHash(group.minX + i * 7, group.minY + group.maxY);
        const y = base - T * (1.02 + (seed % 100) / 190);
        peaks.push([x, y]);
      }
      c.fillStyle = snowy ? '#3e5a65' : '#484943';
      c.beginPath();
      c.moveTo(left, base);
      for (const [x, y] of peaks) c.lineTo(x, y);
      c.lineTo(right, base);
      c.closePath();
      c.fill();
      c.fillStyle = snowy ? '#849fa6' : '#81796b';
      c.beginPath();
      c.moveTo(left, base);
      for (let i = 0; i < peaks.length; i++) {
        const [x, y] = peaks[i];
        c.lineTo(x, y);
        if (i < peaks.length - 1) c.lineTo((x + peaks[i + 1][0]) * .5, (y + peaks[i + 1][1]) * .5 + T * .24);
      }
      c.lineTo(left + (right - left) * .52, base);
      c.closePath();
      c.fill();
      c.fillStyle = snowy ? 'rgba(238, 247, 249, .9)' : 'rgba(194, 184, 162, .42)';
      for (let i = 0; i < peaks.length; i++) {
        if (i % 2 !== 0 && !snowy) continue;
        const [x, y] = peaks[i];
        c.beginPath();
        c.moveTo(x, y);
        c.lineTo(x - T * .16, y + T * .25);
        c.lineTo(x + T * .13, y + T * .19);
        c.closePath();
        c.fill();
      }
    }
    c.restore();
  }
}
