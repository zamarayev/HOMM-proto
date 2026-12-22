// @ts-check
// Canvas-рендер тактического боя 15x11 (odd-r): детализированная арена и юниты,
// плавные анимации движения/атак/выстрелов, всплывающий урон, полоски HP и очередь с портретами.
import {
  BATTLE_H,
  BATTLE_W,
  attackPositionsForTarget,
  chooseAction,
  computeLosses,
  getActiveUnit,
  getSurvivingAttackerStacks,
  getSurvivingDefenderStacks,
  getTurnQueue,
  hasAdjacentEnemy,
  inHexBounds,
  reachableHexes,
  step,
  unitHexes,
  unitsAdjacent
} from '../core/combat.js';
import { drawUnitSprite, roundRectPath } from './sprites.js';
import { BASE_LAYOUT_RATIOS } from './scale-config.js';
import { sfx } from '../audio/sfx.js';

const SQRT3 = Math.sqrt(3);

/** Returns true only when a live manual turn belongs to the human-controlled side. */
export function isManualPlayerTurn(activeSide, playerSide, battleFinished, autoMode) {
  return !battleFinished && !autoMode && !!activeSide && activeSide === playerSide;
}


function hexHash(x, y) {
  return ((x * 73856093) ^ (y * 19349663) ^ 0x9e3779b9) >>> 0;
}

export class CombatView {
  /**
   * @param {HTMLElement} root
   * @param {{
   *   onComplete: (outcome: {winner:'attacker'|'defender', losses:any, survivors:any[], rounds:number, fled:boolean, timedOut:boolean, isQuick:boolean}) => void,
   *   onSay: (text: string) => void
   * }} hooks
   */
  constructor(root, hooks) {
    this.root = root;
    this.hooks = hooks;
    /** @type {any} */
    this.battle = null;
    this.autoMode = false;
    this.isQuick = false;
    /** @type {'town-defense' | 'hero-defense' | null} */
    this.outcomeContext = null;
    /** @type {'attacker' | 'defender'} */
    this.playerSide = 'attacker';
    /** @type {number | null} */
    this.timer = null;
    this.w = 0;
    this.h = 0;
    this.dpr = 1;
    this.R = 16;
    this.ox = 0;
    this.oy = 0;
    this.reducedMotion = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.rafId = 0;
    this._resizeRaf = 0;
    /** @type {ResizeObserver | null} */
    this._ro = null;

    /** @type {Map<string, {x:number, y:number, start:number, dur:number}>} */
    this.moveAnims = new Map();
    /** @type {Array<{fromX:number, fromY:number, toX:number, toY:number, kind:'arrow'|'slash', start:number, dur:number}>} */
    this.fxAnims = [];
    /** @type {Array<{x:number, y:number, text:string, color:string, start:number, dur:number}>} */
    this.popups = [];

    this.root.innerHTML = `
      <div id="combat-queue" class="combat-queue"></div>
      <div id="combat-unit-info" class="combat-unit-info"></div>
      <canvas id="combat-canvas" class="combat-canvas"></canvas>
      <div id="combat-bar" class="combat-bar">
        <button id="c-wait" type="button">Ждать</button>
        <button id="c-defend" type="button">Защита</button>
        <button id="c-auto" type="button">Авто</button>
        <button id="c-flee" type="button">Бежать</button>
      </div>
      <div id="combat-result" class="combat-result" hidden></div>
    `;

    this.queueEl = /** @type {HTMLElement} */ (this.root.querySelector('#combat-queue'));
    this.unitInfoEl = /** @type {HTMLElement} */ (this.root.querySelector('#combat-unit-info'));
    this.cv = /** @type {HTMLCanvasElement} */ (this.root.querySelector('#combat-canvas'));
    this.ctx = /** @type {CanvasRenderingContext2D} */ (this.cv.getContext('2d'));
    this.barEl = /** @type {HTMLElement} */ (this.root.querySelector('#combat-bar'));
    this.resultEl = /** @type {HTMLElement} */ (this.root.querySelector('#combat-result'));
    this.waitBtn = /** @type {HTMLButtonElement} */ (this.root.querySelector('#c-wait'));
    this.defendBtn = /** @type {HTMLButtonElement} */ (this.root.querySelector('#c-defend'));
    this.autoBtn = /** @type {HTMLButtonElement} */ (this.root.querySelector('#c-auto'));
    this.fleeBtn = /** @type {HTMLButtonElement} */ (this.root.querySelector('#c-flee'));

    this.bindEvents();
    this.observeResize();
  }

