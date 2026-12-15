// @ts-check
// Canvas-рендер карты приключений: камера (drag), тап по тайлу, превью пути, ресурсы, шахты, город, герой.
import { TERRAIN } from '../data/terrain.js';
import { RESOURCES } from '../data/resources.js';

function ownerFlagColor(owner) {
  if (owner === 0) return '#d9483b';
  if (typeof owner === 'number' && owner > 0) return '#3b82f6';
  return '#a8a29e';
}

export class AdventureView {
  /** @param {HTMLCanvasElement} canvas @param {() => any} getState */
  constructor(canvas, getState) {
    this.cv = canvas; this.ctx = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d'));
    this.getState = getState; this.tile = 48; this.cam = { x: 0, y: 0 };
    this.path = null; this.reach = 0; this.dirty = true; this.w = 0; this.h = 0; this.dpr = 1;
    this.onTap = (/** @type {number} */ _x, /** @type {number} */ _y) => {};
    this.bind(); this.resize();
    const loop = () => { if (this.dirty) { this.dirty = false; this.draw(); } requestAnimationFrame(loop); };
    loop();
  }
  resize() {
    this.dpr = window.devicePixelRatio || 1;
    this.w = this.cv.clientWidth; this.h = this.cv.clientHeight;
    this.cv.width = Math.round(this.w * this.dpr); this.cv.height = Math.round(this.h * this.dpr);
    this.clamp(); this.dirty = true;
  }
  clamp() {
    const m = this.getState().map, ww = m.width * this.tile, wh = m.height * this.tile;
    this.cam.x = ww <= this.w ? -(this.w - ww) / 2 : Math.max(0, Math.min(ww - this.w, this.cam.x));
    this.cam.y = wh <= this.h ? -(this.h - wh) / 2 : Math.max(0, Math.min(wh - this.h, this.cam.y));
  }
  centerOn(tx, ty) {
    this.cam.x = (tx + 0.5) * this.tile - this.w / 2; this.cam.y = (ty + 0.5) * this.tile - this.h / 2;
    this.clamp(); this.dirty = true;
  }
  setPath(path, reach) { this.path = path; this.reach = reach; this.dirty = true; }
  bind() {
    const cv = this.cv; cv.style.touchAction = 'none';
    /** @type {null | {x:number,y:number,cx:number,cy:number,drag:boolean}} */
    let down = null;
    cv.addEventListener('pointerdown', e => { cv.setPointerCapture(e.pointerId); down = { x: e.clientX, y: e.clientY, cx: this.cam.x, cy: this.cam.y, drag: false }; });
    cv.addEventListener('pointermove', e => {
      if (!down) return;
      const dx = e.clientX - down.x, dy = e.clientY - down.y;
      if (!down.drag && Math.hypot(dx, dy) > 8) down.drag = true;
      if (down.drag) { this.cam.x = down.cx - dx; this.cam.y = down.cy - dy; this.clamp(); this.dirty = true; }
    });
    cv.addEventListener('pointerup', e => {
      if (down && !down.drag) {
        const r = cv.getBoundingClientRect();
        this.onTap(Math.floor((e.clientX - r.left + this.cam.x) / this.tile), Math.floor((e.clientY - r.top + this.cam.y) / this.tile));
      }
      down = null;
    });
    cv.addEventListener('pointercancel', () => { down = null; });
  }
  /** @param {CanvasRenderingContext2D} c @param {any} o @param {number} px @param {number} py @param {number} T */
  drawResourcePile(c, o, px, py, T) {
    const meta = RESOURCES[/** @type {import('../data/types.js').ResourceId} */ (o.resource)] ?? RESOURCES.gold;
    const cx = px + T * 0.5, cy = py + T * 0.54;
    c.save();
    c.fillStyle = 'rgba(0,0,0,0.3)';
    c.beginPath(); c.ellipse(cx, py + T * 0.78, T * 0.3, T * 0.12, 0, 0, Math.PI * 2); c.fill();
    c.strokeStyle = '#14110f'; c.lineWidth = 1.6;

    if (o.resource === 'wood') {
      c.fillStyle = meta.color;
      for (const [ox, oy] of [[-0.16, 0.08], [0.06, 0.08], [-0.05, -0.06]]) {
        c.fillRect(cx + ox * T - T * 0.14, cy + oy * T, T * 0.34, T * 0.14);
        c.strokeRect(cx + ox * T - T * 0.14, cy + oy * T, T * 0.34, T * 0.14);
      }
    } else if (o.resource === 'gold') {
      c.fillStyle = meta.color;
      for (const [ox, oy, rad] of [[-0.12, 0.1, 0.13], [0.12, 0.1, 0.13], [0, -0.05, 0.14]]) {
        c.beginPath(); c.arc(cx + ox * T, cy + oy * T, T * rad, 0, Math.PI * 2); c.fill(); c.stroke();
      }
      c.fillStyle = meta.accent;
      c.beginPath(); c.arc(cx - T * 0.03, cy - T * 0.08, T * 0.05, 0, Math.PI * 2); c.fill();
    } else if (o.resource === 'crystal' || o.resource === 'gems') {
      c.fillStyle = meta.color;
      c.beginPath();
      c.moveTo(cx, cy - T * 0.28);
      c.lineTo(cx + T * 0.22, cy);
      c.lineTo(cx + T * 0.12, cy + T * 0.2);
      c.lineTo(cx - T * 0.14, cy + T * 0.2);
      c.lineTo(cx - T * 0.22, cy);
      c.closePath(); c.fill(); c.stroke();
      c.fillStyle = meta.accent;
      c.beginPath(); c.moveTo(cx, cy - T * 0.22); c.lineTo(cx + T * 0.09, cy); c.lineTo(cx, cy + T * 0.08); c.closePath(); c.fill();
    } else {
      c.fillStyle = meta.color;
      c.beginPath();
      c.moveTo(cx - T * 0.26, cy + T * 0.18);
      c.lineTo(cx - T * 0.14, cy - T * 0.16);
      c.lineTo(cx + T * 0.06, cy - T * 0.22);
      c.lineTo(cx + T * 0.26, cy + T * 0.18);
      c.closePath(); c.fill(); c.stroke();
      c.fillStyle = meta.accent;
      c.beginPath(); c.arc(cx + T * 0.02, cy - T * 0.04, T * 0.07, 0, Math.PI * 2); c.fill();
    }
    c.restore();
  }
  /** @param {CanvasRenderingContext2D} c @param {any} o @param {number} px @param {number} py @param {number} T */
  drawMine(c, o, px, py, T) {
    const meta = RESOURCES[/** @type {import('../data/types.js').ResourceId} */ (o.resource)] ?? RESOURCES.ore;
    c.save();
    // основа шахты (горка / свод)
    c.fillStyle = '#5c534a'; c.strokeStyle = '#14110f'; c.lineWidth = 1.6;
    c.beginPath();
    c.moveTo(px + T * 0.1, py + T * 0.84);
    c.lineTo(px + T * 0.2, py + T * 0.34);
    c.lineTo(px + T * 0.5, py + T * 0.2);
    c.lineTo(px + T * 0.8, py + T * 0.34);
    c.lineTo(px + T * 0.9, py + T * 0.84);
    c.closePath(); c.fill(); c.stroke();
    // вход в штольню
    c.fillStyle = '#181411';
    c.beginPath();
    c.arc(px + T * 0.5, py + T * 0.68, T * 0.18, Math.PI, 0);
    c.lineTo(px + T * 0.68, py + T * 0.84);
    c.lineTo(px + T * 0.32, py + T * 0.84);
    c.closePath(); c.fill();
    // эмблема ресурса над входом
    c.fillStyle = meta.color;
    c.beginPath(); c.arc(px + T * 0.5, py + T * 0.38, T * 0.12, 0, Math.PI * 2); c.fill(); c.stroke();
    // флаг владельца
    c.strokeStyle = '#e8dcc0'; c.lineWidth = 1.5;
    c.beginPath(); c.moveTo(px + T * 0.78, py + T * 0.42); c.lineTo(px + T * 0.78, py + T * 0.08); c.stroke();
    c.fillStyle = ownerFlagColor(o.owner);
    c.beginPath();
    c.moveTo(px + T * 0.78, py + T * 0.08);
    c.lineTo(px + T * 0.96, py + T * 0.15);
    c.lineTo(px + T * 0.78, py + T * 0.23);
    c.closePath(); c.fill();
    c.restore();
  }
  /** @param {CanvasRenderingContext2D} c @param {any} o @param {number} px @param {number} py @param {number} T */
  drawMonster(c, o, px, py, T) {
    const cx = px + T * 0.5, cy = py + T * 0.48;
    const palette = {
      spearman: '#b45309',
      archer: '#15803d',
      griffin: '#ca8a04',
      swordsman: '#1d4ed8'
    };
    const fill = palette[/** @type {keyof typeof palette} */ (o.creatureId)] ?? '#7c2d12';
    const label = ({ spearman: 'К', archer: 'С', griffin: 'Г', swordsman: 'М' })[o.creatureId] ?? '?';
    c.save();
    c.fillStyle = 'rgba(0,0,0,0.35)';
    c.beginPath(); c.ellipse(cx, py + T * 0.8, T * 0.28, T * 0.1, 0, 0, Math.PI * 2); c.fill();
    c.fillStyle = fill; c.strokeStyle = '#14110f'; c.lineWidth = 2;
    c.beginPath();
    c.moveTo(cx, py + T * 0.14);
    c.lineTo(px + T * 0.82, py + T * 0.34);
    c.lineTo(px + T * 0.74, py + T * 0.74);
    c.lineTo(cx, py + T * 0.84);
    c.lineTo(px + T * 0.26, py + T * 0.74);
    c.lineTo(px + T * 0.18, py + T * 0.34);
    c.closePath(); c.fill(); c.stroke();
    c.fillStyle = '#f8f0dc';
    c.font = `bold ${Math.round(T * 0.34)}px sans-serif`;
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(label, cx, cy);
    // бейдж численности
    const txt = String(o.count ?? '');
    c.font = `bold ${Math.round(T * 0.24)}px sans-serif`;
    const bw = Math.max(T * 0.34, c.measureText(txt).width + 6);
    c.fillStyle = '#14110f';
    c.fillRect(px + T - bw - 2, py + T - T * 0.32, bw, T * 0.3);
    c.fillStyle = '#e6c981';
    c.fillText(txt, px + T - bw / 2 - 2, py + T - T * 0.17);
    c.restore();
  }
  draw() {
    const st = this.getState(), m = st.map, T = this.tile, c = this.ctx, cam = this.cam;
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    c.fillStyle = '#0b0908'; c.fillRect(0, 0, this.w, this.h);
    const x0 = Math.max(0, Math.floor(cam.x / T)), y0 = Math.max(0, Math.floor(cam.y / T));
    const x1 = Math.min(m.width - 1, Math.floor((cam.x + this.w) / T)), y1 = Math.min(m.height - 1, Math.floor((cam.y + this.h) / T));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const px = x * T - cam.x, py = y * T - cam.y;
      c.fillStyle = TERRAIN[m.terrain[y * m.width + x]].color; c.fillRect(px, py, T + 1, T + 1);
      const h = ((x * 73856093) ^ (y * 19349663)) >>> 0; // детерминированные «крапинки»
      c.fillStyle = 'rgba(0,0,0,0.12)';
      c.fillRect(px + (h % 30) + 4, py + ((h >> 5) % 30) + 4, 4, 3);
      c.fillRect(px + ((h >> 10) % 30) + 4, py + ((h >> 15) % 30) + 4, 3, 3);
      c.strokeStyle = 'rgba(0,0,0,0.10)'; c.strokeRect(px + 0.5, py + 0.5, T, T);
    }
    // дороги
    c.strokeStyle = '#b99b6a'; c.lineWidth = T * 0.26; c.lineCap = 'round';
    for (let y = y0 - 1; y <= y1 + 1; y++) for (let x = x0 - 1; x <= x1 + 1; x++) {
      if (x < 0 || y < 0 || x >= m.width || y >= m.height || !m.roads[y * m.width + x]) continue;
      const cx = x * T + T / 2 - cam.x, cy = y * T + T / 2 - cam.y;
      c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx, cy); c.stroke();
      for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [1, -1]]) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= m.width || ny >= m.height || !m.roads[ny * m.width + nx]) continue;
        c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx + dx * T, cy + dy * T); c.stroke();
      }
    }
    // объекты карты: ресурсы, шахты, отряды, города
    for (const o of m.objects) {
      if (o.x < x0 - 1 || o.x > x1 + 1 || o.y < y0 - 1 || o.y > y1 + 1) continue;
      const px = o.x * T - cam.x, py = o.y * T - cam.y;
      if (o.type === 'resource') {
        this.drawResourcePile(c, o, px, py, T);
      } else if (o.type === 'mine') {
        this.drawMine(c, o, px, py, T);
      } else if (o.type === 'monster') {
        this.drawMonster(c, o, px, py, T);
      } else if (o.type === 'town') {
        c.fillStyle = '#e8dcc0'; c.fillRect(px + T * .18, py + T * .4, T * .64, T * .42);
        c.fillStyle = '#8f2d2d'; c.beginPath(); c.moveTo(px + T * .1, py + T * .42); c.lineTo(px + T * .5, py + T * .1); c.lineTo(px + T * .9, py + T * .42); c.closePath(); c.fill();
        const town = st.towns?.find((/** @type {any} */ t) => t.id === o.id);
        c.fillStyle = ownerFlagColor(town?.owner ?? null);
        c.fillRect(px + T * .48, py + T * .04, T * .14, T * .09);
      }
    }
    // путь
    if (this.path) {
      this.path.tiles.forEach((t, i) => {
        const cx = t.x * T + T / 2 - cam.x, cy = t.y * T + T / 2 - cam.y, ok = i < this.reach;
        c.fillStyle = ok ? 'rgba(130,230,120,0.95)' : 'rgba(230,90,80,0.95)';
        c.beginPath(); c.arc(cx, cy, T * (i === this.path.tiles.length - 1 ? 0.2 : 0.11), 0, 7); c.fill();
      });
    }
    // герои
    for (const h of st.heroes) {
      const cx = h.x * T + T / 2 - cam.x, cy = h.y * T + T / 2 - cam.y;
      c.fillStyle = '#c8a45a'; c.strokeStyle = '#14110f'; c.lineWidth = 3;
      c.beginPath(); c.arc(cx, cy, T * 0.34, 0, 7); c.fill(); c.stroke();
      c.fillStyle = '#14110f'; c.font = `bold ${T * 0.38}px sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText(h.name[0], cx, cy + 1);
    }
  }
}
