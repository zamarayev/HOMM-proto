// @ts-check
/**
 * Connected natural feature groups for the adventure map renderer.
 * Feature IDs: 1/2 = forest, 3/4 = mountains; snow variants stay separate.
 */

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
    const snowy = group.feature === 2 || group.feature === 4;
    const forest = group.feature === 1 || group.feature === 2;
    const T = tileSize;
    c.save();
    if (forest) {
      // One overlapping undergrowth mass per connected group, rather than a badge per tile.
      c.fillStyle = snowy ? 'rgba(63, 91, 101, .64)' : 'rgba(17, 43, 22, .72)';
      c.beginPath();
      for (const index of group.cells) {
        const x = index % map.width, y = Math.floor(index / map.width);
        c.ellipse((x + .5) * T - camera.x, (y + .57) * T - camera.y, T * .69, T * .49, 0, 0, Math.PI * 2);
      }
      c.fill();
      // Dense, overlapping conifer crowns clipped to the connected footprint.
      c.save();
      c.beginPath();
      c.rect(group.minX * T - camera.x - T * .24, group.minY * T - camera.y - T * .24,
        (group.maxX - group.minX + 1) * T + T * .48, (group.maxY - group.minY + 1) * T + T * .48);
      c.clip();
      for (const index of group.cells) {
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
      // Soft, broken transition fringe around the perimeter.
      c.strokeStyle = snowy ? 'rgba(205, 229, 234, .34)' : 'rgba(93, 125, 61, .42)';
      c.lineWidth = Math.max(1, T * .055);
      c.beginPath();
      for (const index of group.cells) {
        const x = index % map.width, y = Math.floor(index / map.width);
        const px = x * T - camera.x, py = y * T - camera.y;
        if (x === 0 || Number(map.features[index - 1]) !== group.feature) { c.moveTo(px, py + T * .2); c.lineTo(px, py + T * .8); }
        if (x + 1 === map.width || Number(map.features[index + 1]) !== group.feature) { c.moveTo(px + T, py + T * .2); c.lineTo(px + T, py + T * .8); }
        if (y === 0 || Number(map.features[index - map.width]) !== group.feature) { c.moveTo(px + T * .2, py); c.lineTo(px + T * .8, py); }
        if (y + 1 === map.height || Number(map.features[index + map.width]) !== group.feature) { c.moveTo(px + T * .2, py + T); c.lineTo(px + T * .8, py + T); }
      }
      c.stroke();
    } else {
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
