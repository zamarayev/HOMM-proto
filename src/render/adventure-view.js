// @ts-check
// Canvas-рендер карты приключений: детальный ландшафт, берега, мощёные дороги/мостики,
// спрайты ресурсов, шахт, замка, отрядов, конный герой, путь со стрелкой/флажком и всплывающие подсказки.
import { TERRAIN } from '../data/terrain.js';
import { getTerrainTileKey } from '../data/assetMap.js';
import {
  SNOW_TINT_COLOR,
  createTintedTileCache,
  drawTileAsset,
  prepareBridgeAtlasFrame,
  prepareRoadAtlasFrame,
  prepareShorewalkAtlasFrame,
  prepareTerrainAtlasFrame
} from './assets.js';
import {
  drawHeroSprite,
  drawMineSprite,
  drawResourceSprite,
  drawTownSprite,
  drawUnitSprite,
  roundRectPath
} from './sprites.js';
import { BASE_LAYOUT_RATIOS } from './scale-config.js';

function ownerFlagColor(owner, faction = null) {
  if (owner === 0) return '#3b82f6';
  if (typeof owner === 'number' && owner > 0) return '#a855f7';
  return '#8d877d';
}

function tileHash(x, y) {
  return ((x * 73856093) ^ (y * 19349663) ^ (x * y * 83492791)) >>> 0;
}

/** Детерминированный выбор одного из 4 вариантов тайла по координатам клетки. @param {number} x @param {number} y */
export function getTerrainVariant(x, y) {
  return tileHash(x, y) & 3;
}

/** Единый порядок визуальных слоёв биомов от нижнего к верхнему (только для рендеринга переходов). */
export const BIOME_LAYER_ORDER = Object.freeze(['water', 'swamp', 'sand', 'dirt', 'rough', 'grass', 'snow']);

/** Карта приоритета слоя биома по id (0..6) из TERRAIN. */
export const BIOME_RANK = Object.freeze([5, 3, 2, 6, 1, 4, 0]);

/** Предвычисленные неизменяемые таблицы ключей и цветов биомов (без строковых аллокаций в горячем цикле). */
const TERRAIN_COUNT = TERRAIN.length;
const TERRAIN_BIOME_KEYS = Object.freeze(TERRAIN.map(t => t.key));
const TERRAIN_COLORS = Object.freeze(TERRAIN.map(t => t.color));
const TERRAIN_FALLBACK_KEYS = Object.freeze(TERRAIN.map(t => 'tile.' + t.key));
const TERRAIN_TILE_KEYS = Object.freeze(
  TERRAIN.map(t => Object.freeze([0, 1, 2, 3].map(v => getTerrainTileKey(t.key, v))))
);

/** Количество визуальных подъячеек по одной оси игровой клетки (сетка 4×4, только для рендера). */
export const VISUAL_SUBGRID = 4;

/**
 * Вычисляет экранный прямоугольник визуальной подъячейки (subX, subY ∈ [0..3]) внутри игровой клетки.
 * Не затрагивает игровую сетку, коллизии, pathfinding и размеры объектов.
 * @param {number} px @param {number} py @param {number} T
 * @param {number} subX @param {number} subY
 * @returns {{ x: number, y: number, w: number, h: number }}
 */
export function getVisualSubcellRect(px, py, T, subX, subY) {
  const sub = T / VISUAL_SUBGRID;
  return { x: px + subX * sub, y: py + subY * sub, w: sub, h: sub };
}

function clamp01(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

/**
 * Детерминированная глубина на границе глобальной вершины сетки (gx, gy)
 * в пределах первой подъячейки визуальной сетки 4×4 (~0.15..0.24).
 * Общие углы соседних клеток используют одни и те же (gx, gy).
 * @param {number} gx @param {number} gy
 */
export function cornerDepth(gx, gy) {
  const sub = 1 / VISUAL_SUBGRID;
  return sub * (0.68 + ((tileHash(gx + 101, gy + 211) & 15) / 15) * 0.36); // 0.17 .. 0.26
}

/**
 * Глобальные параметры горизонтальной кромки (gx, gy) -> (gx + 1, gy).
 * Середина кромки мягко привязана к среднему (d0 + d1) / 2 без одиночных «лепестковых» выбросов.
 * @param {number} gx @param {number} gy
 */
function horizEdgeParams(gx, gy) {
  const sub = 1 / VISUAL_SUBGRID;
  const d0 = cornerDepth(gx, gy);
  const d1 = cornerDepth(gx + 1, gy);
  const eh = tileHash(gx * 31 + 7, gy * 57 + 13);
  const avg = (d0 + d1) * 0.5;
  const ripple = (((eh >>> 4) & 15) / 15 - 0.5) * 0.08;
  const dM = clamp01(avg + ripple, sub * 0.58, sub * 1.12); // 0.145 .. 0.28
  const mX = 0.5 + (((eh >>> 8) & 15) / 15 - 0.5) * 0.18; // 0.41 .. 0.59
  const w = (((eh >>> 12) & 7) / 7 - 0.5) * 0.06;
  const slope = clamp01((d1 - d0) * 0.25 + w, -0.04, 0.04);
  return { d0, d1, dM, mX, slope };
}

/**
 * Глобальные параметры вертикальной кромки (gx, gy) -> (gx, gy + 1).
 * @param {number} gx @param {number} gy
 */
function vertEdgeParams(gx, gy) {
  const sub = 1 / VISUAL_SUBGRID;
  const d0 = cornerDepth(gx, gy);
  const d1 = cornerDepth(gx, gy + 1);
  const eh = tileHash(gx * 43 + 19, gy * 29 + 37);
  const avg = (d0 + d1) * 0.5;
  const ripple = (((eh >>> 4) & 15) / 15 - 0.5) * 0.08;
  const dM = clamp01(avg + ripple, sub * 0.58, sub * 1.12); // 0.145 .. 0.28
  const mY = 0.5 + (((eh >>> 8) & 15) / 15 - 0.5) * 0.18; // 0.41 .. 0.59
  const w = (((eh >>> 12) & 7) / 7 - 0.5) * 0.06;
  const slope = clamp01((d1 - d0) * 0.25 + w, -0.04, 0.04);
  return { d0, d1, dM, mY, slope };
}

/** Значение одномерной кубической кривой Безье при t ∈ [0..1]. */
function cubicVal(p0, p1, p2, p3, t) {
  const u = 1 - t;
  return u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3;
}

/** Решает монотонную кубическую кривую coord(t) = target бинарным поиском. */
function solveMonotonicCubic(c0, c1, c2, c3, target) {
  let lo = 0, hi = 1;
  for (let i = 0; i < 12; i++) {
    const mid = (lo + hi) * 0.5;
    if (cubicVal(c0, c1, c2, c3, mid) < target) lo = mid;
    else hi = mid;
  }
  return (lo + hi) * 0.5;
}

function pointOnHorizAtX(e, targetX, offset, fromBottom) {
  let yVal;
  if (targetX <= e.mX) {
    const t = solveMonotonicCubic(0, 0.18, e.mX - 0.16, e.mX, targetX);
    yVal = cubicVal(e.d0 + offset, e.d0 + offset, e.dM + offset - e.slope, e.dM + offset, t);
  } else {
    const t = solveMonotonicCubic(e.mX, e.mX + 0.16, 0.82, 1, targetX);
    yVal = cubicVal(e.dM + offset, e.dM + offset + e.slope, e.d1 + offset, e.d1 + offset, t);
  }
  return { x: targetX, y: fromBottom ? 1 - yVal : yVal };
}

function pointOnVertAtY(e, targetY, offset, fromRight) {
  let xVal;
  if (targetY <= e.mY) {
    const t = solveMonotonicCubic(0, 0.18, e.mY - 0.16, e.mY, targetY);
    xVal = cubicVal(e.d0 + offset, e.d0 + offset, e.dM + offset - e.slope, e.dM + offset, t);
  } else {
    const t = solveMonotonicCubic(e.mY, e.mY + 0.16, 0.82, 1, targetY);
    xVal = cubicVal(e.dM + offset, e.dM + offset + e.slope, e.d1 + offset, e.d1 + offset, t);
  }
  return { x: fromRight ? 1 - xVal : xVal, y: targetY };
}

const FILLET_ARM = 0.42;

/**
 * Строит геометрию единичной клетки (0..1) для набора флагов 8 соседей.
 * Все подконтуры ориентированы строго по часовой стрелке и замкнуты.
 * @param {any} path
 * @param {{ n: boolean, e: boolean, s: boolean, w: boolean, nw: boolean, ne: boolean, se: boolean, sw: boolean }} mask
 * @param {number} x @param {number} y
 * @param {number} [offset=0]
 */
function appendMaskSubpaths(path, mask, x, y, offset = 0) {
  const nE = horizEdgeParams(x, y);
  const sE = horizEdgeParams(x, y + 1);
  const wE = vertEdgeParams(x, y);
  const eE = vertEdgeParams(x + 1, y);

  // 1. Северная кромка (сверху вниз внутрь клетки), CW
  if (mask.n) {
    path.moveTo(0, 0);
    path.lineTo(1, 0);
    path.lineTo(1, nE.d1 + offset);
    path.bezierCurveTo(0.82, nE.d1 + offset, nE.mX + 0.16, nE.dM + offset + nE.slope, nE.mX, nE.dM + offset);
    path.bezierCurveTo(nE.mX - 0.16, nE.dM + offset - nE.slope, 0.18, nE.d0 + offset, 0, nE.d0 + offset);
    path.closePath();
  }

  // 2. Восточная кромка (справа налево внутрь клетки), CW
  if (mask.e) {
    path.moveTo(1, 0);
    path.lineTo(1, 1);
    path.lineTo(1 - (eE.d1 + offset), 1);
    path.bezierCurveTo(1 - (eE.d1 + offset), 0.82, 1 - (eE.dM + offset + eE.slope), eE.mY + 0.16, 1 - (eE.dM + offset), eE.mY);
    path.bezierCurveTo(1 - (eE.dM + offset - eE.slope), eE.mY - 0.16, 1 - (eE.d0 + offset), 0.18, 1 - (eE.d0 + offset), 0);
    path.closePath();
  }

  // 3. Южная кромка (снизу вверх внутрь клетки), CW
  if (mask.s) {
    path.moveTo(1, 1);
    path.lineTo(0, 1);
    path.lineTo(0, 1 - (sE.d0 + offset));
    path.bezierCurveTo(0.18, 1 - (sE.d0 + offset), sE.mX - 0.16, 1 - (sE.dM + offset - sE.slope), sE.mX, 1 - (sE.dM + offset));
    path.bezierCurveTo(sE.mX + 0.16, 1 - (sE.dM + offset + sE.slope), 0.82, 1 - (sE.d1 + offset), 1, 1 - (sE.d1 + offset));
    path.closePath();
  }

  // 4. Западная кромка (слева направо внутрь клетки), CW
  if (mask.w) {
    path.moveTo(0, 1);
    path.lineTo(0, 0);
    path.lineTo(wE.d0 + offset, 0);
    path.bezierCurveTo(wE.d0 + offset, 0.18, wE.dM + offset - wE.slope, wE.mY - 0.16, wE.dM + offset, wE.mY);
    path.bezierCurveTo(wE.dM + offset + wE.slope, wE.mY + 0.16, wE.d1 + offset, 0.82, wE.d1 + offset, 1);
    path.closePath();
  }

  // 5. Внешние закруглённые диагональные углы (при отсутствии ортогональных сторон), CW
  if (!mask.n && !mask.w && mask.nw) {
    const d = nE.d0 + offset;
    path.moveTo(0, 0);
    path.lineTo(d, 0);
    path.quadraticCurveTo(d, d, 0, d);
    path.closePath();
  }
  if (!mask.n && !mask.e && mask.ne) {
    const d = nE.d1 + offset;
    path.moveTo(1, 0);
    path.lineTo(1, d);
    path.quadraticCurveTo(1 - d, d, 1 - d, 0);
    path.closePath();
  }
  if (!mask.s && !mask.e && mask.se) {
    const d = sE.d1 + offset;
    path.moveTo(1, 1);
    path.lineTo(1 - d, 1);
    path.quadraticCurveTo(1 - d, 1 - d, 1, 1 - d);
    path.closePath();
  }
  if (!mask.s && !mask.w && mask.sw) {
    const d = sE.d0 + offset;
    path.moveTo(0, 1);
    path.lineTo(0, 1 - d);
    path.quadraticCurveTo(d, 1 - d, d, 1);
    path.closePath();
  }

  // 6. Глубокие скругления внутренних углов (устраняют ступеньки на диагональных границах 45° без острых выступов), CW
  if (mask.n && mask.w) {
    const np = pointOnHorizAtX(nE, FILLET_ARM, offset, false);
    const wp = pointOnVertAtY(wE, FILLET_ARM, offset, false);
    const cx = wp.x + (np.x - wp.x) * 0.30;
    const cy = np.y + (wp.y - np.y) * 0.30;
    path.moveTo(0, 0);
    path.lineTo(np.x, 0);
    path.lineTo(np.x, np.y);
    path.quadraticCurveTo(cx, cy, wp.x, wp.y);
    path.lineTo(0, wp.y);
    path.closePath();
  }
  if (mask.n && mask.e) {
    const np = pointOnHorizAtX(nE, 1 - FILLET_ARM, offset, false);
    const ep = pointOnVertAtY(eE, FILLET_ARM, offset, true);
    const cx = ep.x - (ep.x - np.x) * 0.30;
    const cy = np.y + (ep.y - np.y) * 0.30;
    path.moveTo(1, 0);
    path.lineTo(1, ep.y);
    path.lineTo(ep.x, ep.y);
    path.quadraticCurveTo(cx, cy, np.x, np.y);
    path.lineTo(np.x, 0);
    path.closePath();
  }
  if (mask.s && mask.e) {
    const sp = pointOnHorizAtX(sE, 1 - FILLET_ARM, offset, true);
    const ep = pointOnVertAtY(eE, 1 - FILLET_ARM, offset, true);
    const cx = ep.x - (ep.x - sp.x) * 0.30;
    const cy = ep.y - (ep.y - sp.y) * 0.30;
    path.moveTo(1, 1);
    path.lineTo(sp.x, 1);
    path.lineTo(sp.x, sp.y);
    path.quadraticCurveTo(cx, cy, ep.x, ep.y);
    path.lineTo(1, ep.y);
    path.closePath();
  }
  if (mask.s && mask.w) {
    const sp = pointOnHorizAtX(sE, FILLET_ARM, offset, true);
    const wp = pointOnVertAtY(wE, 1 - FILLET_ARM, offset, false);
    const cx = wp.x + (sp.x - wp.x) * 0.30;
    const cy = wp.y - (wp.y - sp.y) * 0.30;
    path.moveTo(0, 1);
    path.lineTo(0, wp.y);
    path.lineTo(wp.x, wp.y);
    path.quadraticCurveTo(cx, cy, sp.x, sp.y);
    path.lineTo(sp.x, 1);
    path.closePath();
  }
}

const SHORE_JITTER = 0.052;
const SHORE_CURVE_STEPS = 12;

function isMapValid(m) {
  return !!(m && Number.isFinite(m.width) && Number.isFinite(m.height)
    && m.width > 0 && m.height > 0 && m.terrain && m.terrain.length >= m.width * m.height);
}

function clampCoord(v, limit) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return n < 0 ? 0 : n >= limit ? limit - 1 : (n | 0);
}

function terrainAtClamped(m, nx, ny) {
  if (!isMapValid(m)) return 0;
  const cx = clampCoord(nx, m.width);
  const cy = clampCoord(ny, m.height);
  const tid = m.terrain[cy * m.width + cx];
  return (Number.isInteger(tid) && tid >= 0 && tid < TERRAIN.length) ? tid : 0;
}

/** Определяет, является ли клетка водой (tid === 6) с безопасным клампингом за границами карты. @param {any} m @param {number} x @param {number} y */
export function isWaterTile(m, x, y) {
  return terrainAtClamped(m, x, y) === 6;
}

function shoreJitX(vx, gy) {
  const h = tileHash(vx * 37 + 11, gy * 53 + 23) & 31;
  return (h / 31 - 0.5) * 2 * SHORE_JITTER;
}

function shoreJitY(gx, vy) {
  const h = tileHash(gx * 47 + 17, vy * 29 + 41) & 31;
  return (h / 31 - 0.5) * 2 * SHORE_JITTER;
}

function sampleShoreCurve(curve, steps = SHORE_CURVE_STEPS) {
  /** @type {Array<[number, number]>} */
  const pts = [];
  if (curve.kind === 'Q') {
    const [x0, y0] = curve.p0;
    const [cx, cy] = curve.p1;
    const [x2, y2] = curve.p2;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps, u = 1 - t;
      pts.push([
        u * u * x0 + 2 * u * t * cx + t * t * x2,
        u * u * y0 + 2 * u * t * cy + t * t * y2
      ]);
    }
  } else {
    const [x0, y0] = curve.p0;
    const [x1, y1] = curve.p1;
    const [x2, y2] = curve.p2;
    const [x3, y3] = curve.p3;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps, u = 1 - t;
      pts.push([
        u * u * u * x0 + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3,
        u * u * u * y0 + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3
      ]);
    }
  }
  return pts;
}

function polyFromDualParts(parts) {
  /** @type {Array<[number, number]>} */
  const pts = [];
  const pushPt = (p) => {
    const prev = pts[pts.length - 1];
    if (!prev || Math.hypot(p[0] - prev[0], p[1] - prev[1]) > 1e-8) pts.push([p[0], p[1]]);
  };
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (Array.isArray(part)) {
      pushPt(part);
    } else {
      const sampled = sampleShoreCurve(part);
      for (let k = 0; k < sampled.length; k++) pushPt(sampled[k]);
    }
  }
  if (pts.length > 1 && Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) < 1e-8) {
    pts.pop();
  }
  return pts;
}

/**
 * Собирает сегменты в непрерывные полилинии по общим конечным точкам.
 * @param {number[]} flatLines Массив [x1,y1,x2,y2,...].
 * @returns {Array<Array<[number, number]>>}
 */
export function buildConnectedLinePaths(flatLines) {
  if (!Array.isArray(flatLines) || flatLines.length < 4) return [];
  const edges = [];
  const nodes = new Map();
  const nodeKey = (x, y) => `${Math.round(x * 1e6)},${Math.round(y * 1e6)}`;
  const getNode = (x, y) => {
    const key = nodeKey(x, y);
    let node = nodes.get(key);
    if (!node) {
      node = { x, y, edges: [] };
      nodes.set(key, node);
    }
    return { key, node };
  };
  for (let i = 0; i + 3 < flatLines.length; i += 4) {
    const x1 = flatLines[i], y1 = flatLines[i + 1];
    const x2 = flatLines[i + 2], y2 = flatLines[i + 3];
    if (!Number.isFinite(x1 + y1 + x2 + y2) || Math.hypot(x2 - x1, y2 - y1) < 1e-8) continue;
    const a = getNode(x1, y1), b = getNode(x2, y2);
    const edgeIndex = edges.length;
    edges.push({ a: a.key, b: b.key, used: false });
    a.node.edges.push(edgeIndex);
    b.node.edges.push(edgeIndex);
  }
  const paths = [];
  const walk = (startKey, firstEdge) => {
    const start = nodes.get(startKey);
    if (!start) return;
    const path = [[start.x, start.y]];
    let currentKey = startKey;
    let edgeIndex = firstEdge;
    while (edgeIndex !== undefined && !edges[edgeIndex].used) {
      const edge = edges[edgeIndex];
      edge.used = true;
      const nextKey = edge.a === currentKey ? edge.b : edge.a;
      const next = nodes.get(nextKey);
      if (!next) break;
      path.push([next.x, next.y]);
      if (next.edges.length !== 2) break;
      const nextEdge = next.edges.find(index => !edges[index].used);
      if (nextEdge === undefined) break;
      currentKey = nextKey;
      edgeIndex = nextEdge;
    }
    if (path.length > 1) paths.push(path);
  };
  for (const [key, node] of nodes) {
    if (node.edges.length === 2) continue;
    for (const edgeIndex of node.edges) if (!edges[edgeIndex].used) walk(key, edgeIndex);
  }
  for (let i = 0; i < edges.length; i++) if (!edges[i].used) walk(edges[i].a, i);
  return paths;
}

/** @type {any} */
let _perfHook = null;

/**
 * Подключает внешний сборщик метрик (?perf=1). При null накладные расходы в горячих циклах отсутствуют.
 * @param {any} hook
 */
export function setPerfHook(hook) {
  _perfHook = hook || null;
}

const EMPTY_CURVES = Object.freeze([]);

/** @param {any} m @param {number} vx @param {number} vy */
function dualVertexBits(m, vx, vy) {
  const tl = !isWaterTile(m, vx - 1, vy - 1);
  const tr = !isWaterTile(m, vx, vy - 1);
  const br = !isWaterTile(m, vx, vy);
  const bl = !isWaterTile(m, vx - 1, vy);
  return (tl ? 8 : 0) | (tr ? 4 : 0) | (br ? 2 : 0) | (bl ? 1 : 0);
}

/**
 * Вычисляет только кривые берега Dual-Grid для вершины (vx, vy) без построения landPolys и sampling.
 * @param {number} vx @param {number} vy @param {number} bits
 */
function computeDualVertexCurvesFromBits(vx, vy, bits) {
  if (bits === 0 || bits === 15) return EMPTY_CURVES;

  /** @type {[number, number]} */ const T = [shoreJitX(vx, vy - 1), -0.5];
  /** @type {[number, number]} */ const R = [0.5, shoreJitY(vx, vy)];
  /** @type {[number, number]} */ const B = [shoreJitX(vx, vy), 0.5];
  /** @type {[number, number]} */ const L = [-0.5, shoreJitY(vx - 1, vy)];

  const corner = (p0, cx, cy, p2) => {
    const k = 0.50;
    return {
      kind: 'C',
      p0,
      p1: [p0[0] + (cx - p0[0]) * k, p0[1] + (cy - p0[1]) * k],
      p2: [p2[0] + (cx - p2[0]) * k, p2[1] + (cy - p2[1]) * k],
      p3: p2
    };
  };
  const C = (p0, c1, c2, p3) => ({ kind: 'C', p0, p1: c1, p2: c2, p3 });

  switch (bits) {
    case 1: return [corner(L, B[0], L[1], B)];
    case 2: return [corner(B, B[0], R[1], R)];
    case 3: return [C(L, [L[0] + 0.34, L[1]], [R[0] - 0.34, R[1]], R)];
    case 4: return [corner(R, T[0], R[1], T)];
    case 5: return [corner(L, T[0], L[1], T), corner(R, B[0], R[1], B)];
    case 6: return [C(B, [B[0], B[1] - 0.34], [T[0], T[1] + 0.34], T)];
    case 7: return [corner(L, T[0], L[1], T)];
    case 8: return [corner(T, T[0], L[1], L)];
    case 9: return [C(T, [T[0], T[1] + 0.34], [B[0], B[1] - 0.34], B)];
    case 10: return [corner(T, T[0], R[1], R), corner(B, B[0], L[1], L)];
    case 11: return [corner(T, T[0], R[1], R)];
    case 12: return [C(R, [R[0] - 0.34, R[1]], [L[0] + 0.34, L[1]], L)];
    case 13: return [corner(R, B[0], R[1], B)];
    case 14: return [corner(B, B[0], L[1], L)];
    default: return EMPTY_CURVES;
  }
}

/**
 * Строит полигоны суши Dual-Grid по уже вычисленным кривым вершины.
 * @param {number} bits @param {ReadonlyArray<any>} curves
 * @returns {Array<Array<[number, number]>>}
 */
function computeDualVertexLandPolysFromCurves(bits, curves) {
  if (bits === 0) return [];
  if (bits === 15) return [[[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]]];

  /** @type {[number, number]} */ const C_TL = [-0.5, -0.5];
  /** @type {[number, number]} */ const C_TR = [0.5, -0.5];
  /** @type {[number, number]} */ const C_BR = [0.5, 0.5];
  /** @type {[number, number]} */ const C_BL = [-0.5, 0.5];
  const c1 = curves[0];
  const c2 = curves[1];

  switch (bits) {
    case 1: return [polyFromDualParts([c1, C_BL])];
    case 2: return [polyFromDualParts([c1, C_BR])];
    case 3: return [polyFromDualParts([c1, C_BR, C_BL])];
    case 4: return [polyFromDualParts([c1, C_TR])];
    case 5: return [polyFromDualParts([c1, C_TR, c2, C_BL])];
    case 6: return [polyFromDualParts([c1, C_TR, C_BR])];
    case 7: return [polyFromDualParts([c1, C_TR, C_BR, C_BL])];
    case 8: return [polyFromDualParts([c1, C_TL])];
    case 9: return [polyFromDualParts([c1, C_BL, C_TL])];
    case 10: return [polyFromDualParts([c1, C_BR, c2, C_TL])];
    case 11: return [polyFromDualParts([c1, C_BR, C_BL, C_TL])];
    case 12: return [polyFromDualParts([c1, C_TL, C_TR])];
    case 13: return [polyFromDualParts([c1, C_BL, C_TL, C_TR])];
    case 14: return [polyFromDualParts([c1, C_TL, C_TR, C_BR])];
    default: return [];
  }
}

/**
 * Возвращает только кривые берега Dual-Grid для вершины (vx, vy) без построения landPolys.
 * @param {any} m @param {number} vx @param {number} vy
 */
export function computeDualVertexCurves(m, vx, vy) {
  if (!_perfHook) {
    if (!isMapValid(m)) return EMPTY_CURVES;
    return computeDualVertexCurvesFromBits(vx, vy, dualVertexBits(m, vx, vy));
  }
  const t0 = performance.now();
  const curves = isMapValid(m)
    ? computeDualVertexCurvesFromBits(vx, vy, dualVertexBits(m, vx, vy))
    : EMPTY_CURVES;
  _perfHook.recordShoreVertex(performance.now() - t0);
  return curves;
}

/**
 * Единая геометрия Dual-Grid Marching Squares для вершины сетки (vx, vy) в [-0.5..+0.5]^2.
 * Кривые ориентированы так, что суша всегда находится справа (CW в экранных координатах),
 * диагональные перемычки (bits = 5, 10) разрешаются по суше без самопересечений.
 * @param {any} m @param {number} vx @param {number} vy
 */
export function computeDualVertexShore(m, vx, vy) {
  if (!_perfHook) return computeDualVertexShoreRaw(m, vx, vy);
  const t0 = performance.now();
  const res = computeDualVertexShoreRaw(m, vx, vy);
  _perfHook.recordShoreVertex(performance.now() - t0);
  return res;
}

/** @param {any} m @param {number} vx @param {number} vy */
function computeDualVertexShoreRaw(m, vx, vy) {
  if (!isMapValid(m)) return { vx, vy, bits: 0, curves: [], landPolys: [] };
  const bits = dualVertexBits(m, vx, vy);
  if (bits === 0) return { vx, vy, bits, curves: [], landPolys: [] };
  if (bits === 15) {
    return {
      vx, vy, bits, curves: [],
      landPolys: computeDualVertexLandPolysFromCurves(bits, EMPTY_CURVES)
    };
  }
  const curves = computeDualVertexCurvesFromBits(vx, vy, bits);
  const landPolys = computeDualVertexLandPolysFromCurves(bits, curves);
  return { vx, vy, bits, curves: /** @type {Array<any>} */ (curves), landPolys };
}

