// @ts-check
// Canvas-рендер карты приключений: детальный ландшафт, берега, мощёные дороги/мостики,
// спрайты ресурсов, шахт, замка, отрядов, конный герой, путь со стрелкой/флажком и всплывающие подсказки.
import { TERRAIN } from '../data/terrain.js';
import { getTerrainTileKey } from '../data/assetMap.js';
import { drawTileAsset } from './assets.js';
import {
  drawHeroSprite,
  drawMineSprite,
  drawResourceSprite,
  drawTownSprite,
  drawUnitSprite,
  roundRectPath
} from './sprites.js';
import { BASE_LAYOUT_RATIOS } from './scale-config.js';

function ownerFlagColor(owner) {
  if (owner === 0) return '#d9483b';
  if (typeof owner === 'number' && owner > 0) return '#3b82f6';
  return '#a8a29e';
}

function tileHash(x, y) {
  return ((x * 73856093) ^ (y * 19349663) ^ (x * y * 83492791)) >>> 0;
}

/** Детерминированный выбор одного из 4 вариантов тайла по координатам клетки. @param {number} x @param {number} y */
export function getTerrainVariant(x, y) {
  return tileHash(x, y) & 3;
}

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
    this.debugTap = typeof location === 'object' && new URLSearchParams(location.search).get('debug') === '1';
    /** @type {{ sx: number, sy: number, tx: number, ty: number, until: number } | null} */
    this.debugMarker = null;
    this._resizeRaf = 0;
    /** @type {ResizeObserver | null} */
    this._ro = null;
    /** @type {Array<{x:number, y:number, text:string, color:string, start:number, duration:number}>} */
    this.popups = [];
    this.onTap = (/** @type {number} */ _x, /** @type {number} */ _y) => {};
    this.onPan = () => {};
    this.bind(); this.resize(); this.observeResize();
    const loop = (now) => {
      if (this.debugMarker && now >= this.debugMarker.until) {
        this.debugMarker = null;
        this.dirty = true;
      }
      const markerActive = this.debugMarker !== null && now < this.debugMarker.until;
      const hasActive = this.popups.length > 0 || this.heroMoving || markerActive;
      if (!this.reducedMotion && (hasActive || now - this.lastAmbientTick > 110)) {
        this.animTime = now * 0.004;
        this.lastAmbientTick = now;
        this.dirty = true;
      }
      if (this.dirty) { this.dirty = false; this.draw(now); }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }
  observeResize() {
    if (typeof ResizeObserver !== 'function') return;
    this._ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (!rect || rect.width <= 0 || rect.height <= 0 || this.cv.hidden) return;
      if (this._resizeRaf) cancelAnimationFrame(this._resizeRaf);
      this._resizeRaf = requestAnimationFrame(() => {
        this._resizeRaf = 0;
        this.resize();
      });
    });
    this._ro.observe(this.cv);
  }
  destroy() {
    if (this._ro) {
      this._ro.disconnect();
      this._ro = null;
    }
    if (this._resizeRaf) {
      cancelAnimationFrame(this._resizeRaf);
      this._resizeRaf = 0;
    }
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
    const w = this.cv.clientWidth;
    const h = this.cv.clientHeight;
    if (w <= 0 || h <= 0) return;

    // Сохраняем мировую точку центра экрана до изменения размеров
    const hadSize = this.w > 0 && this.h > 0 && this.tile > 0;
    const worldCenterX = hadSize ? (this.cam.x + this.w / 2) / this.tile : 0;
    const worldCenterY = hadSize ? (this.cam.y + this.h / 2) / this.tile : 0;

    this.dpr = window.devicePixelRatio || 1;
    this.w = w; this.h = h;
    this.cv.width = Math.round(w * this.dpr);
    this.cv.height = Math.round(h * this.dpr);

    const { minTile, maxTile } = this.getZoomBounds();
    this.tile = Math.max(minTile, Math.min(maxTile, this.tile));
    if (hadSize) {
      this.cam.x = worldCenterX * this.tile - this.w / 2;
      this.cam.y = worldCenterY * this.tile - this.h / 2;
    }
    this.clamp();
    this.dirty = false;
    this.draw();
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
    this.dirty = true;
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
    this.dirty = true;
  }
  /** @param {number} tx @param {number} ty @param {number} [tol] */
  isCenteredOn(tx, ty, tol = 20) {
    const t = this.clampedCamFor(tx, ty);
    return Math.hypot(this.cam.x - t.x, this.cam.y - t.y) <= tol;
  }
  /** @param {{type: 'hero'|'town', id: string} | null} sel */
  setSelection(sel) { this.selection = sel; this.dirty = true; }
  setPath(path, reach) { this.path = path; this.reach = reach; this.dirty = true; }
  /** @param {number} dx */
  setHeroFacing(dx) {
    if (dx < 0) this.heroFacing = -1;
    else if (dx > 0) this.heroFacing = 1;
    this.dirty = true;
  }
  /** @param {boolean} active */
  setHeroMoving(active) { this.heroMoving = active; this.dirty = true; }
  /** @param {number} tx @param {number} ty @param {string} text @param {string} [color] */
  addPopup(tx, ty, text, color = '#facc15') {
    this.popups.push({ x: tx, y: ty, text, color, start: performance.now(), duration: 1500 });
    this.dirty = true;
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

    cv.addEventListener('pointerdown', e => {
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
    });

    cv.addEventListener('pointermove', e => {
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
      if (drag) { this.cam.x = down.cx - dx; this.cam.y = down.cy - dy; this.clamp(); this.dirty = true; }
    });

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
          this.dirty = true;
        }
        const m = this.getState().map;
        if (tx >= 0 && ty >= 0 && tx < m.width && ty < m.height) this.onTap(tx, ty);
      }
    };
    cv.addEventListener('pointerup', onEnd);
    cv.addEventListener('pointercancel', onEnd);

    cv.addEventListener('wheel', e => {
      e.preventDefault();
      const r = cv.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return;
      const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
      const mx = (e.clientX - r.left) * (this.w / r.width);
      const my = (e.clientY - r.top) * (this.h / r.height);
      this.setZoomAt(this.tile * factor, mx, my);
      this.onPan();
    }, { passive: false });
  }

  /**
   * Рисует детализированный тайл ландшафта и береговые кромки.
   * @param {CanvasRenderingContext2D} c
   * @param {any} m
   * @param {number} x @param {number} y @param {number} px @param {number} py @param {number} T
   */
  drawTerrainTile(c, m, x, y, px, py, T) {
    const tid = m.terrain[y * m.width + x];
    const tdef = TERRAIN[tid];
    const h = tileHash(x, y);
    const s = T / 48;

    c.fillStyle = tdef.color;
    c.fillRect(px, py, T + 0.8, T + 0.8);

    const variant = getTerrainVariant(x, y);
    const tileDrawnFromAtlas = drawTileAsset(c, getTerrainTileKey(tdef.key, variant), px, py, T + 0.6, T + 0.6)
      || drawTileAsset(c, 'tile.' + tdef.key, px, py, T + 0.6, T + 0.6);

    const terrainAt = (nx, ny) => {
      if (nx < 0 || ny < 0 || nx >= m.width || ny >= m.height) return tid;
      return m.terrain[ny * m.width + nx];
    };

    c.save();
    if (!tileDrawnFromAtlas) {
      if (tid === 0) {
      // Трава: мягкие пятна, пучки травы, редкие полевые цветы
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
      // Земля: камешки и бороздки
      c.fillStyle = 'rgba(48, 32, 16, 0.22)';
      c.beginPath();
      c.ellipse(px + (12 + (h % 24)) * s, py + (14 + ((h >> 5) % 22)) * s, 5 * s, 3 * s, 0.3, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = 'rgba(180, 145, 100, 0.28)';
      c.fillRect(px + (8 + ((h >> 9) % 28)) * s, py + (10 + ((h >> 14) % 26)) * s, 3 * s, 2.5 * s);
    } else if (tid === 2) {
      // Песок: волнистые барханы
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
      // Снег: сугробы и ледяные блики
      c.fillStyle = 'rgba(255, 255, 255, 0.35)';
      c.beginPath();
      c.ellipse(px + (18 + (h % 14)) * s, py + (22 + ((h >> 4) % 12)) * s, 11 * s, 4 * s, -0.2, 0, Math.PI * 2);
      c.fill();
      c.strokeStyle = 'rgba(120, 165, 195, 0.45)';
      c.lineWidth = 1.1 * s;
      const sx = px + (10 + ((h >> 8) % 26)) * s, sy = py + (10 + ((h >> 13) % 24)) * s;
      c.beginPath(); c.moveTo(sx - 3 * s, sy); c.lineTo(sx + 3 * s, sy); c.moveTo(sx, sy - 3 * s); c.lineTo(sx, sy + 3 * s); c.stroke();
    } else if (tid === 4) {
      // Болото: тёмная лужица и камыши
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
      // Бездорожье: каменистые валуны и трещины
      c.fillStyle = '#685b44';
      c.strokeStyle = '#292218';
      c.lineWidth = 1 * s;
      const vx = px + (14 + (h % 20)) * s, vy = py + (16 + ((h >> 6) % 18)) * s;
      c.beginPath();
      c.moveTo(vx - 5 * s, vy + 3 * s); c.lineTo(vx - 2 * s, vy - 4 * s); c.lineTo(vx + 5 * s, vy - 2 * s); c.lineTo(vx + 6 * s, vy + 4 * s);
      c.closePath(); c.fill(); c.stroke();
    } else if (tid === 6) {
      // Вода: лёгкие волны + песчано-пенная кромка у берегов
      const waveOff = Math.sin(this.animTime + x * 0.9 + y * 0.7) * 2.2 * s;
      c.strokeStyle = 'rgba(147, 197, 253, 0.34)';
      c.lineWidth = 1.4 * s;
      c.beginPath();
      c.moveTo(px + 9 * s + waveOff, py + 16 * s);
      c.quadraticCurveTo(px + 18 * s + waveOff, py + 13 * s, px + 26 * s + waveOff, py + 16 * s);
      c.moveTo(px + 18 * s - waveOff, py + 32 * s);
      c.quadraticCurveTo(px + 27 * s - waveOff, py + 29 * s, px + 36 * s - waveOff, py + 32 * s);
      c.stroke();

      // Береговая кромка при переходе на сушу
      c.fillStyle = 'rgba(205, 179, 106, 0.55)';
      if (terrainAt(x, y - 1) !== 6) c.fillRect(px, py, T, 4 * s);
      if (terrainAt(x, y + 1) !== 6) c.fillRect(px, py + T - 4 * s, T, 4 * s);
      if (terrainAt(x - 1, y) !== 6) c.fillRect(px, py, 4 * s, T);
      if (terrainAt(x + 1, y) !== 6) c.fillRect(px + T - 4 * s, py, 4 * s, T);
    }
    }

    // Ненавязчивая тактическая сетка поверх суши
    if (tid !== 6) {
      c.strokeStyle = 'rgba(0, 0, 0, 0.08)';
      c.lineWidth = 1;
      c.strokeRect(px + 0.5, py + 0.5, T, T);
    }
    c.restore();
  }

  /**
   * Мощёная дорога с обочиной и деревянными мостиками возле воды.
   * @param {CanvasRenderingContext2D} c
   * @param {any} m @param {number} x0 @param {number} y0 @param {number} x1 @param {number} y1 @param {number} T @param {any} cam
   */
  drawRoads(c, m, x0, y0, x1, y1, T, cam) {
    const hasRoad = (x, y) => x >= 0 && y >= 0 && x < m.width && y < m.height && m.roads[y * m.width + x];
    const nearWater = (x, y) => {
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy;
        if (nx >= 0 && ny >= 0 && nx < m.width && ny < m.height && m.terrain[ny * m.width + nx] === 6) return true;
      }
      return false;
    };

    c.save();
    c.lineCap = 'round';
    c.lineJoin = 'round';
    // Подложка-обочина
    c.strokeStyle = '#5e4629';
    c.lineWidth = T * 0.34;
    for (let y = y0 - 1; y <= y1 + 1; y++) for (let x = x0 - 1; x <= x1 + 1; x++) {
      if (!hasRoad(x, y)) continue;
      const cx = x * T + T / 2 - cam.x, cy = y * T + T / 2 - cam.y;
      c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx, cy); c.stroke();
      for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [1, -1]]) {
        if (!hasRoad(x + dx, y + dy)) continue;
        c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx + dx * T, cy + dy * T); c.stroke();
      }
    }
    // Внутреннее полотно дороги
    c.strokeStyle = '#c5a876';
    c.lineWidth = T * 0.22;
    for (let y = y0 - 1; y <= y1 + 1; y++) for (let x = x0 - 1; x <= x1 + 1; x++) {
      if (!hasRoad(x, y)) continue;
      const cx = x * T + T / 2 - cam.x, cy = y * T + T / 2 - cam.y;
      c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx, cy); c.stroke();
      for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [1, -1]]) {
        if (!hasRoad(x + dx, y + dy)) continue;
        c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx + dx * T, cy + dy * T); c.stroke();
      }
    }
    // Деревянный настил / гать на участках дороги рядом с водой
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      if (!hasRoad(x, y) || !nearWater(x, y)) continue;
      const px = x * T - cam.x, py = y * T - cam.y;
      c.fillStyle = '#7c4d27';
      c.strokeStyle = '#2e1a0b';
      c.lineWidth = 1;
      for (let i = 0; i < 3; i++) {
        const by = py + T * (0.28 + i * 0.17);
        c.fillRect(px + T * 0.28, by, T * 0.44, T * 0.11);
        c.strokeRect(px + T * 0.28, by, T * 0.44, T * 0.11);
      }
    }
    c.restore();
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
        const targetObj = m.objects.find((/** @type {any} */ o) => o.x === t.x && o.y === t.y);
        const col = ok ? '#82e678' : '#ef6456';

        c.strokeStyle = col;
        c.lineWidth = 2.2;
        c.beginPath(); c.arc(cx, cy, T * 0.34, 0, Math.PI * 2); c.stroke();

        c.fillStyle = '#14110f';
        c.beginPath(); c.arc(cx, cy, T * 0.2, 0, Math.PI * 2); c.fill();

        if (targetObj?.type === 'monster') {
          // Скрещённые мечи на враге
          c.strokeStyle = col;
          c.lineWidth = 2.2;
          c.beginPath();
          c.moveTo(cx - T * 0.14, cy - T * 0.14); c.lineTo(cx + T * 0.14, cy + T * 0.14);
          c.moveTo(cx + T * 0.14, cy - T * 0.14); c.lineTo(cx - T * 0.14, cy + T * 0.14);
          c.stroke();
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
      const elapsed = now - p.start;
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
    const st = this.getState(), m = st.map, T = this.tile, c = this.ctx, cam = this.cam;
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    c.fillStyle = '#0b0908'; c.fillRect(0, 0, this.w, this.h);
    const x0 = Math.max(0, Math.floor(cam.x / T)), y0 = Math.max(0, Math.floor(cam.y / T));
    const x1 = Math.min(m.width - 1, Math.floor((cam.x + this.w) / T)), y1 = Math.min(m.height - 1, Math.floor((cam.y + this.h) / T));

    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      this.drawTerrainTile(c, m, x, y, x * T - cam.x, y * T - cam.y, T);
    }

    this.drawRoads(c, m, x0, y0, x1, y1, T, cam);

    // Объекты карты: ресурсы, шахты, отряды, города
    for (const o of m.objects) {
      const margin = o.type === 'town' ? 2 : 1;
      if (o.x < x0 - margin || o.x > x1 + margin || o.y < y0 - 1 || o.y > y1 + margin) continue;
      const px = o.x * T - cam.x, py = o.y * T - cam.y;
      const phase = this.animTime + o.x * 0.7 + o.y * 0.5;
      if (o.type === 'resource') {
        drawResourceSprite(c, o.resource, px + T * 0.5, py + T * 0.52, T);
      } else if (o.type === 'mine') {
        drawMineSprite(c, o.resource, px, py, T, ownerFlagColor(o.owner), phase);
      } else if (o.type === 'monster') {
        this.drawMonster(c, o, px, py, T);
      } else if (o.type === 'town') {
        const town = st.towns?.find((/** @type {any} */ t) => t.id === o.id);
        drawTownSprite(c, px, py, T, ownerFlagColor(town?.owner ?? null), town?.buildings ?? {}, phase, town?.faction ?? 'castle');
      }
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

    this.drawPath(c, m, T, cam);

    // Герои
    for (const h of st.heroes) {
      const cx = h.x * T + T / 2 - cam.x, cy = h.y * T + T / 2 - cam.y;
      const phase = this.heroMoving ? this.animTime * 4 : this.animTime * 0.7;
      drawHeroSprite(c, cx, cy, T, this.heroFacing, ownerFlagColor(h.owner), phase, h.gender);
    }

    this.drawPopups(c, T, cam, now);
    if (this.debugTap && this.debugMarker && now < this.debugMarker.until) {
      this.drawDebugTap(c, T, cam, this.debugMarker);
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