  observeResize() {
    if (typeof ResizeObserver !== 'function') return;
    this._ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (!rect || rect.width <= 0 || rect.height <= 0 || this.cv.hidden || !this.battle) return;
      if (this._resizeRaf) cancelAnimationFrame(this._resizeRaf);
      this._resizeRaf = requestAnimationFrame(() => {
        this._resizeRaf = 0;
        if (this.battle && !this.cv.hidden) this.resize();
      });
    });
    this._ro.observe(this.cv);
  }

  destroy() {
    this.clearTimer();
    if (this._ro) {
      this._ro.disconnect();
      this._ro = null;
    }
    if (this._resizeRaf) {
      cancelAnimationFrame(this._resizeRaf);
      this._resizeRaf = 0;
    }
  }

  bindEvents() {
    this.cv.style.touchAction = 'none';
    this.cv.addEventListener('pointerup', e => {
      if (!this.battle || this.battle.finished || this.autoMode) return;
      const active = getActiveUnit(this.battle);
      if (!active || active.side !== this.playerSide) return;
      const r = this.cv.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return;
      const px = (e.clientX - r.left) * (this.w / r.width);
      const py = (e.clientY - r.top) * (this.h / r.height);
      const hex = this.pixelToHex(px, py);
      if (!hex) return;
      this.handleHexTap(hex.x, hex.y);
    });

    this.waitBtn.onclick = () => this.humanAction({ type: 'wait' });
    this.defendBtn.onclick = () => this.humanAction({ type: 'defend' });
    this.fleeBtn.onclick = () => this.humanAction({ type: 'flee' });
    this.autoBtn.onclick = () => {
      if (!this.battle || this.battle.finished) return;
      sfx.play('click');
      this.autoMode = !this.autoMode;
      this.updateControls();
      if (this.autoMode) {
        this.hooks.onSay('Включён автобой.');
        this.scheduleNextAi();
      } else {
        this.clearTimer();
        this.hooks.onSay('Автобой остановлен. Ваш ход.');
      }
    };
  }

  clearTimer() {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
  }

  ensureAnimLoop() {
    if (this.rafId) return;
    const stepLoop = () => {
      const now = performance.now();
      this.draw(now);
      const active = this.moveAnims.size > 0 || this.fxAnims.length > 0 || this.popups.length > 0;
      if (active && this.battle && !this.cv.hidden) {
        this.rafId = requestAnimationFrame(stepLoop);
      } else {
        this.rafId = 0;
      }
    };
    this.rafId = requestAnimationFrame(stepLoop);
  }

  /** @param {any} battle */
  startManual(battle, options = {}) {
    this.clearTimer();
    this.battle = battle;
    this.playerSide = options.playerSide === 'defender' ? 'defender' : 'attacker';
    this.autoMode = false;
    this.isQuick = false;
    this.moveAnims.clear();
    this.fxAnims = [];
    this.popups = [];
    this.resultEl.hidden = true;
    this.barEl.hidden = false;
    this.cv.hidden = false;
    this.queueEl.hidden = false;
    this.unitInfoEl.hidden = false;
    this.resize();
    this.render();
    this.scheduleNextAi();
  }

  /**
   * Показывает экран итогов (используется и после обычного боя, и после «Быстрого боя»).
   * @param {{winner:'attacker'|'defender', losses:any, rounds:number, fled?:boolean, timedOut?:boolean}} result
   * @param {any[]} survivors
   * @param {boolean} isQuick
   */
  showOutcomeScreen(result, survivors, isQuick, defenderSurvivors = getSurvivingDefenderStacks(this.battle)) {
    this.clearTimer();
    this.autoMode = false;
    this.isQuick = isQuick;
    this.queueEl.hidden = true;
    this.unitInfoEl.hidden = true;
    this.cv.hidden = true;
    this.barEl.hidden = true;
    this.resultEl.hidden = false;

    const won = result.winner === (isQuick ? 'attacker' : this.playerSide);
    const townDefense = this.outcomeContext === 'town-defense';
    const heroDefense = this.outcomeContext === 'hero-defense';
    sfx.play(won ? 'victory' : 'defeat');
    const badge = isQuick ? '<span class="result-badge">Быстрый бой</span>' : '';
    let note = `Раундов: ${result.rounds}`;
    if (result.fled) note += ' · Отряд бежал с поля боя';
    else if (result.timedOut) note += ' · Превышен лимит 100 раундов';

    const renderList = (items, side) => items.map(it =>
      `<li class="loss-row">
        <canvas class="loss-icon" data-cid="${it.creatureId}" data-side="${side}" width="32" height="32"></canvas>
        <div class="loss-info"><span>${it.name}</span><span>потери: <b>${it.lost}</b> · осталось: ${it.left}</span></div>
      </li>`
    ).join('');

    this.resultEl.innerHTML = `
      <div class="result-card">
        <div class="result-head">
          <h2>${townDefense ? (won ? 'Гарнизон удержал город!' : 'Город захвачен ИИ!') : (won ? 'Победа!' : 'Поражение')}</h2>
          ${badge}
        </div>
        <div class="result-meta">${note}</div>
        <div class="result-cols">
          <div class="result-box">
            <h3>${townDefense ? 'Потери армии ИИ' : heroDefense ? 'Потери героя ИИ' : 'Потери героя'}</h3>
            <ul>${renderList(result.losses.attacker, 'attacker')}</ul>
          </div>
          <div class="result-box">
            <h3>${townDefense ? 'Потери гарнизона' : heroDefense ? 'Потери твоего героя' : 'Потери противника'}</h3>
            <ul>${renderList(result.losses.defender, 'defender')}</ul>
          </div>
        </div>
        <button id="c-return" class="primary" type="button">На карту</button>
      </div>
    `;
    const dpr = window.devicePixelRatio || 1;
    this.resultEl.querySelectorAll('canvas.loss-icon').forEach((node) => {
      const cv = /** @type {HTMLCanvasElement} */ (node);
      const cid = cv.dataset.cid ?? 'spearman';
      const side = /** @type {'attacker'|'defender'} */ (cv.dataset.side ?? 'attacker');
      cv.width = Math.round(32 * dpr);
      cv.height = Math.round(32 * dpr);
      cv.style.width = '32px';
      cv.style.height = '32px';
      const ctx = cv.getContext('2d');
      if (ctx) {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        drawUnitSprite(ctx, cid, 16, 17, 28, side === 'attacker' ? 1 : -1, { side, context: 'portrait' });
      }
    });
    const btn = /** @type {HTMLButtonElement} */ (this.resultEl.querySelector('#c-return'));
    btn.onclick = () => {
      sfx.play('click');
      this.hooks.onComplete({
        winner: result.winner,
        losses: result.losses,
        survivors,
        defenderSurvivors,
        rounds: result.rounds,
        fled: !!result.fled,
        timedOut: !!result.timedOut,
        isQuick
      });
    };
  }

  resize() {
    if (!this.cv || this.cv.hidden) return;
    this.dpr = window.devicePixelRatio || 1;
    this.w = this.cv.clientWidth;
    this.h = this.cv.clientHeight;
    if (this.w <= 0 || this.h <= 0) return;
    this.cv.width = Math.round(this.w * this.dpr);
    this.cv.height = Math.round(this.h * this.dpr);

    const padX = 10, padY = 12;
    const maxRx = (this.w - padX) / ((BATTLE_W + 0.5) * SQRT3);
    const maxRy = (this.h - padY) / (BATTLE_H * 1.5 + 0.5);
    this.R = Math.max(8, Math.min(maxRx, maxRy));
    const gridW = (BATTLE_W + 0.5) * SQRT3 * this.R;
    const gridH = (BATTLE_H * 1.5 + 0.5) * this.R;
    this.ox = (this.w - gridW) / 2;
    this.oy = (this.h - gridH) / 2;
    this.draw();
  }

  hexCenter(col, row) {
    const hexW = SQRT3 * this.R;
    return {
      cx: this.ox + (col + ((row & 1) ? 0.5 : 0) + 0.5) * hexW,
      cy: this.oy + row * 1.5 * this.R + this.R
    };
  }

  unitVisualCenter(u, overridePos) {
    const cells = unitHexes(u, overridePos);
    const head = this.hexCenter(cells[0].x, cells[0].y);
    const tail = cells[1] ? this.hexCenter(cells[1].x, cells[1].y) : head;
    return { cx: (head.cx + tail.cx) / 2, cy: (head.cy + tail.cy) / 2 };
  }

  pixelToHex(px, py) {
    const ox0 = this.ox + 0.5 * SQRT3 * this.R;
    const oy0 = this.oy + this.R;
    const qf = ((SQRT3 / 3) * (px - ox0) - (1 / 3) * (py - oy0)) / this.R;
    const rf = ((2 / 3) * (py - oy0)) / this.R;
    const sf = -qf - rf;
    let rq = Math.round(qf), rr = Math.round(rf), rs = Math.round(sf);
    const dq = Math.abs(rq - qf), dr = Math.abs(rr - rf), ds = Math.abs(rs - sf);
    if (dq > dr && dq > ds) rq = -rr - rs;
    else if (dr > ds) rr = -rq - rs;
    const col = rq + ((rr - (rr & 1)) >> 1);
    const row = rr;
    if (!inHexBounds(col, row)) return null;
    return { x: col, y: row };
  }

  /** Снимает текущие позиции стеков до выполнения step() для анимаций. */
  snapshotPositions() {
    /** @type {Map<string, {x:number, y:number}>} */
    const map = new Map();
    for (const u of this.battle?.units ?? []) {
      map.set(u.id, { x: u.x, y: u.y });
    }
    return map;
  }

  handleHexTap(hx, hy) {
    const active = getActiveUnit(this.battle);
    if (!active || active.side !== this.playerSide) return;
    const prev = this.snapshotPositions();

    const enemyAtTap = this.battle.units.find(u =>
      u.side !== this.playerSide && u.count > 0 && unitHexes(u).some(uh => uh.x === hx && uh.y === hy)
    );

    if (enemyAtTap) {
      if (active.ranged) {
        const res = step(this.battle, { type: 'shoot', targetId: enemyAtTap.id });
        if (!res.ok) return this.hooks.onSay(res.reason ?? 'Выстрел невозможен.');
        this.afterStep(prev);
        return;
      }
      const reach = reachableHexes(this.battle, active);
      const spots = attackPositionsForTarget(this.battle, active, enemyAtTap, reach);
      if (spots.length === 0) return this.hooks.onSay('Враг слишком далеко для атаки.');
      const res = step(this.battle, { type: 'attack', targetId: enemyAtTap.id, moveTo: { x: spots[0].x, y: spots[0].y } });
      if (!res.ok) return this.hooks.onSay(res.reason ?? 'Атака невозможна.');
      this.afterStep(prev);
      return;
    }

    const reach = reachableHexes(this.battle, active);
    let targetMove = reach.get(`${hx},${hy}`);
    if (!targetMove && active.size === 2) {
      const shiftedX = hx + (active.side === 'attacker' ? 1 : -1);
      targetMove = reach.get(`${shiftedX},${hy}`);
    }
    if (targetMove && targetMove.dist > 0) {
      const res = step(this.battle, { type: 'move', x: targetMove.x, y: targetMove.y });
      if (!res.ok) return this.hooks.onSay(res.reason ?? 'Нельзя туда шагнуть.');
      this.afterStep(prev);
    }
  }

  humanAction(action) {
    if (!this.battle || this.battle.finished) return;
    if (this.autoMode && action.type !== 'flee') return;
    const active = getActiveUnit(this.battle);
    if (!active || active.side !== this.playerSide) return;
    const prev = this.snapshotPositions();
    const res = step(this.battle, action);
    if (!res.ok) return this.hooks.onSay(res.reason ?? 'Действие недоступно.');
    this.afterStep(prev);
  }

  /** @param {Map<string, {x:number, y:number}>} [prevPositions] */
  afterStep(prevPositions) {
    const ev = this.battle?.lastEvent;
    const now = performance.now();

    if (ev?.type === 'attack') sfx.play('hit');
    else if (ev?.type === 'shoot') sfx.play('shoot');
    else if (ev?.type === 'move') sfx.play('step');
    else if (ev?.type === 'wait' || ev?.type === 'defend') sfx.play('click');

    if (ev && !this.reducedMotion) {
      const actor = this.battle.units.find(u => u.id === ev.actorId);
      const oldPos = prevPositions?.get(ev.actorId);
      if (actor && oldPos && (oldPos.x !== actor.x || oldPos.y !== actor.y)) {
        this.moveAnims.set(actor.id, { x: oldPos.x, y: oldPos.y, start: now, dur: 170 });
      }
      if (ev.type === 'shoot' || ev.type === 'attack') {
        const target = this.battle.units.find(u => u.id === ev.targetId);
        if (actor && target) {
          const from = this.unitVisualCenter(actor, actor);
          const to = this.unitVisualCenter(target, target);
          this.fxAnims.push({
            fromX: from.cx, fromY: from.cy, toX: to.cx, toY: to.cy,
            kind: ev.type === 'shoot' ? 'arrow' : 'slash',
            start: now,
            dur: ev.type === 'shoot' ? 190 : 210
          });
          const killedTxt = ev.killed > 0 ? ` (−${ev.killed})` : '';
          this.popups.push({ x: target.x, y: target.y, text: `−${ev.dmg}${killedTxt}`, color: '#fca5a5', start: now, dur: 900 });
        }
        if (ev.retDmg > 0 && actor) {
          const retKillTxt = ev.retKilled > 0 ? ` (−${ev.retKilled})` : '';
          this.popups.push({ x: actor.x, y: actor.y, text: `Ответ −${ev.retDmg}${retKillTxt}`, color: '#fdba74', start: now + 110, dur: 900 });
        }
      } else if (ev.type === 'defend' && actor) {
        this.popups.push({ x: actor.x, y: actor.y, text: 'Защита', color: '#93c5fd', start: now, dur: 700 });
      } else if (ev.type === 'wait' && actor) {
        this.popups.push({ x: actor.x, y: actor.y, text: 'Ждёт', color: '#fde68a', start: now, dur: 700 });
      }
    }

    this.render();
    const lastMsg = this.battle.log[this.battle.log.length - 1];
    if (lastMsg) this.hooks.onSay(lastMsg);

    if (this.battle.finished) {
      const result = {
        winner: this.battle.winner,
        losses: computeLosses(this.battle),
        rounds: this.battle.round,
        fled: this.battle.fled,
        timedOut: this.battle.timedOut
      };
      const survivors = getSurvivingAttackerStacks(this.battle);
      const defenderSurvivors = getSurvivingDefenderStacks(this.battle);
      this.clearTimer();
      this.ensureAnimLoop();
      this.timer = setTimeout(() => {
        this.showOutcomeScreen(result, survivors, false, defenderSurvivors);
      }, 420);
      return;
    }
    this.ensureAnimLoop();
    this.scheduleNextAi();
  }

  scheduleNextAi() {
    if (this.timer !== null) { clearTimeout(this.timer); this.timer = null; }
    if (!this.battle || this.battle.finished) return;
    const active = getActiveUnit(this.battle);
    if (!active) return;
    const shouldAiAct = active.side !== this.playerSide || (this.autoMode && active.side === this.playerSide);
    if (!shouldAiAct) return;
    this.timer = setTimeout(() => {
      if (!this.battle || this.battle.finished) return;
      const cur = getActiveUnit(this.battle);
      if (!cur) return;
      if (isManualPlayerTurn(cur.side, this.playerSide, this.battle.finished, this.autoMode)) {
        this.updateControls();
        return;
      }
      const prev = this.snapshotPositions();
      const action = chooseAction(this.battle, cur.side);
      const res = step(this.battle, action);
      if (!res.ok) step(this.battle, { type: 'defend' });
      this.afterStep(prev);
    }, 290);
  }

  render() {
    if (!this.battle) return;
    this.renderQueue();
    this.renderUnitInfo();
    this.updateControls();
    this.draw();
  }

  renderQueue() {
    const q = getTurnQueue(this.battle);
    const active = getActiveUnit(this.battle);
    const chips = q.map(u => {
      const isAct = active && u.id === active.id;
      const cls = `q-chip ${u.side}${isAct ? ' active' : ''}${u.waited ? ' waited' : ''}`;
      const waitMark = u.waited ? ' ⏳' : '';
      return `<span class="${cls}"><canvas class="q-icon" data-cid="${u.creatureId}" data-side="${u.side}" width="20" height="20"></canvas><span>${u.count}${waitMark}</span></span>`;
    }).join('');
    this.queueEl.innerHTML = `<span class="q-round">Раунд ${this.battle.round}</span>${chips}`;

    const dpr = window.devicePixelRatio || 1;
    this.queueEl.querySelectorAll('canvas.q-icon').forEach((node) => {
      const cv = /** @type {HTMLCanvasElement} */ (node);
      const cid = cv.dataset.cid ?? 'spearman';
      const side = /** @type {'attacker'|'defender'} */ (cv.dataset.side ?? 'attacker');
      cv.width = Math.round(20 * dpr);
      cv.height = Math.round(20 * dpr);
      cv.style.width = '20px';
      cv.style.height = '20px';
      const ctx = cv.getContext('2d');
      if (ctx) {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        drawUnitSprite(ctx, cid, 10, 11, 18, side === 'attacker' ? 1 : -1, { side, context: 'portrait' });
      }
    });
  }

  renderUnitInfo() {
    const active = getActiveUnit(this.battle);
    if (!active) {
      this.unitInfoEl.textContent = 'Бой завершён';
      return;
    }
    const sideLabel = active.side === this.playerSide ? 'Ваш ход' : 'Противник';
    const engaged = active.ranged && hasAdjacentEnemy(this.battle, active);
    const retNote = active.retaliationsLeft > 0 ? 'Ответ готов' : 'Ответ потрачен';
    const rangedNote = engaged ? ' · Ближний бой (−50%)' : (active.ranged ? ' · Стрелок' : '');
    this.unitInfoEl.innerHTML =
      `<span><b>${active.name} ×${active.count}</b> (${sideLabel})</span>` +
      `<span>· Атк ${active.attack} · Защ ${active.defense} · Урон ${active.minDmg}–${active.maxDmg} · ОЗ ${active.topHp}/${active.hp} · Скор ${active.speed} · ${retNote}${rangedNote}</span>`;
  }

  updateControls() {
    const active = getActiveUnit(this.battle);
    const playerTurn = isManualPlayerTurn(active?.side, this.playerSide, this.battle.finished, this.autoMode);
    this.waitBtn.disabled = !playerTurn || !!active?.waited || !!this.battle?.inWaitPhase;
    this.defendBtn.disabled = !playerTurn;
    this.fleeBtn.disabled = !playerTurn;
    this.autoBtn.textContent = this.autoMode ? 'Стоп' : 'Авто';
    this.autoBtn.classList.toggle('primary', this.autoMode);
    this.autoBtn.disabled = !!this.battle?.finished;
  }

  drawHexPath(c, cx, cy, r) {
    c.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (Math.PI / 180) * (60 * i - 30);
      const vx = cx + r * Math.cos(a);
      const vy = cy + r * Math.sin(a);
      if (i === 0) c.moveTo(vx, vy);
      else c.lineTo(vx, vy);
    }
    c.closePath();
  }

  draw(now = performance.now()) {
    if (!this.battle || this.w <= 0 || this.h <= 0) return;
    const c = this.ctx, R = this.R;
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    // Атмосферный фон арены
    const bg = c.createRadialGradient(this.w * 0.5, this.h * 0.48, R * 2, this.w * 0.5, this.h * 0.5, Math.max(this.w, this.h) * 0.72);
    bg.addColorStop(0, '#2a241b');
    bg.addColorStop(1, '#110e0c');
    c.fillStyle = bg;
    c.fillRect(0, 0, this.w, this.h);

    const active = getActiveUnit(this.battle);
    const isPlayerManual = !!active && active.side === this.playerSide && !this.autoMode && !this.battle.finished;
    const enemySide = this.playerSide === 'attacker' ? 'defender' : 'attacker';
    const reach = isPlayerManual ? reachableHexes(this.battle, active) : new Map();

    // Подсветка достижимых и атакуемых целей
    const meleeTargetSet = new Set();
    const rangedTargetSet = new Set();
    let engaged = false;
    if (isPlayerManual && active) {
      if (active.ranged) {
        engaged = hasAdjacentEnemy(this.battle, active);
        for (const u of this.battle.units) {
          if (u.side === enemySide && u.count > 0) {
            if (!engaged || unitsAdjacent(active, u)) rangedTargetSet.add(u.id);
          }
        }
      } else {
        for (const u of this.battle.units) {
          if (u.side === enemySide && u.count > 0 && attackPositionsForTarget(this.battle, active, u, reach).length > 0) {
            meleeTargetSet.add(u.id);
          }
        }
      }
    }

    // Сетка гексов 15x11
    for (let y = 0; y < BATTLE_H; y++) {
      for (let x = 0; x < BATTLE_W; x++) {
        const { cx, cy } = this.hexCenter(x, y);
        const isReach = reach.has(`${x},${y}`) && !(active && x === active.x && y === active.y);
        const h = hexHash(x, y);

        this.drawHexPath(c, cx, cy, R - 0.6);
        if (isReach) {
          c.fillStyle = 'rgba(130, 230, 120, 0.24)';
        } else {
          c.fillStyle = (h & 1) ? '#2b251c' : '#252018';
        }
        c.fill();
        c.strokeStyle = isReach ? 'rgba(130, 230, 120, 0.78)' : 'rgba(200, 164, 90, 0.2)';
        c.lineWidth = isReach ? 1.5 : 0.9;
        c.stroke();

        // Мелкие природные детали на гексах (травинки / камешки)
        if (!isReach && (h % 5) === 0) {
          c.fillStyle = (h % 10 === 0) ? 'rgba(95, 130, 62, 0.26)' : 'rgba(180, 160, 130, 0.14)';
          c.beginPath();
          c.arc(cx + ((h % 7) - 3) * R * 0.12, cy + (((h >> 4) % 7) - 3) * R * 0.12, Math.max(1.2, R * 0.08), 0, Math.PI * 2);
          c.fill();
        }
      }
    }

    // Очистка завершённых анимаций движения
    for (const [id, anim] of this.moveAnims.entries()) {
      if (now - anim.start >= anim.dur) this.moveAnims.delete(id);
    }

    // Сортировка по строке y для естественного перекрытия сверху-вниз
    const aliveUnits = this.battle.units.filter(u => u.count > 0).slice().sort((a, b) => a.y - b.y || a.x - b.x);

    for (const u of aliveUnits) {
      const cells = unitHexes(u);
      const isActive = active && u.id === active.id;
      const isTargetable = meleeTargetSet.has(u.id) || rangedTargetSet.has(u.id);

      // Подсветка гексов под стеком
      for (const cell of cells) {
        const { cx, cy } = this.hexCenter(cell.x, cell.y);
        this.drawHexPath(c, cx, cy, R - 1);
        if (isActive) {
          c.fillStyle = 'rgba(250, 204, 21, 0.25)';
          c.fill();
          c.strokeStyle = '#facc15';
          c.lineWidth = 2.4;
          c.stroke();
        } else if (isTargetable) {
          const penalized = engaged && u.side === enemySide;
          c.fillStyle = penalized ? 'rgba(249, 115, 22, 0.24)' : 'rgba(239, 68, 68, 0.24)';
          c.fill();
          c.strokeStyle = penalized ? '#fb923c' : '#ef4444';
          c.lineWidth = 2.2;
          c.stroke();
        }
      }

      // Позиция с учётом плавного шага
      const targetMid = this.unitVisualCenter(u, u);
      let drawX = targetMid.cx;
      let drawY = targetMid.cy;
      const mAnim = this.moveAnims.get(u.id);
      if (mAnim) {
        const t = Math.min(1, (now - mAnim.start) / mAnim.dur);
        const ease = 1 - (1 - t) * (1 - t);
        const fromMid = this.unitVisualCenter(u, mAnim);
        drawX = fromMid.cx + (targetMid.cx - fromMid.cx) * ease;
        drawY = fromMid.cy + (targetMid.cy - fromMid.cy) * ease - Math.sin(t * Math.PI) * R * 0.25;
      }

      const spriteSize = R * (u.size === 2 ? BASE_LAYOUT_RATIOS.unitCombatHexLarge : BASE_LAYOUT_RATIOS.unitCombatHex);
      const facing = u.side === 'attacker' ? 1 : -1;
      drawUnitSprite(c, u.creatureId, drawX, drawY - R * 0.06, spriteSize, facing, {
        side: u.side,
        defending: !!u.defending,
        context: 'combat'
      });

      // Иконка штрафа −50% в углу доступной вплотную цели
      if (isTargetable && engaged && u.side === enemySide) {
        c.save();
        c.fillStyle = '#7c2d12';
        c.strokeStyle = '#fb923c';
        c.lineWidth = 1.1;
        c.beginPath(); c.arc(drawX + R * 0.52, drawY - R * 0.45, Math.max(4.5, R * 0.25), 0, Math.PI * 2); c.fill(); c.stroke();
        c.fillStyle = '#ffedd5';
        c.font = `bold ${Math.max(7, Math.round(R * 0.34))}px sans-serif`;
        c.textAlign = 'center'; c.textBaseline = 'middle';
        c.fillText('½', drawX + R * 0.52, drawY - R * 0.44);
        c.restore();
      }

      // Бейдж численности + полоска HP верхнего бойца + маркер потраченного ответа
      c.save();
      const cntTxt = String(u.count);
      const fontSz = Math.max(9, Math.round(R * 0.48));
      c.font = `bold ${fontSz}px sans-serif`;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      const bw = Math.max(R * 0.92, c.measureText(cntTxt).width + 8);
      const bh = fontSz + 4;
      const bx = drawX - bw / 2;
      const by = drawY + R * 0.48;

      c.fillStyle = u.side === 'attacker' ? '#7f1d1d' : '#1e3a8a';
      c.strokeStyle = isActive ? '#facc15' : '#c8a45a';
      c.lineWidth = 1.1;
      roundRectPath(c, bx, by, bw, bh, 3);
      c.fill(); c.stroke();

      c.fillStyle = '#fef3c7';
      c.fillText(cntTxt, drawX, by + bh / 2 + 0.5);

      // Полоска HP верхнего юнита, если ранен
      if (u.topHp < u.hp) {
        const hpRatio = Math.max(0, Math.min(1, u.topHp / u.hp));
        c.fillStyle = '#14110f';
        c.fillRect(bx, by + bh + 1, bw, 3);
        c.fillStyle = hpRatio > 0.5 ? '#22c55e' : hpRatio > 0.25 ? '#eab308' : '#ef4444';
        c.fillRect(bx, by + bh + 1, bw * hpRatio, 3);
      }

      // Индикатор потраченного ответного удара
      if (u.retaliationsLeft <= 0) {
        c.fillStyle = '#9ca3af';
        c.beginPath(); c.arc(bx + bw + 3, by + bh / 2, Math.max(2.2, R * 0.13), 0, Math.PI * 2); c.fill();
      }
      c.restore();
    }

    // Эффекты ударов и полёта стрел
    const nextFx = [];
    for (const fx of this.fxAnims) {
      const t = (now - fx.start) / fx.dur;
      if (t >= 1) continue;
      nextFx.push(fx);
      c.save();
      if (fx.kind === 'arrow') {
        const ax = fx.fromX + (fx.toX - fx.fromX) * t;
        const ay = fx.fromY + (fx.toY - fx.fromY) * t - Math.sin(t * Math.PI) * R * 0.8;
        const ang = Math.atan2(fx.toY - fx.fromY, fx.toX - fx.fromX);
        c.translate(ax, ay);
        c.rotate(ang);
        c.strokeStyle = '#fef3c7';
        c.lineWidth = 2.2;
        c.beginPath(); c.moveTo(-R * 0.45, 0); c.lineTo(R * 0.35, 0); c.stroke();
        c.fillStyle = '#e2e8f0';
        c.beginPath(); c.moveTo(R * 0.45, 0); c.lineTo(R * 0.2, -3); c.lineTo(R * 0.2, 3); c.closePath(); c.fill();
      } else {
        // Взмах клинка и искры на цели
        const alpha = 1 - t;
        c.globalAlpha = alpha;
        c.strokeStyle = '#fef08a';
        c.lineWidth = 2.8;
        c.beginPath();
        c.moveTo(fx.toX - R * 0.55, fx.toY - R * 0.45);
        c.lineTo(fx.toX + R * 0.55, fx.toY + R * 0.45);
        c.moveTo(fx.toX + R * 0.45, fx.toY - R * 0.45);
        c.lineTo(fx.toX - R * 0.45, fx.toY + R * 0.45);
        c.stroke();
      }
      c.restore();
    }
    this.fxAnims = nextFx;

    // Всплывающий урон и статусы
    const nextPop = [];
    c.save();
    c.font = `bold ${Math.max(11, Math.round(R * 0.55))}px sans-serif`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    for (const p of this.popups) {
      if (now < p.start) { nextPop.push(p); continue; }
      const t = (now - p.start) / p.dur;
      if (t >= 1) continue;
      nextPop.push(p);
      const { cx, cy } = this.hexCenter(p.x, p.y);
      const py = cy - R * 0.85 - t * R * 1.15;
      c.globalAlpha = t < 0.7 ? 1 : 1 - (t - 0.7) / 0.3;
      const w = c.measureText(p.text).width + 10;
      c.fillStyle = 'rgba(20, 17, 15, 0.9)';
      c.strokeStyle = p.color;
      c.lineWidth = 1.2;
      roundRectPath(c, cx - w / 2, py - 9, w, 18, 4);
      c.fill(); c.stroke();
      c.fillStyle = p.color;
      c.fillText(p.text, cx, py + 0.5);
    }
    this.popups = nextPop;
    c.restore();
  }
}
