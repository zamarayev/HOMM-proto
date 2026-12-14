// @ts-check
// Canvas-рендер карты приключений: камера (drag), тап по тайлу, превью пути, герой, город.
import { TERRAIN } from '../data/terrain.js';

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
    // города
    for (const o of m.objects) if (o.type === 'town') {
      const px = o.x * T - cam.x, py = o.y * T - cam.y;
      c.fillStyle = '#e8dcc0'; c.fillRect(px + T * .18, py + T * .4, T * .64, T * .42);
      c.fillStyle = '#8f2d2d'; c.beginPath(); c.moveTo(px + T * .1, py + T * .42); c.lineTo(px + T * .5, py + T * .1); c.lineTo(px + T * .9, py + T * .42); c.closePath(); c.fill();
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