function clipPolyHalfPlane(poly, insideFn, intersectFn) {
  if (poly.length === 0) return [];
  /** @type {Array<[number, number]>} */
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const cur = poly[i];
    const prev = poly[(i + poly.length - 1) % poly.length];
    const curIn = insideFn(cur);
    const prevIn = insideFn(prev);
    if (curIn) {
      if (!prevIn) out.push(intersectFn(prev, cur));
      out.push(cur);
    } else if (prevIn) {
      out.push(intersectFn(prev, cur));
    }
  }
  return out;
}

function clipPolyToRect(poly, x0, y0, x1, y1) {
  let out = poly;
  out = clipPolyHalfPlane(out, p => p[0] >= x0 - 1e-12, (a, b) => {
    const t = (x0 - a[0]) / ((b[0] - a[0]) || 1e-15);
    return [x0, a[1] + (b[1] - a[1]) * t];
  });
  out = clipPolyHalfPlane(out, p => p[0] <= x1 + 1e-12, (a, b) => {
    const t = (x1 - a[0]) / ((b[0] - a[0]) || 1e-15);
    return [x1, a[1] + (b[1] - a[1]) * t];
  });
  out = clipPolyHalfPlane(out, p => p[1] >= y0 - 1e-12, (a, b) => {
    const t = (y0 - a[1]) / ((b[1] - a[1]) || 1e-15);
    return [a[0] + (b[0] - a[0]) * t, y0];
  });
  out = clipPolyHalfPlane(out, p => p[1] <= y1 + 1e-12, (a, b) => {
    const t = (y1 - a[1]) / ((b[1] - a[1]) || 1e-15);
    return [a[0] + (b[0] - a[0]) * t, y1];
  });
  return out;
}

function polySignedArea(poly) {
  let a2 = 0;
  for (let i = 0; i < poly.length; i++) {
    const p1 = poly[i], p2 = poly[(i + 1) % poly.length];
    a2 += p1[0] * p2[1] - p2[0] * p1[1];
  }
  return a2 * 0.5;
}

function simplifyCollinearPoly(poly) {
  if (poly.length < 3) return poly;
  /** @type {Array<[number, number]>} */
  const dedup = [];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], prev = dedup[dedup.length - 1];
    if (!prev || Math.hypot(p[0] - prev[0], p[1] - prev[1]) > 1e-7) dedup.push(p);
  }
  if (dedup.length > 1 && Math.hypot(dedup[0][0] - dedup[dedup.length - 1][0], dedup[0][1] - dedup[dedup.length - 1][1]) < 1e-7) {
    dedup.pop();
  }
  if (dedup.length < 3) return dedup;
  /** @type {Array<[number, number]>} */
  const out = [];
  for (let i = 0; i < dedup.length; i++) {
    const a = dedup[(i + dedup.length - 1) % dedup.length];
    const b = dedup[i];
    const c = dedup[(i + 1) % dedup.length];
    const cross = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    const dot = (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1]);
    if (Math.abs(cross) > 1e-9 || dot < 0) out.push(b);
  }
  return out;
}

function emitNetAxisIntervals(intervals, fixedVal, vertical, outEdges) {
  if (intervals.length === 0) return;
  /** @type {number[]} */
  const coords = [];
  for (let i = 0; i < intervals.length; i++) {
    coords.push(intervals[i][0], intervals[i][1]);
  }
  coords.sort((a, b) => a - b);
  /** @type {number[]} */
  const uniq = [coords[0]];
  for (let i = 1; i < coords.length; i++) {
    if (coords[i] - uniq[uniq.length - 1] > 1e-7) uniq.push(coords[i]);
  }
  for (let i = 0; i < uniq.length - 1; i++) {
    const t0 = uniq[i], t1 = uniq[i + 1];
    const mid = (t0 + t1) * 0.5;
    let net = 0;
    for (let k = 0; k < intervals.length; k++) {
      const iv = intervals[k];
      if (iv[0] <= mid && mid <= iv[1]) net += iv[2];
    }
    if (net === 0) continue;
    const forward = net > 0;
    if (vertical) {
      outEdges.push({ ax: fixedVal, ay: forward ? t0 : t1, bx: fixedVal, by: forward ? t1 : t0, used: false });
    } else {
      outEdges.push({ ax: forward ? t0 : t1, ay: fixedVal, bx: forward ? t1 : t0, by: fixedVal, used: false });
    }
  }
}

/**
 * Вычисляет область суши (CW-полигоны и Path2D в [0..1]^2) внутри клетки (x, y)
 * из 4 смежных двойственных ячеек Marching Squares, удаляя внутренние швы x=0.5/y=0.5.
 * @param {any} m @param {number} x @param {number} y @param {any} [PathCtor]
 */
export function buildCellWaterLandClip(m, x, y, PathCtor = globalThis.Path2D) {
  if (!_perfHook) return buildCellWaterLandClipRaw(m, x, y, PathCtor);
  const t0 = performance.now();
  const res = buildCellWaterLandClipRaw(m, x, y, PathCtor);
  const pathsCreated = (res.shoreLandPath ? 1 : 0) + (res.shorePath ? 1 : 0);
  _perfHook.recordWaterLandClip(performance.now() - t0, pathsCreated, res.shoreState === 'mixed');
  return res;
}

/** @param {any} m @param {number} x @param {number} y @param {any} [PathCtor] */
function buildCellWaterLandClipRaw(m, x, y, PathCtor = globalThis.Path2D) {
  if (!isMapValid(m) || !Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0 || x >= m.width || y >= m.height) {
    return { shoreState: /** @type {'water' | 'land' | 'mixed'} */ ('land'), shoreLandPolys: [], shoreLandPath: null, shorePath: null };
  }
  const dNW = computeDualVertexShore(m, x, y);
  const dNE = computeDualVertexShore(m, x + 1, y);
  const dSE = computeDualVertexShore(m, x + 1, y + 1);
  const dSW = computeDualVertexShore(m, x, y + 1);

  if (dNW.bits === 0 && dNE.bits === 0 && dSE.bits === 0 && dSW.bits === 0) {
    return { shoreState: /** @type {'water' | 'land' | 'mixed'} */ ('water'), shoreLandPolys: [], shoreLandPath: null, shorePath: null };
  }
  if (dNW.bits === 15 && dNE.bits === 15 && dSE.bits === 15 && dSW.bits === 15) {
    return {
      shoreState: /** @type {'water' | 'land' | 'mixed'} */ ('land'),
      shoreLandPolys: [[[0, 0], [1, 0], [1, 1], [0, 1]]],
      shoreLandPath: null,
      shorePath: null
    };
  }

  const quads = [
    { dual: dNW, ox: 0, oy: 0, rect: [0, 0, 0.5, 0.5] },
    { dual: dNE, ox: 1, oy: 0, rect: [0.5, 0, 1, 0.5] },
    { dual: dSE, ox: 1, oy: 1, rect: [0.5, 0.5, 1, 1] },
    { dual: dSW, ox: 0, oy: 1, rect: [0, 0.5, 0.5, 1] }
  ];

  /** @type {Array<{ax:number, ay:number, bx:number, by:number, used:boolean}>} */
  const outerEdges = [];
  /** @type {Array<[number, number, number]>} */
  const vMidIntervals = [];
  /** @type {Array<[number, number, number]>} */
  const hMidIntervals = [];

  for (let q = 0; q < quads.length; q++) {
    const { dual, ox, oy, rect } = quads[q];
    for (let pIdx = 0; pIdx < dual.landPolys.length; pIdx++) {
      const shifted = dual.landPolys[pIdx].map(p => [p[0] + ox, p[1] + oy]);
      const clipped = clipPolyToRect(shifted, rect[0], rect[1], rect[2], rect[3]);
      if (clipped.length < 3 || Math.abs(polySignedArea(clipped)) < 1e-8) continue;
      for (let i = 0; i < clipped.length; i++) {
        const a = clipped[i];
        const b = clipped[(i + 1) % clipped.length];
        if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 1e-7) continue;
        if (Math.abs(a[0] - 0.5) < 1e-6 && Math.abs(b[0] - 0.5) < 1e-6) {
          vMidIntervals.push([Math.min(a[1], b[1]), Math.max(a[1], b[1]), b[1] > a[1] ? 1 : -1]);
        } else if (Math.abs(a[1] - 0.5) < 1e-6 && Math.abs(b[1] - 0.5) < 1e-6) {
          hMidIntervals.push([Math.min(a[0], b[0]), Math.max(a[0], b[0]), b[0] > a[0] ? 1 : -1]);
        } else {
          outerEdges.push({ ax: a[0], ay: a[1], bx: b[0], by: b[1], used: false });
        }
      }
    }
  }

  emitNetAxisIntervals(vMidIntervals, 0.5, true, outerEdges);
  emitNetAxisIntervals(hMidIntervals, 0.5, false, outerEdges);

  /** @type {Array<Array<[number, number]>>} */
  const shoreLandPolys = [];
  for (let i = 0; i < outerEdges.length; i++) {
    const start = outerEdges[i];
    if (start.used) continue;
    start.used = true;
    /** @type {Array<[number, number]>} */
    const raw = [[start.ax, start.ay], [start.bx, start.by]];
    let curX = start.bx, curY = start.by;
    let guard = 0;
    while (Math.hypot(curX - start.ax, curY - start.ay) > 1e-5 && guard++ <= outerEdges.length + 2) {
      let bestIdx = -1;
      let bestDist = 1e-4;
      for (let j = 0; j < outerEdges.length; j++) {
        const e = outerEdges[j];
        if (e.used) continue;
        const d = Math.hypot(e.ax - curX, e.ay - curY);
        if (d < bestDist) {
          bestDist = d;
          bestIdx = j;
        }
      }
      if (bestIdx < 0) break;
      const next = outerEdges[bestIdx];
      next.used = true;
      raw.push([next.bx, next.by]);
      curX = next.bx;
      curY = next.by;
    }
    const simplified = simplifyCollinearPoly(raw);
    if (simplified.length >= 3 && polySignedArea(simplified) > 1e-6) {
      shoreLandPolys.push(simplified);
    }
  }

  let totalArea = 0;
  for (let i = 0; i < shoreLandPolys.length; i++) totalArea += polySignedArea(shoreLandPolys[i]);

  if (totalArea <= 1e-5) {
    return { shoreState: /** @type {'water' | 'land' | 'mixed'} */ ('water'), shoreLandPolys: [], shoreLandPath: null, shorePath: null };
  }
  if (totalArea >= 1 - 1e-5) {
    return {
      shoreState: /** @type {'water' | 'land' | 'mixed'} */ ('land'),
      shoreLandPolys: [[[0, 0], [1, 0], [1, 1], [0, 1]]],
      shoreLandPath: null,
      shorePath: null
    };
  }

  let shoreLandPath = null;
  let shorePath = null;
  if (typeof PathCtor === 'function') {
    shoreLandPath = new PathCtor();
    for (let p = 0; p < shoreLandPolys.length; p++) {
      const poly = shoreLandPolys[p];
      shoreLandPath.moveTo(poly[0][0], poly[0][1]);
      for (let k = 1; k < poly.length; k++) shoreLandPath.lineTo(poly[k][0], poly[k][1]);
      shoreLandPath.closePath();
    }

    const sp = new PathCtor();
    let hasShoreSeg = false;
    for (let p = 0; p < shoreLandPolys.length; p++) {
      const poly = shoreLandPolys[p];
      let penDown = false;
      for (let k = 0; k < poly.length; k++) {
        const a = poly[k];
        const b = poly[(k + 1) % poly.length];
        const onTileWall = (Math.abs(a[0]) < 1e-6 && Math.abs(b[0]) < 1e-6)
          || (Math.abs(a[0] - 1) < 1e-6 && Math.abs(b[0] - 1) < 1e-6)
          || (Math.abs(a[1]) < 1e-6 && Math.abs(b[1]) < 1e-6)
          || (Math.abs(a[1] - 1) < 1e-6 && Math.abs(b[1] - 1) < 1e-6);
        if (!onTileWall) {
          if (!penDown) { sp.moveTo(a[0], a[1]); penDown = true; }
          sp.lineTo(b[0], b[1]);
          hasShoreSeg = true;
        } else {
          penDown = false;
        }
      }
    }
    if (hasShoreSeg) shorePath = sp;
  }

  return { shoreState: /** @type {'water' | 'land' | 'mixed'} */ ('mixed'), shoreLandPolys, shoreLandPath, shorePath };
}

/**
 * Применяет клип суши shoreLandPolys в нормализованных координатах [0..1]^2 с согласованным
 * правым/нижним bleedNorm на стенах x=1 и y=1, исключая просвечивание водной базы на стыках тайлов.
 * @param {CanvasRenderingContext2D} c
 * @param {Array<Array<[number, number]>>} shoreLandPolys
 * @param {number} bleedNorm
 */
function clipShoreLandRegion(c, shoreLandPolys, bleedNorm) {
  c.beginPath();
  let touchRightCorner = false;
  let touchBottomCorner = false;
  for (let p = 0; p < shoreLandPolys.length; p++) {
    const poly = shoreLandPolys[p];
    if (poly.length < 3) continue;
    c.moveTo(poly[0][0], poly[0][1]);
    for (let k = 1; k < poly.length; k++) c.lineTo(poly[k][0], poly[k][1]);
    c.closePath();

    if (bleedNorm > 0) {
      for (let k = 0; k < poly.length; k++) {
        const a = poly[k];
        const b = poly[(k + 1) % poly.length];
        if (Math.abs(a[0] - 1) < 1e-6 && Math.abs(b[0] - 1) < 1e-6 && b[1] > a[1] + 1e-6) {
          c.rect(1 - 1e-4, a[1], bleedNorm + 1e-4, b[1] - a[1]);
          if (Math.abs(b[1] - 1) < 1e-6) touchRightCorner = true;
        } else if (Math.abs(a[1] - 1) < 1e-6 && Math.abs(b[1] - 1) < 1e-6 && a[0] > b[0] + 1e-6) {
          c.rect(b[0], 1 - 1e-4, a[0] - b[0], bleedNorm + 1e-4);
          if (Math.abs(a[0] - 1) < 1e-6) touchBottomCorner = true;
        }
      }
    }
  }
  if (bleedNorm > 0 && touchRightCorner && touchBottomCorner) {
    c.rect(1 - 1e-4, 1 - 1e-4, bleedNorm + 1e-4, bleedNorm + 1e-4);
  }
  c.clip('nonzero');
}

/**
 * Рисует слои переходов биомов в нормализованных координатах [0..1]^2 без создания замыканий на кадр.
 * @param {CanvasRenderingContext2D} c
 * @param {Array<any>} layers
 * @param {number} startIdx
 * @param {number} px @param {number} py @param {number} T
 * @param {any} [tileCtx]
 */
function drawTerrainLayersHelper(c, layers, startIdx, px, py, T, tileCtx = null) {
  let firstIdx = -1;
  let totalPasses = 0;
  for (let i = startIdx; i < layers.length; i++) {
    const layer = layers[i];
    if (!layer.path) continue;
    if (firstIdx < 0) firstIdx = i;
    totalPasses++;
    if (layer.fringePath && layer.fringeAlpha > 0) totalPasses++;
    if (layer.softPath && layer.softAlpha > 0) totalPasses++;
  }
  if (firstIdx < 0) return;

  const bleed = 1 + 0.6 / T;
  const hoistTransform = totalPasses > 1;
  if (hoistTransform) {
    c.save();
    c.translate(px, py);
    c.scale(T, T);
  }

  for (let i = firstIdx; i < layers.length; i++) {
    const layer = layers[i];
    if (!layer.path) continue;
    const tKey = layer.tKey || TERRAIN_TILE_KEYS[layer.tid]?.[layer.variant & 3] || getTerrainTileKey(layer.key, layer.variant);
    const fbKey = layer.fbKey || TERRAIN_FALLBACK_KEYS[layer.tid] || ('tile.' + layer.key);
    const fbColor = TERRAIN_COLORS[layer.tid] ?? TERRAIN[layer.tid].color;

    if (layer.fringePath && layer.fringeAlpha > 0) {
      c.save();
      if (!hoistTransform) { c.translate(px, py); c.scale(T, T); }
      c.clip(layer.fringePath, 'nonzero');
      c.globalAlpha = layer.fringeAlpha;
      const fringeDrawn = tileCtx
        ? tileCtx.drawBiome(c, layer.tid, layer.variant, 0, 0, bleed, bleed)
        : (drawTileAsset(c, tKey, 0, 0, bleed, bleed) || drawTileAsset(c, fbKey, 0, 0, bleed, bleed));
      if (!fringeDrawn) {
        c.fillStyle = fbColor;
        c.fillRect(0, 0, bleed, bleed);
      }
      c.restore();
    }
    if (layer.softPath && layer.softAlpha > 0) {
      c.save();
      if (!hoistTransform) { c.translate(px, py); c.scale(T, T); }
      c.clip(layer.softPath, 'nonzero');
      c.globalAlpha = layer.softAlpha;
      let softDrawn = false;
      if (layer.tid === 3 && tileCtx && typeof tileCtx.drawSnowTinted === 'function') {
        softDrawn = tileCtx.drawSnowTinted(c, layer.variant, 0, 0, bleed, bleed);
      }
      if (!softDrawn) {
        softDrawn = tileCtx
          ? tileCtx.drawBiome(c, layer.tid, layer.variant, 0, 0, bleed, bleed)
          : (drawTileAsset(c, tKey, 0, 0, bleed, bleed) || drawTileAsset(c, fbKey, 0, 0, bleed, bleed));
      }
      if (!softDrawn) {
        c.fillStyle = fbColor;
        c.fillRect(0, 0, bleed, bleed);
      }
      c.restore();
    }
    c.save();
    if (!hoistTransform) { c.translate(px, py); c.scale(T, T); }
    c.clip(layer.path, 'nonzero');
    let snowTinted = false;
    let drawn = false;
    if (layer.tid === 3 && tileCtx && typeof tileCtx.drawSnowTinted === 'function') {
      snowTinted = tileCtx.drawSnowTinted(c, layer.variant, 0, 0, bleed, bleed);
      drawn = snowTinted;
    }
    if (!drawn) {
      drawn = tileCtx
        ? tileCtx.drawBiome(c, layer.tid, layer.variant, 0, 0, bleed, bleed)
        : (drawTileAsset(c, tKey, 0, 0, bleed, bleed) || drawTileAsset(c, fbKey, 0, 0, bleed, bleed));
    }
    if (!drawn) {
      c.fillStyle = fbColor;
      c.fillRect(0, 0, bleed, bleed);
    }
    if (layer.tid === 3 && !snowTinted) {
      c.globalCompositeOperation = 'multiply';
      c.fillStyle = SNOW_TINT_COLOR;
      c.fillRect(0, 0, bleed, bleed);
    }
    c.restore();
  }

  if (hoistTransform) {
    c.restore();
  }
}

/**
 * Рисует сдержанную рябь открытой воды и возвращает true, если были отрисованы анимированные штрихи.
 * @param {CanvasRenderingContext2D} c
 * @param {number} x @param {number} y @param {number} px @param {number} py
 * @param {number} s
 * @param {boolean} waterAtlasDrawn
 * @param {'water' | 'land' | 'mixed'} cellShoreState
 * @param {number} animTime
 * @returns {boolean}
 */
function drawWaterWavesHelper(c, x, y, px, py, s, waterAtlasDrawn, cellShoreState, animTime) {
  const waveStrokes = computeWaterWaveStrokes(x, y, cellShoreState, waterAtlasDrawn, animTime);
  if (waveStrokes.length === 0) return false;
  c.save();
  c.lineCap = 'round';
  for (let i = 0; i < waveStrokes.length; i++) {
    const wv = waveStrokes[i];
    c.strokeStyle = waterAtlasDrawn
      ? `rgba(186, 230, 253, ${wv.alpha.toFixed(3)})`
      : `rgba(156, 208, 253, ${wv.alpha.toFixed(3)})`;
    c.lineWidth = wv.lineWidth * s;
    c.beginPath();
    c.moveTo(px + wv.x0 * s, py + wv.y0 * s);
    c.quadraticCurveTo(px + wv.cx * s, py + wv.cy * s, px + wv.x1 * s, py + wv.y1 * s);
    c.stroke();
  }
  c.restore();
  return true;
}

/**
 * Детерминированно формирует сдержанные нерегулярные штрихи ряби строго для открытой воды
 * (shoreState === 'water'). В прибрежных, диагональных и узких протоках ('mixed') волны подавляются.
 * Координаты возвращаются в единицах базового тайла 48×48 (для масштабирования через s = T / 48).
 * @param {number} x @param {number} y
 * @param {'water' | 'land' | 'mixed'} shoreState
 * @param {boolean} waterDrawn
 * @param {number} [animTime=0]
 * @returns {Array<{ x0: number, y0: number, cx: number, cy: number, x1: number, y1: number, alpha: number, lineWidth: number }>}
 */
export function computeWaterWaveStrokes(x, y, shoreState, waterDrawn, animTime = 0) {
  if (shoreState !== 'water') return [];
  const h = tileHash(x, y);
  const active = waterDrawn ? ((h % 11) < 5) : ((h % 8) < 6);
  if (!active) return [];

  const count = ((h >>> 4) % 3 === 0) ? 2 : 1;
  const phase = ((h & 255) / 255) * Math.PI * 2;
  const sway = Math.sin(animTime + phase + x * 0.7 + y * 0.5) * 1.3;
  const strokes = [];

  for (let k = 0; k < count; k++) {
    const sh = tileHash(x + k * 53 + 11, y + k * 97 + 23);
    const mx = 12 + (sh % 24); // [12..35]
    const my = count === 1
      ? 15 + ((sh >>> 5) % 19) // [15..33]
      : (k === 0 ? 13 + ((sh >>> 5) % 8) : 27 + ((sh >>> 5) % 9));
    const hw = 3.2 + (((sh >>> 10) & 7) / 7) * 3.4; // [3.2..6.6]
    const tilt = (((sh >>> 13) & 7) / 7 - 0.5) * 1.4; // [-0.7..+0.7]
    const arch = 0.45 + (((sh >>> 16) & 7) / 7) * 1.15; // [0.45..1.60]
    const baseAlpha = waterDrawn ? 0.16 : 0.24;
    const alpha = baseAlpha + (((sh >>> 19) & 7) / 7) * 0.11;
    const lineWidth = 0.95 + (((sh >>> 22) & 3) * 0.12);

    strokes.push({
      x0: mx - hw + sway,
      y0: my - tilt * 0.5,
      cx: mx + ((sh & 1) ? 0.6 : -0.6) + sway,
      cy: my - arch,
      x1: mx + hw + sway,
      y1: my + tilt * 0.5,
      alpha,
      lineWidth
    });
  }
  return strokes;
}

/**
 * Детерминированная короткая пена на водной стороне берега.
 * Кривые ориентированы так, что суша справа; смещение выполняется влево, к воде.
 * Возвращает null для редких пропусков, чтобы берег не превращался в сплошную белую линию.
 * @param {number} vx @param {number} vy @param {number} curveIndex @param {any} curve
 */
export function computeShoreFoamMark(vx, vy, curveIndex, curve) {
  if (!curve || !Array.isArray(curve.p0)) return null;
  const h = tileHash(vx * 61 + curveIndex * 17 + 13, vy * 43 + curveIndex * 29 + 7) >>> 0;
  if ((h % 5) === 0) return null;
  const t = 0.24 + (((h >>> 5) & 255) / 255) * 0.52;
  const u = 1 - t;
  const p0 = curve.p0;
  const p1 = curve.p1;
  const p2 = curve.p2;
  const p3 = curve.p3;
  let x, y, dx, dy;
  if (curve.kind === 'Q') {
    x = u * u * p0[0] + 2 * u * t * p1[0] + t * t * p2[0];
    y = u * u * p0[1] + 2 * u * t * p1[1] + t * t * p2[1];
    dx = 2 * u * (p1[0] - p0[0]) + 2 * t * (p2[0] - p1[0]);
    dy = 2 * u * (p1[1] - p0[1]) + 2 * t * (p2[1] - p1[1]);
  } else {
    if (!Array.isArray(p3)) return null;
    x = u*u*u*p0[0] + 3*u*u*t*p1[0] + 3*u*t*t*p2[0] + t*t*t*p3[0];
    y = u*u*u*p0[1] + 3*u*u*t*p1[1] + 3*u*t*t*p2[1] + t*t*t*p3[1];
    dx = 3*u*u*(p1[0]-p0[0]) + 6*u*t*(p2[0]-p1[0]) + 3*t*t*(p3[0]-p2[0]);
    dy = 3*u*u*(p1[1]-p0[1]) + 6*u*t*(p2[1]-p1[1]) + 3*t*t*(p3[1]-p2[1]);
  }
  const mag = Math.hypot(dx, dy);
  if (!(mag > 1e-6)) return null;
  const nx = dy / mag, ny = -dx / mag;
  const offset = 0.035 + (((h >>> 14) & 7) * 0.004);
  const half = 0.022 + (((h >>> 18) & 7) * 0.003);
  const cx = x + nx * offset, cy = y + ny * offset;
  const tx = dx / mag * half, ty = dy / mag * half;
  return { x0: cx - tx, y0: cy - ty, x1: cx + tx, y1: cy + ty, alpha: 0.12 + (((h >>> 22) & 7) * 0.012) };
}

const FEATHER_OFFSET = 0.055;
const FRINGE_OFFSET = 0.085;

/**
 * Параметры мягкой переходной опушки по паре биомов (baseTid -> topTid):
 * - snow поверх sand не рисует светящийся ореол;
 * - grass/rough поверх тёмных биомов (swamp, dirt) получают аккуратную текстурную опушку.
 * @param {number} baseTid @param {number} topTid
 * @returns {{ softAlpha: number, fringeAlpha: number }}
 */
export function getTransitionBlendConfig(baseTid, topTid) {
  if (topTid === 3 && baseTid === 2) return { softAlpha: 0, fringeAlpha: 0 };
  if (topTid === 3) return { softAlpha: 0.14, fringeAlpha: 0 };
  if ((baseTid === 4 || baseTid === 1) && (topTid === 0 || topTid === 5)) {
    return { softAlpha: 0.42, fringeAlpha: 0.22 };
  }
  if (topTid === 2 && (baseTid === 4 || baseTid === 6)) {
    return { softAlpha: 0.22, fringeAlpha: 0 };
  }
  return { softAlpha: 0.30, fringeAlpha: 0 };
}

/**
 * Компактная 27-битная сигнатура локальной окрестности 3×3 клетки (O(1))
 * для обнаружения изменений внутри массива m.terrain без полного сканирования карты.
 * @param {any} m @param {number} x @param {number} y
 */
