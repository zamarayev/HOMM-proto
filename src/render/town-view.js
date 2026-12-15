// @ts-check
// DOM-экран города (TOWN_SCREEN): постройки, ресурсы, армия героя и найм существ.
import { RESOURCE_IDS } from '../data/types.js';
import { RESOURCES } from '../data/resources.js';
import { BUILDINGS, BUILDING_ORDER, townDailyGold } from '../data/buildings.js';
import { CREATURES } from '../data/creatures.js';
import { canBuild, canRecruit, maxRecruitCount, recruitCost } from '../core/town.js';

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
   *   onExit: () => void
   * }} hooks
   */
  constructor(root, hooks) {
    this.root = root;
    this.hooks = hooks;
    /** @type {string | null} */
    this.townId = null;
    /** @type {Record<string, number>} */
    this.amounts = {};
  }

  /** @param {string} townId */
  open(townId) {
    this.townId = townId;
    this.render();
  }

  render() {
    if (!this.townId) return;
    const st = this.hooks.getState();
    const town = st.towns.find((/** @type {any} */ t) => t.id === this.townId);
    if (!town) return;
    const player = st.players.find((/** @type {any} */ p, /** @type {number} */ i) => (p.id ?? i) === town.owner) ?? st.players[0];
    const hero = st.heroes.find((/** @type {any} */ h) => h.owner === town.owner && h.x === town.x && h.y === town.y) ?? null;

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

    // Ресурсы игрока внутри экрана города
    const resPanel = document.createElement('div');
    resPanel.className = 'town-section';
    const resTitle = document.createElement('h3');
    resTitle.textContent = 'Казна';
    const resGrid = document.createElement('div');
    resGrid.className = 'town-res-grid';
    for (const id of RESOURCE_IDS) {
      const chip = document.createElement('span');
      chip.className = 'town-res-chip';
      chip.textContent = `${RESOURCES[id].name}: ${player.resources[id] ?? 0}`;
      resGrid.append(chip);
    }
    resPanel.append(resTitle, resGrid);
    this.root.append(resPanel);

    // Армия героя (7 слотов)
    const armySec = document.createElement('div');
    armySec.className = 'town-section';
    const armyTitle = document.createElement('h3');
    armyTitle.textContent = hero ? `Армия героя (${hero.name}, 7 слотов)` : 'Армия героя (герой не в городе)';
    const armyGrid = document.createElement('div');
    armyGrid.className = 'town-army';
    for (let i = 0; i < 7; i++) {
      const slot = hero?.army?.[i] ?? null;
      const cell = document.createElement('div');
      cell.className = slot ? 'army-slot filled' : 'army-slot';
      if (slot && CREATURES[slot.creatureId]) {
        const nameEl = document.createElement('div');
        nameEl.className = 'slot-name';
        nameEl.textContent = CREATURES[slot.creatureId].name;
        const cntEl = document.createElement('div');
        cntEl.className = 'slot-count';
        cntEl.textContent = `${slot.count}`;
        cell.append(nameEl, cntEl);
      } else {
        cell.textContent = `${i + 1}. Пусто`;
      }
      armyGrid.append(cell);
    }
    armySec.append(armyTitle, armyGrid);
    this.root.append(armySec);

    // Найм существ
    const recruitSec = document.createElement('div');
    recruitSec.className = 'town-section';
    const recruitTitle = document.createElement('h3');
    recruitTitle.textContent = 'Найм существ';
    recruitSec.append(recruitTitle);

    const creatureIds = Object.keys(CREATURES).filter(id => (town.dwellings?.[id] !== undefined) || town.buildings?.[`dwelling_${id}`]);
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
        const info = document.createElement('div');
        info.className = 'card-info';
        const name = document.createElement('div');
        name.className = 'card-title';
        name.textContent = `${cdef.name} · доступно: ${avail}`;
        const stats = document.createElement('div');
        stats.className = 'card-meta';
        stats.textContent = `Атк ${cdef.attack} · Защ ${cdef.defense} · Урон ${cdef.minDmg}-${cdef.maxDmg} · ОЗ ${cdef.hp} · Цена: ${formatCost(cdef.cost)}`;
        info.append(name, stats);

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
        card.append(info, controls);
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
      if (!def) continue;
      const built = !!town.buildings?.[bid];
      const check = canBuild(town, player.resources, bid);

      const card = document.createElement('div');
      card.className = built ? 'town-card built' : 'town-card';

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
  }
}
