// @ts-check
// Экран героя в стиле Heroes of Might and Magic III:
// портрет, 4 первичных навыка, мораль/удача/мана/ОД, 7 интерактивных слотов армии (обмен, объединение, деление) и снаряжение.
import { CREATURES } from '../data/creatures.js';
import { mergeCreatureStacks, splitCreatureStack } from '../core/army.js';
import { drawHeroPortrait, drawPrimarySkillIcon, drawUnitSprite } from './sprites.js';
import { sfx } from '../audio/sfx.js';

const EQUIP_SLOTS = [
  'Шлем', 'Ожерелье', 'Доспех',
  'Оружие', 'Щит', 'Плащ',
  'Кольцо I', 'Сапоги', 'Кольцо II'
];

/**
 * Рисует Canvas в HiDPI внутри элемента.
 * @param {HTMLCanvasElement | null} cv
 * @param {number} w @param {number} h
 * @param {(ctx: CanvasRenderingContext2D) => void} painter
 */
function paintHiDpi(cv, w, h, painter) {
  if (!cv) return;
  const dpr = window.devicePixelRatio || 1;
  cv.width = Math.round(w * dpr);
  cv.height = Math.round(h * dpr);
  cv.style.width = `${w}px`;
  cv.style.height = `${h}px`;
  const ctx = cv.getContext('2d');
  if (ctx) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    painter(ctx);
  }
}

export class HeroView {
  /**
   * @param {HTMLElement} root
   * @param {{
   *   onArmyChange?: () => void,
   *   onEnterTown?: (townId: string) => void,
   *   onClose: () => void
   * }} hooks
   */
  constructor(root, hooks) {
    this.root = root;
    this.hooks = hooks;
    /** @type {import('../data/types.js').Hero | null} */
    this.hero = null;
    /** @type {{ inTownScreen: boolean, enterTownId: string | null }} */
    this.opts = { inTownScreen: false, enterTownId: null };
    /** @type {'army'|'gear'} */
    this.tab = 'army';
    /** @type {number | null} */
    this.selectedSlot = null;
  }

  /**
   * @param {import('../data/types.js').Hero} hero
   * @param {{ inTownScreen?: boolean, enterTownId?: string | null }} [opts]
   */
  open(hero, opts = {}) {
    this.hero = hero;
    this.opts = {
      inTownScreen: !!opts.inTownScreen,
      enterTownId: opts.enterTownId ?? null
    };
    this.tab = 'army';
    const firstFilled = hero.army.findIndex(s => !!s && s.count > 0);
    this.selectedSlot = firstFilled >= 0 ? firstFilled : null;
    this.root.hidden = false;
    this.render();
  }

  close() {
    this.root.hidden = true;
    this.hero = null;
    this.selectedSlot = null;
  }

  /** @param {number} idx */
  handleSlotClick(idx) {
    const h = this.hero;
    if (!h) return;
    const clicked = h.army[idx] ?? null;

    if (this.selectedSlot === null) {
      if (clicked) {
        sfx.play('click');
        this.selectedSlot = idx;
        this.render();
      }
      return;
    }

    if (this.selectedSlot === idx) {
      sfx.play('click');
      this.selectedSlot = null;
      this.render();
      return;
    }

    const src = h.army[this.selectedSlot];
    if (!src) {
      this.selectedSlot = clicked ? idx : null;
      this.render();
      return;
    }

    sfx.play('click');
    if (clicked && clicked.creatureId === src.creatureId) {
      // Объединение одинаковых отрядов с точным сохранением суммарного HP.
      const def = CREATURES[src.creatureId];
      const merged = def ? mergeCreatureStacks(clicked, src, def.hp) : null;
      if (!merged) {
        this.render();
        return;
      }
      clicked.count = merged.count;
      clicked.topHp = merged.topHp;
      h.army[this.selectedSlot] = null;
      this.selectedSlot = idx;
    } else {
      // Перемещение в пустой слот или обмен местами
      h.army[idx] = src;
      h.army[this.selectedSlot] = clicked;
      this.selectedSlot = idx;
    }
    this.hooks.onArmyChange?.();
    this.render();
  }

  splitSelectedStack() {
    const h = this.hero;
    if (!h || this.selectedSlot === null) return;
    const stack = h.army[this.selectedSlot];
    if (!stack || stack.count < 2) return;
    const emptyIdx = h.army.findIndex(s => !s);
    if (emptyIdx < 0) return;

    sfx.play('click');
    const def = CREATURES[stack.creatureId];
    const split = def ? splitCreatureStack(stack, def.hp, Math.floor(stack.count / 2)) : null;
    if (!split) return;
    stack.count = split.remaining.count;
    stack.topHp = split.remaining.topHp;
    h.army[emptyIdx] = split.split;
    this.hooks.onArmyChange?.();
    this.render();
  }