export function cellNeighborhoodSig(m, x, y) {
  if (!isMapValid(m) || !Number.isFinite(x) || !Number.isFinite(y)) return 0;
  const w = m.width;
  const h = m.height;
  if (x < 0 || y < 0 || x >= w || y >= h) return 0;
  const terrain = m.terrain;
  const xi = x | 0;
  const yi = y | 0;
  const safe = (v) => (Number.isInteger(v) && v >= 0 && v < TERRAIN_COUNT) ? v : 0;

  if (xi > 0 && yi > 0 && xi < w - 1 && yi < h - 1) {
    const idx = yi * w + xi;
    return ((safe(terrain[idx]) & 7)
      | ((safe(terrain[idx - w]) & 7) << 3)
      | ((safe(terrain[idx + 1]) & 7) << 6)
      | ((safe(terrain[idx + w]) & 7) << 9)
      | ((safe(terrain[idx - 1]) & 7) << 12)
      | ((safe(terrain[idx - w - 1]) & 7) << 15)
      | ((safe(terrain[idx - w + 1]) & 7) << 18)
      | ((safe(terrain[idx + w + 1]) & 7) << 21)
      | ((safe(terrain[idx + w - 1]) & 7) << 24)) >>> 0;
  }

  const ym = yi > 0 ? yi - 1 : 0;
  const yp = yi < h - 1 ? yi + 1 : h - 1;
  const xm = xi > 0 ? xi - 1 : 0;
  const xp = xi < w - 1 ? xi + 1 : w - 1;
  const rowC = yi * w;
  const rowM = ym * w;
  const rowP = yp * w;
  return ((safe(terrain[rowC + xi]) & 7)
    | ((safe(terrain[rowM + xi]) & 7) << 3)
    | ((safe(terrain[rowC + xp]) & 7) << 6)
    | ((safe(terrain[rowP + xi]) & 7) << 9)
    | ((safe(terrain[rowC + xm]) & 7) << 12)
    | ((safe(terrain[rowM + xm]) & 7) << 15)
    | ((safe(terrain[rowM + xp]) & 7) << 18)
    | ((safe(terrain[rowP + xp]) & 7) << 21)
    | ((safe(terrain[rowP + xm]) & 7) << 24)) >>> 0;
}

/**
 * Вычисляет слои переходов биомов и единую береговую маску Dual-Grid для клетки (x, y)
 * с клампингом за границами карты и защитой от пустых/некорректных данных.
 * @param {any} m
 * @param {number} x @param {number} y
 * @param {any} [PathCtor]
 */
export function computeCellTransitions(m, x, y, PathCtor = globalThis.Path2D) {
  if (!isMapValid(m) || !Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0 || x >= m.width || y >= m.height) {
    return { sig: 0, shoreState: /** @type {'water' | 'land' | 'mixed'} */ ('land'), shoreLandPolys: [], shoreLandPath: null, shorePath: null, layers: [] };
  }
  const sig = cellNeighborhoodSig(m, x, y);
  const tid = terrainAtClamped(m, x, y);
  const selfRank = BIOME_RANK[tid] ?? 0;

  const at = (nx, ny) => terrainAtClamped(m, nx, ny);

  const tN = at(x, y - 1);
  const tE = at(x + 1, y);
  const tS = at(x, y + 1);
  const tW = at(x - 1, y);
  const tNW = at(x - 1, y - 1);
  const tNE = at(x + 1, y - 1);
  const tSE = at(x + 1, y + 1);
  const tSW = at(x - 1, y + 1);

  const { shoreState, shoreLandPolys, shoreLandPath, shorePath } = buildCellWaterLandClip(m, x, y, PathCtor);

  const neighborIds = [tN, tE, tS, tW, tNW, tNE, tSE, tSW];
  /** @type {number[]} */
  const higherIds = [];
  for (let i = 0; i < neighborIds.length; i++) {
    const nid = neighborIds[i];
    if ((BIOME_RANK[nid] ?? 0) > selfRank && !higherIds.includes(nid)) {
      higherIds.push(nid);
    }
  }

  if (higherIds.length === 0) {
    return { sig, shoreState, shoreLandPolys, shoreLandPath, shorePath, layers: [] };
  }

  higherIds.sort((a, b) => (BIOME_RANK[a] ?? 0) - (BIOME_RANK[b] ?? 0));

  const layers = [];
  for (let i = 0; i < higherIds.length; i++) {
    const nid = higherIds[i];
    const mask = {
      n: tN === nid,
      e: tE === nid,
      s: tS === nid,
      w: tW === nid,
      nw: tNW === nid,
      ne: tNE === nid,
      se: tSE === nid,
      sw: tSW === nid
    };
    const blend = getTransitionBlendConfig(tid, nid);
    const path = typeof PathCtor === 'function' ? new PathCtor() : null;
    const softPath = (blend.softAlpha > 0 && typeof PathCtor === 'function') ? new PathCtor() : null;
    const fringePath = (blend.fringeAlpha > 0 && typeof PathCtor === 'function') ? new PathCtor() : null;
    if (path) appendMaskSubpaths(path, mask, x, y, 0);
    if (softPath) appendMaskSubpaths(softPath, mask, x, y, FEATHER_OFFSET);
    if (fringePath) appendMaskSubpaths(fringePath, mask, x, y, FRINGE_OFFSET);
    if (_perfHook) {
      const layerPaths = (path ? 1 : 0) + (softPath ? 1 : 0) + (fringePath ? 1 : 0);
      if (layerPaths > 0) _perfHook.recordPathsCreated(layerPaths);
    }
    const vx = mask.n ? x : mask.s ? x : mask.w ? x - 1 : mask.e ? x + 1 : mask.nw || mask.sw ? x - 1 : x + 1;
    const vy = mask.n ? y - 1 : mask.s ? y + 1 : mask.w || mask.e ? y : mask.nw || mask.ne ? y - 1 : y + 1;
    const variant = getTerrainVariant(vx, vy);
    layers.push({
      tid: nid,
      key: TERRAIN_BIOME_KEYS[nid],
      tKey: TERRAIN_TILE_KEYS[nid][variant],
      fbKey: TERRAIN_FALLBACK_KEYS[nid],
      variant,
      mask,
      path,
      softPath,
      fringePath,
      softAlpha: blend.softAlpha,
      fringeAlpha: blend.fringeAlpha
    });
  }

  return { sig, shoreState, shoreLandPolys, shoreLandPath, shorePath, layers };
}

const AMBIENT_ANIM_INTERVAL_MS = 110;

function isDocumentHidden() {
  return typeof document === 'object' && document !== null && document.hidden === true;
}

/** @param {any} view @param {any} m */
function ensureTerrainCacheMap(view, m) {
  if (
    view._terrainCacheMap !== m
    || view._terrainCacheTerrain !== m.terrain
    || view._terrainCacheW !== m.width
    || view._terrainCacheH !== m.height
  ) {
    view._terrainCacheMap = m;
    view._terrainCacheTerrain = m.terrain;
    view._terrainCacheW = m.width;
    view._terrainCacheH = m.height;
    view._terrainTransitionCache.clear();
    if (view._shoreVertexCache) view._shoreVertexCache.clear();
  }
}

const ROAD_HALF_DIRS = Object.freeze([[1, 0], [0, 1], [1, 1], [1, -1]]);

/**
 * Чистый детерминированный сбор дорожных сегментов в координатах логической сетки.
 * Подавляет диагональные хорды при наличии хотя бы одной ортогональной альтернативы,
 * исключая треугольные карманы на L/T/+-стыках и перекрестья внутри 2×2.
 * @param {{ width: number, height: number, roads?: ArrayLike<any> } | null | undefined} m
 * @param {number} [x0] @param {number} [y0] @param {number} [x1] @param {number} [y1]
 * @returns {Array<{ x1: number, y1: number, x2: number, y2: number }>}
 */
export function collectRoadSegments(m, x0 = 0, y0 = 0, x1 = (m?.width ?? 1) - 1, y1 = (m?.height ?? 1) - 1) {
  if (!m || !m.roads || m.width <= 0 || m.height <= 0) return [];
  const w = m.width, h = m.height, roads = m.roads;
  const hasRoad = (x, y) => x >= 0 && y >= 0 && x < w && y < h && !!roads[y * w + x];
  const minX = Math.max(0, Math.floor(x0) - 1);
  const maxX = Math.min(w - 1, Math.ceil(x1) + 1);
  const minY = Math.max(0, Math.floor(y0) - 1);
  const maxY = Math.min(h - 1, Math.ceil(y1) + 1);
  if (minX > maxX || minY > maxY) return [];

  /** @type {Array<{ x1: number, y1: number, x2: number, y2: number }>} */
  const segments = [];
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      if (!hasRoad(x, y)) continue;
      let hasAnyNeighbor = false;
      for (const [dx, dy] of ROAD_HALF_DIRS) {
        const nx = x + dx, ny = y + dy;
        if (!hasRoad(nx, ny)) continue;
        hasAnyNeighbor = true;
        if (dx !== 0 && dy !== 0 && (hasRoad(x + dx, y) || hasRoad(x, y + dy))) continue;
        segments.push({ x1: x, y1: y, x2: nx, y2: ny });
      }
      if (!hasAnyNeighbor) {
        let connectedBack = false;
        for (const [dx, dy] of ROAD_HALF_DIRS) {
          if (hasRoad(x - dx, y - dy)) { connectedBack = true; break; }
        }
        if (!connectedBack) segments.push({ x1: x, y1: y, x2: x, y2: y });
      }
    }
  }
  return segments;
}

/**
 * Верхние левые углы кластеров дороги 2×2, попадающих в видимую область.
 * Используются для бесшовного заполнения внутренней полости 2×2-площадки цветом полотна
 * без возвращения лишних диагональных хорд.
 * @param {{ width: number, height: number, roads?: ArrayLike<any> } | null | undefined} m
 * @param {number} [x0] @param {number} [y0] @param {number} [x1] @param {number} [y1]
 * @returns {Array<{ x: number, y: number }>}
 */
export function collectRoadPlazas(m, x0 = 0, y0 = 0, x1 = (m?.width ?? 1) - 1, y1 = (m?.height ?? 1) - 1) {
  if (!m || !m.roads || m.width < 2 || m.height < 2) return [];
  const w = m.width, h = m.height, roads = m.roads;
  const hasRoad = (x, y) => x >= 0 && y >= 0 && x < w && y < h && !!roads[y * w + x];
  const minX = Math.max(0, Math.floor(x0) - 1);
  const maxX = Math.min(w - 2, Math.ceil(x1));
  const minY = Math.max(0, Math.floor(y0) - 1);
  const maxY = Math.min(h - 2, Math.ceil(y1));
  if (minX > maxX || minY > maxY) return [];

  /** @type {Array<{ x: number, y: number }>} */
  const plazas = [];
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      if (hasRoad(x, y) && hasRoad(x + 1, y) && hasRoad(x, y + 1) && hasRoad(x + 1, y + 1)) {
        plazas.push({ x, y });
      }
    }
  }
  return plazas;
}

const BRIDGE_DECK_STYLE = Object.freeze({
  bridge: Object.freeze({ width: 0.28, thickness: 0.09, step: 0.16, fill: '#7a4d26', stroke: 'rgba(34, 19, 8, 0.78)' }),
  shorewalk: Object.freeze({ width: 0.24, thickness: 0.085, step: 0.16, fill: '#855a34', stroke: 'rgba(42, 26, 12, 0.62)' })
});

/**
 * Чистая детерминированная классификация и генерация деревянных настилов поверх рёбер collectRoadSegments:
 * - 'bridge': переправа, где ортогональный сегмент зажат водой с противоположных сторон хотя бы у одного конца,
 *   либо диагональный сегмент проходит между двумя водными клетками.
 * - 'shorewalk': прибрежная гать на дороге рядом с водой (без превращения касания берега в длинный лишний настил).
 * Не меняет m, m.roads, m.terrain, collectRoadSegments и collectRoadPlazas.
 * @param {{ width: number, height: number, roads?: ArrayLike<any>, terrain?: ArrayLike<number> } | null | undefined} m
 * @param {number} [x0] @param {number} [y0] @param {number} [x1] @param {number} [y1]
 * @param {Array<{ x1: number, y1: number, x2: number, y2: number }>} [precomputedSegments]
 * @returns {{ decks: Array<{ kind: 'bridge' | 'shorewalk', x1: number, y1: number, x2: number, y2: number, angle: number, length: number, mode: 'full' | 'start' | 'end' }>, planks: Array<{ kind: 'bridge' | 'shorewalk', x: number, y: number, angle: number, width: number, thickness: number, segX1: number, segY1: number, segX2: number, segY2: number }> }}
 */
export function collectBridgeDecks(m, x0 = 0, y0 = 0, x1 = (m?.width ?? 1) - 1, y1 = (m?.height ?? 1) - 1, precomputedSegments = undefined) {
  if (!m || !m.roads || !m.terrain || m.width <= 0 || m.height <= 0) {
    return { decks: [], planks: [] };
  }
  const w = m.width, h = m.height, terrain = m.terrain;
  const isWater = (x, y) => x >= 0 && y >= 0 && x < w && y < h && terrain[y * w + x] === 6;
  const nearWater = (x, y) => isWater(x + 1, y) || isWater(x - 1, y) || isWater(x, y + 1) || isWater(x, y - 1);

  const segments = precomputedSegments ?? collectRoadSegments(m, x0, y0, x1, y1);
  /** @type {Array<{ kind: 'bridge' | 'shorewalk', x1: number, y1: number, x2: number, y2: number, angle: number, length: number, mode: 'full' | 'start' | 'end' }>} */
  const decks = [];
  /** @type {Map<string, Array<{ dx: number, dy: number, mode: 'full' | 'start' | 'end', activeAtNode: boolean }>>} */
  const nodeDirs = new Map();

  const registerNode = (nx, ny, dx, dy, activeAtNode) => {
    const key = `${nx},${ny}`;
    let list = nodeDirs.get(key);
    if (!list) {
      list = [];
      nodeDirs.set(key, list);
    }
    list.push({ dx, dy, mode: 'full', activeAtNode });
  };

  for (const s of segments) {
    const dx = s.x2 - s.x1, dy = s.y2 - s.y1;
    if (dx === 0 && dy === 0) continue; // изолированная клетка 1×1 не имеет оси
    const isDiag = dx !== 0 && dy !== 0;

    let isBridge = false;
    if (isDiag) {
      isBridge = isWater(s.x2, s.y1) && isWater(s.x1, s.y2);
    } else {
      const px = -dy, py = dx;
      const squeezed1 = isWater(s.x1 + px, s.y1 + py) && isWater(s.x1 - px, s.y1 - py);
      const squeezed2 = isWater(s.x2 + px, s.y2 + py) && isWater(s.x2 - px, s.y2 - py);
      isBridge = squeezed1 || squeezed2;
    }

    /** @type {'bridge' | 'shorewalk' | null} */
    let kind = null;
    /** @type {'full' | 'start' | 'end'} */
    let mode = 'full';

    if (isBridge) {
      kind = 'bridge';
      mode = 'full';
    } else {
      const nw1 = nearWater(s.x1, s.y1);
      const nw2 = nearWater(s.x2, s.y2);
      const diagFlank = isDiag && (isWater(s.x2, s.y1) || isWater(s.x1, s.y2));
      if ((nw1 && nw2) || diagFlank) {
        kind = 'shorewalk';
        mode = 'full';
      } else if (nw1) {
        kind = 'shorewalk';
        mode = 'start';
      } else if (nw2) {
        kind = 'shorewalk';
        mode = 'end';
      }
    }
    if (!kind) continue;

    const length = Math.hypot(dx, dy);
    const angle = Math.atan2(dy, dx);
    decks.push({ kind, x1: s.x1, y1: s.y1, x2: s.x2, y2: s.y2, angle, length, mode });
    // Регистрируем только лучи, чьи доски реально подходят к данному узлу
    registerNode(s.x1, s.y1, dx, dy, mode !== 'end');
    registerNode(s.x2, s.y2, -dx, -dy, mode !== 'start');
  }

  // Для узлов, лежащих на границе viewport, учитываем возможную коллинеарность/поворот при выборе отступа
  const endpointPad = (nx, ny, dirX, dirY) => {
    const list = nodeDirs.get(`${nx},${ny}`);
    if (!list) return 0.16;
    const active = list.filter(e => e.activeAtNode);
    if (active.length <= 1) return 0.16;
    let hasOpposite = false;
    for (const e of active) {
      if (e.dx === dirX && e.dy === dirY) continue;
      if (e.dx === -dirX && e.dy === -dirY) {
        hasOpposite = true;
      } else {
        // Любой неколлинеарный соседний настил (≥ 90° после 3.3C2): защитный отступ 0.20 T исключает наложение углов
        return 0.20;
      }
    }
    return hasOpposite ? 0.08 : 0.16;
  };

  /** @type {Array<{ kind: 'bridge' | 'shorewalk', x: number, y: number, angle: number, width: number, thickness: number, segX1: number, segY1: number, segX2: number, segY2: number }>} */
  const planks = [];
  for (const d of decks) {
    const style = BRIDGE_DECK_STYLE[d.kind];
    const dx = d.x2 - d.x1, dy = d.y2 - d.y1;
    const ux = dx / d.length, uy = dy / d.length;
    const sx = d.x1 + 0.5, sy = d.y1 + 0.5;
    const pad1 = d.mode === 'end' ? 0 : endpointPad(d.x1, d.y1, dx, dy);
    const pad2 = d.mode === 'start' ? 0 : endpointPad(d.x2, d.y2, -dx, -dy);

    let tStart = pad1;
    let tEnd = d.length - pad2;
    if (d.mode === 'start') {
      tStart = pad1;
      tEnd = Math.min(d.length - 0.16, pad1 + 0.34);
    } else if (d.mode === 'end') {
      tEnd = d.length - pad2;
      tStart = Math.max(0.16, tEnd - 0.34);
    }
    if (tEnd < tStart) {
      const mid = d.length * 0.5;
      planks.push({
        kind: d.kind,
        x: sx + ux * mid,
        y: sy + uy * mid,
        angle: d.angle,
        width: style.width,
        thickness: style.thickness,
        segX1: d.x1, segY1: d.y1, segX2: d.x2, segY2: d.y2
      });
      continue;
    }

    const span = tEnd - tStart;
    const count = span < 1e-6 ? 1 : Math.max(2, Math.round(span / style.step) + 1);
    for (let i = 0; i < count; i++) {
      const t = count === 1 ? (tStart + tEnd) * 0.5 : tStart + (span * i) / (count - 1);
      planks.push({
        kind: d.kind,
        x: sx + ux * t,
        y: sy + uy * t,
        angle: d.angle,
        width: style.width,
        thickness: style.thickness,
        segX1: d.x1, segY1: d.y1, segX2: d.x2, segY2: d.y2
      });
    }
  }

  return { decks, planks };
}

/**
 * Палитра и пропорции обычной грунтовой дороги (Package 3.3C6.2).
 * Координаты и ширины заданы в долях логической клетки T.
 */
export const ROAD_VISUAL_STYLE = Object.freeze({
  shadowWidth: 0.50,
  shadowColor: 'rgba(48, 36, 20, 0.24)',
  edgeWidth: 0.41,
  edgeColor: 'rgba(88, 64, 36, 0.58)',
  deckWidth: 0.34,
  deckColor: '#be9f6a',
  scuffLightColor: 'rgba(138, 108, 66, 0.46)',
  scuffLightWidth: 0.125,
  scuffDarkColor: 'rgba(66, 48, 26, 0.26)',
  scuffDarkWidth: 0.105,
  rutOffset: 0.078,
  rutWidth: 0.044,
  rutColor: 'rgba(96, 70, 38, 0.28)',
  crownWidth: 0.115,
  crownColor: 'rgba(232, 210, 166, 0.34)',
  pebbleDarkColor: 'rgba(72, 52, 29, 0.26)',
  pebbleLightColor: 'rgba(242, 224, 184, 0.28)'
});

const BRIDGE_VISUAL_STYLE = Object.freeze({
  bridge: Object.freeze({
    shadowWidth: 0.54,
    shadowColor: 'rgba(14, 9, 4, 0.34)',
    shadowOffsetX: 0.015,
    shadowOffsetY: 0.045,
    baseWidth: 0.48,
    baseColor: '#2c1a0d',
    beamWidth: 0.43,
    beamColor: '#5a371b',
    beamInnerShadowWidth: 0.31,
    beamInnerShadowColor: '#3e2512',
    beamHighlightOffset: 0.185,
    beamHighlightColor: 'rgba(176, 126, 72, 0.72)',
    deckWidth: 0.29,
    deckColor: '#a87442',
    deckSheenWidth: 0.12,
    deckSheenColor: 'rgba(218, 174, 114, 0.22)',
    tintLightColor: 'rgba(212, 166, 108, 0.28)',
    tintDarkColor: 'rgba(104, 66, 32, 0.24)',
    plankWidth: 0.278,
    plankThickness: 0.155,
    seamHalfWidth: 0.132,
    seamStep: 0.21,
    seamBendPad: 0.16,
    railBendPad: 0.20,
    nailOffset: 0.185,
    nailRadius: 0.013,
    nailColor: 'rgba(30, 18, 8, 0.56)'
  }),
  shorewalk: Object.freeze({
    shadowWidth: 0.42,
    shadowColor: 'rgba(22, 14, 6, 0.28)',
    shadowOffsetX: 0.010,
    shadowOffsetY: 0.026,
    baseWidth: 0.38,
    baseColor: '#3f2915',
    railOffset: 0.155,
    railWidth: 0.062,
    railColor: '#6d4a28',
    railHighlightWidth: 0.020,
    railHighlightColor: 'rgba(188, 146, 94, 0.72)',
    deckWidth: 0.26,
    deckColor: '#ab8050',
    plankWidth: 0.248,
    plankThickness: 0.122,
    tintLightColor: 'rgba(216, 180, 130, 0.34)',
    tintDarkColor: 'rgba(92, 60, 30, 0.30)',
    seamHalfWidth: 0.128,
    seamWidth: 0.018,
    seamStep: 0.16,
    seamBendPad: 0.16,
    endCapHalfWidth: 0.195,
    endCapWidth: 0.048,
    endCapColor: '#4c321a',
    endCapHighlightWidth: 0.016,
    endCapHighlightColor: 'rgba(196, 156, 106, 0.62)',
    junctionPadSize: 0.38,
    junctionDeckSize: 0.26,
    nailOffset: 0.155,
    nailRadius: 0.012,
    nailColor: 'rgba(42, 26, 12, 0.58)'
  })
});

function createEmptyFlatRoadGeom() {
  return {
    spans: [],
    scuffLight: [],
    scuffDark: [],
    ruts: [],
    pebblesDark: [],
    pebblesLight: [],
    stonesDark: [],
    stonesLight: []
  };
}

function createEmptyFlatBridgeGeom() {
  return {
    bridge: { spans: [], seams: [], tintLight: [], tintDark: [], railHighlights: [], nails: [] },
    shorewalk: {
      spans: [],
      rails: [],
      railHighlights: [],
      seams: [],
      tintLight: [],
      tintDark: [],
      endCaps: [],
      junctions: [],
      nails: []
    }
  };
}

const _roadFlatScratch = createEmptyFlatRoadGeom();
const _bridgeFlatScratch = createEmptyFlatBridgeGeom();

/**
 * Детерминированный псевдослучайный хэш [0..1) для естественной фактуры грунта и досок.
 * @param {number} a @param {number} b @param {number} c @param {number} d @param {number} k
 */
