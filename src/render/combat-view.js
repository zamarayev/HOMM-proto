// @ts-check
// Canvas-рендер тактического боя 15x11 (odd-r), очередь ходов, кнопки действий, режим «Авто/Стоп» и итоги боя.
import {
  BATTLE_H,
  BATTLE_W,
  attackPositionsForTarget,
  chooseAction,
  computeLosses,
  getActiveUnit,
  getSurvivingAttackerStacks,
  getTurnQueue,
  hasAdjacentEnemy,
  inHexBounds,
  reachableHexes,
  step,
  unitHexes,
  unitsAdjacent
} from '../core/combat.js';

const SQRT3 = Math.sqrt(3);

function unitColor(u) {
  if (u.side === 'attacker') {
    return ({ spearman: '#c88a3a', archer: '#4d9a4a', griffin: '#e0b040', swordsman: '#d9534f' })[u.creatureId] ?? '#c8a45a';
  }
  return ({ spearman: '#6b7280', archer: '#2d7a6e', griffin: '#8b5cf6', swordsman: '#3b82f6' })[u.creatureId] ?? '#64748b';
}

function unitGlyph(creatureId) {
  return ({ spearman: 'К', archer: 'С', griffin: 'Г', swordsman: 'М' })[creatureId] ?? '?';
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
    /** @type {number | null} */
    this.timer = null;
    this.w = 0;
    this.h = 0;
    this.dpr = 1;
    this.R = 16;
    this.ox = 0;
    this.oy = 0;

    this.root.innerHTML = `
      <div id="combat-queue" class="combat-queue"></div>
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
    this.cv = /** @type {HTMLCanvasElement} */ (this.root.querySelector('#combat-canvas'));
    this.ctx = /** @type {CanvasRenderingContext2D} */ (this.cv.getContext('2d'));
    this.barEl = /** @type {HTMLElement} */ (this.root.querySelector('#combat-bar'));
    this.resultEl = /** @type {HTMLElement} */ (this.root.querySelector('#combat-result'));
    this.waitBtn = /** @type {HTMLButtonElement} */ (this.root.querySelector('#c-wait'));
    this.defendBtn = /** @type {HTMLButtonElement} */ (this.root.querySelector('#c-defend'));
    this.autoBtn = /** @type {HTMLButtonElement} */ (this.root.querySelector('#c-auto'));
    this.fleeBtn = /** @type {HTMLButtonElement} */ (this.root.querySelector('#c-flee'));

    this.bindEvents();
  }

  bindEvents() {
    this.cv.style.touchAction = 'none';
    this.cv.addEventListener('pointerup', e => {
      if (!this.battle || this.battle.finished || this.autoMode) return;
      const active = getActiveUnit(this.battle);
      if (!active || active.side !== 'attacker') return;
      const r = this.cv.getBoundingClientRect();
      const hex = this.pixelToHex(e.clientX - r.left, e.clientY - r.top);
      if (!hex) return;
      this.handleHexTap(hex.x, hex.y);
    });

    this.waitBtn.onclick = () => this.humanAction({ type: 'wait' });
    this.defendBtn.onclick = () => this.humanAction({ type: 'defend' });
    this.fleeBtn.onclick = () => this.humanAction({ type: 'flee' });
    this.autoBtn.onclick = () => {
      if (!this.battle || this.battle.finished) return;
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
  }

  /** @param {any} battle */
  startManual(battle) {
    this.clearTimer();
    this.battle = battle;
    this.autoMode = false;
    this.isQuick = false;
    this.resultEl.hidden = true;
    this.barEl.hidden = false;
    this.cv.hidden = false;
    this.queueEl.hidden = false;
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
  showOutcomeScreen(result, survivors, isQuick) {
    this.clearTimer();
    this.autoMode = false;
    this.isQuick = isQuick;
    this.queueEl.hidden = true;
    this.cv.hidden = true;
    this.barEl.hidden = true;
    this.resultEl.hidden = false;

    const won = result.winner === 'attacker';
    const badge = isQuick ? '<span class="result-badge">Быстрый бой</span>' : '';
    let note = `Раундов: ${result.rounds}`;
    if (result.fled) note += ' · Отряд бежал с поля боя';
    else if (result.timedOut) note += ' · Превышен лимит 100 раундов';

    const renderList = (items) => items.map(it =>
      `<li><span>${it.name}</span><span>потери: <b>${it.lost}</b> · осталось: ${it.left}</span></li>`
    ).join('');

    this.resultEl.innerHTML = `
      <div class="result-card">
        <div class="result-head">
          <h2>${won ? 'Победа!' : 'Поражение'}</h2>
          ${badge}
        </div>
        <div class="result-meta">${note}</div>
        <div class="result-cols">
          <div class="result-box">
            <h3>Потери героя</h3>
            <ul>${renderList(result.losses.attacker)}</ul>
          </div>
          <div class="result-box">
            <h3>Потери противника</h3>
            <ul>${renderList(result.losses.defender)}</ul>
          </div>
        </div>
        <button id="c-return" class="primary" type="button">На карту</button>
      </div>
    `;
    const btn = /** @type {HTMLButtonElement} */ (this.resultEl.querySelector('#c-return'));
    btn.onclick = () => {
      this.hooks.onComplete({
        winner: result.winner,
        losses: result.losses,
        survivors,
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

    const padX = 8, padY = 8;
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

  handleHexTap(hx, hy) {
    const active = getActiveUnit(this.battle);
    if (!active || active.side !== 'attacker') return;

    const enemyAtTap = this.battle.units.find(u =>
      u.side === 'defender' && u.count > 0 && unitHexes(u).some(uh => uh.x === hx && uh.y === hy)
    );

    if (enemyAtTap) {
      if (active.ranged) {
        const res = step(this.battle, { type: 'shoot', targetId: enemyAtTap.id });
        if (!res.ok) return this.hooks.onSay(res.reason ?? 'Выстрел невозможен.');
        this.afterStep();
        return;
      }
      const reach = reachableHexes(this.battle, active);
      const spots = attackPositionsForTarget(this.battle, active, enemyAtTap, reach);
      if (spots.length === 0) return this.hooks.onSay('Враг слишком далеко для атаки.');
      const res = step(this.battle, { type: 'attack', targetId: enemyAtTap.id, moveTo: { x: spots[0].x, y: spots[0].y } });
      if (!res.ok) return this.hooks.onSay(res.reason ?? 'Атака невозможна.');
      this.afterStep();
      return;
    }

    const reach = reachableHexes(this.battle, active);
    let targetMove = reach.get(`${hx},${hy}`);
    // Для size: 2 позволяем тапнуть также по хвостовому гексу, чтобы шагнуть туда
    if (!targetMove && active.size === 2) {
      const shiftedX = hx + (active.side === 'attacker' ? 1 : -1);
      targetMove = reach.get(`${shiftedX},${hy}`);
    }
    if (targetMove && targetMove.dist > 0) {
      const res = step(this.battle, { type: 'move', x: targetMove.x, y: targetMove.y });
      if (!res.ok) return this.hooks.onSay(res.reason ?? 'Нельзя туда шагнуть.');
      this.afterStep();
    }
  }

  humanAction(action) {
    if (!this.battle || this.battle.finished) return;
    if (this.autoMode && action.type !== 'flee') return;
    const active = getActiveUnit(this.battle);
    if (!active || active.side !== 'attacker') return;
    const res = step(this.battle, action);
    if (!res.ok) return this.hooks.onSay(res.reason ?? 'Действие недоступно.');
    this.afterStep();
  }

  afterStep() {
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
      this.clearTimer();
      this.timer = setTimeout(() => {
        this.showOutcomeScreen(result, survivors, false);
      }, 300);
      return;
    }
    this.scheduleNextAi();
  }

  scheduleNextAi() {
    this.clearTimer();
    if (!this.battle || this.battle.finished) return;
    const active = getActiveUnit(this.battle);
    if (!active) return;
    const shouldAiAct = active.side === 'defender' || (this.autoMode && active.side === 'attacker');
    if (!shouldAiAct) return;
    this.timer = setTimeout(() => {
      if (!this.battle || this.battle.finished) return;
      const cur = getActiveUnit(this.battle);
      if (!cur) return;
      if (cur.side === 'attacker' && !this.autoMode) {
        this.updateControls();
        return;
      }
      const action = chooseAction(this.battle, cur.side);
      const res = step(this.battle, action);
      if (!res.ok) step(this.battle, { type: 'defend' });
      this.afterStep();
    }, 220);
  }

  render() {
    if (!this.battle) return;
    this.renderQueue();
    this.updateControls();
    this.draw();
  }

  renderQueue() {
    const q = getTurnQueue(this.battle);
    const active = getActiveUnit(this.battle);
    const chips = q.map(u => {
      const isAct = active && u.id === active.id;
      const cls = `q-chip ${u.side}${isAct ? ' active' : ''}${u.waited ? ' waited' : ''}`;
      return `<span class="${cls}">${unitGlyph(u.creatureId)} ${u.count}</span>`;
    }).join('');
    this.queueEl.innerHTML = `<span class="q-round">Раунд ${this.battle.round}</span>${chips}`;
  }

  updateControls() {
    const active = getActiveUnit(this.battle);
    const playerTurn = !!active && active.side === 'attacker' && !this.battle.finished && !this.autoMode;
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

  draw() {
    if (!this.battle || this.w <= 0 || this.h <= 0) return;
    const c = this.ctx, R = this.R;
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    c.fillStyle = '#14110f';
    c.fillRect(0, 0, this.w, this.h);

    const active = getActiveUnit(this.battle);
    const isPlayerManual = !!active && active.side === 'attacker' && !this.autoMode && !this.battle.finished;
    const reach = isPlayerManual ? reachableHexes(this.battle, active) : new Map();

    // Подсветка достижимых и атакуемых целей
    const meleeTargetSet = new Set();
    const rangedTargetSet = new Set();
    let engaged = false;
    if (isPlayerManual && active) {
      if (active.ranged) {
        engaged = hasAdjacentEnemy(this.battle, active);
        for (const u of this.battle.units) {
          if (u.side === 'defender' && u.count > 0) {
            if (!engaged || unitsAdjacent(active, u)) rangedTargetSet.add(u.id);
          }
        }
      } else {
        for (const u of this.battle.units) {
          if (u.side === 'defender' && u.count > 0 && attackPositionsForTarget(this.battle, active, u, reach).length > 0) {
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
        this.drawHexPath(c, cx, cy, R - 0.5);
        c.fillStyle = isReach ? 'rgba(130, 230, 120, 0.24)' : ((x + y) % 2 === 0 ? '#27221d' : '#231e19');
        c.fill();
        c.strokeStyle = isReach ? 'rgba(130, 230, 120, 0.7)' : 'rgba(200, 164, 90, 0.22)';
        c.lineWidth = isReach ? 1.4 : 1;
        c.stroke();
      }
    }

    // Юниты
    for (const u of this.battle.units) {
      if (u.count <= 0) continue;
      const cells = unitHexes(u);
      const isActive = active && u.id === active.id;
      const isTargetable = meleeTargetSet.has(u.id) || rangedTargetSet.has(u.id);

      // Подсветка гексов под стеком
      for (const cell of cells) {
        const { cx, cy } = this.hexCenter(cell.x, cell.y);
        this.drawHexPath(c, cx, cy, R - 1);
        if (isActive) {
          c.fillStyle = 'rgba(230, 201, 129, 0.28)';
          c.fill();
          c.strokeStyle = '#facc15';
          c.lineWidth = 2.4;
          c.stroke();
        } else if (isTargetable) {
          c.fillStyle = engaged && u.side === 'defender' ? 'rgba(249, 115, 22, 0.25)' : 'rgba(239, 68, 68, 0.25)';
          c.fill();
          c.strokeStyle = engaged && u.side === 'defender' ? '#fb923c' : '#ef4444';
          c.lineWidth = 2.2;
          c.stroke();
        }
      }

      // Фигура стека (для size: 2 растягивается между двумя гексами)
      const head = this.hexCenter(cells[0].x, cells[0].y);
      const tail = cells[1] ? this.hexCenter(cells[1].x, cells[1].y) : head;
      const midX = (head.cx + tail.cx) / 2;
      const midY = (head.cy + tail.cy) / 2;

      c.save();
      c.fillStyle = unitColor(u);
      c.strokeStyle = u.side === 'attacker' ? '#f5e7c4' : '#cbd5e1';
      c.lineWidth = 1.8;
      if (u.size === 2) {
        c.beginPath();
        c.ellipse(midX, midY, R * 1.28, R * 0.56, 0, 0, Math.PI * 2);
        c.fill(); c.stroke();
      } else {
        c.beginPath();
        c.arc(midX, midY, R * 0.56, 0, Math.PI * 2);
        c.fill(); c.stroke();
      }

      // Буква существа
      c.fillStyle = '#14110f';
      c.font = `bold ${Math.max(9, Math.round(R * 0.65))}px sans-serif`;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText(unitGlyph(u.creatureId), midX, midY + 0.5);

      // Значок щита при «Защите»
      if (u.defending) {
        c.fillStyle = '#60a5fa';
        c.beginPath(); c.arc(midX - R * 0.45, midY - R * 0.45, Math.max(3, R * 0.2), 0, Math.PI * 2); c.fill();
      }

      // Бейдж численности над стеком
      const cntTxt = String(u.count);
      const fontSz = Math.max(9, Math.round(R * 0.52));
      c.font = `bold ${fontSz}px sans-serif`;
      const bw = Math.max(R * 0.85, c.measureText(cntTxt).width + 6);
      const bh = fontSz + 4;
      const bx = midX - bw / 2;
      const by = midY - R * 0.95 - bh * 0.35;
      c.fillStyle = u.side === 'attacker' ? '#8f2d2d' : '#1e3a8a';
      c.strokeStyle = '#e6c981';
      c.lineWidth = 1;
      c.fillRect(bx, by, bw, bh);
      c.strokeRect(bx, by, bw, bh);
      c.fillStyle = '#f8f0dc';
      c.fillText(cntTxt, midX, by + bh / 2 + 0.5);
      c.restore();
    }
  }
}
