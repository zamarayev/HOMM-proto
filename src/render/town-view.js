// @ts-check
// DOM-экран города (TOWN_SCREEN): интерактивная панорама замка, казна с иконками,
// армия героя с портретами существ, найм и постройки.
import { RESOURCE_IDS } from '../data/types.js';
import { RESOURCES } from '../data/resources.js';
import { BUILDINGS, BUILDING_ORDER, townDailyGold } from '../data/buildings.js';
import { CREATURES } from '../data/creatures.js';
import { canBuild, canRecruit, maxRecruitCount, recruitCost } from '../core/town.js';
import { drawHeroPortrait, drawResourceSprite, drawTownPanorama, drawUnitSprite } from './sprites.js';
import { getScale } from './scale-config.js';

/**
 * Создаёт HiDPI-миниатюру Canvas.
 * @param {number} w @param {number} h
 * @param {(c: CanvasRenderingContext2D, w: number, h: number) => void} painter
 * @param {string} [cls]
 */
function createSpriteCanvas(w, h, painter, cls = 'mini-sprite') {
  const cv = document.createElement('canvas');
  const dpr = window.devicePixelRatio || 1;
  cv.className = cls;
  cv.width = Math.round(w * dpr);
  cv.height = Math.round(h * dpr);
  cv.style.width = `${w}px`;
  cv.style.height = `${h}px`;
  const ctx = cv.getContext('2d');
  if (ctx) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    painter(ctx, w, h);
  }
  return cv;
}

/**
 * Форматирует стоимость в читаемую русскую строку.
 * @param {Partial<import('../data/types.js').ResourcePool>} cost
 */
function formatCost(cost) {
  const parts = [];
  for (const id of RESOURCE_IDS) {
    const v = cost[id] ?? 0;
    if (v > 0) parts.push(`${RESOURCES[id].short}: ${v}`);
  }
  return parts.length ? parts.join(' · ') : 'Бесплатно';
}

export class TownView {
  /**
   * @param {HTMLElement} root
   * @param {{
   *   getState: () => any,
   *   onBuild: (townId: string, buildingId: string) => void,
   *   onRecruit: (townId: string, creatureId: string, count: number) => void,
   *   onTransferStack?: (townId: string, fromSide: 'hero'|'garrison', fromSlot: number, count: number) => void,
   *   onExit: () => void,
   *   onSendHero?: (townId: string) => void,
   *   onOpenHero?: (heroId: string) => void,
   *   onSay?: (text: string) => void
   * }} hooks
   */
  constructor(root, hooks) {
    this.root = root;
    this.hooks = hooks;
    /** @type {string | null} */
    this.townId = null;
    /** @type {Record<string, number>} */
    this.amounts = {};
    /** @type {Array<{id:string, x:number, y:number, w:number, h:number}>} */
    this.hitboxes = [];
    /** @type {HTMLCanvasElement | null} */
    this.panoCanvas = null;
  }

  /** @param {string} townId */
  open(townId) {
    this.townId = townId;
    this.root.scrollTop = 0;
    this.render();
  }

  getPanoramaHeight() {
    const panoScale = getScale('townPanorama');
    return panoScale > 1 ? Math.round(156 * panoScale) : 156;
  }