function roadDetHash(a, b, c, d, k) {
  let h = (a * 374761393 + b * 668265263 + c * 2147483647 + d * 1274126177 + k * 2246822519) | 0;
  h = ((h ^ (h >>> 13)) * 1274126177) | 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/**
 * Проверяет, касается ли другой shorewalk-сегмент узла (px, py) (с точностью 1e-3).
 * @param {Array<any>} decks
 */
function hasOtherShorewalkAt(decks, skipIdx, px, py) {
  for (let i = 0; i < decks.length; i++) {
    if (i === skipIdx) continue;
    const d = decks[i];
    if (!d || d.kind !== 'shorewalk' || !(d.length > 0)) continue;
    const dx = d.x2 - d.x1, dy = d.y2 - d.y1;
    const ux = dx / d.length, uy = dy / d.length;
    const sx = d.x1 + 0.5, sy = d.y1 + 0.5;
    let s0 = 0, s1 = d.length;
    if (d.mode === 'start') s1 = Math.min(d.length * 0.52, 0.52);
    else if (d.mode === 'end') s0 = Math.max(d.length * 0.48, d.length - 0.52);
    const ax = sx + ux * s0, ay = sy + uy * s0;
    const bx = sx + ux * s1, by = sy + uy * s1;
    if (Math.hypot(ax - px, ay - py) < 0.05 || Math.hypot(bx - px, by - py) < 0.05) {
      return true;
    }
  }
  return false;
}

/**
 * Строит плоскую геометрию обычной грунтовой дороги, не перекрывая участки
 * с полным мостом (bridge) или береговым настилом (shorewalk).
 * @param {Array<{ x1: number, y1: number, x2: number, y2: number }>} segments
 * @param {Array<any>} decks
 * @param {ReturnType<typeof createEmptyFlatRoadGeom>} out
 */
function populateRoadRenderGeometryFlat(segments, decks, out) {
  out.spans.length = 0;
  out.scuffLight.length = 0;
  out.scuffDark.length = 0;
  out.ruts.length = 0;
  out.pebblesDark.length = 0;
  out.pebblesLight.length = 0;
  out.stonesDark.length = 0;
  out.stonesLight.length = 0;
  if (!segments || segments.length === 0) return out;

  const hasDecks = Array.isArray(decks) && decks.length > 0;
  const rs = ROAD_VISUAL_STYLE;

  for (let i = 0; i < segments.length; i++) {
    const s = segments[i];
    if (!s) continue;
    const dx = s.x2 - s.x1, dy = s.y2 - s.y1;
    const len = Math.hypot(dx, dy);
    const sx = s.x1 + 0.5, sy = s.y1 + 0.5;
    if (len < 1e-6) {
      out.spans.push(sx, sy, sx, sy);
      continue;
    }
    const ux = dx / len, uy = dy / len;
    const nx = -uy, ny = ux;

    let t0 = 0;
    let t1 = len;
    if (hasDecks) {
      let skip = false;
      for (let j = 0; j < decks.length; j++) {
        const d = decks[j];
        if (!d) continue;
        const matchFwd = d.x1 === s.x1 && d.y1 === s.y1 && d.x2 === s.x2 && d.y2 === s.y2;
        const matchRev = d.x1 === s.x2 && d.y1 === s.y2 && d.x2 === s.x1 && d.y2 === s.y1;
        if (!matchFwd && !matchRev) continue;
        if (d.kind === 'bridge' || d.mode === 'full') {
          skip = true;
          break;
        }
        // На частичных береговых настилах грунтовка доходит ровно до деревянного торца
        if (d.kind === 'shorewalk') {
          if (d.mode === 'start') {
            if (matchFwd) t0 = Math.max(t0, Math.min(len * 0.52, 0.52));
            else t1 = Math.min(t1, len - Math.min(len * 0.52, 0.52));
          } else if (d.mode === 'end') {
            if (matchFwd) t1 = Math.min(t1, Math.max(len * 0.48, len - 0.52));
            else t0 = Math.max(t0, len - Math.max(len * 0.48, len - 0.52));
          }
        }
      }
      if (skip || t1 <= t0 + 0.04) continue;
    }

    const ax = sx + ux * t0, ay = sy + uy * t0;
    const bx = sx + ux * t1, by = sy + uy * t1;
    out.spans.push(ax, ay, bx, by);

    const span = t1 - t0;
    // Естественные неровные наплывы грунтовой обочины по краям сегмента
    const scuffCount = Math.max(1, Math.round(span / 0.34));
    for (let k = 0; k < scuffCount; k++) {
      const h1 = roadDetHash(s.x1, s.y1, s.x2, s.y2, k * 4 + 1);
      const h2 = roadDetHash(s.x1, s.y1, s.x2, s.y2, k * 4 + 2);
      const h3 = roadDetHash(s.x1, s.y1, s.x2, s.y2, k * 4 + 3);
      const h4 = roadDetHash(s.x1, s.y1, s.x2, s.y2, k * 4 + 4);
      const t = t0 + span * ((k + 0.25 + h1 * 0.5) / scuffCount);
      if (t <= t0 + 0.14 || t >= t1 - 0.14) continue;
      const side = h2 > 0.5 ? 1 : -1;
      const off = (0.165 + h3 * 0.055) * side;
      const drift = (h4 - 0.5) * 0.04;
      const segHalf = 0.05 + h1 * 0.05;
      const cx = sx + ux * t + nx * off;
      const cy = sy + uy * t + ny * off;
      const target = (k & 1) === 0 ? out.scuffLight : out.scuffDark;
      target.push(
        cx - ux * segHalf - nx * drift,
        cy - uy * segHalf - ny * drift,
        cx + ux * segHalf + nx * drift,
        cy + uy * segHalf + ny * drift
      );
    }

    // Двойные колеи телеги внутри грунтового полотна (с безопасным отступом от узлов)
    if (span >= 0.48) {
      const rt0 = t0 + 0.08;
      const rt1 = t1 - 0.08;
      const ro = rs.rutOffset;
      for (const side of [-1, 1]) {
        const ox = nx * ro * side, oy = ny * ro * side;
        out.ruts.push(
          sx + ux * rt0 + ox, sy + uy * rt0 + oy,
          sx + ux * rt1 + ox, sy + uy * rt1 + oy
        );
      }
    }

    // Крупные редкие камни вместо субпиксельной россыпи: мелкая галька мерцала
    // при панорамировании из-за постоянного пересэмплирования Canvas.
    // Отступ от обоих концов не даёт деталям собираться в поворотах и узлах.
    const nodePad = Math.min(0.24, span * 0.28);
    const stoneSpan = span - nodePad * 2;
    if (stoneSpan > 0.18) {
      const stoneCount = Math.max(1, Math.round(stoneSpan * 1.7));
      for (let k = 0; k < stoneCount; k++) {
        const hash = roadDetHash(s.x1, s.y1, s.x2, s.y2, 800 + k * 5);
        if (roadDetHash(s.x1, s.y1, s.x2, s.y2, 801 + k * 5) < 0.24) continue;
        const t = t0 + nodePad + stoneSpan * ((k + 0.25 + hash * 0.5) / stoneCount);
        const off = (roadDetHash(s.x1, s.y1, s.x2, s.y2, 802 + k * 5) - 0.5) * 0.16;
        const px = sx + ux * t + nx * off;
        const py = sy + uy * t + ny * off;
        const stone = roadDetHash(s.x1, s.y1, s.x2, s.y2, 803 + k * 5) > 0.52 ? out.stonesLight : out.stonesDark;
        const radius = 0.045 + roadDetHash(s.x1, s.y1, s.x2, s.y2, 804 + k * 5) * 0.025;
        const angle = (roadDetHash(s.x1, s.y1, s.x2, s.y2, 805 + k * 5) - 0.5) * 1.8;
        stone.push(px, py, radius * 1.35, radius * 0.78, angle);
      }
    }
  }

  return out;
}

/**
 * Чистая функция расчёта геометрии обычной грунтовой дороги (для тестов и диагностики).
 * @param {Array<{ x1: number, y1: number, x2: number, y2: number }>} segments
 * @param {Array<any>} [decks=[]]
 */
export function buildRoadRenderGeometry(segments, decks = []) {
  const flat = populateRoadRenderGeometryFlat(segments, decks, createEmptyFlatRoadGeom());
  const toSegs = (arr) => {
    const res = new Array(arr.length / 4);
    for (let i = 0, j = 0; i < arr.length; i += 4, j++) {
      res[j] = { x1: arr[i], y1: arr[i + 1], x2: arr[i + 2], y2: arr[i + 3] };
    }
    return res;
  };
  const toPts = (arr) => {
    const res = new Array(arr.length / 2);
    for (let i = 0, j = 0; i < arr.length; i += 2, j++) {
      res[j] = { x: arr[i], y: arr[i + 1] };
    }
    return res;
  };
  const toStones = (arr) => {
    const res = new Array(arr.length / 5);
    for (let i = 0, j = 0; i < arr.length; i += 5, j++) {
      res[j] = { x: arr[i], y: arr[i + 1], rx: arr[i + 2], ry: arr[i + 3], angle: arr[i + 4] };
    }
    return res;
  };
  return {
    spans: toSegs(flat.spans),
    scuffLight: toSegs(flat.scuffLight),
    scuffDark: toSegs(flat.scuffDark),
    ruts: toSegs(flat.ruts),
    pebblesDark: toPts(flat.pebblesDark),
    pebblesLight: toPts(flat.pebblesLight),
    stonesDark: toStones(flat.stonesDark),
    stonesLight: toStones(flat.stonesLight)
  };
}

/**
 * Пакетная отрисовка плоских камней дорожного полотна.
 * @param {CanvasRenderingContext2D} c @param {number[]} stones
 * @param {number} T @param {{x:number,y:number}} cam
 * @param {string} fill @param {string} edge
 */
function drawRoadStoneBatch(c, stones, T, cam, fill, edge) {
  if (!stones || stones.length === 0) return;
  c.fillStyle = fill;
  c.strokeStyle = edge;
  c.lineWidth = 0;
  c.beginPath();
  for (let i = 0; i < stones.length; i += 5) {
    // Привязка центров к половине экранного пикселя устраняет субпиксельное мерцание
    // при плавном перемещении камеры; гранёный контур не выглядит россыпью точек.
    const px = Math.round((stones[i] * T - cam.x) * 2) * 0.5;
    const py = Math.round((stones[i + 1] * T - cam.y) * 2) * 0.5 + Math.round(T * 0.006 * 2) * 0.5;
    const rx = Math.max(1.1, Math.round(stones[i + 2] * T * 2) * 0.5);
    const ry = Math.max(0.7, Math.round(stones[i + 3] * T * 2) * 0.5);
    const angle = stones[i + 4];
    for (let p = 0; p < 6; p++) {
      const a = angle + p * Math.PI / 3;
      const irregular = (p & 1) === 0 ? 1 : 0.78;
      const x = px + Math.cos(a) * rx * irregular;
      const y = py + Math.sin(a) * ry * irregular;
      if (p === 0) c.moveTo(x, y);
      else c.lineTo(x, y);
    }
    c.closePath();
  }
  c.fill();
}

/**
 * Вычисляет безопасный отступ от узла (nx, ny) без создания Map или строковых ключей.
 * @param {Array<any>} decks
 */
function computeDeckNodePad(decks, nx, ny, dirX, dirY, kind, basePad, bendPad, collinearPad) {
  let count = 0;
  let hasOpposite = false;
  for (let i = 0; i < decks.length; i++) {
    const e = decks[i];
    if (!e || !(e.length > 0) || !Number.isFinite(e.length)) continue;
    const edx = e.x2 - e.x1, edy = e.y2 - e.y1;
    if (e.mode !== 'end' && e.x1 === nx && e.y1 === ny) {
      count++;
      if (!(edx === dirX && edy === dirY && e.kind === kind)) {
        if (edx === -dirX && edy === -dirY) hasOpposite = true;
        else return bendPad;
      }
    }
    if (e.mode !== 'start' && e.x2 === nx && e.y2 === ny) {
      count++;
      const rdx = -edx, rdy = -edy;
      if (!(rdx === dirX && rdy === dirY && e.kind === kind)) {
        if (rdx === -dirX && rdy === -dirY) hasOpposite = true;
        else return bendPad;
      }
    }
  }
  if (count <= 1) return basePad;
  return hasOpposite ? collinearPad : basePad;
}

/**
 * Заполняет переиспользуемые плоские массивы координат (без Map и промежуточных объектов).
 * @param {Array<any>} decks
 * @param {ReturnType<typeof createEmptyFlatBridgeGeom>} out
 */
function populateBridgeRenderGeometryFlat(decks, out) {
  const br = out.bridge;
  const sw = out.shorewalk;
  br.spans.length = 0; br.seams.length = 0; br.tintLight.length = 0; br.tintDark.length = 0;
  br.railHighlights.length = 0; br.nails.length = 0;
  sw.spans.length = 0; sw.rails.length = 0; sw.railHighlights.length = 0; sw.seams.length = 0;
  sw.tintLight.length = 0; sw.tintDark.length = 0; sw.endCaps.length = 0; sw.junctions.length = 0;
  sw.nails.length = 0;
  if (!decks || decks.length === 0) return out;

  const brStyle = BRIDGE_VISUAL_STYLE.bridge;
  const swStyle = BRIDGE_VISUAL_STYLE.shorewalk;

  for (let idx = 0; idx < decks.length; idx++) {
    const d = decks[idx];
    if (!d || !(d.length > 0) || !Number.isFinite(d.length)) continue;
    const isBridge = d.kind === 'bridge';
    if (!isBridge && d.kind !== 'shorewalk') continue;
    const bucket = isBridge ? br : sw;
    const style = isBridge ? brStyle : swStyle;
    const dx = d.x2 - d.x1, dy = d.y2 - d.y1;
    const ux = dx / d.length, uy = dy / d.length;
    const nx = -uy, ny = ux;
    const sx = d.x1 + 0.5, sy = d.y1 + 0.5;

    let s0 = 0, s1 = d.length;
    if (d.mode === 'start') {
      s1 = Math.min(d.length * 0.52, 0.52);
    } else if (d.mode === 'end') {
      s0 = Math.max(d.length * 0.48, d.length - 0.52);
    }
    const ax = sx + ux * s0, ay = sy + uy * s0;
    const bx = sx + ux * s1, by = sy + uy * s1;
    bucket.spans.push(ax, ay, bx, by);

    // Внутренние швы досок: безопасный отступ от вершин поворотов/развилок исключает перекрестия
    const pad1 = d.mode === 'end' ? 0.04 : computeDeckNodePad(decks, d.x1, d.y1, dx, dy, d.kind, 0.10, style.seamBendPad, 0.08);
    const pad2 = d.mode === 'start' ? 0.04 : computeDeckNodePad(decks, d.x2, d.y2, -dx, -dy, d.kind, 0.10, style.seamBendPad, 0.08);
    const tStart = s0 + (d.mode === 'end' ? 0.04 : pad1);
    const tEnd = s1 - (d.mode === 'start' ? 0.04 : pad2);

    if (tEnd > tStart + 0.05) {
      const span = tEnd - tStart;
      const seamCount = Math.max(2, Math.round(span / style.seamStep) + 1);
      const seamHw = style.seamHalfWidth;
      for (let i = 0; i < seamCount; i++) {
        const t = tStart + (span * i) / (seamCount - 1);
        const px = sx + ux * t, py = sy + uy * t;
        bucket.seams.push(px - nx * seamHw, py - ny * seamHw, px + nx * seamHw, py + ny * seamHw);
      }

      if (isBridge) {
        const boardHw = brStyle.plankWidth * 0.5;
        const nailOff = brStyle.nailOffset;
        for (let i = 0; i < seamCount - 1; i++) {
          const tm = tStart + (span * (i + 0.5)) / (seamCount - 1);
          const cx = sx + ux * tm, cy = sy + uy * tm;
          const tintArr = (i & 1) === 0 ? br.tintLight : br.tintDark;
          tintArr.push(cx - nx * boardHw, cy - ny * boardHw, cx + nx * boardHw, cy + ny * boardHw);
          br.nails.push(cx - nx * nailOff, cy - ny * nailOff, cx + nx * nailOff, cy + ny * nailOff);
        }
      } else {
        const boardHw = swStyle.plankWidth * 0.5;
        const nailOff = swStyle.nailOffset;
        for (let i = 0; i < seamCount - 1; i++) {
          const tm = tStart + (span * (i + 0.5)) / (seamCount - 1);
          const cx = sx + ux * tm, cy = sy + uy * tm;
          const h = roadDetHash(d.x1, d.y1, d.x2, d.y2, 200 + i);
          if (h < 0.36) {
            sw.tintDark.push(cx - nx * boardHw, cy - ny * boardHw, cx + nx * boardHw, cy + ny * boardHw);
          } else if (h > 0.60) {
            sw.tintLight.push(cx - nx * boardHw, cy - ny * boardHw, cx + nx * boardHw, cy + ny * boardHw);
          }
          sw.nails.push(cx - nx * nailOff, cy - ny * nailOff, cx + nx * nailOff, cy + ny * nailOff);
        }
      }
    }

    if (isBridge) {
      const hPad1 = computeDeckNodePad(decks, d.x1, d.y1, dx, dy, 'bridge', 0.02, brStyle.railBendPad, 0);
      const hPad2 = computeDeckNodePad(decks, d.x2, d.y2, -dx, -dy, 'bridge', 0.02, brStyle.railBendPad, 0);
      const hs0 = s0 + hPad1, hs1 = s1 - hPad2;
      if (hs1 > hs0 + 0.05) {
        const ro = brStyle.beamHighlightOffset;
        const ox = nx * ro, oy = ny * ro;
        const hax = sx + ux * hs0, hay = sy + uy * hs0;
        const hbx = sx + ux * hs1, hby = sy + uy * hs1;
        br.railHighlights.push(hax - ox, hay - oy, hbx - ox, hby - oy);
        br.railHighlights.push(hax + ox, hay + oy, hbx + ox, hby + oy);
      }
    } else {
      // Две чёткие продольные боковые балки (лаги) и светлая верхняя грань
      const ro = swStyle.railOffset;
      const ox = nx * ro, oy = ny * ro;
      sw.rails.push(ax - ox, ay - oy, bx - ox, by - oy);
      sw.rails.push(ax + ox, ay + oy, bx + ox, by + oy);
      sw.railHighlights.push(ax - ox, ay - oy, bx - ox, by - oy);
      sw.railHighlights.push(ax + ox, ay + oy, bx + ox, by + oy);

      // Торцевые поперечные брусья на свободных концах (включая стык с грунтовой дорогой)
      const capHw = swStyle.endCapHalfWidth;
      if (!hasOtherShorewalkAt(decks, idx, ax, ay)) {
        sw.endCaps.push(ax - nx * capHw, ay - ny * capHw, ax + nx * capHw, ay + ny * capHw);
      }
      if (!hasOtherShorewalkAt(decks, idx, bx, by)) {
        sw.endCaps.push(bx - nx * capHw, by - ny * capHw, bx + nx * capHw, by + ny * capHw);
      }
    }
  }

  // Квадратные узловые площадки на поворотах и развилках shorewalk (без округлого эффекта червяка)
  for (let i = 0; i < decks.length; i++) {
    const d = decks[i];
    if (!d || d.kind !== 'shorewalk' || !(d.length > 0)) continue;
    const dx = d.x2 - d.x1, dy = d.y2 - d.y1;
    const ux = dx / d.length, uy = dy / d.length;
    const sx = d.x1 + 0.5, sy = d.y1 + 0.5;
    let s0 = 0, s1 = d.length;
    if (d.mode === 'start') s1 = Math.min(d.length * 0.52, 0.52);
    else if (d.mode === 'end') s0 = Math.max(d.length * 0.48, d.length - 0.52);
    const pts = [
      [sx + ux * s0, sy + uy * s0],
      [sx + ux * s1, sy + uy * s1]
    ];
    for (const [px, py] of pts) {
      let dup = false;
      for (let j = 0; j < sw.junctions.length; j += 2) {
        if (Math.hypot(sw.junctions[j] - px, sw.junctions[j + 1] - py) < 0.05) { dup = true; break; }
      }
      if (dup) continue;
      if (hasOtherShorewalkAt(decks, i, px, py)) {
        // Проверяем неколлинеарность: на прямой 180° площадка не нужна
        let nonCollinear = false;
        for (let k = 0; k < decks.length; k++) {
          if (k === i) continue;
          const o = decks[k];
          if (!o || o.kind !== 'shorewalk' || !(o.length > 0)) continue;
          const odx = o.x2 - o.x1, ody = o.y2 - o.y1;
          const oux = odx / o.length, ouy = ody / o.length;
          const osx = o.x1 + 0.5, osy = o.y1 + 0.5;
          let os0 = 0, os1 = o.length;
          if (o.mode === 'start') os1 = Math.min(o.length * 0.52, 0.52);
          else if (o.mode === 'end') os0 = Math.max(o.length * 0.48, o.length - 0.52);
          const nearA = Math.hypot(osx + oux * os0 - px, osy + ouy * os0 - py) < 0.05;
          const nearB = Math.hypot(osx + oux * os1 - px, osy + ouy * os1 - py) < 0.05;
          if (nearA || nearB) {
            const dot = Math.abs(ux * oux + uy * ouy);
            if (dot < 0.95) { nonCollinear = true; break; }
          }
        }
        if (nonCollinear) sw.junctions.push(px, py);
      }
    }
  }

  return out;
}

/**
 * Строит чистую геометрию непрерывных слоёв моста и прибрежной гати поверх decks из collectBridgeDecks().
 * Все координаты — в единицах логической сетки (без зависимости от T и камеры).
 * Не меняет входной массив decks, m, collectRoadSegments, collectRoadPlazas или классификацию C4.
 * @param {Array<{ kind: 'bridge' | 'shorewalk', x1: number, y1: number, x2: number, y2: number, angle: number, length: number, mode: 'full' | 'start' | 'end' }>} decks
 */
export function buildBridgeRenderGeometry(decks) {
  const flat = populateBridgeRenderGeometryFlat(decks, createEmptyFlatBridgeGeom());
  const toSegs = (arr) => {
    const res = new Array(arr.length / 4);
    for (let i = 0, j = 0; i < arr.length; i += 4, j++) {
      res[j] = { x1: arr[i], y1: arr[i + 1], x2: arr[i + 2], y2: arr[i + 3] };
    }
    return res;
  };
  const toSpans = (arr) => {
    const res = new Array(arr.length / 4);
    for (let i = 0, j = 0; i < arr.length; i += 4, j++) {
      const dx = arr[i + 2] - arr[i], dy = arr[i + 3] - arr[i + 1];
      res[j] = {
        x1: arr[i],
        y1: arr[i + 1],
        x2: arr[i + 2],
        y2: arr[i + 3],
        angle: Math.atan2(dy, dx),
        length: Math.hypot(dx, dy)
      };
    }
    return res;
  };
  const toPts = (arr) => {
    const res = new Array(arr.length / 2);
    for (let i = 0, j = 0; i < arr.length; i += 2, j++) {
      res[j] = { x: arr[i], y: arr[i + 1] };
    }
    return res;
  };

  return {
    bridge: {
      spans: toSpans(flat.bridge.spans),
      seams: toSegs(flat.bridge.seams),
      tintLight: toSegs(flat.bridge.tintLight),
      tintDark: toSegs(flat.bridge.tintDark),
      railHighlights: toSegs(flat.bridge.railHighlights),
      nails: toPts(flat.bridge.nails)
    },
    shorewalk: {
      spans: toSpans(flat.shorewalk.spans),
      rails: toSegs(flat.shorewalk.rails),
      railHighlights: toSegs(flat.shorewalk.railHighlights),
      seams: toSegs(flat.shorewalk.seams),
      tintLight: toSegs(flat.shorewalk.tintLight),
      tintDark: toSegs(flat.shorewalk.tintDark),
      endCaps: toSegs(flat.shorewalk.endCaps),
      junctions: toPts(flat.shorewalk.junctions),
      nails: toPts(flat.shorewalk.nails)
    }
  };
}

/**
 * Геометрические константы модульных тайлов моста (public/assets/atlas/bridges.png, 640×128, 5 кадров 128×128).
 * В straight_mid и straight_end непрозрачный корпус ровно 64 px высотой (0.50 высоты кадра),
 * поэтому при deckWidth = 0.44 T высота отрисовки составляет 0.88 T.
 */
export const BRIDGE_TILE_STYLE = Object.freeze({
  deckWidth: 0.44,
  frameHeight: 0.88,
  endWidth: 0.44,
  endAnchorOffsetX: -0.02,
  diagNormLen: 114.6 / 128,
  diagNormThick: 67.9 / 128,
  corner90Size: 0.84,
  corner90AnchorX: 93 / 128,
  corner90AnchorY: 36.5 / 128,
  hub135Size: 0.80,
  hubMultiSize: 0.84,
  bend135Size: 0.92,
  teeSize: 0.94,
  crossroadsSize: 0.94,
  shadowWidth: 0.46,
  shadowColor: 'rgba(14, 9, 4, 0.32)',
  shadowOffsetX: 0.012,
  shadowOffsetY: 0.035
});

/**
 * Строит чистый план модульных тайлов только для сегментов kind === 'bridge' из collectBridgeDecks().
 * Не изменяет входной массив decks, C4-классификацию или обычные дороги/shorewalk.
 * Все координаты и размеры выражены в единицах логической сетки (без зависимости от T и cam).
 * @param {Array<{ kind: 'bridge' | 'shorewalk', x1: number, y1: number, x2: number, y2: number, angle: number, length: number, mode: 'full' | 'start' | 'end' }>} decks
 */
export function selectBridgeTilePlan(decks, options = {}) {
  const continuousTurns = options.continuousTurns === true;
  const widthScale = Number.isFinite(options.widthScale) ? Math.max(0.5, Math.min(1, options.widthScale)) : 1;
  const spanNodeKeys = [];
  /** @type {Array<{ key: 'bridge.straight_mid' | 'bridge.diagonal', cx: number, cy: number, angle: number, length: number, drawW: number, drawH: number, scaleX: number, scaleY: number, preRotate: number }>} */
  const spans = [];
  /** @type {Array<{ key: 'bridge.straight_end', cx: number, cy: number, angle: number, drawW: number, drawH: number, anchorOffsetX: number }>} */
  const endpoints = [];
  /** @type {Array<{ key: 'bridge.corner_90' | 'bridge.junction_hub' | 'bridge.bend_135' | 'bridge.t_junction' | 'bridge.crossroads', cx: number, cy: number, angle: number, size: number, anchorX: number, anchorY: number, kind: 'corner_90' | 'bend_135' | 'tee' | 'crossroads' | 'hub' }>} */
  const junctions = [];

  if (!Array.isArray(decks) || decks.length === 0) {
    return { spans, endpoints, junctions };
  }

  /** @type {Map<string, { nx: number, ny: number, dirs: Array<{ ux: number, uy: number, angle: number, dx: number, dy: number }> }>} */
  const nodes = new Map();
  const addNodeDir = (nx, ny, dx, dy, ux, uy, angle) => {
    const key = `${nx},${ny}`;
    let entry = nodes.get(key);
    if (!entry) {
      entry = { nx, ny, dirs: [] };
      nodes.set(key, entry);
    }
    entry.dirs.push({ ux, uy, angle, dx, dy });
  };

  const bt = BRIDGE_TILE_STYLE;
  for (const d of decks) {
    if (!d || d.kind !== 'bridge') continue;
    const dx = d.x2 - d.x1;
    const dy = d.y2 - d.y1;
    const len = d.length > 0 ? d.length : Math.hypot(dx, dy);
    if (!(len > 0)) continue;
    const ux = dx / len;
    const uy = dy / len;
    const angle = Number.isFinite(d.angle) ? d.angle : Math.atan2(dy, dx);
    const mx = (d.x1 + d.x2) * 0.5 + 0.5;
    const my = (d.y1 + d.y2) * 0.5 + 0.5;
    const isDiag = d.x1 !== d.x2 && d.y1 !== d.y2;

    if (isDiag) {
      spans.push({
        key: 'bridge.diagonal',
        cx: mx,
        cy: my,
        angle,
        length: len,
        drawW: 1,
        drawH: 1,
        scaleX: len / bt.diagNormLen,
        scaleY: bt.deckWidth / bt.diagNormThick,
        preRotate: Math.PI / 4
      });
      spanNodeKeys.push({ start: `${d.x1},${d.y1}`, end: `${d.x2},${d.y2}` });
    } else {
      spans.push({
        key: 'bridge.straight_mid',
        cx: mx,
        cy: my,
        angle,
        length: len,
        drawW: len,
        drawH: bt.frameHeight,
        scaleX: 1,
        scaleY: 1,
        preRotate: 0
      });
      spanNodeKeys.push({ start: `${d.x1},${d.y1}`, end: `${d.x2},${d.y2}` });
    }

    addNodeDir(d.x1, d.y1, dx, dy, ux, uy, angle);
    addNodeDir(d.x2, d.y2, -dx, -dy, -ux, -uy, Math.atan2(-dy, -dx));
  }

  if (continuousTurns) {
    const isTurn = node => {
      if (!node || node.dirs.length !== 2) return false;
      const [a, b] = node.dirs;
      return a.ux * b.ux + a.uy * b.uy >= -0.95;
    };
    for (let i = 0; i < spans.length; i++) {
      const span = spans[i];
      const keys = spanNodeKeys[i];
      const startNode = nodes.get(keys.start);
      const endNode = nodes.get(keys.end);
      const extendStart = isTurn(startNode) ? bt.deckWidth * widthScale * 0.5 : 0;
      const extendEnd = isTurn(endNode) ? bt.deckWidth * widthScale * 0.5 : 0;
      const totalExtension = extendStart + extendEnd;
      if (totalExtension <= 0) continue;
      const [x1, y1] = keys.start.split(',').map(Number);
      const [x2, y2] = keys.end.split(',').map(Number);
      const len = Math.hypot(x2 - x1, y2 - y1) || 1;
      span.cx += ((x2 - x1) / len) * (extendEnd - extendStart) * 0.5;
      span.cy += ((y2 - y1) / len) * (extendEnd - extendStart) * 0.5;
      if (span.key === 'bridge.diagonal') span.scaleX += totalExtension / bt.diagNormLen;
      else span.drawW += totalExtension;
    }
  }

  for (const node of nodes.values()) {
    const cx = node.nx + 0.5;
    const cy = node.ny + 0.5;
    const deg = node.dirs.length;
    if (deg === 1) {
      const dir = node.dirs[0];
      endpoints.push({
        key: 'bridge.straight_end',
        cx,
        cy,
        angle: Math.atan2(-dir.uy, -dir.ux),
        drawW: bt.endWidth,
        drawH: bt.frameHeight,
        anchorOffsetX: bt.endAnchorOffsetX
      });
    } else if (deg === 2) {
      const [d0, d1] = node.dirs;
      const dot = d0.ux * d1.ux + d0.uy * d1.uy;
      if (dot < -0.95) {
        // Коллинеарное прямое соединение (180°): пролёты стыкуются напрямую без лишнего узла
        continue;
      }
      if (continuousTurns) {
        // Поворот образуется перекрытием прямых пролётов постоянной ширины.
        continue;
      }
      if (Math.abs(dot) <= 0.15) {
        const sx = (d0.ux + d1.ux) >= 0 ? 1 : -1;
        const sy = (d0.uy + d1.uy) >= 0 ? 1 : -1;
        // Исходный кадр corner_90 соединяет Запад (-1, 0) и Юг (0, +1)
        let rot = 0;
        if (sx < 0 && sy < 0) rot = Math.PI / 2;
        else if (sx > 0 && sy < 0) rot = Math.PI;
        else if (sx > 0 && sy > 0) rot = -Math.PI / 2;
        junctions.push({
          key: 'bridge.corner_90',
          cx,
          cy,
          angle: rot,
          size: bt.corner90Size,
          anchorX: bt.corner90AnchorX,
          anchorY: bt.corner90AnchorY,
          kind: 'corner_90'
        });
      } else {
        // Базовый SVG-тайл соединяет W + NE; поворачиваем его к фактической паре направлений.
        const baseA = Math.PI;
        const baseB = -Math.PI / 4;
        const normalize = a => Math.atan2(Math.sin(a), Math.cos(a));
        const a0 = Math.atan2(d0.uy, d0.ux);
        const a1 = Math.atan2(d1.uy, d1.ux);
        const rot0 = normalize(a0 - baseA);
        const err0 = Math.abs(normalize(a1 - (baseB + rot0)));
        const rot1 = normalize(a1 - baseA);
        const err1 = Math.abs(normalize(a0 - (baseB + rot1)));
        if (dot < 0) {
          junctions.push({
            key: 'bridge.bend_135',
            cx,
            cy,
            angle: err0 <= err1 ? rot0 : rot1,
            size: bt.bend135Size,
            anchorX: 0.5,
            anchorY: 0.5,
            kind: 'bend_135'
          });
        } else {
          // Острые 45° узлы не подходят под геометрию 135° тайла — оставляем универсальный hub.
          junctions.push({
            key: 'bridge.junction_hub',
            cx,
            cy,
            angle: 0,
            size: bt.hub135Size,
            anchorX: 0.5,
            anchorY: 0.5,
            kind: 'hub'
          });
        }
      }
    } else if (deg === 3 && node.dirs.every(d => Math.abs(d.ux) < 1e-6 || Math.abs(d.uy) < 1e-6)) {
      let hasN = false, hasE = false, hasS = false, hasW = false;
      for (const d of node.dirs) {
        if (Math.abs(d.ux) > Math.abs(d.uy)) {
          if (d.ux > 0) hasE = true; else hasW = true;
        } else {
          if (d.uy > 0) hasS = true; else hasN = true;
        }
      }
      // Исходный bridge.t_junction имеет ветви W+E+S (отсутствует N).
      let rot = 0;
      if (!hasE) rot = Math.PI / 2;
      else if (!hasS) rot = Math.PI;
      else if (!hasW) rot = -Math.PI / 2;
      junctions.push({
        key: 'bridge.t_junction',
        cx,
        cy,
        angle: rot,
        size: bt.teeSize,
        anchorX: 0.5,
        anchorY: 0.5,
        kind: 'tee'
      });
    } else if (deg >= 4 && node.dirs.every(d => Math.abs(d.ux) < 1e-6 || Math.abs(d.uy) < 1e-6)) {
      junctions.push({
        key: 'bridge.crossroads',
        cx,
        cy,
        angle: 0,
        size: bt.crossroadsSize,
        anchorX: 0.5,
        anchorY: 0.5,
        kind: 'crossroads'
      });
    } else if (deg >= 3) {
      junctions.push({
        key: 'bridge.junction_hub',
        cx,
        cy,
        angle: 0,
        size: bt.hubMultiSize,
        anchorX: 0.5,
        anchorY: 0.5,
        kind: 'hub'
      });
    }
  }

  return { spans, endpoints, junctions };
}

/**
 * Параметры согласования модульных тайлов обычных грунтовых дорог из public/assets/atlas/roads.png.
 * Все кадры 128×128 RGBA с полосой ~62..68 px по центру (0.48..0.53 высоты кадра).
 */
/** Production road/bridge rendering: the owner-approved connected geometry from C7.2.1. */
export const ROAD_RENDER_DEFAULTS = Object.freeze({
  continuousTurns: true,
  widthScale: 0.75
});

export const ROAD_TILE_STYLE = Object.freeze({
  frameSize: 1.0,
  straightHeight: 1.0,
  diagHeight: 1.0,
  plazaSize: 1.32,
  trimCornerEnd: 0.45,
  trimDiagHub: 0.16,
  bridgeJoinInset: 0.04
});

/**
 * Параметры согласования модульных тайлов прибрежных настилов из public/assets/atlas/shorewalks.png.
 * Все кадры 128×128 RGBA с настилом ~58 px по центру (0.453 высоты кадра).
 */
export const SHOREWALK_TILE_STYLE = Object.freeze({
  frameSize: 1.0,
  straightHeight: 1.0,
  diagHeight: 1.0,
  hubSize: 1.0
});

/**
 * Строит чистый план модульных тайлов обычной грунтовой дороги (public/assets/atlas/roads.png).
 * Исключает полные bridge/shorewalk сегменты и укорачивает подходы у partial shorewalk,
 * чтобы грунтовка никогда не просвечивала под водой или сквозь настил.
 * @param {Array<{ x1: number, y1: number, x2: number, y2: number, length: number }>} segments
 * @param {Array<{ kind: 'bridge' | 'shorewalk', x1: number, y1: number, x2: number, y2: number, angle: number, length: number, mode: 'full' | 'start' | 'end' }>} decks
 * @param {Array<{ x: number, y: number }>} [plazaCells]
 */
export function selectRoadTilePlan(segments, decks, plazaCells = [], options = {}) {
  const continuousTurns = options.continuousTurns === true;
  const widthScale = Number.isFinite(options.widthScale) ? Math.max(0.5, Math.min(1, options.widthScale)) : 1;
  const turnExtension = ROAD_TILE_STYLE.straightHeight * 0.25 * widthScale;
  /** @type {Array<{ key: 'road.straight_mid' | 'road.diagonal', cx: number, cy: number, angle: number, drawW: number, drawH: number }>} */
  const spans = [];
  /** @type {Array<{ key: 'road.corner_90' | 'road.corner_diag' | 'road.t_junction' | 'road.crossroads' | 'road.dead_end' | 'road.bridge_join', cx: number, cy: number, angle: number, size: number }>} */
  const joints = [];
  /** @type {Array<{ key: 'road.crossroads', cx: number, cy: number, size: number }>} */
  const plazas = [];

  if (!Array.isArray(segments) || segments.length === 0) {
    if (Array.isArray(plazaCells)) {
      for (const p of plazaCells) {
        if (p && Number.isFinite(p.x) && Number.isFinite(p.y)) {
          plazas.push({ key: 'road.crossroads', cx: p.x + 1, cy: p.y + 1, size: ROAD_TILE_STYLE.plazaSize });
        }
      }
    }
    return { spans, joints, plazas };
  }

  const deckKey = (x1, y1, x2, y2) => (x1 < x2 || (x1 === x2 && y1 <= y2))
    ? `${x1},${y1}:${x2},${y2}`
    : `${x2},${y2}:${x1},${y1}`;

  /** @type {Map<string, any>} */
  const deckBySeg = new Map();
  /** @type {Map<string, Array<{ ux: number, uy: number, kind: string }>>} */
  const deckNodes = new Map();
  const pushDeckNode = (nx, ny, ux, uy, kind) => {
    const k = `${nx},${ny}`;
    let list = deckNodes.get(k);
    if (!list) {
      list = [];
      deckNodes.set(k, list);
    }
    list.push({ ux, uy, kind });
  };

  if (Array.isArray(decks)) {
    for (const d of decks) {
      if (!d) continue;
      deckBySeg.set(deckKey(d.x1, d.y1, d.x2, d.y2), d);
      const dx = d.x2 - d.x1;
      const dy = d.y2 - d.y1;
      const len = d.length > 0 ? d.length : Math.hypot(dx, dy);
      if (len > 0) {
        pushDeckNode(d.x1, d.y1, dx / len, dy / len, d.kind);
        pushDeckNode(d.x2, d.y2, -dx / len, -dy / len, d.kind);
      }
    }
  }

  /** @type {Array<{ x1: number, y1: number, x2: number, y2: number, sx1: number, sy1: number, sx2: number, sy2: number, ux: number, uy: number, len: number, angle: number, isDiag: boolean, partialEnd: 'none' | 'start' | 'end' }>} */
  const plainSegs = [];
  /** @type {Map<string, { nx: number, ny: number, dirs: Array<{ ux: number, uy: number, isDiag: boolean }> }>} */
  const nodes = new Map();
  const pushNode = (nx, ny, ux, uy, isDiag) => {
    const k = `${nx},${ny}`;
    let entry = nodes.get(k);
    if (!entry) {
      entry = { nx, ny, dirs: [] };
      nodes.set(k, entry);
    }
    entry.dirs.push({ ux, uy, isDiag });
  };

  for (const s of segments) {
    if (!s) continue;
    const dx = s.x2 - s.x1;
    const dy = s.y2 - s.y1;
    const len = s.length > 0 ? s.length : Math.hypot(dx, dy);
    if (!(len > 0)) continue;
    const ux = dx / len;
    const uy = dy / len;
    const d = deckBySeg.get(deckKey(s.x1, s.y1, s.x2, s.y2));
    if (d && (d.kind === 'bridge' || d.mode === 'full')) continue;

    const isDiag = s.x1 !== s.x2 && s.y1 !== s.y2;
    let sx1 = s.x1;
    let sy1 = s.y1;
    let sx2 = s.x2;
    let sy2 = s.y2;
    /** @type {'none' | 'start' | 'end'} */
    let partialEnd = 'none';

    if (d && d.kind === 'shorewalk') {
      const sameDir = d.x1 === s.x1 && d.y1 === s.y1;
      const modeAtStart = sameDir ? d.mode === 'start' : d.mode === 'end';
      if (modeAtStart) {
        // shorewalk занимает [0..0.52], оставляем грунтовке [0.52..1]
        sx1 = s.x1 + dx * 0.52;
        sy1 = s.y1 + dy * 0.52;
        partialEnd = 'start';
      } else {
        sx2 = s.x1 + dx * 0.48;
        sy2 = s.y1 + dy * 0.48;
        partialEnd = 'end';
      }
    }

    plainSegs.push({
      x1: s.x1,
      y1: s.y1,
      x2: s.x2,
      y2: s.y2,
      sx1,
      sy1,
      sx2,
      sy2,
      ux,
      uy,
      len: Math.hypot(sx2 - sx1, sy2 - sy1),
      angle: Math.atan2(dy, dx),
      isDiag,
      partialEnd
    });

    if (partialEnd !== 'start') pushNode(s.x1, s.y1, ux, uy, isDiag);
    if (partialEnd !== 'end') pushNode(s.x2, s.y2, -ux, -uy, isDiag);
  }

  const rs = ROAD_TILE_STYLE;
  /** @type {Map<string, 'corner_90' | 'corner_diag' | 't_junction' | 'crossroads' | 'dead_end' | 'bridge_join' | 'collinear'>} */
  const nodeKind = new Map();

  for (const [key, node] of nodes) {
    const cx = node.nx + 0.5;
    const cy = node.ny + 0.5;
    const deg = node.dirs.length;
    const adjDecks = deckNodes.get(key);

    if (adjDecks && adjDecks.length > 0) {
      // На стыке с bridge/shorewalk рисуем расширяющийся земляной подход bridge_join
      const target = adjDecks[0];
      joints.push({
        key: 'road.bridge_join',
        cx,
        cy,
        angle: Math.atan2(target.uy, target.ux),
        size: rs.frameSize
      });
      nodeKind.set(key, 'bridge_join');
      continue;
    }

    if (deg === 1) {
      const dir = node.dirs[0];
      joints.push({
        key: 'road.dead_end',
        cx,
        cy,
        angle: Math.atan2(-dir.uy, -dir.ux),
        size: rs.frameSize
      });
      nodeKind.set(key, 'dead_end');
    } else if (deg === 2) {
      const [d0, d1] = node.dirs;
      const dot = d0.ux * d1.ux + d0.uy * d1.uy;
      if (dot < -0.95) {
        nodeKind.set(key, 'collinear');
      } else if (!d0.isDiag && !d1.isDiag && Math.abs(dot) <= 0.15) {
        if (continuousTurns) {
          nodeKind.set(key, 'continuous_turn');
          continue;
        }
        const sx = (d0.ux + d1.ux) >= 0 ? 1 : -1;
        const sy = (d0.uy + d1.uy) >= 0 ? 1 : -1;
        // road.corner_90 в атласе соединяет W (-1,0) и S (0,+1) при угле 0
        let rot = 0;
        if (sx < 0 && sy < 0) rot = Math.PI / 2;
        else if (sx > 0 && sy < 0) rot = Math.PI;
        else if (sx > 0 && sy > 0) rot = -Math.PI / 2;
        joints.push({
          key: 'road.corner_90',
          cx,
          cy,
          angle: rot,
          size: rs.frameSize
        });
        nodeKind.set(key, 'corner_90');
      } else {
        if (continuousTurns) {
          nodeKind.set(key, 'continuous_turn');
          continue;
        }
        joints.push({
          key: 'road.corner_diag',
          cx,
          cy,
          angle: 0,
          size: rs.frameSize
        });
        nodeKind.set(key, 'corner_diag');
      }
    } else if (deg === 3) {
      const allOrtho = node.dirs.every(d => !d.isDiag);
      if (allOrtho) {
        let hasN = false, hasE = false, hasS = false, hasW = false;
        for (const d of node.dirs) {
          if (Math.abs(d.ux) > Math.abs(d.uy)) {
            if (d.ux > 0) hasE = true; else hasW = true;
          } else {
            if (d.uy > 0) hasS = true; else hasN = true;
          }
        }
        // road.t_junction в атласе = W+E+S (отсутствует N при угле 0)
        let rot = 0;
        if (!hasE) rot = Math.PI / 2;
        else if (!hasS) rot = Math.PI;
        else if (!hasW) rot = -Math.PI / 2;
        joints.push({
          key: 'road.t_junction',
          cx,
          cy,
          angle: rot,
          size: rs.frameSize
        });
        nodeKind.set(key, 't_junction');
      } else {
        joints.push({
          key: 'road.crossroads',
          cx,
          cy,
          angle: 0,
          size: rs.frameSize
        });
        nodeKind.set(key, 'crossroads');
      }
    } else if (deg >= 4) {
      joints.push({
        key: 'road.crossroads',
        cx,
        cy,
        angle: 0,
        size: rs.frameSize
      });
      nodeKind.set(key, 'crossroads');
    }
  }

  for (const s of plainSegs) {
    let trimA = 0;
    let trimB = 0;
    if (s.partialEnd !== 'start') {
      const kA = nodeKind.get(`${s.x1},${s.y1}`);
      if (continuousTurns && kA === 'continuous_turn') {
        trimA = -turnExtension;
      } else if (!s.isDiag && (kA === 'corner_90' || kA === 't_junction' || kA === 'dead_end')) {
        trimA = rs.trimCornerEnd;
      } else if (s.isDiag && kA === 'corner_diag') {
        trimA = rs.trimDiagHub;
      } else if (!s.isDiag && kA === 'bridge_join') {
        trimA = rs.bridgeJoinInset;
      }
    }
    if (s.partialEnd !== 'end') {
      const kB = nodeKind.get(`${s.x2},${s.y2}`);
      if (continuousTurns && kB === 'continuous_turn') {
        trimB = -turnExtension;
      } else if (!s.isDiag && (kB === 'corner_90' || kB === 't_junction' || kB === 'dead_end')) {
        trimB = rs.trimCornerEnd;
      } else if (s.isDiag && kB === 'corner_diag') {
        trimB = rs.trimDiagHub;
      } else if (!s.isDiag && kB === 'bridge_join') {
        trimB = rs.bridgeJoinInset;
      }
    }

    const drawLen = s.len - trimA - trimB;
    if (!(drawLen > 0.04)) continue;
    const ax = s.sx1 + s.ux * trimA;
    const ay = s.sy1 + s.uy * trimA;
    const bx = s.sx2 - s.ux * trimB;
    const by = s.sy2 - s.uy * trimB;
    spans.push({
      key: s.isDiag ? 'road.diagonal' : 'road.straight_mid',
      cx: (ax + bx) * 0.5 + 0.5,
      cy: (ay + by) * 0.5 + 0.5,
      angle: s.angle,
      drawW: drawLen,
      drawH: s.isDiag ? rs.diagHeight : rs.straightHeight
    });
  }

  if (Array.isArray(plazaCells)) {
    for (const p of plazaCells) {
      if (p && Number.isFinite(p.x) && Number.isFinite(p.y)) {
        plazas.push({ key: 'road.crossroads', cx: p.x + 1, cy: p.y + 1, size: rs.plazaSize });
      }
    }
  }

  return { spans, joints, plazas };
}

/**
 * Строит чистый план модульных тайлов прибрежных настилов (public/assets/atlas/shorewalks.png).
 * Разделяет straight_mid, diagonal, corner_90, junction_hub, dead_end, road_join и bridge_join.
 * @param {Array<{ kind: 'bridge' | 'shorewalk', x1: number, y1: number, x2: number, y2: number, angle: number, length: number, mode: 'full' | 'start' | 'end' }>} decks
 * @param {Array<{ x1: number, y1: number, x2: number, y2: number, length: number }>} [segments]
 */
export function selectShorewalkTilePlan(decks, segments = []) {
  /** @type {Array<{ key: 'shorewalk.straight_mid' | 'shorewalk.diagonal', cx: number, cy: number, angle: number, drawW: number, drawH: number }>} */
  const spans = [];
  /** @type {Array<{ key: 'shorewalk.corner_90' | 'shorewalk.junction_hub' | 'shorewalk.dead_end' | 'shorewalk.road_join' | 'shorewalk.bridge_join', cx: number, cy: number, angle: number, size: number }>} */
  const joints = [];

  if (!Array.isArray(decks) || decks.length === 0) {
    return { spans, joints };
  }

  const deckKey = (x1, y1, x2, y2) => (x1 < x2 || (x1 === x2 && y1 <= y2))
    ? `${x1},${y1}:${x2},${y2}`
    : `${x2},${y2}:${x1},${y1}`;

  /** @type {Set<string>} */
  const fullDeckKeys = new Set();
  /** @type {Set<string>} */
  const bridgeNodes = new Set();
  /** @type {Map<string, { nx: number, ny: number, dirs: Array<{ ux: number, uy: number, isDiag: boolean, isPartialFree: boolean }> }>} */
  const swNodes = new Map();
  const pushSwNode = (nx, ny, ux, uy, isDiag, isPartialFree) => {
    const k = `${nx},${ny}`;
    let entry = swNodes.get(k);
    if (!entry) {
      entry = { nx, ny, dirs: [] };
      swNodes.set(k, entry);
    }
    entry.dirs.push({ ux, uy, isDiag, isPartialFree });
  };

  for (const d of decks) {
    if (!d) continue;
    if (d.kind === 'bridge') {
      fullDeckKeys.add(deckKey(d.x1, d.y1, d.x2, d.y2));
      bridgeNodes.add(`${d.x1},${d.y1}`);
      bridgeNodes.add(`${d.x2},${d.y2}`);
      continue;
    }
    if (d.kind !== 'shorewalk') continue;
    if (d.mode === 'full') fullDeckKeys.add(deckKey(d.x1, d.y1, d.x2, d.y2));

    const dx = d.x2 - d.x1;
    const dy = d.y2 - d.y1;
    const len = d.length > 0 ? d.length : Math.hypot(dx, dy);
    if (!(len > 0)) continue;
    const ux = dx / len;
    const uy = dy / len;
    const angle = Number.isFinite(d.angle) ? d.angle : Math.atan2(dy, dx);
    const isDiag = d.x1 !== d.x2 && d.y1 !== d.y2;

    let sx1 = d.x1;
    let sy1 = d.y1;
    let sx2 = d.x2;
    let sy2 = d.y2;
    if (d.mode === 'start') {
      sx2 = d.x1 + dx * 0.52;
      sy2 = d.y1 + dy * 0.52;
    } else if (d.mode === 'end') {
      sx1 = d.x1 + dx * 0.48;
      sy1 = d.y1 + dy * 0.48;
    }
    const drawLen = Math.hypot(sx2 - sx1, sy2 - sy1);
    if (drawLen > 0.04) {
      spans.push({
        key: isDiag ? 'shorewalk.diagonal' : 'shorewalk.straight_mid',
        cx: (sx1 + sx2) * 0.5 + 0.5,
        cy: (sy1 + sy2) * 0.5 + 0.5,
        angle,
        drawW: drawLen,
        drawH: isDiag ? SHOREWALK_TILE_STYLE.diagHeight : SHOREWALK_TILE_STYLE.straightHeight
      });
    }

    pushSwNode(d.x1, d.y1, ux, uy, isDiag, d.mode === 'end');
    pushSwNode(d.x2, d.y2, -ux, -uy, isDiag, d.mode === 'start');
  }

  /** @type {Set<string>} */
  const plainRoadNodes = new Set();
  if (Array.isArray(segments)) {
    for (const s of segments) {
      if (!s) continue;
      if (fullDeckKeys.has(deckKey(s.x1, s.y1, s.x2, s.y2))) continue;
      plainRoadNodes.add(`${s.x1},${s.y1}`);
      plainRoadNodes.add(`${s.x2},${s.y2}`);
    }
  }

  const ss = SHOREWALK_TILE_STYLE;
  for (const [key, node] of swNodes) {
    const cx = node.nx + 0.5;
    const cy = node.ny + 0.5;
    const deg = node.dirs.length;
    const touchesBridge = bridgeNodes.has(key);
    const touchesPlainRoad = plainRoadNodes.has(key);

    if (touchesBridge) {
      joints.push({
        key: 'shorewalk.bridge_join',
        cx,
        cy,
        angle: 0,
        size: ss.hubSize
      });
      continue;
    }

    if (deg === 1) {
      const dir = node.dirs[0];
      if (dir.isPartialFree) continue;
      joints.push({
        key: touchesPlainRoad ? 'shorewalk.road_join' : 'shorewalk.dead_end',
        cx,
        cy,
        angle: Math.atan2(-dir.uy, -dir.ux),
        size: ss.frameSize
      });
    } else if (deg === 2) {
      const [d0, d1] = node.dirs;
      const dot = d0.ux * d1.ux + d0.uy * d1.uy;
      if (dot < -0.95) {
        continue;
      }
      if (!d0.isDiag && !d1.isDiag && Math.abs(dot) <= 0.15) {
        const sx = (d0.ux + d1.ux) >= 0 ? 1 : -1;
        const sy = (d0.uy + d1.uy) >= 0 ? 1 : -1;
        // shorewalk.corner_90 в атласе соединяет W (-1,0) и S (0,+1) при угле 0
        let rot = 0;
        if (sx < 0 && sy < 0) rot = Math.PI / 2;
        else if (sx > 0 && sy < 0) rot = Math.PI;
        else if (sx > 0 && sy > 0) rot = -Math.PI / 2;
        joints.push({
          key: 'shorewalk.corner_90',
          cx,
          cy,
          angle: rot,
          size: ss.frameSize
        });
      } else {
        joints.push({
          key: 'shorewalk.junction_hub',
          cx,
          cy,
          angle: 0,
          size: ss.hubSize
        });
      }
    } else if (deg >= 3) {
      joints.push({
        key: 'shorewalk.junction_hub',
        cx,
        cy,
        angle: 0,
        size: ss.hubSize
      });
    }
  }

  return { spans, joints };
}

export class AdventureView {
  /** @param {HTMLCanvasElement} canvas @param {() => any} getState */
  constructor(canvas, getState) {
    this.cv = canvas; this.ctx = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d'));
    this.getState = getState; this.tile = 48; this.cam = { x: 0, y: 0 };
    this.path = null; this.reach = 0; this.dirty = true; this.w = 0; this.h = 0; this.dpr = 1;
    /** @type {1 | -1} */
    this.heroFacing = 1;
    this.heroMoving = false;
    /** @type {{type: 'hero'|'town', id: string} | null} */
    this.selection = null;
    this.animTime = 0;
    this.lastAmbientTick = 0;
    this.reducedMotion = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    // Use the approved connected-polyline road and bridge renderer in the actual game,
    // not only in the temporary bridge diagnostic view.
    this._roadWidthScale = ROAD_RENDER_DEFAULTS.widthScale;
    this._continuousRoadTurns = ROAD_RENDER_DEFAULTS.continuousTurns;
    this.debugTap = typeof location === 'object' && new URLSearchParams(location.search).get('debug') === '1';
    /** @type {{ sx: number, sy: number, tx: number, ty: number, until: number } | null} */
    this.debugMarker = null;
    this._rafId = 0;
    this._ambientTimer = 0;
    this._ambientDue = false;
    this._hasAmbientAnim = false;
    this._destroyed = false;
    /** @type {(() => void) | null} */
    this._onVisibilityChange = null;
    /** @type {(() => void) | null} */
    this._unbindCv = null;
    /** @type {ResizeObserver | null} */
    this._ro = null;
    /** @type {any} */
    this._perf = null;
    /** @type {((stats: any) => void) | null} */
    this._bridgeDiagListener = null;
    /** @type {any} */
    this._lastBridgeDiagStats = null;
    this._terrainCacheMap = null;
    this._terrainCacheTerrain = null;
    this._terrainCacheW = 0;
    this._terrainCacheH = 0;
    /** @type {Map<number, { sig: number, shoreState: 'water'|'land'|'mixed', shoreLandPolys: Array<Array<[number, number]>>, shoreLandPath: Path2D | null, shorePath: Path2D | null, layers: Array<any> }>} */
    this._terrainTransitionCache = new Map();
    /** @type {Map<number, { bits: number, curves: ReadonlyArray<any> }>} */
    this._shoreVertexCache = new Map();
    this._snowTintCache = createTintedTileCache(8);
    /** @type {Array<{x:number, y:number, text:string, color:string, start:number, duration:number}>} */
    this.popups = [];
    this.onTap = (/** @type {number} */ _x, /** @type {number} */ _y) => {};
    this.onPan = () => {};
    this._onFrame = (/** @type {number} */ now = performance.now()) => {
      this._rafId = 0;
      if (this._perf) this._perf.recordRafExecuted();
      if (this.isHidden()) {
        this.cancelScheduledFrame();
        return;
      }
      if (this.debugMarker && now >= this.debugMarker.until) {
        this.debugMarker = null;
        this.dirty = true;
      }
      const hasPopups = this.popups.length > 0;
      const hasActive = hasPopups || this.heroMoving;
      const shouldAdvanceAnim = !this.reducedMotion && (
        hasActive || this._ambientDue || (this._hasAmbientAnim && now - this.lastAmbientTick >= AMBIENT_ANIM_INTERVAL_MS)
      );
      if (shouldAdvanceAnim) {
        this.animTime = now * 0.004;
        this.lastAmbientTick = now;
        this.dirty = true;
      }
      this._ambientDue = false;
      if (hasPopups && !this.dirty) {
        // Проверяем/очищаем истёкшие popups без лишнего кадра даже при reducedMotion
        for (let i = 0; i < this.popups.length; i++) {
          if (now - this.popups[i].start >= this.popups[i].duration) {
            this.dirty = true;
            break;
          }
        }
      }
      if (this.dirty) {
        this.dirty = false;
        this.draw(now);
      }
      this.scheduleFrame(now);
    };
    this.bind(); this.resize(); this.observeResize();
  }
  isHidden() {
    return this._destroyed
      || !this.cv
      || this.cv.hidden === true
      || isDocumentHidden()
      || this.w <= 0
      || this.h <= 0
      || (typeof this.cv.clientWidth === 'number' && this.cv.clientWidth <= 0)
      || (typeof this.cv.clientHeight === 'number' && this.cv.clientHeight <= 0);
  }
  cancelScheduledFrame() {
    if (this._rafId) {
      if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(this._rafId);
      this._rafId = 0;
    }
    if (this._ambientTimer) {
      clearTimeout(this._ambientTimer);
      this._ambientTimer = 0;
    }
  }
  scheduleFrame(now = performance.now()) {
    if (this.isHidden()) {
      this.cancelScheduledFrame();
      return;
    }
    const markerExpired = this.debugMarker !== null && now >= this.debugMarker.until;
    let popupExpired = false;
    let earliestPopupExpiry = Infinity;
    for (let i = 0; i < this.popups.length; i++) {
      const exp = this.popups[i].start + this.popups[i].duration;
      if (now >= exp) {
        popupExpired = true;
        break;
      }
      if (exp < earliestPopupExpiry) earliestPopupExpiry = exp;
    }
    const hasActive = !this.reducedMotion && (this.popups.length > 0 || this.heroMoving);
    const needsImmediate = this.dirty || hasActive || this._ambientDue || markerExpired || popupExpired;
    if (needsImmediate) {
      if (this._ambientTimer) {
        clearTimeout(this._ambientTimer);
        this._ambientTimer = 0;
      }
      if (!this._rafId && typeof requestAnimationFrame === 'function') {
        if (this._perf) this._perf.recordRafRequest();
        this._rafId = requestAnimationFrame(this._onFrame);
      }
      return;
    }

    let nextWaitMs = Infinity;
    if (this.debugMarker !== null && now < this.debugMarker.until) {
      nextWaitMs = Math.min(nextWaitMs, Math.max(16, this.debugMarker.until - now));
    }
    if (this.reducedMotion && earliestPopupExpiry < Infinity) {
      nextWaitMs = Math.min(nextWaitMs, Math.max(16, earliestPopupExpiry - now));
    }
    if (!this.reducedMotion && this._hasAmbientAnim) {
      const elapsed = this.lastAmbientTick > 0 ? Math.max(0, now - this.lastAmbientTick) : 0;
      nextWaitMs = Math.min(nextWaitMs, Math.max(16, AMBIENT_ANIM_INTERVAL_MS - elapsed));
    }
    if (nextWaitMs < Infinity && !this._rafId && !this._ambientTimer) {
      this._ambientTimer = setTimeout(() => {
        this._ambientTimer = 0;
        if (this._perf) this._perf.recordAmbientCallback();
        if (this.isHidden()) return;
        if (!this.reducedMotion && this._hasAmbientAnim) {
          this._ambientDue = true;
        }
        this.dirty = true;
        this.scheduleFrame();
      }, nextWaitMs);
    }
  }
  /** @param {any} monitor */
  attachPerf(monitor) {
    this._perf = monitor || null;
    if (monitor) setPerfHook(monitor);
    else if (_perfHook) setPerfHook(null);
  }
  requestFrame() {
    this.dirty = true;
    this.scheduleFrame();
  }
  suspend() {
    this.cancelScheduledFrame();
  }
  resume() {
    if (this._destroyed) return;
    this.dirty = true;
    this.scheduleFrame();
  }
  observeResize() {
    if (typeof ResizeObserver !== 'function') return;
    this._ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (!rect || rect.width <= 0 || rect.height <= 0 || this.cv.hidden || this._destroyed || isDocumentHidden()) return;
      this.resize();
    });
    this._ro.observe(this.cv);
  }
  destroy() {
    this._destroyed = true;
    this._ambientDue = false;
    this.cancelScheduledFrame();
    if (this._perf) {
      if (_perfHook === this._perf) setPerfHook(null);
      this._perf = null;
    }
    if (this._unbindCv) {
      this._unbindCv();
      this._unbindCv = null;
    }
    if (this._onVisibilityChange && typeof document === 'object' && document !== null && typeof document.removeEventListener === 'function') {
      document.removeEventListener('visibilitychange', this._onVisibilityChange);
      this._onVisibilityChange = null;
    }
    if (this._ro) {
      this._ro.disconnect();
      this._ro = null;
    }
    this.invalidateTerrainCache();
    if (this._snowTintCache) this._snowTintCache.clear();
  }
  invalidateTerrainCache() {
    this._terrainCacheMap = null;
    this._terrainCacheTerrain = null;
    this._terrainCacheW = 0;
    this._terrainCacheH = 0;
    this._terrainTransitionCache.clear();
    this._shoreVertexCache.clear();
  }
  /** @param {any} m @param {number} vx @param {number} vy */
  getDualVertexCurves(m, vx, vy) {
    if (!isMapValid(m)) return EMPTY_CURVES;
    if (!Number.isInteger(vx) || !Number.isInteger(vy) || vx < 0 || vy < 0 || vx > m.width || vy > m.height) {
      return computeDualVertexCurves(m, vx, vy);
    }
    ensureTerrainCacheMap(this, m);
    const idx = vy * (m.width + 1) + vx;
    const bits = dualVertexBits(m, vx, vy);
    let entry = this._shoreVertexCache.get(idx);
    if (!entry || entry.bits !== bits) {
      if (_perfHook) {
        const t0 = performance.now();
        entry = { bits, curves: computeDualVertexCurvesFromBits(vx, vy, bits) };
        _perfHook.recordShoreVertex(performance.now() - t0);
      } else {
        entry = { bits, curves: computeDualVertexCurvesFromBits(vx, vy, bits) };
      }
      this._shoreVertexCache.set(idx, entry);
    }
    return entry.curves;
  }
  /** @param {any} m @param {number} x @param {number} y @param {any} [PathCtor] */
  getCellTransitions(m, x, y, PathCtor = globalThis.Path2D) {
    if (!isMapValid(m) || !Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0 || x >= m.width || y >= m.height) {
      return computeCellTransitions(m, x, y, PathCtor);
    }
    ensureTerrainCacheMap(this, m);
    const idx = y * m.width + x;
    const sig = cellNeighborhoodSig(m, x, y);
    let entry = this._terrainTransitionCache.get(idx);
    if (!entry || entry.sig !== sig) {
      entry = computeCellTransitions(m, x, y, PathCtor);
      this._terrainTransitionCache.set(idx, entry);
      if (_perfHook) _perfHook.recordTransitionCache(false, 0);
    } else if (_perfHook) {
      _perfHook.recordTransitionCache(true, 0);
    }
    return entry;
  }
  getZoomBounds() {
    const m = this.getState().map;
    const minByScreen = (this.w > 0 && this.h > 0)
      ? Math.max(this.w / m.width, this.h / m.height)
      : 28;
    const minTile = Math.max(24, minByScreen);
    const maxTile = Math.max(108, minTile * 2.4);
    return { minTile, maxTile };
  }
  resize() {
    if (this._destroyed) return;
    const w = this.cv.clientWidth;
    const h = this.cv.clientHeight;
    if (w <= 0 || h <= 0) {
      this.dirty = true;
      this.cancelScheduledFrame();
      return;
    }

    // Сохраняем мировую точку центра экрана до изменения размеров
    const hadSize = this.w > 0 && this.h > 0 && this.tile > 0;
    const worldCenterX = hadSize ? (this.cam.x + this.w / 2) / this.tile : 0;
    const worldCenterY = hadSize ? (this.cam.y + this.h / 2) / this.tile : 0;

    this.dpr = window.devicePixelRatio || 1;
    this.w = w; this.h = h;
    const bufW = Math.round(w * this.dpr);
    const bufH = Math.round(h * this.dpr);
    if (this.cv.width !== bufW) this.cv.width = bufW;
    if (this.cv.height !== bufH) this.cv.height = bufH;

    const { minTile, maxTile } = this.getZoomBounds();
    this.tile = Math.max(minTile, Math.min(maxTile, this.tile));
    if (hadSize) {
      this.cam.x = worldCenterX * this.tile - this.w / 2;
      this.cam.y = worldCenterY * this.tile - this.h / 2;
    }
    this.clamp();
    this.requestFrame();
  }
  clamp() {
    const m = this.getState().map, ww = m.width * this.tile, wh = m.height * this.tile;
    this.cam.x = ww <= this.w ? -(this.w - ww) / 2 : Math.max(0, Math.min(ww - this.w, this.cam.x));
    this.cam.y = wh <= this.h ? -(this.h - wh) / 2 : Math.max(0, Math.min(wh - this.h, this.cam.y));
  }
  /** @param {number} newTile @param {number} mx @param {number} my */
  setZoomAt(newTile, mx, my) {
    const { minTile, maxTile } = this.getZoomBounds();
    const clamped = Math.max(minTile, Math.min(maxTile, newTile));
    if (Math.abs(clamped - this.tile) < 0.05) return;
    const worldX = (this.cam.x + mx) / this.tile;
    const worldY = (this.cam.y + my) / this.tile;
    this.tile = clamped;
    this.cam.x = worldX * clamped - mx;
    this.cam.y = worldY * clamped - my;
    this.clamp();
    this.requestFrame();
  }
  /** @param {number} tx @param {number} ty */
  clampedCamFor(tx, ty) {
    const m = this.getState().map, ww = m.width * this.tile, wh = m.height * this.tile;
    const rawX = (tx + 0.5) * this.tile - this.w / 2;
    const rawY = (ty + 0.5) * this.tile - this.h / 2;
    return {
      x: ww <= this.w ? -(this.w - ww) / 2 : Math.max(0, Math.min(ww - this.w, rawX)),
      y: wh <= this.h ? -(this.h - wh) / 2 : Math.max(0, Math.min(wh - this.h, rawY))
    };
  }
  centerOn(tx, ty) {
    const t = this.clampedCamFor(tx, ty);
    this.cam.x = t.x; this.cam.y = t.y;
    this.requestFrame();
  }
  /** @param {number} tx @param {number} ty @param {number} [tol] */
  isCenteredOn(tx, ty, tol = 20) {
    const t = this.clampedCamFor(tx, ty);
    return Math.hypot(this.cam.x - t.x, this.cam.y - t.y) <= tol;
  }
  /** @param {{type: 'hero'|'town', id: string} | null} sel */
  setSelection(sel) { this.selection = sel; this.requestFrame(); }
  setPath(path, reach) { this.path = path; this.reach = reach; this.requestFrame(); }
  /** @param {number} dx */
  setHeroFacing(dx) {
    if (dx < 0) this.heroFacing = -1;
    else if (dx > 0) this.heroFacing = 1;
    this.requestFrame();
  }
  /** @param {boolean} active */
  setHeroMoving(active) { this.heroMoving = active; this.requestFrame(); }
  /** @param {number} tx @param {number} ty @param {string} text @param {string} [color] */
  addPopup(tx, ty, text, color = '#facc15') {
    this.popups.push({ x: tx, y: ty, text, color, start: performance.now(), duration: 1500 });
    this.requestFrame();
  }
  bind() {
    const cv = this.cv; cv.style.touchAction = 'none';
    /** @type {Map<number, {x:number, y:number}>} */
    const pointers = new Map();
    /** @type {null | {x:number,y:number,cx:number,cy:number}} */
    let down = null;
    let drag = false;
    let pinching = false;
    let lastPinchDist = 0;

    const onPointerDown = (/** @type {PointerEvent} */ e) => {
      try { cv.setPointerCapture(e.pointerId); } catch {}
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 1) {
        drag = false;
        pinching = false;
        lastPinchDist = 0;
        down = { x: e.clientX, y: e.clientY, cx: this.cam.x, cy: this.cam.y };
      } else if (pointers.size >= 2) {
        pinching = true;
        drag = true;
        down = null;
        const pts = [...pointers.values()];
        lastPinchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      }
    };
    cv.addEventListener('pointerdown', onPointerDown);

    const onPointerMove = (/** @type {PointerEvent} */ e) => {
      if (!pointers.has(e.pointerId)) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size >= 2) {
        const pts = [...pointers.values()];
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        if (lastPinchDist > 4 && dist > 4) {
          const r = cv.getBoundingClientRect();
          if (r.width > 0 && r.height > 0) {
            const mx = ((pts[0].x + pts[1].x) / 2 - r.left) * (this.w / r.width);
            const my = ((pts[0].y + pts[1].y) / 2 - r.top) * (this.h / r.height);
            this.setZoomAt(this.tile * (dist / lastPinchDist), mx, my);
          }
        }
        lastPinchDist = dist;
        this.onPan();
        return;
      }
      if (!down) return;
      const dx = e.clientX - down.x, dy = e.clientY - down.y;
      if (!drag && Math.hypot(dx, dy) > 8) {
        drag = true;
        this.onPan();
      }
      if (drag) { this.cam.x = down.cx - dx; this.cam.y = down.cy - dy; this.clamp(); this.requestFrame(); }
    };
    cv.addEventListener('pointermove', onPointerMove);

    const onEnd = (/** @type {PointerEvent} */ e) => {
      const wasTap = e.type === 'pointerup' && !drag && !pinching && pointers.size === 1 && !!down;
      pointers.delete(e.pointerId);
      if (pointers.size === 0) {
        down = null;
        drag = false;
        pinching = false;
        lastPinchDist = 0;
      } else if (pointers.size === 1) {
        const [rem] = pointers.values();
        down = { x: rem.x, y: rem.y, cx: this.cam.x, cy: this.cam.y };
        drag = true;
        lastPinchDist = 0;
      }
      if (wasTap) {
        const r = cv.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) return;
        const sx = (e.clientX - r.left) * (this.w / r.width);
        const sy = (e.clientY - r.top) * (this.h / r.height);
        const tx = Math.floor((sx + this.cam.x) / this.tile);
        const ty = Math.floor((sy + this.cam.y) / this.tile);
        if (this.debugTap) {
          this.debugMarker = { sx, sy, tx, ty, until: performance.now() + 600 };
          this.requestFrame();
        }
        const m = this.getState().map;
        if (tx >= 0 && ty >= 0 && tx < m.width && ty < m.height) this.onTap(tx, ty);
      }
    };
    cv.addEventListener('pointerup', onEnd);
    cv.addEventListener('pointercancel', onEnd);

    const onWheel = (/** @type {WheelEvent} */ e) => {
      e.preventDefault();
      const r = cv.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return;
      const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
      const mx = (e.clientX - r.left) * (this.w / r.width);
      const my = (e.clientY - r.top) * (this.h / r.height);
      this.setZoomAt(this.tile * factor, mx, my);
      this.onPan();
    };
    cv.addEventListener('wheel', onWheel, { passive: false });

    this._unbindCv = () => {
      if (typeof cv.removeEventListener !== 'function') return;
      cv.removeEventListener('pointerdown', onPointerDown);
      cv.removeEventListener('pointermove', onPointerMove);
      cv.removeEventListener('pointerup', onEnd);
      cv.removeEventListener('pointercancel', onEnd);
      cv.removeEventListener('wheel', onWheel);
    };

    if (!this._onVisibilityChange && typeof document === 'object' && document !== null && typeof document.addEventListener === 'function') {
      this._onVisibilityChange = () => {
        if (isDocumentHidden()) {
          this.cancelScheduledFrame();
        } else if (!this._destroyed && !this.cv?.hidden && this.w > 0 && this.h > 0) {
          this.resume();
        }
      };
      document.addEventListener('visibilitychange', this._onVisibilityChange);
    }
  }

  /**
   * Рисует базовую поверхность биома (атлас или процедурный fallback + локальное снятие пересвета снега).
   * @param {CanvasRenderingContext2D} c
   * @param {number} tid @param {number} x @param {number} y
   * @param {number} px @param {number} py @param {number} T
   * @param {number} [variant]
   * @param {any} [tileCtx]
   * @returns {boolean}
   */
  drawBiomeBase(c, tid, x, y, px, py, T, variant = getTerrainVariant(x, y), tileCtx = null) {
    const tdef = TERRAIN[tid] ?? TERRAIN[0];
    const safeTid = tdef.id;
    const v = variant & 3;
    const h = tileHash(x, y);
    const s = T / 48;

    let snowTinted = false;
    let tileDrawnFromAtlas = false;
    if (tid === 3 && tileCtx && typeof tileCtx.drawSnowTinted === 'function') {
      snowTinted = tileCtx.drawSnowTinted(c, v, px, py, T + 0.6, T + 0.6);
      tileDrawnFromAtlas = snowTinted;
    }
    if (!tileDrawnFromAtlas) {
      tileDrawnFromAtlas = tileCtx
        ? tileCtx.drawBiome(c, safeTid, v, px, py, T + 0.6, T + 0.6)
        : (drawTileAsset(c, TERRAIN_TILE_KEYS[safeTid][v], px, py, T + 0.6, T + 0.6)
          || drawTileAsset(c, TERRAIN_FALLBACK_KEYS[safeTid], px, py, T + 0.6, T + 0.6));
    }

    if (!tileDrawnFromAtlas) {
      c.fillStyle = TERRAIN_COLORS[safeTid];
      c.fillRect(px, py, T + 0.8, T + 0.8);
      if (tid === 0) {
        c.fillStyle = (h & 1) ? 'rgba(130, 195, 85, 0.16)' : 'rgba(20, 45, 15, 0.12)';
        c.beginPath();
        c.arc(px + (10 + (h % 28)) * s, py + (12 + ((h >> 4) % 24)) * s, (7 + (h % 5)) * s, 0, Math.PI * 2);
        c.fill();
        c.strokeStyle = 'rgba(24, 58, 16, 0.45)';
        c.lineWidth = Math.max(1, 1.2 * s);
        const gx = px + (10 + ((h >> 8) % 26)) * s;
        const gy = py + (16 + ((h >> 12) % 24)) * s;
        c.beginPath();
        c.moveTo(gx, gy); c.lineTo(gx - 2.5 * s, gy - 5 * s);
        c.moveTo(gx, gy); c.lineTo(gx + 0.5 * s, gy - 6 * s);
        c.moveTo(gx, gy); c.lineTo(gx + 3 * s, gy - 4.5 * s);
        c.stroke();
        if ((h % 5) === 0) {
          c.fillStyle = (h % 10 === 0) ? '#fde047' : '#f8fafc';
          c.beginPath();
          c.arc(px + (12 + ((h >> 16) % 24)) * s, py + (10 + ((h >> 20) % 24)) * s, 1.7 * s, 0, Math.PI * 2);
          c.fill();
        }
      } else if (tid === 1) {
        c.fillStyle = 'rgba(48, 32, 16, 0.22)';
        c.beginPath();
        c.ellipse(px + (12 + (h % 24)) * s, py + (14 + ((h >> 5) % 22)) * s, 5 * s, 3 * s, 0.3, 0, Math.PI * 2);
        c.fill();
        c.fillStyle = 'rgba(180, 145, 100, 0.28)';
        c.fillRect(px + (8 + ((h >> 9) % 28)) * s, py + (10 + ((h >> 14) % 26)) * s, 3 * s, 2.5 * s);
      } else if (tid === 2) {
        c.strokeStyle = 'rgba(150, 114, 48, 0.35)';
        c.lineWidth = 1.4 * s;
        const dy = py + (14 + (h % 18)) * s;
        c.beginPath();
        c.moveTo(px + 4 * s, dy);
        c.quadraticCurveTo(px + T * 0.5, dy - 5 * s, px + T - 4 * s, dy + 2 * s);
        c.stroke();
        c.fillStyle = 'rgba(255, 244, 200, 0.22)';
        c.beginPath(); c.arc(px + (16 + (h % 16)) * s, py + (32 + ((h >> 6) % 8)) * s, 2 * s, 0, Math.PI * 2); c.fill();
      } else if (tid === 3) {
        c.fillStyle = 'rgba(255, 255, 255, 0.35)';
        c.beginPath();
        c.ellipse(px + (18 + (h % 14)) * s, py + (22 + ((h >> 4) % 12)) * s, 11 * s, 4 * s, -0.2, 0, Math.PI * 2);
        c.fill();
        c.strokeStyle = 'rgba(120, 165, 195, 0.45)';
        c.lineWidth = 1.1 * s;
        const sx = px + (10 + ((h >> 8) % 26)) * s, sy = py + (10 + ((h >> 13) % 24)) * s;
        c.beginPath(); c.moveTo(sx - 3 * s, sy); c.lineTo(sx + 3 * s, sy); c.moveTo(sx, sy - 3 * s); c.lineTo(sx, sy + 3 * s); c.stroke();
      } else if (tid === 4) {
        c.fillStyle = 'rgba(22, 38, 30, 0.45)';
        c.beginPath();
        c.ellipse(px + (16 + (h % 16)) * s, py + (28 + ((h >> 5) % 10)) * s, 9 * s, 4.5 * s, 0.1, 0, Math.PI * 2);
        c.fill();
        c.strokeStyle = '#657c4b';
        c.lineWidth = 1.4 * s;
        const rx = px + (10 + ((h >> 9) % 24)) * s, ry = py + (20 + ((h >> 14) % 16)) * s;
        c.beginPath(); c.moveTo(rx, ry); c.lineTo(rx - 2 * s, ry - 9 * s); c.moveTo(rx + 3 * s, ry); c.lineTo(rx + 4 * s, ry - 8 * s); c.stroke();
        c.fillStyle = '#5c3a21';
        c.fillRect(rx - 3 * s, ry - 11 * s, 2.2 * s, 4 * s);
      } else if (tid === 5) {
        c.fillStyle = '#685b44';
        c.strokeStyle = '#292218';
        c.lineWidth = 1 * s;
        const vx = px + (14 + (h % 20)) * s, vy = py + (16 + ((h >> 6) % 18)) * s;
        c.beginPath();
        c.moveTo(vx - 5 * s, vy + 3 * s); c.lineTo(vx - 2 * s, vy - 4 * s); c.lineTo(vx + 5 * s, vy - 2 * s); c.lineTo(vx + 6 * s, vy + 4 * s);
        c.closePath(); c.fill(); c.stroke();
      }
    }

    if (tid === 3 && !snowTinted) {
      c.save();
      c.beginPath();
      c.rect(px, py, T + 0.8, T + 0.8);
      c.clip();
      c.globalCompositeOperation = 'multiply';
      c.fillStyle = SNOW_TINT_COLOR;
      c.fillRect(px, py, T + 0.8, T + 0.8);
      c.restore();
    }
    return tileDrawnFromAtlas;
  }

  /**
   * Рисует детализированный тайл ландшафта и плавные переходы (Dual-Grid для воды↔суша, Path2D для суши↔суша).
   * @param {CanvasRenderingContext2D} c
   * @param {any} m
   * @param {number} x @param {number} y @param {number} px @param {number} py @param {number} T
   * @param {any} [tileCtx]
   */
  /**
   * Процедурные природные препятствия поверх базового биома.
   * Силуэты перекрывают соседние клетки, поэтому массивы не выглядят набором квадратных значков.
   */
  /**
   * Рисует природные массивы с вариативными силуэтами и объёмными гранями.
   * Каждый тайл использует стабильный hash, поэтому картинка не мерцает между кадрами.
   */
  drawMapFeatures(c, m, x0, y0, x1, y1, T, cam) {
    if (!Array.isArray(m.features)) return;
    const left = Math.max(0, x0 - 1), top = Math.max(0, y0 - 1);
    const right = Math.min(m.width - 1, x1 + 1), bottom = Math.min(m.height - 1, y1 + 1);

    const drawTree = (cx, baseY, size, variant, snowy) => {
      const half = size * (0.34 + variant * 0.025);
      const top = baseY - size * (0.92 + (variant % 3) * 0.035);
      c.save();
      c.fillStyle = 'rgba(12, 24, 13, 0.28)';
      c.beginPath();
      c.ellipse(cx + size * 0.08, baseY - size * 0.02, half * 1.12, size * 0.12, 0, 0, Math.PI * 2);
      c.fill();

      // Ствол с небольшим расширением у основания.
      c.fillStyle = snowy ? '#665c4d' : '#68472c';
      c.beginPath();
      c.moveTo(cx - size * 0.055, baseY - size * 0.2);
      c.lineTo(cx - size * 0.035, baseY + size * 0.08);
      c.lineTo(cx + size * 0.07, baseY + size * 0.08);
      c.lineTo(cx + size * 0.025, baseY - size * 0.22);
      c.closePath();
      c.fill();

      // Неровный общий силуэт кроны: ветви округлые, а не геометрический треугольник.
      c.fillStyle = snowy ? '#354f59' : '#254b2b';
      c.beginPath();
      c.moveTo(cx, top);
      c.bezierCurveTo(cx - half * 0.12, top + size * 0.16, cx - half * 0.72, baseY - size * 0.62, cx - half * 0.54, baseY - size * 0.49);
      c.bezierCurveTo(cx - half * 1.02, baseY - size * 0.37, cx - half * 0.72, baseY - size * 0.22, cx - half * 0.48, baseY - size * 0.2);
      c.bezierCurveTo(cx - half * 0.7, baseY - size * 0.04, cx - half * 0.25, baseY + size * 0.015, cx, baseY - size * 0.035);
      c.bezierCurveTo(cx + half * 0.34, baseY + size * 0.02, cx + half * 0.75, baseY - size * 0.08, cx + half * 0.48, baseY - size * 0.24);
      c.bezierCurveTo(cx + half * 0.91, baseY - size * 0.36, cx + half * 0.68, baseY - size * 0.5, cx + half * 0.48, baseY - size * 0.53);
      c.bezierCurveTo(cx + half * 0.56, baseY - size * 0.66, cx + half * 0.16, top + size * 0.18, cx, top);
      c.closePath();
      c.fill();

      // Освещённая левая кромка и отдельные ярусы хвои.
      c.fillStyle = snowy ? '#66838a' : (variant % 2 ? '#47713a' : '#4e7c3d');
      c.beginPath();
      c.moveTo(cx, top + size * 0.08);
      c.bezierCurveTo(cx - half * 0.28, top + size * 0.27, cx - half * 0.55, baseY - size * 0.52, cx - half * 0.3, baseY - size * 0.44);
      c.bezierCurveTo(cx - half * 0.58, baseY - size * 0.28, cx - half * 0.2, baseY - size * 0.18, cx + half * 0.02, baseY - size * 0.2);
      c.bezierCurveTo(cx - half * 0.22, baseY - size * 0.05, cx - half * 0.12, baseY - size * 0.015, cx, baseY - size * 0.035);
      c.closePath();
      c.fill();

      c.strokeStyle = snowy ? 'rgba(231, 243, 246, 0.72)' : 'rgba(151, 190, 105, 0.55)';
      c.lineWidth = Math.max(0.7, T * 0.012);
      c.beginPath();
      c.moveTo(cx - half * 0.42, baseY - size * 0.43);
      c.quadraticCurveTo(cx - half * 0.1, baseY - size * 0.5, cx + half * 0.1, baseY - size * 0.59);
      c.moveTo(cx - half * 0.32, baseY - size * 0.25);
      c.quadraticCurveTo(cx - half * 0.02, baseY - size * 0.31, cx + half * 0.28, baseY - size * 0.38);
      c.stroke();

      if (snowy) {
        c.fillStyle = 'rgba(239, 247, 250, 0.92)';
        c.beginPath();
        c.moveTo(cx, top + size * 0.04);
        c.quadraticCurveTo(cx - half * 0.16, top + size * 0.25, cx - half * 0.34, top + size * 0.34);
        c.quadraticCurveTo(cx - half * 0.04, top + size * 0.31, cx + half * 0.15, top + size * 0.25);
        c.closePath();
        c.fill();
        c.beginPath();
        c.moveTo(cx - half * 0.48, baseY - size * 0.48);
        c.quadraticCurveTo(cx - half * 0.18, baseY - size * 0.54, cx + half * 0.12, baseY - size * 0.55);
        c.stroke();
      }
      c.restore();
    };

    const drawMountain = (cx, baseY, width, height, variant, snowy) => {
      const leftX = cx - width * 0.5;
      const rightX = cx + width * 0.5;
      const peakX = cx + width * ((variant % 3) - 1) * 0.09;
      const peakY = baseY - height;
      c.save();
      c.fillStyle = 'rgba(25, 29, 28, 0.3)';
      c.beginPath();
      c.ellipse(cx + width * 0.08, baseY - height * 0.025, width * 0.62, height * 0.16, 0, 0, Math.PI * 2);
      c.fill();

      const rock = snowy ? '#657b83' : '#625f58';
      const rockLight = snowy ? '#91a8ad' : '#918779';
      const rockDark = snowy ? '#354b53' : '#3f4140';
      c.fillStyle = rock;
      c.beginPath();
      c.moveTo(leftX, baseY);
      c.lineTo(cx - width * 0.36, baseY - height * 0.48);
      c.lineTo(cx - width * 0.12, baseY - height * 0.76);
      c.lineTo(peakX, peakY);
      c.lineTo(cx + width * 0.2, baseY - height * 0.68);
      c.lineTo(rightX, baseY - height * 0.12);
      c.quadraticCurveTo(cx + width * 0.24, baseY + height * 0.08, leftX, baseY);
      c.closePath();
      c.fill();

      // Освещённая грань, теневая сторона и скальные уступы.
      c.fillStyle = rockLight;
      c.beginPath();
      c.moveTo(peakX, peakY);
      c.lineTo(cx - width * 0.12, baseY - height * 0.76);
      c.lineTo(cx - width * 0.36, baseY - height * 0.48);
      c.lineTo(cx - width * 0.06, baseY - height * 0.34);
      c.lineTo(cx + width * 0.04, baseY - height * 0.52);
      c.closePath();
      c.fill();

      c.fillStyle = rockDark;
      c.beginPath();
      c.moveTo(peakX, peakY);
      c.lineTo(cx + width * 0.2, baseY - height * 0.68);
      c.lineTo(rightX, baseY - height * 0.12);
      c.lineTo(cx + width * 0.08, baseY - height * 0.24);
      c.closePath();
      c.fill();

      c.strokeStyle = snowy ? 'rgba(225, 239, 243, 0.48)' : 'rgba(190, 176, 151, 0.5)';
      c.lineWidth = Math.max(0.8, T * 0.014);
      c.beginPath();
      c.moveTo(cx - width * 0.28, baseY - height * 0.42);
      c.lineTo(cx - width * 0.08, baseY - height * 0.3);
      c.lineTo(cx + width * 0.02, baseY - height * 0.16);
      c.moveTo(cx + width * 0.22, baseY - height * 0.44);
      c.lineTo(cx + width * 0.13, baseY - height * 0.25);
      c.stroke();

      if (snowy) {
        c.fillStyle = '#eef5f6';
        c.beginPath();
        c.moveTo(peakX, peakY);
        c.lineTo(cx - width * 0.12, baseY - height * 0.76);
        c.lineTo(cx - width * 0.23, baseY - height * 0.55);
        c.lineTo(cx - width * 0.06, baseY - height * 0.6);
        c.lineTo(cx + width * 0.08, baseY - height * 0.58);
        c.lineTo(cx + width * 0.2, baseY - height * 0.68);
        c.closePath();
        c.fill();
      }
      c.restore();
    };

    for (let y = top; y <= bottom; y++) for (let x = left; x <= right; x++) {
      const feature = m.features[y * m.width + x] || 0;
      if (!feature) continue;
      const px = x * T - cam.x, py = y * T - cam.y;
      const hash = tileHash(x + 71, y + 113);
      const variant = hash >>> 3;
      const snowy = feature === 2 || feature === 4;
      c.save();

      if (feature === 1 || feature === 2) {
        // Сплошной лесной массив: общий подлесок и перекрывающиеся кроны,
        // а не отдельные деревья, расставленные по клетке.
        const tone = variant % 3;
        const deep = snowy ? '#344f5a' : ['#183b22', '#1d4325', '#24482a'][tone];
        const mid = snowy ? '#597985' : ['#315b30', '#386333', '#416b35'][tone];
        const light = snowy ? '#91aeb4' : ['#5c8240', '#668b45', '#72934a'][tone];
        c.fillStyle = snowy ? 'rgba(80, 116, 130, .48)' : 'rgba(22, 48, 23, .52)';
        c.beginPath();
        c.ellipse(px + T * .5, py + T * .78, T * .52, T * .22, 0, 0, Math.PI * 2);
        c.fill();
        // Неровный единый внешний контур кроны.
        c.fillStyle = deep;
        c.beginPath();
        c.moveTo(px - T * .04, py + T * .82);
        c.bezierCurveTo(px + T * .02, py + T * .58, px + T * .10, py + T * .48, px + T * .22, py + T * .48);
        c.bezierCurveTo(px + T * .24, py + T * .24, px + T * .43, py + T * .17, px + T * .53, py + T * .36);
        c.bezierCurveTo(px + T * .68, py + T * .19, px + T * .88, py + T * .34, px + T * .84, py + T * .53);
        c.bezierCurveTo(px + T * 1.02, py + T * .57, px + T * 1.01, py + T * .78, px + T * .94, py + T * .86);
        c.closePath(); c.fill();
        // Несколько крупных слившихся ярусов создают глубину чащи.
        c.fillStyle = mid;
        c.beginPath();
        c.moveTo(px + T * .04, py + T * .77);
        c.bezierCurveTo(px + T * .07, py + T * .57, px + T * .20, py + T * .43, px + T * .34, py + T * .48);
        c.bezierCurveTo(px + T * .42, py + T * .25, px + T * .61, py + T * .28, px + T * .65, py + T * .48);
        c.bezierCurveTo(px + T * .79, py + T * .36, px + T * .93, py + T * .52, px + T * .91, py + T * .76);
        c.quadraticCurveTo(px + T * .5, py + T * .96, px + T * .04, py + T * .77);
        c.fill();
        c.fillStyle = light;
        c.globalAlpha = .72;
        c.beginPath();
        c.moveTo(px + T * .16, py + T * .61);
        c.bezierCurveTo(px + T * .20, py + T * .43, px + T * .31, py + T * .37, px + T * .41, py + T * .48);
        c.bezierCurveTo(px + T * .50, py + T * .32, px + T * .62, py + T * .38, px + T * .68, py + T * .55);
        c.bezierCurveTo(px + T * .48, py + T * .48, px + T * .33, py + T * .70, px + T * .16, py + T * .61);
        c.fill();
        c.globalAlpha = 1;
        if (snowy) {
          c.fillStyle = 'rgba(235, 246, 249, .9)';
          c.beginPath();
          c.moveTo(px + T * .22, py + T * .49);
          c.quadraticCurveTo(px + T * .35, py + T * .27, px + T * .49, py + T * .43);
          c.quadraticCurveTo(px + T * .62, py + T * .31, px + T * .75, py + T * .52);
          c.quadraticCurveTo(px + T * .52, py + T * .47, px + T * .39, py + T * .58);
          c.closePath(); c.fill();
        }
      } else if (feature === 3 || feature === 4) {
        // Сплошной горный хребет с общей подошвой и соединёнными склонами.
        const base = py + T * .91;
        const peak = py + T * (.22 + (variant % 4) * .035);
        const ridge = [
          [px - T * .08, base], [px + T * .08, py + T * .60],
          [px + T * .23, py + T * .39], [px + T * .35, py + T * .51],
          [px + T * .53, peak], [px + T * .68, py + T * .48],
          [px + T * .79, py + T * .36], [px + T * .96, py + T * .63],
          [px + T * 1.08, base]
        ];
        c.fillStyle = snowy ? '#425e69' : '#494943';
        c.beginPath(); c.moveTo(ridge[0][0], ridge[0][1]);
        for (let i = 1; i < ridge.length; i++) c.lineTo(ridge[i][0], ridge[i][1]);
        c.closePath(); c.fill();
        // Освещённая сторона и широкие плиты скального массива.
        c.fillStyle = snowy ? '#91a9ae' : '#81796a';
        c.beginPath();
        c.moveTo(px - T * .08, base); c.lineTo(px + T * .23, py + T * .39);
        c.lineTo(px + T * .35, py + T * .51); c.lineTo(px + T * .53, peak);
        c.lineTo(px + T * .48, py + T * .74); c.lineTo(px + T * .30, py + T * .69);
        c.closePath(); c.fill();
        c.fillStyle = snowy ? '#647f88' : '#625e55';
        c.beginPath();
        c.moveTo(px + T * .35, py + T * .51); c.lineTo(px + T * .53, peak);
        c.lineTo(px + T * .68, py + T * .48); c.lineTo(px + T * .79, py + T * .36);
        c.lineTo(px + T * .96, py + T * .63); c.lineTo(px + T * .82, py + T * .78);
        c.lineTo(px + T * .60, py + T * .69); c.closePath(); c.fill();
        c.strokeStyle = snowy ? 'rgba(220, 238, 242, .42)' : 'rgba(205, 191, 166, .38)';
        c.lineWidth = Math.max(1, T * .018);
        c.beginPath();
        c.moveTo(px + T * .08, py + T * .69); c.lineTo(px + T * .23, py + T * .55);
        c.lineTo(px + T * .34, py + T * .67);
        c.moveTo(px + T * .57, py + T * .62); c.lineTo(px + T * .68, py + T * .57);
        c.lineTo(px + T * .78, py + T * .68); c.stroke();
        if (snowy) {
          c.fillStyle = '#edf5f6';
          c.beginPath();
          c.moveTo(px + T * .53, peak); c.lineTo(px + T * .43, py + T * .43);
          c.lineTo(px + T * .50, py + T * .47); c.lineTo(px + T * .57, py + T * .40);
          c.lineTo(px + T * .68, py + T * .48); c.lineTo(px + T * .79, py + T * .36);
          c.lineTo(px + T * .86, py + T * .50); c.lineTo(px + T * .70, py + T * .48);
          c.closePath(); c.fill();
        }
      }
      c.restore();
    }
  }

  drawTerrainTile(c, m, x, y, px, py, T, tileCtx = null) {
    if (!isMapValid(m) || x < 0 || y < 0 || x >= m.width || y >= m.height || !(T > 0)) return;
    const tid = terrainAtClamped(m, x, y);
    const s = T / 48;
    const wallBleedNorm = 0.8 / T;
    const { shoreState, shoreLandPolys, shoreLandPath, layers } = this.getCellTransitions(m, x, y);

    if (tid === 6) {
      const waterDrawn = this.drawBiomeBase(c, 6, x, y, px, py, T, undefined, tileCtx);
      if (shoreState === 'mixed' && shoreLandPolys.length > 0) {
        if (shoreLandPath && layers.length > 0) {
          c.save();
          c.translate(px, py);
          c.scale(T, T);
          clipShoreLandRegion(c, shoreLandPolys, wallBleedNorm);
          c.scale(1 / T, 1 / T);
          c.translate(-px, -py);
          this.drawBiomeBase(c, layers[0].tid, x, y, px, py, T, layers[0].variant, tileCtx);
          if (layers.length > 1) {
            drawTerrainLayersHelper(c, layers, 1, px, py, T, tileCtx);
          }
          c.restore();
        }
      } else if (drawWaterWavesHelper(c, x, y, px, py, s, waterDrawn, shoreState, this.animTime)) {
        if (this && typeof this._hasAmbientAnim === 'boolean') this._hasAmbientAnim = true;
      }
      return;
    }

    if (shoreState === 'mixed' && shoreLandPath) {
      this.drawBiomeBase(c, 6, x, y, px, py, T, undefined, tileCtx);
      c.save();
      c.translate(px, py);
      c.scale(T, T);
      clipShoreLandRegion(c, shoreLandPolys, wallBleedNorm);
      c.scale(1 / T, 1 / T);
      c.translate(-px, -py);
      this.drawBiomeBase(c, tid, x, y, px, py, T, undefined, tileCtx);
      if (layers.length > 0) {
        drawTerrainLayersHelper(c, layers, 0, px, py, T, tileCtx);
      }
      c.restore();
      return;
    }

    this.drawBiomeBase(c, tid, x, y, px, py, T, undefined, tileCtx);
    if (layers.length > 0) {
      drawTerrainLayersHelper(c, layers, 0, px, py, T, tileCtx);
    }
  }

  /**
   * Рисует единую плавную береговую кромку в один проход по двойственной сетке (vx, vy),
   * отсекая полосу строго по водной стороне (без осветления суши и ореола).
   * @param {CanvasRenderingContext2D} c
   * @param {any} m @param {number} x0 @param {number} y0 @param {number} x1 @param {number} y1 @param {number} T @param {any} cam
   */
  drawShorelines(c, m, x0, y0, x1, y1, T, cam) {
    if (!c || !isMapValid(m) || !(T > 0)) return;
    const vxMin = Math.max(0, Math.floor(x0));
    const vxMax = Math.min(m.width, Math.ceil(x1) + 1);
    const vyMin = Math.max(0, Math.floor(y0));
    const vyMax = Math.min(m.height, Math.ceil(y1) + 1);

    if (_perfHook) {
      _perfHook.recordVisibleVertices((vxMax - vxMin + 1) * (vyMax - vyMin + 1));
    }
    const hasVertexCache = !!(this && typeof this.getDualVertexCurves === 'function');
    /** @type {Array<{ vx: number, vy: number, curves: ReadonlyArray<any> }>} */
    const activeVertices = [];
    for (let vy = vyMin; vy <= vyMax; vy++) {
      for (let vx = vxMin; vx <= vxMax; vx++) {
        const curves = hasVertexCache
          ? this.getDualVertexCurves(m, vx, vy)
          : computeDualVertexCurves(m, vx, vy);
        if (curves.length > 0) activeVertices.push({ vx, vy, curves });
      }
    }
    if (activeVertices.length === 0) return;

    const cxMin = Math.max(0, Math.floor(x0) - 1);
    const cxMax = Math.min(m.width - 1, Math.ceil(x1) + 1);
    const cyMin = Math.max(0, Math.floor(y0) - 1);
    const cyMax = Math.min(m.height - 1, Math.ceil(y1) + 1);
    const canPolyClip = typeof c.lineTo === 'function' && typeof c.closePath === 'function';

    c.save();
    c.beginPath();
    c.rect(-cam.x, -cam.y, m.width * T, m.height * T);
    if (canPolyClip) {
      for (let cy = cyMin; cy <= cyMax; cy++) {
        for (let cx = cxMin; cx <= cxMax; cx++) {
          const cell = this?.getCellTransitions
            ? this.getCellTransitions(m, cx, cy)
            : buildCellWaterLandClip(m, cx, cy);
          if (cell.shoreState === 'water' || cell.shoreLandPolys.length === 0) continue;
          for (let p = 0; p < cell.shoreLandPolys.length; p++) {
            const poly = cell.shoreLandPolys[p];
            if (poly.length < 3) continue;
            c.moveTo((cx + poly[0][0]) * T - cam.x, (cy + poly[0][1]) * T - cam.y);
            for (let k = 1; k < poly.length; k++) {
              c.lineTo((cx + poly[k][0]) * T - cam.x, (cy + poly[k][1]) * T - cam.y);
            }
            c.closePath();
          }
        }
      }
      c.clip('evenodd');
    } else {
      c.clip();
    }

    c.beginPath();
    for (let i = 0; i < activeVertices.length; i++) {
      const av = activeVertices[i];
      const bx = av.vx * T - cam.x;
      const by = av.vy * T - cam.y;
      const curves = av.curves;
      for (let k = 0; k < curves.length; k++) {
        const cv = curves[k];
        c.moveTo(bx + cv.p0[0] * T, by + cv.p0[1] * T);
        if (cv.kind === 'Q') {
          c.quadraticCurveTo(bx + cv.p1[0] * T, by + cv.p1[1] * T, bx + cv.p2[0] * T, by + cv.p2[1] * T);
        } else {
          c.bezierCurveTo(
            bx + cv.p1[0] * T, by + cv.p1[1] * T,
            bx + cv.p2[0] * T, by + cv.p2[1] * T,
            bx + cv.p3[0] * T, by + cv.p3[1] * T
          );
        }
      }
    }

    c.lineCap = 'round';
    c.lineJoin = 'round';
    c.strokeStyle = 'rgba(126, 192, 214, 0.28)';
    c.lineWidth = Math.max(1.2, 0.08 * T);
    c.stroke();
    c.strokeStyle = 'rgba(214, 242, 252, 0.24)';
    c.lineWidth = Math.max(0.8, 0.036 * T);
    c.stroke();
    // Все редкие блики собираются в один Canvas path: число stroke не зависит
    // от количества видимых береговых вершин и не создаёт десятки отдельных проходов.
    c.lineCap = 'round';
    c.lineWidth = Math.max(0.65, 0.018 * T);
    c.strokeStyle = 'rgba(224, 246, 250, 0.16)';
    c.beginPath();
    let hasFoamMarks = false;
    for (let i = 0; i < activeVertices.length; i++) {
      const av = activeVertices[i];
      const bx = av.vx * T - cam.x, by = av.vy * T - cam.y;
      for (let k = 0; k < av.curves.length; k++) {
        const mark = computeShoreFoamMark(av.vx, av.vy, k, av.curves[k]);
        if (!mark) continue;
        c.moveTo(bx + mark.x0 * T, by + mark.y0 * T);
        c.lineTo(bx + mark.x1 * T, by + mark.y1 * T);
        hasFoamMarks = true;
      }
    }
    if (hasFoamMarks) c.stroke();
    c.restore();
  }


  /** @param {((stats: any) => void) | null} fn */
  setBridgeDiagListener(fn) {
    this._bridgeDiagListener = typeof fn === 'function' ? fn : null;
    if (!this._bridgeDiagListener) this._lastBridgeDiagStats = null;
  }

  getLastBridgeDiagStats() {
    return this._lastBridgeDiagStats;
  }

  /**
   * Мощёная дорога, прибрежный деревянный настил и капитальные мосты.
   * При готовности атласов roads.png / shorewalks.png / bridges.png рисуются модульными растровыми тайлами;
   * при отсутствии/загрузке любого атласа автоматически работает прежний Canvas2D fallback (C6.2/C5.1).
   * @param {CanvasRenderingContext2D} c
   * @param {any} m @param {number} x0 @param {number} y0 @param {number} x1 @param {number} y1 @param {number} T @param {any} cam
   * @param {{ ready: boolean, drawFrame: (c: CanvasRenderingContext2D, key: string, dx: number, dy: number, dw: number, dh: number) => boolean }} [bridgeCtx]
   * @param {{ ready: boolean, drawFrame: (c: CanvasRenderingContext2D, key: string, dx: number, dy: number, dw: number, dh: number) => boolean }} [roadCtx]
   * @param {{ ready: boolean, drawFrame: (c: CanvasRenderingContext2D, key: string, dx: number, dy: number, dw: number, dh: number) => boolean }} [shorewalkCtx]
   */
  drawRoads(c, m, x0, y0, x1, y1, T, cam, bridgeCtx = undefined, roadCtx = undefined, shorewalkCtx = undefined) {
    const segments = collectRoadSegments(m, x0, y0, x1, y1);
    const plazas = collectRoadPlazas(m, x0, y0, x1, y1);
    const { decks } = collectBridgeDecks(m, x0, y0, x1, y1, segments);
    const diagFn = (this && this._bridgeDiagListener) ? this._bridgeDiagListener : null;
    const rCtx = roadCtx !== undefined ? roadCtx : prepareRoadAtlasFrame();
    const sCtx = shorewalkCtx !== undefined ? shorewalkCtx : prepareShorewalkAtlasFrame();
    const widthScale = Number.isFinite(this?._roadWidthScale) ? Math.max(0.5, Math.min(1, this._roadWidthScale)) : 1;
    const continuousTurns = this?._continuousRoadTurns === true;
    const useModularRoad = !!(rCtx && rCtx.ready && typeof rCtx.drawFrame === 'function') && !continuousTurns;
    const useModularShorewalk = !!(sCtx && sCtx.ready && typeof sCtx.drawFrame === 'function');
    let roadDiagOk = 0;
    const roadDiagCounts = diagFn ? Object.create(null) : null;
    let swDiagOk = 0;
    const swDiagCounts = diagFn ? Object.create(null) : null;
    let bridgeDiagUsed = false;
    let bridgeDiagOk = 0;
    const bridgeDiagCounts = diagFn ? Object.create(null) : null;
    let bridgeSegCount = 0;
    let shorewalkSegCount = 0;
    const traceFlatLines = (arr, ox = 0, oy = 0) => {
      c.beginPath();
      const baseX = ox - cam.x, baseY = oy - cam.y;
      for (let i = 0; i < arr.length; i += 4) {
        c.moveTo(arr[i] * T + baseX, arr[i + 1] * T + baseY);
        c.lineTo(arr[i + 2] * T + baseX, arr[i + 3] * T + baseY);
      }
    };
    // Several visual layers stroke the same road/bridge centerline in one frame.
    // Cache path assembly for this drawRoads call only: scratch arrays are reused and
    // mutated on the next frame, so a longer-lived cache would become stale.
    const connectedPathCache = new WeakMap();
    const getConnectedPaths = arr => {
      let paths = connectedPathCache.get(arr);
      if (!paths) {
        paths = buildConnectedLinePaths(arr);
        connectedPathCache.set(arr, paths);
      }
      return paths;
    };
    const traceConnectedFlatLines = (arr, ox = 0, oy = 0) => {
      c.beginPath();
      const baseX = ox - cam.x, baseY = oy - cam.y;
      for (const path of getConnectedPaths(arr)) {
        c.moveTo(path[0][0] * T + baseX, path[0][1] * T + baseY);
        for (let i = 1; i < path.length; i++) c.lineTo(path[i][0] * T + baseX, path[i][1] * T + baseY);
      }
    };

    c.save();
    try {
      // 1. Грунтовая дорога: модульный атлас roads.png или Canvas2D fallback C6.2
      if (useModularRoad) {
        if (segments.length > 0 || plazas.length > 0) {
          const roadPlan = selectRoadTilePlan(segments, decks, plazas, { continuousTurns, widthScale });
          for (const s of roadPlan.spans) {
            c.save();
            try {
              c.translate(s.cx * T - cam.x, s.cy * T - cam.y);
              if (s.angle !== 0) c.rotate(s.angle);
              const dw = s.drawW * T;
              const dh = s.drawH * T * widthScale;
              if (rCtx.drawFrame(c, s.key, -dw * 0.5, -dh * 0.5, dw, dh) && diagFn) {
                roadDiagOk++;
                roadDiagCounts[s.key] = (roadDiagCounts[s.key] || 0) + 1;
              }
            } finally {
              c.restore();
            }
          }
          for (const p of roadPlan.plazas) {
            c.save();
            try {
              c.translate(p.cx * T - cam.x, p.cy * T - cam.y);
              const sz = p.size * T;
              if (rCtx.drawFrame(c, p.key, -sz * 0.5, -sz * 0.5, sz, sz) && diagFn) {
                roadDiagOk++;
                roadDiagCounts[p.key] = (roadDiagCounts[p.key] || 0) + 1;
              }
            } finally {
              c.restore();
            }
          }
          for (const j of roadPlan.joints) {
            c.save();
            try {
              c.translate(j.cx * T - cam.x, j.cy * T - cam.y);
              if (j.angle !== 0) c.rotate(j.angle);
              c.scale(1, widthScale);
              const sz = j.size * T;
              if (rCtx.drawFrame(c, j.key, -sz * 0.5, -sz * 0.5, sz, sz) && diagFn) {
                roadDiagOk++;
                roadDiagCounts[j.key] = (roadDiagCounts[j.key] || 0) + 1;
              }
            } finally {
              c.restore();
            }
          }
        }
      } else {
        const roadGeom = populateRoadRenderGeometryFlat(segments, decks, _roadFlatScratch);
        if (roadGeom.spans.length > 0 || plazas.length > 0) {
          const rs = ROAD_VISUAL_STYLE;
          c.lineCap = continuousTurns ? 'butt' : 'round';
          c.lineJoin = continuousTurns ? 'miter' : 'round';
          c.miterLimit = 2.5;
          if (roadGeom.spans.length > 0) {
            traceConnectedFlatLines(roadGeom.spans);
            c.strokeStyle = rs.shadowColor;
            c.lineWidth = T * rs.shadowWidth * widthScale;
            c.stroke();

            c.strokeStyle = rs.edgeColor;
            c.lineWidth = T * rs.edgeWidth * widthScale;
            c.stroke();
          }
          // Неровные грунтовые наплывы вдоль обочины (устраняют идеально ровные края)
          if (roadGeom.scuffDark.length > 0) {
            traceFlatLines(roadGeom.scuffDark);
            c.strokeStyle = rs.scuffDarkColor;
            c.lineWidth = T * rs.scuffDarkWidth * widthScale;
            c.stroke();
          }
          if (roadGeom.scuffLight.length > 0) {
            traceFlatLines(roadGeom.scuffLight);
            c.strokeStyle = rs.scuffLightColor;
            c.lineWidth = T * rs.scuffLightWidth * widthScale;
            c.stroke();
          }
          // Основное широкое грунтовое полотно
          if (roadGeom.spans.length > 0) {
            traceConnectedFlatLines(roadGeom.spans);
            c.strokeStyle = rs.deckColor;
            c.lineWidth = T * rs.deckWidth * widthScale;
            c.stroke();
          }
          // 2×2 перекрёстки-площадки: заполняем внутреннюю полость основным грунтовым тоном
          if (plazas.length > 0) {
            c.fillStyle = rs.deckColor;
            for (const p of plazas) {
              c.fillRect(p.x * T + T / 2 - cam.x, p.y * T + T / 2 - cam.y, T, T);
            }
          }
          // Двойные колеи телеги
          if (roadGeom.ruts.length > 0) {
            c.lineCap = 'butt';
            traceFlatLines(roadGeom.ruts);
            c.strokeStyle = rs.rutColor;
            c.lineWidth = Math.max(0.8, T * rs.rutWidth * widthScale);
            c.stroke();
          }
          // Тёплый утоптанный гребень по центру полотна
          if (roadGeom.spans.length > 0) {
            c.lineCap = 'butt';
            c.lineJoin = 'miter';
            traceConnectedFlatLines(roadGeom.spans);
            c.strokeStyle = rs.crownColor;
            c.lineWidth = T * rs.crownWidth * widthScale;
            c.stroke();
          }
          // Фактура мелких камешков / зерна грунта (батчево, без save/restore)
          if (T >= 20) {
            // Субпиксельная круглая галька отключена: остаются только крупные
            // гранёные камни, привязанные к экранной пиксельной сетке.
            // Плоские неровные камни с тёмной нижней кромкой и светлой верхней гранью.
            drawRoadStoneBatch(c, roadGeom.stonesDark, T, cam, 'rgba(91, 67, 39, 0.54)', 'rgba(54, 39, 23, 0.48)');
            drawRoadStoneBatch(c, roadGeom.stonesLight, T, cam, 'rgba(222, 197, 151, 0.62)', 'rgba(113, 83, 47, 0.42)');
          }
        }
      }

      // 2. Деревянные береговые настилы (shorewalk) и капитальные мосты (bridge)
      if (decks.length > 0) {
        const bCtx = bridgeCtx !== undefined ? bridgeCtx : prepareBridgeAtlasFrame();
        const useModularBridge = !!(bCtx && bCtx.ready && typeof bCtx.drawFrame === 'function') && !continuousTurns;
        const needFlatGeom = !useModularShorewalk || !useModularBridge;
        const geom = needFlatGeom ? populateBridgeRenderGeometryFlat(decks, _bridgeFlatScratch) : null;

        for (let i = 0; i < decks.length; i++) {
          if (decks[i].kind === 'bridge') bridgeSegCount++;
          else if (decks[i].kind === 'shorewalk') shorewalkSegCount++;
        }

        // Shorewalk: модульный атлас shorewalks.png или Canvas2D fallback C6.2
        if (shorewalkSegCount > 0) {
          if (useModularShorewalk) {
            const swPlan = selectShorewalkTilePlan(decks, segments);
            for (const s of swPlan.spans) {
              c.save();
              try {
                c.translate(s.cx * T - cam.x, s.cy * T - cam.y);
                if (s.angle !== 0) c.rotate(s.angle);
                const dw = s.drawW * T;
                const dh = s.drawH * T;
                if (sCtx.drawFrame(c, s.key, -dw * 0.5, -dh * 0.5, dw, dh) && diagFn) {
                  swDiagOk++;
                  swDiagCounts[s.key] = (swDiagCounts[s.key] || 0) + 1;
                }
              } finally {
                c.restore();
              }
            }
            for (const j of swPlan.joints) {
              c.save();
              try {
                c.translate(j.cx * T - cam.x, j.cy * T - cam.y);
                if (j.angle !== 0) c.rotate(j.angle);
                const sz = j.size * T;
                if (sCtx.drawFrame(c, j.key, -sz * 0.5, -sz * 0.5, sz, sz) && diagFn) {
                  swDiagOk++;
                  swDiagCounts[j.key] = (swDiagCounts[j.key] || 0) + 1;
                }
              } finally {
                c.restore();
              }
            }
          } else if (geom && geom.shorewalk.spans.length > 0) {
            const sw = BRIDGE_VISUAL_STYLE.shorewalk;
            const swGeom = geom.shorewalk;
            // 2.1. Смещённая контактная тень под настилом
            c.lineCap = 'butt';
            c.lineJoin = 'miter';
            traceFlatLines(swGeom.spans, T * sw.shadowOffsetX, T * sw.shadowOffsetY);
            c.strokeStyle = sw.shadowColor;
            c.lineWidth = T * sw.shadowWidth;
            c.stroke();

            // 2.2. Внешняя тёмная обвязка основания (с квадратными площадками на поворотах)
            traceFlatLines(swGeom.spans);
            c.strokeStyle = sw.baseColor;
            c.lineWidth = T * sw.baseWidth;
            c.stroke();
            if (swGeom.junctions.length > 0) {
              const js = T * sw.junctionPadSize;
              const jh = js * 0.5;
              c.fillStyle = sw.baseColor;
              for (let i = 0; i < swGeom.junctions.length; i += 2) {
                c.fillRect(swGeom.junctions[i] * T - cam.x - jh, swGeom.junctions[i + 1] * T - cam.y - jh, js, js);
              }
            }

            // 2.3. Сплошной деревянный настил между бортами
            traceFlatLines(swGeom.spans);
            c.strokeStyle = sw.deckColor;
            c.lineWidth = T * sw.deckWidth;
            c.stroke();
            if (swGeom.junctions.length > 0) {
              const jd = T * sw.junctionDeckSize;
              const jdh = jd * 0.5;
              c.fillStyle = sw.deckColor;
              for (let i = 0; i < swGeom.junctions.length; i += 2) {
                c.fillRect(swGeom.junctions[i] * T - cam.x - jdh, swGeom.junctions[i + 1] * T - cam.y - jdh, jd, jd);
              }
            }

            // 2.4. Чередование оттенков поперечных досок
            if (swGeom.tintLight.length > 0) {
              traceFlatLines(swGeom.tintLight);
              c.strokeStyle = sw.tintLightColor;
              c.lineWidth = T * sw.plankThickness;
              c.stroke();
            }
            if (swGeom.tintDark.length > 0) {
              traceFlatLines(swGeom.tintDark);
              c.strokeStyle = sw.tintDarkColor;
              c.lineWidth = T * sw.plankThickness;
              c.stroke();
            }

            // 2.5. Чёткие поперечные зазоры между досками
            if (swGeom.seams.length > 0) {
              traceFlatLines(swGeom.seams);
              const alpha = T <= 28 ? 0.30 : 0.42;
              c.strokeStyle = `rgba(48, 28, 12, ${alpha})`;
              c.lineWidth = Math.max(0.7, T * sw.seamWidth);
              c.stroke();
            }

            // 2.6. Продольные боковые балки (лаги) и их верхняя световая грань
            if (swGeom.rails.length > 0) {
              traceFlatLines(swGeom.rails);
              c.strokeStyle = sw.railColor;
              c.lineWidth = Math.max(1.2, T * sw.railWidth);
              c.stroke();

              traceFlatLines(swGeom.railHighlights);
              c.strokeStyle = sw.railHighlightColor;
              c.lineWidth = Math.max(0.65, T * sw.railHighlightWidth);
              c.stroke();
            }

            // 2.7. Плоские торцевые брусья на окончаниях настила (в том числе на стыке с грунтовкой)
            if (swGeom.endCaps.length > 0) {
              traceFlatLines(swGeom.endCaps);
              c.strokeStyle = sw.endCapColor;
              c.lineWidth = Math.max(1.3, T * sw.endCapWidth);
              c.stroke();
              c.strokeStyle = sw.endCapHighlightColor;
              c.lineWidth = Math.max(0.6, T * sw.endCapHighlightWidth);
              c.stroke();
            }

            // 2.8. Крепёж (гвозди/нагели) на боковых лагах на читаемом масштабе
            if (T >= 40 && swGeom.nails.length > 0) {
              const nr = Math.max(0.55, T * sw.nailRadius);
              const nails = swGeom.nails;
              c.fillStyle = sw.nailColor;
              c.beginPath();
              for (let i = 0; i < nails.length; i += 2) {
                const nx = nails[i] * T - cam.x, ny = nails[i + 1] * T - cam.y;
                c.moveTo(nx + nr, ny);
                c.arc(nx, ny, nr, 0, Math.PI * 2);
              }
              c.fill();
            }
          }
        }

        // Bridge: модульные графические тайлы из public/assets/atlas/bridges.png;
        // если атлас ещё не готов или недоступен — сохраняем прежний батчевый Canvas2D fallback.
        if (bridgeSegCount > 0) {
          if (useModularBridge) {
            bridgeDiagUsed = true;
            const bt = BRIDGE_TILE_STYLE;
            const plan = selectBridgeTilePlan(decks, { continuousTurns, widthScale });
            // 1. Единая мягкая тень под пролётами моста на воде
            c.lineCap = continuousTurns ? 'butt' : 'round';
            c.lineJoin = continuousTurns ? 'miter' : 'round';
            const shOffX = T * bt.shadowOffsetX - cam.x;
            const shOffY = T * bt.shadowOffsetY - cam.y;
            c.beginPath();
            for (let i = 0; i < decks.length; i++) {
              const d = decks[i];
              if (d.kind !== 'bridge') continue;
              c.moveTo((d.x1 + 0.5) * T + shOffX, (d.y1 + 0.5) * T + shOffY);
              c.lineTo((d.x2 + 0.5) * T + shOffX, (d.y2 + 0.5) * T + shOffY);
            }
            c.strokeStyle = bt.shadowColor;
            c.lineWidth = T * bt.shadowWidth * widthScale;
            c.stroke();

            // 2. Пролёты (straight_mid / diagonal) → концевые опоры (straight_end) → узлы (corner_90 / junction_hub)
            for (const s of plan.spans) {
              c.save();
              try {
                c.translate(s.cx * T - cam.x, s.cy * T - cam.y);
                c.rotate(s.angle);
                if (s.preRotate !== 0) {
                  c.scale(s.scaleX, s.scaleY);
                  c.rotate(s.preRotate);
                }
                const dw = s.drawW * T;
                const isDiagonalBridge = s.key === 'bridge.diagonal';
                const dh = s.drawH * T * (isDiagonalBridge ? 1 : widthScale);
                if (isDiagonalBridge) c.scale(1, widthScale);
                if (bCtx.drawFrame(c, s.key, -dw * 0.5, -dh * 0.5, dw, dh) && diagFn) {
                  bridgeDiagOk++;
                  bridgeDiagCounts[s.key] = (bridgeDiagCounts[s.key] || 0) + 1;
                }
              } finally {
                c.restore();
              }
            }

            for (const ep of plan.endpoints) {
              c.save();
              try {
                c.translate(ep.cx * T - cam.x, ep.cy * T - cam.y);
                c.rotate(ep.angle);
                const dw = ep.drawW * T;
                const dh = ep.drawH * T * widthScale;
                if (bCtx.drawFrame(c, ep.key, ep.anchorOffsetX * T, -dh * 0.5, dw, dh) && diagFn) {
                  bridgeDiagOk++;
                  bridgeDiagCounts[ep.key] = (bridgeDiagCounts[ep.key] || 0) + 1;
                }
              } finally {
                c.restore();
              }
            }

            for (const jn of plan.junctions) {
              c.save();
              try {
                c.translate(jn.cx * T - cam.x, jn.cy * T - cam.y);
                if (jn.angle !== 0) c.rotate(jn.angle);
                c.scale(1, widthScale);
                const sz = jn.size * T;
                if (bCtx.drawFrame(c, jn.key, -sz * jn.anchorX, -sz * jn.anchorY, sz, sz) && diagFn) {
                  bridgeDiagOk++;
                  bridgeDiagCounts[jn.key] = (bridgeDiagCounts[jn.key] || 0) + 1;
                }
              } finally {
                c.restore();
              }
            }
          } else if (geom && geom.bridge.spans.length > 0) {
            const br = BRIDGE_VISUAL_STYLE.bridge;
            c.lineCap = continuousTurns ? 'butt' : 'round';
            c.lineJoin = continuousTurns ? 'miter' : 'round';
            c.miterLimit = 2.5;
            traceConnectedFlatLines(geom.bridge.spans, T * br.shadowOffsetX, T * br.shadowOffsetY);
            c.strokeStyle = br.shadowColor;
            c.lineWidth = T * br.shadowWidth * widthScale;
            c.stroke();

            traceConnectedFlatLines(geom.bridge.spans);
            c.strokeStyle = br.baseColor;
            c.lineWidth = T * br.baseWidth * widthScale;
            c.stroke();
            c.strokeStyle = br.beamColor;
            c.lineWidth = T * br.beamWidth * widthScale;
            c.stroke();
            c.strokeStyle = br.beamInnerShadowColor;
            c.lineWidth = T * br.beamInnerShadowWidth * widthScale;
            c.stroke();
            c.strokeStyle = br.deckColor;
            c.lineWidth = T * br.deckWidth * widthScale;
            c.stroke();

            // Непрерывный тёплый след по центру настила усиливает цельность деревянной поверхности
            c.strokeStyle = br.deckSheenColor;
            c.lineWidth = T * br.deckSheenWidth * widthScale;
            c.stroke();

            // Умеренная разница оттенков древесины между соседними досками
            c.lineCap = 'butt';
            if (geom.bridge.tintLight.length > 0) {
              traceFlatLines(geom.bridge.tintLight);
              c.strokeStyle = br.tintLightColor;
              c.lineWidth = T * br.plankThickness * widthScale;
              c.stroke();
            }
            if (geom.bridge.tintDark.length > 0) {
              traceFlatLines(geom.bridge.tintDark);
              c.strokeStyle = br.tintDarkColor;
              c.lineWidth = T * br.plankThickness * widthScale;
              c.stroke();
            }

            // Деликатные вторичные поперечные швы (не доминируют над настилом и балками)
            if (geom.bridge.seams.length > 0) {
              traceFlatLines(geom.bridge.seams);
              const alpha = T <= 28 ? 0.13 : T <= 48 ? 0.19 : 0.24;
              c.strokeStyle = `rgba(46, 28, 12, ${alpha})`;
              c.lineWidth = Math.max(0.45, T * 0.011 * widthScale);
              c.stroke();
            }

            // Отчётливая верхняя грань двух продольных балок на всех масштабах (включая T = 24)
            if (geom.bridge.railHighlights.length > 0) {
              c.lineCap = 'round';
              traceFlatLines(geom.bridge.railHighlights);
              c.strokeStyle = br.beamHighlightColor;
              c.lineWidth = Math.max(0.75, T * 0.019 * widthScale);
              c.stroke();
            }

            // Небольшие болты на продольных балках на крупном масштабе (T >= 56)
            if (T >= 56 && geom.bridge.nails.length > 0) {
              const nr = T * br.nailRadius * widthScale;
              const nails = geom.bridge.nails;
              c.fillStyle = br.nailColor;
              c.beginPath();
              for (let i = 0; i < nails.length; i += 2) {
                const nx = nails[i] * T - cam.x, ny = nails[i + 1] * T - cam.y;
                c.moveTo(nx + nr, ny);
                c.arc(nx, ny, nr, 0, Math.PI * 2);
              }
              c.fill();
            }
          }
        }
      }

      if (diagFn) {
        this._lastBridgeDiagStats = {
          bridgeSegments: bridgeSegCount,
          shorewalkSegments: shorewalkSegCount,
          roadSegments: Math.max(0, segments.length - bridgeSegCount - shorewalkSegCount),
          usedModular: bridgeDiagUsed,
          drawFrameSuccess: bridgeDiagOk,
          tileCounts: bridgeDiagCounts,
          roadUsedModular: useModularRoad,
          roadDrawSuccess: roadDiagOk,
          roadTileCounts: roadDiagCounts,
          shorewalkUsedModular: useModularShorewalk,
          shorewalkDrawSuccess: swDiagOk,
          shorewalkTileCounts: swDiagCounts
        };
        diagFn(this._lastBridgeDiagStats);
      }
    } finally {
      c.restore();
    }
  }

  /** @param {CanvasRenderingContext2D} c @param {any} o @param {number} px @param {number} py @param {number} T */
  drawMonster(c, o, px, py, T) {
    const cx = px + T * 0.5, cy = py + T * 0.44;
    c.save();
    // Пьедестал/аура угрозы
    c.strokeStyle = 'rgba(220, 38, 38, 0.45)';
    c.lineWidth = 1.4;
    c.beginPath();
    c.ellipse(cx, py + T * 0.72, T * 0.34, T * 0.14, 0, 0, Math.PI * 2);
    c.stroke();

    drawUnitSprite(c, o.creatureId, cx, cy, T * BASE_LAYOUT_RATIOS.unitMapTile, -1, { side: 'defender', context: 'map' });

    // Свиток численности в правом нижнем углу тайла
    const txt = String(o.count ?? '');
    c.font = `bold ${Math.max(10, Math.round(T * 0.24))}px sans-serif`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    const bw = Math.max(T * 0.38, c.measureText(txt).width + 8);
    const bh = Math.round(T * 0.3);
    const bx = px + T - bw - 2;
    const by = py + T - bh - 2;
    c.fillStyle = '#1b1612';
    c.strokeStyle = '#c8a45a';
    c.lineWidth = 1.2;
    roundRectPath(c, bx, by, bw, bh, 4);
    c.fill(); c.stroke();
    c.fillStyle = '#fde68a';
    c.fillText(txt, bx + bw / 2, by + bh / 2 + 0.5);
    c.restore();
  }

  /** @param {CanvasRenderingContext2D} c @param {any} m @param {number} T @param {any} cam */
  drawPath(c, m, T, cam) {
    if (!this.path || !this.path.tiles.length) return;
    const tiles = this.path.tiles;
    c.save();
    for (let i = 0; i < tiles.length; i++) {
      const t = tiles[i];
      const cx = t.x * T + T / 2 - cam.x;
      const cy = t.y * T + T / 2 - cam.y;
      const ok = i < this.reach;
      const isLast = i === tiles.length - 1;

      if (!isLast) {
        // Шаг пути: кайма + яркая точка
        c.fillStyle = '#14110f';
        c.beginPath(); c.arc(cx, cy, T * 0.14, 0, Math.PI * 2); c.fill();
        c.fillStyle = ok ? '#82e678' : '#ef6456';
        c.beginPath(); c.arc(cx, cy, T * 0.1, 0, Math.PI * 2); c.fill();
      } else {
        // Конечная точка: проверяем, есть ли монстр/город на цели
        const st = this.getState();
        const targetObj = m.objects.find((/** @type {any} */ o) => o.x === t.x && o.y === t.y);
        const targetTown = (st.towns ?? []).find((/** @type {any} */ o) => o.x === t.x && o.y === t.y);
        const targetHero = (st.heroes ?? []).find((/** @type {any} */ o) => o.x === t.x && o.y === t.y && o.id !== this.selection?.id);
        const col = ok ? '#82e678' : '#ef6456';

        c.strokeStyle = col;
        c.lineWidth = 2.2;
        c.beginPath(); c.arc(cx, cy, T * 0.34, 0, Math.PI * 2); c.stroke();

        c.fillStyle = '#14110f';
        c.beginPath(); c.arc(cx, cy, T * 0.2, 0, Math.PI * 2); c.fill();

        const selectedHero = (st.heroes ?? []).find((/** @type {any} */ h) => h.id === this.selection?.id);
        if (targetObj?.type === 'monster' || (targetTown && targetTown.owner !== (selectedHero?.owner ?? st.currentPlayer ?? 0)) || (targetHero && selectedHero && targetHero.owner !== selectedHero.owner)) {
          // Скрещённые мечи на враге
          // Два скрещённых меча: клинки, перекладины и рукояти,
          // чтобы знак атаки не путался с обычным крестиком прибытия.
          c.strokeStyle = col;
          c.lineWidth = Math.max(1.4, T * 0.045);
          c.lineCap = 'round';
          c.beginPath();
          // Меч 1: от нижней левой рукояти к верхнему правому острию.
          c.moveTo(cx - T * 0.16, cy + T * 0.16);
          c.lineTo(cx + T * 0.14, cy - T * 0.14);
          c.moveTo(cx - T * 0.10, cy + T * 0.02);
          c.lineTo(cx - T * 0.02, cy + T * 0.10);
          c.moveTo(cx - T * 0.19, cy + T * 0.12);
          c.lineTo(cx - T * 0.12, cy + T * 0.19);
          // Меч 2: от верхней левой рукояти к нижнему правому острию.
          c.moveTo(cx - T * 0.16, cy - T * 0.16);
          c.lineTo(cx + T * 0.14, cy + T * 0.14);
          c.moveTo(cx - T * 0.10, cy - T * 0.02);
          c.lineTo(cx - T * 0.02, cy - T * 0.10);
          c.moveTo(cx - T * 0.19, cy - T * 0.12);
          c.lineTo(cx - T * 0.12, cy - T * 0.19);
          c.stroke();
        } else if (targetHero) {
          c.fillStyle = col; c.font = 'bold ' + Math.round(T * 0.42) + 'px sans-serif';
          c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('↔', cx, cy + 1);
        } else if (targetTown || targetObj?.type === 'mine') {
          drawHeroSprite(c, cx, cy - T * 0.13, T * 0.72, 1, '#facc15', 0, 'male');
        } else {
          // Крестик / маркер прибытия
          c.strokeStyle = col;
          c.lineWidth = 2.4;
          c.beginPath();
          c.moveTo(cx - T * 0.11, cy - T * 0.11); c.lineTo(cx + T * 0.11, cy + T * 0.11);
          c.moveTo(cx + T * 0.11, cy - T * 0.11); c.lineTo(cx - T * 0.11, cy + T * 0.11);
          c.stroke();
        }
      }
    }
    c.restore();
  }

  /** @param {CanvasRenderingContext2D} c @param {number} T @param {any} cam @param {number} now */
  drawPopups(c, T, cam, now) {
    if (!this.popups.length) return;
    c.save();
    c.font = 'bold 13px sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    const next = [];
    for (const p of this.popups) {
      const elapsed = Math.max(0, now - p.start);
      if (elapsed >= p.duration) continue;
      next.push(p);
      const t = elapsed / p.duration;
      const alpha = t < 0.7 ? 1 : 1 - (t - 0.7) / 0.3;
      const cx = p.x * T + T / 2 - cam.x;
      const cy = p.y * T - cam.y - t * 28;
      c.globalAlpha = Math.max(0, alpha);
      const w = c.measureText(p.text).width + 12;
      c.fillStyle = 'rgba(20, 17, 15, 0.88)';
      c.strokeStyle = p.color;
      c.lineWidth = 1.2;
      roundRectPath(c, cx - w / 2, cy - 11, w, 22, 5);
      c.fill(); c.stroke();
      c.fillStyle = p.color;
      c.fillText(p.text, cx, cy + 0.5);
    }
    this.popups = next;
    c.restore();
  }

  draw(now = performance.now()) {
    if (this.isHidden && this.isHidden()) {
      this.dirty = true;
      return;
    }
    const perf = this._perf;
    const drawT0 = perf ? performance.now() : 0;
    if (typeof this._hasAmbientAnim === 'boolean') this._hasAmbientAnim = false;
    if (typeof this.lastAmbientTick === 'number' && this.lastAmbientTick === 0) {
      this.lastAmbientTick = now;
    }
    const st = this.getState(), m = st.map, T = this.tile, c = this.ctx, cam = this.cam;
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    c.fillStyle = '#0b0908'; c.fillRect(0, 0, this.w, this.h);
    const x0 = Math.max(0, Math.floor(cam.x / T)), y0 = Math.max(0, Math.floor(cam.y / T));
    const x1 = Math.min(m.width - 1, Math.floor((cam.x + this.w) / T)), y1 = Math.min(m.height - 1, Math.floor((cam.y + this.h) / T));

    let tSub = perf ? performance.now() : 0;
    const tileCtx = prepareTerrainAtlasFrame(TERRAIN_BIOME_KEYS, this._snowTintCache);
    let visibleWaterTiles = 0;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      if (perf && m.terrain[y * m.width + x] === 6) visibleWaterTiles++;
      this.drawTerrainTile(c, m, x, y, x * T - cam.x, y * T - cam.y, T, tileCtx);
    }
    if (perf) {
      perf.recordSubsystem('terrain', performance.now() - tSub);
      tSub = performance.now();
    }

    this.drawShorelines(c, m, x0, y0, x1, y1, T, cam);
    if (perf) {
      perf.recordSubsystem('shorelineDraw', performance.now() - tSub);
      tSub = performance.now();
    }

    this.drawMapFeatures(c, m, x0, y0, x1, y1, T, cam);

    const bridgeCtx = prepareBridgeAtlasFrame();
    const roadCtx = prepareRoadAtlasFrame();
    const shorewalkCtx = prepareShorewalkAtlasFrame();
    this.drawRoads(c, m, x0, y0, x1, y1, T, cam, bridgeCtx, roadCtx, shorewalkCtx);
    if (perf) {
      perf.recordSubsystem('roads', performance.now() - tSub);
      tSub = performance.now();
    }

    // Объекты карты: ресурсы, шахты, отряды, города
    let visibleObjects = 0;
    for (const o of m.objects) {
      const margin = o.type === 'town' ? 2 : 1;
      if (o.x < x0 - margin || o.x > x1 + margin || o.y < y0 - 1 || o.y > y1 + margin) continue;
      if (perf) visibleObjects++;
      const px = o.x * T - cam.x, py = o.y * T - cam.y;
      const phase = this.animTime + o.x * 0.7 + o.y * 0.5;
      if (o.type === 'resource') {
        drawResourceSprite(c, o.resource, px + T * 0.5, py + T * 0.52, T);
      } else if (o.type === 'mine') {
        this._hasAmbientAnim = true;
        drawMineSprite(c, o.resource, px, py, T, ownerFlagColor(o.owner), phase);
      } else if (o.type === 'monster') {
        this.drawMonster(c, o, px, py, T);
      } else if (o.type === 'town') {
        const town = st.towns?.find((/** @type {any} */ t) => t.id === o.id);
        drawTownSprite(c, px, py, T, ownerFlagColor(town?.owner ?? null, town?.faction), town?.buildings ?? {}, phase, town?.faction ?? 'castle');
      }
    }
    if (perf) {
      perf.recordSubsystem('objects', performance.now() - tSub);
      tSub = performance.now();
    }

    // Подсветка выбранного контекста (герой или замок)
    if (this.selection) {
      const entity = this.selection.type === 'town'
        ? st.towns?.find((/** @type {any} */ t) => t.id === this.selection?.id)
        : st.heroes?.find((/** @type {any} */ h) => h.id === this.selection?.id);
      if (entity) {
        const px = entity.x * T - cam.x, py = entity.y * T - cam.y;
        c.save();
        c.strokeStyle = this.selection.type === 'town' ? '#60a5fa' : '#facc15';
        c.lineWidth = 2.4;
        roundRectPath(c, px + 2, py + 2, T - 4, T - 4, 7);
        c.stroke();
        c.restore();
      }
    }
    if (perf && this.selection) {
      perf.recordSubsystem('selection', performance.now() - tSub);
      tSub = performance.now();
    }

    // Герои
    for (const h of st.heroes) {
      const cx = h.x * T + T / 2 - cam.x, cy = h.y * T + T / 2 - cam.y;
      const phase = this.heroMoving ? this.animTime * 4 : 0;
      drawHeroSprite(c, cx, cy, T, this.heroFacing, ownerFlagColor(h.owner), phase, h.gender);
    }
    if (perf) {
      perf.recordSubsystem('heroes', performance.now() - tSub);
      tSub = performance.now();
    }

    // Маршрут и маркер цели рисуются поверх спрайтов, чтобы мечи на вражеском
    // герое не скрывались под его фигурой.
    this.drawPath(c, m, T, cam);
    if (perf && this.path?.tiles?.length) {
      perf.recordSubsystem('path', performance.now() - tSub);
      tSub = performance.now();
    }

    this.drawPopups(c, T, cam, now);
    if (perf && this.popups.length) {
      perf.recordSubsystem('popups', performance.now() - tSub);
      tSub = performance.now();
    }
    if (this.debugTap && this.debugMarker && now < this.debugMarker.until) {
      this.drawDebugTap(c, T, cam, this.debugMarker);
      if (perf) perf.recordSubsystem('debugTap', performance.now() - tSub);
    }
    if (perf) {
      const visibleTiles = Math.max(0, x1 - x0 + 1) * Math.max(0, y1 - y0 + 1);
      perf.endFrame(now, performance.now() - drawT0, {
        mapWidth: m.width,
        mapHeight: m.height,
        visibleTiles,
        visibleWaterTiles,
        visibleObjects,
        canvasWidth: this.cv.width,
        canvasHeight: this.cv.height,
        cssWidth: this.w,
        cssHeight: this.h,
        zoomTile: T,
        dpr: this.dpr
      });
    }
  }

  /**
   * Временный оверлей диагностики тапов (активен только при ?debug=1).
   * @param {CanvasRenderingContext2D} c
   * @param {number} T @param {any} cam
   * @param {{ sx: number, sy: number, tx: number, ty: number }} marker
   */
  drawDebugTap(c, T, cam, marker) {
    c.save();
    // Контур целевого тайла
    const px = marker.tx * T - cam.x;
    const py = marker.ty * T - cam.y;
    c.strokeStyle = '#38bdf8';
    c.lineWidth = 2;
    c.setLineDash([4, 3]);
    c.strokeRect(px + 1, py + 1, T - 2, T - 2);
    c.setLineDash([]);

    // Перекрестие в точке физического тапа
    c.strokeStyle = '#fde047';
    c.lineWidth = 2;
    c.beginPath();
    c.moveTo(marker.sx - 12, marker.sy); c.lineTo(marker.sx + 12, marker.sy);
    c.moveTo(marker.sx, marker.sy - 12); c.lineTo(marker.sx, marker.sy + 12);
    c.stroke();
    c.fillStyle = '#38bdf8';
    c.beginPath(); c.arc(marker.sx, marker.sy, 3, 0, Math.PI * 2); c.fill();

    const label = `(${marker.tx},${marker.ty}) ${Math.round(marker.sx)},${Math.round(marker.sy)}`;
    c.font = 'bold 11px monospace';
    const tw = c.measureText(label).width + 10;
    const lx = Math.max(4, Math.min(this.w - tw - 4, marker.sx - tw / 2));
    const ly = Math.max(4, marker.sy - 28);
    c.fillStyle = 'rgba(15, 23, 42, 0.9)';
    c.strokeStyle = '#38bdf8';
    c.lineWidth = 1.2;
    roundRectPath(c, lx, ly, tw, 18, 4);
    c.fill(); c.stroke();
    c.fillStyle = '#f8fafc';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(label, lx + tw / 2, ly + 9.5);
    c.restore();
  }
}