  render() {
    const h = this.hero;
    if (!h) return;
    const mpPct = h.movementMax > 0 ? Math.max(0, Math.min(100, Math.round((h.movementPoints / h.movementMax) * 100))) : 0;
    const manaMax = Math.max(10, h.knowledge * 10);
    const closeLabel = this.opts.inTownScreen ? 'К замку' : 'На карту';

    const skills = [
      { id: 'attack', name: 'Атака', val: h.attack },
      { id: 'defense', name: 'Защита', val: h.defense },
      { id: 'power', name: 'Сила магии', val: h.power },
      { id: 'knowledge', name: 'Знания', val: h.knowledge }
    ];
    const skillsHtml = skills.map(sk => `
      <div class="skill-box">
        <canvas class="skill-cv" data-skill="${sk.id}" width="28" height="28"></canvas>
        <div class="skill-text">
          <span class="skill-label">${sk.name}</span>
          <b class="skill-val">${sk.val}</b>
        </div>
      </div>
    `).join('');

    let bodyHtml = '';
    if (this.tab === 'army') {
      const slotsHtml = h.army.map((slot, idx) => {
        const isSel = this.selectedSlot === idx;
        if (!slot || !CREATURES[slot.creatureId]) {
          return `<button type="button" class="hero-army-slot${isSel ? ' selected' : ''}" data-slot="${idx}">
            <span class="slot-empty-num">${idx + 1}. Пусто</span>
          </button>`;
        }
        const cdef = CREATURES[slot.creatureId];
        return `<button type="button" class="hero-army-slot filled${isSel ? ' selected' : ''}" data-slot="${idx}">
          <canvas class="mini-sprite hero-unit-cv" data-cid="${slot.creatureId}" width="32" height="32"></canvas>
          <div class="slot-info">
            <div class="slot-name">${cdef.name}</div>
            <div class="slot-count">×${slot.count}</div>
          </div>
        </button>`;
      }).join('');

      const selStack = this.selectedSlot !== null ? h.army[this.selectedSlot] : null;
      const selDef = selStack ? CREATURES[selStack.creatureId] : null;
      const hasEmptySlot = h.army.some(s => !s);
      const canSplit = !!selStack && selStack.count >= 2 && hasEmptySlot;

      const inspectorHtml = selStack && selDef ? `
        <div class="hero-stack-card">
          <div class="card-row">
            <canvas id="hs-inspect-cv" class="unit-portrait" width="42" height="42"></canvas>
            <div style="flex:1;min-width:0">
              <div class="card-title">${selDef.name} ×${selStack.count}</div>
              <div class="card-meta">Атк ${selDef.attack} · Защ ${selDef.defense} · Урон ${selDef.minDmg}–${selDef.maxDmg} · ОЗ ${selStack.topHp}/${selDef.hp} · Скор ${selDef.speed}</div>
              <div class="card-meta">${selDef.ranged ? 'Стрелок (без ответа)' : 'Ближний бой'}${selDef.size === 2 ? ' · Крупное (2 гекса)' : ''}</div>
            </div>
            ${canSplit ? '<button id="hs-split" type="button" class="mini-btn">Разделить</button>' : ''}
          </div>
          <div class="hero-hint">Нажмите на другой слот армии, чтобы переставить или объединить стеки.</div>
        </div>
      ` : '<div class="hero-hint">Нажмите на слот отряда, чтобы посмотреть параметры, переставить или разделить его.</div>';

      bodyHtml = `
        <div class="hero-army-grid">${slotsHtml}</div>
        ${inspectorHtml}
      `;
    } else {
      const equipHtml = EQUIP_SLOTS.map(name => `
        <div class="equip-slot">
          <span class="equip-name">${name}</span>
          <span class="equip-empty">Пусто</span>
        </div>
      `).join('');
      bodyHtml = `
        <div class="hero-subhead">Слоты артефактов (9)</div>
        <div class="equip-grid">${equipHtml}</div>
        <div class="hero-subhead">Вторичные навыки и книга заклинаний</div>
        <div class="hero-sec-row">
          <div class="equip-slot"><span class="equip-name">Книга заклинаний</span><span class="equip-val">Мана ${manaMax}/${manaMax}</span></div>
          <div class="equip-slot"><span class="equip-name">Специализация</span><span class="equip-val">${h.gender === 'female' ? 'Воительница (стрелки)' : 'Рыцарь (копейщики)'}</span></div>
        </div>
      `;
    }

    this.root.innerHTML = `
      <div class="modal-card homm-hero-card">
        <div class="homm-hero-head">
          <canvas id="hero-modal-avatar" class="hero-avatar" width="56" height="56"></canvas>
          <div class="homm-hero-title">
            <h2>${h.name}</h2>
            <div class="modal-meta">${h.gender === 'female' ? 'Воительница' : 'Рыцарь'} · позиция (${h.x}, ${h.y})</div>
            <div class="mp-bar-wrap" title="Запас хода">
              <div class="mp-bar-track"><div class="mp-bar-fill" style="width:${mpPct}%"></div></div>
              <span class="mp-bar-txt">Ход: ${h.movementPoints}/${h.movementMax}</span>
            </div>
          </div>
          <button id="hm-x" type="button" class="close-x" aria-label="Закрыть">✕</button>
        </div>

        <div class="skill-grid">${skillsHtml}</div>

        <div class="hero-sec-bar">
          <span>Боевой дух: <b>0</b></span>
          <span>Удача: <b>0</b></span>
          <span>Мана: <b>${manaMax}/${manaMax}</b></span>
        </div>

        <div class="hero-tabs">
          <button id="ht-army" type="button" class="${this.tab === 'army' ? 'active' : ''}">Армия (7)</button>
          <button id="ht-gear" type="button" class="${this.tab === 'gear' ? 'active' : ''}">Снаряжение и навыки</button>
        </div>

        ${bodyHtml}

        <div class="modal-actions hero-footer-actions">
          ${this.opts.enterTownId && !this.opts.inTownScreen ? '<button id="hm-enter-town" type="button">Войти в замок</button>' : ''}
          <button id="hm-close" class="primary" type="button">${closeLabel}</button>
        </div>
      </div>
    `;

    paintHiDpi(/** @type {HTMLCanvasElement | null} */ (document.getElementById('hero-modal-avatar')), 56, 56,
      (ctx) => drawHeroPortrait(ctx, 28, 28, 52, '#b91c1c', h.gender));

    this.root.querySelectorAll('canvas.skill-cv').forEach((node) => {
      const cv = /** @type {HTMLCanvasElement} */ (node);
      const sk = /** @type {'attack'|'defense'|'power'|'knowledge'} */ (cv.dataset.skill ?? 'attack');
      paintHiDpi(cv, 28, 28, (ctx) => drawPrimarySkillIcon(ctx, sk, 28));
    });

    this.root.querySelectorAll('canvas.hero-unit-cv').forEach((node) => {
      const cv = /** @type {HTMLCanvasElement} */ (node);
      const cid = cv.dataset.cid ?? 'spearman';
      paintHiDpi(cv, 32, 32, (ctx) => drawUnitSprite(ctx, cid, 16, 17, 28, 1, { side: 'attacker', context: 'portrait' }));
    });

    const inspectCv = /** @type {HTMLCanvasElement | null} */ (document.getElementById('hs-inspect-cv'));
    if (inspectCv && this.selectedSlot !== null && h.army[this.selectedSlot]) {
      const cid = h.army[this.selectedSlot]?.creatureId ?? 'spearman';
      paintHiDpi(inspectCv, 42, 42, (ctx) => drawUnitSprite(ctx, cid, 21, 22, 36, 1, { side: 'attacker', context: 'portrait' }));
    }

    this.root.querySelectorAll('.hero-army-slot').forEach((btn) => {
      /** @type {HTMLButtonElement} */ (btn).onclick = () => {
        const idx = Number(/** @type {HTMLElement} */ (btn).dataset.slot);
        this.handleSlotClick(idx);
      };
    });

    const splitBtn = /** @type {HTMLButtonElement | null} */ (document.getElementById('hs-split'));
    if (splitBtn) splitBtn.onclick = () => this.splitSelectedStack();

    /** @type {HTMLButtonElement} */ (document.getElementById('ht-army')).onclick = () => {
      sfx.play('click');
      this.tab = 'army';
      this.render();
    };
    /** @type {HTMLButtonElement} */ (document.getElementById('ht-gear')).onclick = () => {
      sfx.play('click');
      this.tab = 'gear';
      this.render();
    };

    const doClose = () => {
      sfx.play('click');
      this.close();
      this.hooks.onClose();
    };
    /** @type {HTMLButtonElement} */ (document.getElementById('hm-close')).onclick = doClose;
    /** @type {HTMLButtonElement} */ (document.getElementById('hm-x')).onclick = doClose;

    const townBtn = /** @type {HTMLButtonElement | null} */ (document.getElementById('hm-enter-town'));
    if (townBtn && this.opts.enterTownId) {
      const tid = this.opts.enterTownId;
      townBtn.onclick = () => {
        sfx.play('click');
        this.close();
        this.hooks.onEnterTown?.(tid);
      };
    }
  }
}