  paintPanorama(town) {
    if (!this.panoCanvas) return;
    const w = Math.max(280, this.panoCanvas.clientWidth || this.root.clientWidth - 20 || 340);
    const h = this.getPanoramaHeight();
    const dpr = window.devicePixelRatio || 1;
    this.panoCanvas.width = Math.round(w * dpr);
    this.panoCanvas.height = Math.round(h * dpr);
    this.panoCanvas.style.height = `${h}px`;
    const ctx = this.panoCanvas.getContext('2d');
    if (ctx) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      this.hitboxes = drawTownPanorama(ctx, w, h, town.buildings ?? {}, '#d9483b', town.faction ?? 'castle');
    }
  }

  render() {
    if (!this.townId) return;
    const st = this.hooks.getState();
    const town = st.towns.find((/** @type {any} */ t) => t.id === this.townId);
    if (!town) return;
    const player = st.players.find((/** @type {any} */ p, /** @type {number} */ i) => (p.id ?? i) === town.owner) ?? st.players[0];
    const hostileHero = st.heroes.find((/** @type {any} */ h) => h.owner !== town.owner && h.x === town.x && h.y === town.y) ?? null;
    const hero = hostileHero ? null : st.heroes.find((/** @type {any} */ h) => h.owner === town.owner && h.x === town.x && h.y === town.y) ?? null;

    const prevScroll = this.root.scrollTop;
    this.root.innerHTML = '';

    // Шапка города
    const header = document.createElement('div');
    header.className = 'town-head';
    const titleBox = document.createElement('div');
    const title = document.createElement('h2');
    title.textContent = town.name;
    const sub = document.createElement('div');
    sub.className = 'town-sub';
    sub.textContent = `Доход города: +${townDailyGold(town)} зол./день · Стройка сегодня: ${town.builtToday ? 'использована (1/1)' : 'доступна (0/1)'}`;
    titleBox.append(title, sub);

    const exitBtn = document.createElement('button');
    exitBtn.className = 'town-exit';
    exitBtn.textContent = 'На карту';
    exitBtn.onclick = () => this.hooks.onExit();
    header.append(titleBox, exitBtn);
    this.root.append(header);

    // Интерактивная панорама замка
    const panoWrap = document.createElement('div');
    panoWrap.className = 'town-pano-wrap';
    const pano = document.createElement('canvas');
    pano.className = 'town-panorama';
    pano.style.height = `${this.getPanoramaHeight()}px`;
    pano.setAttribute('aria-label', 'Панорама города');
    this.panoCanvas = pano;
    pano.addEventListener('pointerup', e => {
      const r = pano.getBoundingClientRect();
      const px = e.clientX - r.left, py = e.clientY - r.top;
      for (let i = this.hitboxes.length - 1; i >= 0; i--) {
        const b = this.hitboxes[i];
        if (px >= b.x && px <= b.x + b.w && py >= b.y && py <= b.y + b.h) {
          const def = BUILDINGS[b.id];
          if (!def) break;
          const targetId = def.creatureId ? `recruit-${def.creatureId}` : `build-${b.id}`;
          const el = document.getElementById(targetId) ?? document.getElementById(`build-${b.id}`);
          if (el) {
            el.scrollIntoView({ behavior: 'smooth', block: 'center' });
            el.classList.add('town-flash');
            setTimeout(() => el.classList.remove('town-flash'), 900);
          }
          this.hooks.onSay?.(`${def.name}: ${def.desc}`);
          break;
        }
      }
    });
    panoWrap.append(pano);
    this.root.append(panoWrap);

    // Ресурсы игрока с мини-иконками
    const resPanel = document.createElement('div');
    resPanel.className = 'town-section';
    const resTitle = document.createElement('h3');
    resTitle.textContent = 'Казна';
    const resGrid = document.createElement('div');
    resGrid.className = 'town-res-grid';
    for (const id of RESOURCE_IDS) {
      const item = document.createElement('div');
      item.className = 'town-res-item';
      const icon = createSpriteCanvas(22, 22, (c) => drawResourceSprite(c, id, 11, 10, 20, { context: 'ui' }), 'res-icon');
      const label = document.createElement('span');
      label.className = 'town-res-val';
      label.textContent = `${RESOURCES[id].short}: ${player.resources[id] ?? 0}`;
      label.title = RESOURCES[id].name;
      item.append(icon, label);
      resGrid.append(item);
    }
    resPanel.append(resTitle, resGrid);
    this.root.append(resPanel);

    // Независимый гарнизон города и армия героя — два отдельных набора из 7 слотов.
    const createArmyPanel = (panelTitle, army, fromSide) => {
      const section = document.createElement('div');
      section.className = 'town-section';
      const head = document.createElement('div');
      head.className = 'army-head';
      const title = document.createElement('h3');
      title.style.flex = '1';
      title.textContent = panelTitle;
      head.append(title);
      const grid = document.createElement('div');
      grid.className = 'town-army';
      for (let i = 0; i < 7; i++) {
        const stack = army?.[i] ?? null;
        const cell = document.createElement('div');
        cell.className = stack ? 'army-slot filled' : 'army-slot';
        if (stack && CREATURES[stack.creatureId]) {
          const def = CREATURES[stack.creatureId];
          const icon = createSpriteCanvas(34, 34, c => drawUnitSprite(c, stack.creatureId, 17, 18, 30, fromSide === 'hero' ? 1 : -1, { side: fromSide === 'hero' ? 'attacker' : 'defender', context: 'portrait' }));
          const info = document.createElement('div');
          info.className = 'slot-info';
          const name = document.createElement('div');
          name.className = 'slot-name';
          name.textContent = def.name;
          const count = document.createElement('div');
          count.className = 'slot-count';
          count.textContent = '×' + stack.count;
          info.append(name, count);
          cell.append(icon, info);
          if (hero && this.hooks.onTransferStack) {
            const controls = document.createElement('div');
            controls.className = 'recruit-controls';
            const amount = document.createElement('input');
            amount.type = 'number';
            amount.min = '1';
            amount.max = String(stack.count);
            amount.step = '1';
            amount.value = String(stack.count);
            amount.setAttribute('aria-label', 'Количество существ для перемещения');
            amount.style.width = '64px';
            const move = document.createElement('button');
            move.type = 'button';
            move.textContent = fromSide === 'garrison' ? 'В армию героя' : 'В гарнизон';
            move.onclick = () => {
              const n = Number(amount.value);
              if (!Number.isSafeInteger(n) || n < 1 || n > stack.count) {
                this.hooks.onSay?.('Укажите количество от 1 до ' + stack.count + '.');
                return;
              }
              this.hooks.onTransferStack?.(town.id, fromSide, i, n);
            };
            controls.append(amount, move);
            cell.append(controls);
          }
        } else {
          cell.textContent = (i + 1) + '. Пусто';
        }
        grid.append(cell);
      }
      section.append(head, grid);
      this.root.append(section);
    };

    createArmyPanel('Гарнизон города · 7 слотов', town.garrison ?? Array(7).fill(null), 'garrison');
    if (hero) createArmyPanel('Армия героя: ' + hero.name, hero.army, 'hero');
    else {
      const note = document.createElement('div');
      note.className = 'town-note';
      note.textContent = hostileHero
        ? 'В городе находится вражеский герой. Сначала нужно разрешить столкновение.'
        : 'Героя в городе нет. Гарнизон защищает замок самостоятельно.';
      this.root.append(note);
    }

    // Найм существ
    const recruitSec = document.createElement('div');
    recruitSec.className = 'town-section';
    const recruitTitle = document.createElement('h3');
    recruitTitle.textContent = 'Найм существ';
    recruitSec.append(recruitTitle);

    const creatureIds = Object.keys(CREATURES).filter(id => (town.faction !== 'duskhold' || CREATURES[id].faction === 'duskhold') && ((town.dwellings?.[id] !== undefined) || town.buildings?.[`dwelling_${id}`]));
    if (creatureIds.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'town-note';
      empty.textContent = 'Постройте казармы для найма существ.';
      recruitSec.append(empty);
    } else {
      const list = document.createElement('div');
      list.className = 'town-list';
      for (const cid of creatureIds) {
        const cdef = CREATURES[cid];
        const avail = town.dwellings?.[cid] ?? 0;
        const maxAfford = maxRecruitCount(town, player.resources, cid);
        const cur = this.amounts[cid] ?? (maxAfford > 0 ? maxAfford : 1);
        const count = avail > 0 ? Math.max(1, Math.min(avail, cur)) : 0;
        this.amounts[cid] = count || 1;

        const card = document.createElement('div');
        card.className = 'town-card';
        card.id = `recruit-${cid}`;

        const topRow = document.createElement('div');
        topRow.className = 'card-row';
        const portrait = createSpriteCanvas(46, 46, (c) => drawUnitSprite(c, cid, 23, 24, 40, 1, { side: 'attacker', context: 'portrait' }), 'unit-portrait');

        const info = document.createElement('div');
        info.className = 'card-info';
        const name = document.createElement('div');
        name.className = 'card-title';
        name.textContent = `${cdef.name} · доступно: ${avail}`;
        const stats = document.createElement('div');
        stats.className = 'card-meta';
        stats.textContent = `Атк ${cdef.attack} · Защ ${cdef.defense} · Урон ${cdef.minDmg}–${cdef.maxDmg} · ОЗ ${cdef.hp} · Скор ${cdef.speed} · Цена: ${formatCost(cdef.cost)}`;
        info.append(name, stats);
        topRow.append(portrait, info);

        const controls = document.createElement('div');
        controls.className = 'recruit-controls';

        const minusBtn = document.createElement('button');
        minusBtn.textContent = '−';
        minusBtn.disabled = avail <= 0 || count <= 1;
        minusBtn.onclick = () => { this.amounts[cid] = Math.max(1, count - 1); this.render(); };

        const plusBtn = document.createElement('button');
        plusBtn.textContent = '+';
        plusBtn.disabled = avail <= 0 || count >= avail;
        plusBtn.onclick = () => { this.amounts[cid] = Math.min(avail, count + 1); this.render(); };

        const maxBtn = document.createElement('button');
        maxBtn.textContent = 'Макс';
        maxBtn.disabled = maxAfford <= 0;
        maxBtn.onclick = () => { this.amounts[cid] = Math.max(1, maxAfford); this.render(); };

        const check = count > 0 ? canRecruit(town, hero, player.resources, cid, count) : { ok: false, reason: 'Нет доступных существ' };
        const hireBtn = document.createElement('button');
        hireBtn.className = 'primary';
        hireBtn.textContent = count > 0 ? `Нанять ${count} (${formatCost(recruitCost(cid, count))})` : 'Нет в запасе';
        hireBtn.disabled = !check.ok;
        hireBtn.onclick = () => this.hooks.onRecruit(town.id, cid, count);

        controls.append(minusBtn, plusBtn, maxBtn, hireBtn);
        card.append(topRow, controls);
        if (!check.ok && count > 0 && check.reason) {
          const err = document.createElement('div');
          err.className = 'card-reason';
          err.textContent = check.reason;
          card.append(err);
        }
        list.append(card);
      }
      recruitSec.append(list);
    }
    this.root.append(recruitSec);

    // Постройки
    const buildSec = document.createElement('div');
    buildSec.className = 'town-section';
    const buildTitle = document.createElement('h3');
    buildTitle.textContent = 'Постройки (лимит: 1 в день)';
    const buildList = document.createElement('div');
    buildList.className = 'town-list';

    for (const bid of BUILDING_ORDER) {
      const def = BUILDINGS[bid];
      if (!def || (def.faction && def.faction !== town.faction) || (town.faction === 'duskhold' && def.creatureId && !def.faction)) continue;
      const built = !!town.buildings?.[bid];
      const check = canBuild(town, player.resources, bid);

      const card = document.createElement('div');
      card.className = built ? 'town-card built' : 'town-card';
      card.id = `build-${bid}`;

      const info = document.createElement('div');
      info.className = 'card-info';
      const titleEl = document.createElement('div');
      titleEl.className = 'card-title';
      titleEl.textContent = built ? `${def.name} · Построено` : def.name;
      const descEl = document.createElement('div');
      descEl.className = 'card-meta';
      const reqNames = def.requires.length ? ` · Требует: ${def.requires.map(r => BUILDINGS[r]?.name ?? r).join(', ')}` : '';
      descEl.textContent = `${def.desc} Цена: ${formatCost(def.cost)}${reqNames}`;
      info.append(titleEl, descEl);

      const actions = document.createElement('div');
      actions.className = 'build-actions';
      if (!built) {
        const btn = document.createElement('button');
        btn.className = check.ok ? 'primary' : '';
        btn.textContent = 'Построить';
        btn.disabled = !check.ok;
        btn.onclick = () => this.hooks.onBuild(town.id, bid);
        actions.append(btn);
        if (!check.ok && check.reason) {
          const reason = document.createElement('span');
          reason.className = 'card-reason';
          reason.textContent = check.reason;
          actions.append(reason);
        }
      }
      card.append(info, actions);
      buildList.append(card);
    }
    buildSec.append(buildTitle, buildList);
    this.root.append(buildSec);

    this.root.scrollTop = prevScroll;
    requestAnimationFrame(() => this.paintPanorama(town));
  }
}
