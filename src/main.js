// @ts-check
import { RESOURCE_IDS, createHero, createResourcePool, createCreatureStack } from './data/types.js';
import { CREATURES } from './data/creatures.js';
import { RESOURCES } from './data/resources.js';
import { createScenarioState, normalizeLoadedScenarioState } from './core/scenario-loader.js';
import { calendar, endTurn } from './core/turn-system.js';
import { initializeTownRecoveryState } from './core/town-recovery.js';
import { runAiTurnAnimated } from './core/ai-player.js';
import { findOwnedHero } from './core/hero-selection.js';
import { GameModeMachine, MODES } from './core/state-machine.js';
import {
  applyBattleResult,
  applyHeroBattleResult,
  applyTownBattleResult,
  endDayCycleAnimated,
  findTownAt,
  planMove,
  retreatFromEncounter,
  stepHero,
  visitTile
} from './core/adventure.js';
import { buildStructure, recruitCreature, transferArmyStack, ensureTownGarrisons } from './core/town.js';
import {
  createBattle,
  estimateWinChance,
  getSurvivingAttackerStacks,
  getSurvivingDefenderStacks,
  runToEnd
} from './core/combat.js';
import { reachableSteps } from './core/pathfinding.js';
import { save, load, clearSave, SAVE_VERSION } from './core/save.js';
import { AdventureView } from './render/adventure-view.js';
import { TownView } from './render/town-view.js';
import { CombatView } from './render/combat-view.js';
import { HeroView } from './render/hero-view.js';
import { onAssetReady } from './render/assets.js';
import { drawHeroPortrait, drawUnitSprite } from './render/sprites.js';
import { sfx } from './audio/sfx.js';

const bridgeTestMode = typeof location === 'object' && new URLSearchParams(location.search).get('bridgeTest') === '1';
function createBridgeTestPlaceholderState() {
  return {
    version: SAVE_VERSION,
    day: 1,
    currentPlayer: 0,
    players: [
      { id: 0, name: 'Игрок', isAI: false, resources: createResourcePool({}) },
      { id: 1, name: 'ИИ', isAI: true, resources: createResourcePool({}) }
    ],
    heroes: [createHero({ id: 'bt-h1', name: 'Инспектор', gender: 'male', x: 0, y: 0, attack: 1, defense: 1 })],
    towns: [],
    map: { width: 1, height: 1, terrain: new Uint8Array(1), roads: [false], objects: [] }
  };
}
function persistGameState() {
  if (!bridgeTestMode) save(state);
}
const loadedState = bridgeTestMode ? null : load();
let state = ensureTownGarrisons(bridgeTestMode ? createBridgeTestPlaceholderState()
  : loadedState ? normalizeLoadedScenarioState(loadedState) : createScenarioState('classic'));
initializeTownRecoveryState(state);
const machine = new GameModeMachine(MODES.ADVENTURE_MAP);
const $ = id => /** @type {HTMLElement} */ (document.getElementById(id));
const mapEl = /** @type {HTMLCanvasElement} */ ($('map'));
const townEl = $('town-screen');
const combatEl = $('combat-screen');
const encounterEl = $('encounter-modal');
const heroModalEl = $('hero-modal');
const defeatEl = $('defeat-screen');
const settingsModalEl = $('settings-modal');
const scenarioSelect = /** @type {HTMLSelectElement} */ ($('scenario-select'));
const btnHero = /** @type {HTMLButtonElement} */ ($('btn-hero'));
const btnTown = /** @type {HTMLButtonElement} */ ($('btn-town'));
const barEl = $('bar');

const view = new AdventureView(mapEl, () => state);
/** @type {ReturnType<typeof planMove>} */
let pending = null;
let moving = false;
let processingDay = false;
/** @type {{monster: any, prevPos: {x:number, y:number}} | null} */
let activeEncounter = null;
let activeTownEncounter = null;
let activeHeroEncounter = null;
let activeAiEncounter = null;
let oddsToken = 0;

/** @type {{ type: 'hero' | 'town', id: string }} */
let selectedContext = { type: 'hero', id: state.heroes[0]?.id ?? 'h1' };
let selectedHeroId = state.heroes[0]?.id ?? 'h1';
let selectedTownId = state.towns[0]?.id ?? 't1';

const DOUBLE_TAP_MS = 350;
const CYCLE_DELAY_MS = DOUBLE_TAP_MS + 20;
/** @type {Record<'hero'|'town', { armed: boolean, lastTapAt: number, cycleTimer: number | null }>} */
const navTap = {
  hero: { armed: false, lastTapAt: 0, cycleTimer: null },
  town: { armed: false, lastTapAt: 0, cycleTimer: null }
};
/** @param {'hero'|'town'} [type] */
function clearNavTimer(type) {
  const keys = type ? [type] : /** @type {const} */ (['hero', 'town']);
  for (const k of keys) {
    if (navTap[k].cycleTimer !== null) {
      clearTimeout(navTap[k].cycleTimer);
      navTap[k].cycleTimer = null;
    }
  }
}
/** @param {'hero'|'town'} [type] */
function resetNavTap(type) {
  const keys = type ? [type] : /** @type {const} */ (['hero', 'town']);
  clearNavTimer(type);
  for (const k of keys) {
    navTap[k].armed = false;
    navTap[k].lastTapAt = 0;
  }
}

const playerHeroes = () => state.heroes.filter(h => h.owner === 0);
const playerTowns = () => state.towns.filter(t => t.owner === 0);
const hero = () => findOwnedHero(state.heroes, selectedHeroId, 0);
const activeTown = () => playerTowns().find(t => t.id === selectedTownId) ?? playerTowns()[0] ?? null;
const player0 = () => state.players[0];
function say(t) { $('msg').textContent = t; }

function showHumanDefeatScreen() {
  if (!defeatEl) return;
  const player = player0();
  const dayLabel = document.getElementById('defeat-day');
  const nameLabel = document.getElementById('defeat-player');
  if (dayLabel) dayLabel.textContent = `День ${state.day}`;
  if (nameLabel) nameLabel.textContent = player?.name ?? 'Игрок';
  defeatEl.hidden = false;
  resetNavTap();
  setPending(null);
}

function syncContextButton() {
  const isTown = selectedContext.type === 'town';
  btnHero.classList.toggle('ctx-active', !isTown);
  btnTown.classList.toggle('ctx-active', isTown);
  btnHero.disabled = playerHeroes().length === 0;
  btnTown.disabled = playerTowns().length === 0;
  view.setSelection(selectedContext);
}

/**
 * @param {'hero'|'town'} type
 * @param {string} id
 * @param {boolean} [center]
 */
function selectContext(type, id, center = false) {
  if (type === 'hero') {
    const selected = playerHeroes().find(h => h.id === id) ?? playerHeroes()[0] ?? null;
    selectedHeroId = selected?.id ?? '';
    selectedContext = { type: 'hero', id: selectedHeroId };
  } else {
    selectedContext = { type: 'town', id };
    selectedTownId = id;
  }
  syncContextButton();
  if (center) {
    const entity = type === 'town'
      ? state.towns.find(t => t.id === id)
      : state.heroes.find(h => h.id === id);
    if (entity) view.centerOn(entity.x, entity.y);
  }
}

const heroView = new HeroView(heroModalEl, {
  onArmyChange: () => {
    save(state);
    hud();
    if (machine.mode === MODES.TOWN_SCREEN) townView.render();
  },
  onEnterTown: (townId) => {
    selectContext('town', townId, false);
    machine.transition(MODES.TOWN_SCREEN, { townId });
  },
  onClose: () => {
    if (machine.mode === MODES.ADVENTURE_MAP) {
      selectContext(selectedContext.type, selectedContext.id, false);
    }
  }
});

/** @param {import('./data/types.js').Hero} h */
function openHeroModal(h) {
  if (!h || h.owner !== 0) return;
  resetNavTap();
  const inTownScreen = machine.mode === MODES.TOWN_SCREEN;
  const townHere = findTownAt(state, h.x, h.y);
  const enterTownId = (!inTownScreen && townHere && townHere.owner === h.owner) ? townHere.id : null;
  heroView.open(h, { inTownScreen, enterTownId });
}

function hud() {
  const c = calendar(state.day), h = hero(), r = player0().resources;
  $('cal').textContent = `День ${c.dayOfWeek} · нед. ${c.week} · мес. ${c.month}`;
  $('mp').textContent = h ? `Ходы: ${h.movementPoints}/${h.movementMax}` : 'Герои игрока: нет';
  btnHero.disabled = !h;
  if (selectedContext.type === 'hero') {
    selectedHeroId = h?.id ?? '';
    selectedContext = { type: 'hero', id: selectedHeroId };
    view.setSelection(selectedContext);
  }
  const resEl = $('res');
  resEl.replaceChildren(...RESOURCE_IDS.map((id) => {
    const item = document.createElement('span');
    item.textContent = `${RESOURCES[id].short}: ${r[id]}`;
    return item;
  }));
}

function setPending(p) {
  pending = p; view.setPath(p, p ? p.reach : 0);
  if (!p) return;
  const days = p.reach < p.tiles.length ? ' (неск. дн.)' : '';
  say(`Путь: ${p.tiles.length} ш., ${Math.round(p.total)} ОД${days} · тапни снова — идти.`);
}

const townView = new TownView(townEl, {
  getState: () => state,
  onSay: say,
  onBuild: (townId, buildingId) => {
    const town = state.towns.find(t => t.id === townId);
    if (!town || town.owner !== 0) return say('Нельзя управлять чужим городом.');
    const res = buildStructure(town, player0(), buildingId);
    if (!res.ok) return say(res.reason ?? 'Не удалось построить.');
    sfx.play('build');
    save(state); hud(); townView.render();
    say(`Построено: ${res.building?.name}.`);
  },
  onRecruit: (townId, creatureId, count) => {
    const town = state.towns.find(t => t.id === townId);
    if (!town || town.owner !== 0) return say('Нельзя нанимать войска в чужом городе.');
    const h = state.heroes.find(x => x.owner === town.owner && x.x === town.x && x.y === town.y) ?? null;
    const res = recruitCreature(town, h, player0(), creatureId, count);
    if (!res.ok) return say(res.reason ?? 'Найм невозможен.');
    sfx.play('recruit');
    save(state); hud(); townView.render();
    say(`Нанято: ${CREATURES[creatureId].name} ×${count}.`);
  },
  onSendHero: (townId) => {
    const town = state.towns.find(t => t.id === townId);
    const h = hero();
    if (!town || !h) return;
    sfx.play('click');
    selectContext('hero', h.id, false);
    machine.transition(MODES.ADVENTURE_MAP);
    const p = planMove(state, h, town.x, town.y);
    if (!p) return say('Путь к замку перекрыт.');
    setPending(p);
    if (h.movementPoints > 0) go();
  },
  onTransferStack: (townId, fromSide, fromSlot, count) => {
    const town = state.towns.find(t => t.id === townId);
    const hostileHero = town && state.heroes.find(x => x.owner !== 0 && x.x === town.x && x.y === town.y);
    const h = town && state.heroes.find(x => x.owner === town.owner && x.x === town.x && x.y === town.y);
    if (!town || town.owner !== 0) return say('Нельзя менять гарнизон чужого города.');
    if (hostileHero) return say('В городе находится вражеский герой. Сначала начните бой.');
    if (!h) return say('Для обмена войсками герой должен находиться в этом городе.');
    const source = fromSide === 'garrison' ? town.garrison : h.army;
    const target = fromSide === 'garrison' ? h.army : town.garrison;
    const result = transferArmyStack(source, target, fromSlot, count);
    if (!result.ok) return say(result.reason ?? 'Не удалось переместить отряд.');
    sfx.play('click');
    save(state); hud(); townView.render();
    say(`Перемещено существ: ${count}.`);
  },
  onOpenHero: (heroId) => {
    const h = state.heroes.find(x => x.id === heroId);
    if (!h) return;
    sfx.play('click');
    openHeroModal(h);
  },
  onExit: () => {
    sfx.play('click');
    machine.transition(MODES.ADVENTURE_MAP);
    say('Возвращение на карту приключений.');
  }
});

const combatView = new CombatView(combatEl, {
  onSay: say,
  onComplete: (outcome) => {
    if (activeAiEncounter) {
      const encounter = activeAiEncounter;
      activeAiEncounter = null;
      // The AI turn is still in progress. Persist only after endDayCycleAnimated
      // has completed the full player cycle and returned control to player 0.
      machine.transition(MODES.ADVENTURE_MAP);
      if (encounter.kind === 'town_defense') {
        say(outcome.winner === 'defender'
          ? 'Гарнизон удержал город. Вражеский герой отступил.'
          : 'Гарнизон разбит. Вражеский герой захватил город.');
      } else {
        say((state.heroes.find(h => h.id === encounter.heroId)?.name ?? 'ИИ') + (outcome.winner === 'attacker' ? ' одержал победу.' : ' потерпел поражение.'));
      }
      encounter.resolve(outcome);
      return;
    }
    if (activeHeroEncounter) {
      const encounter = activeHeroEncounter;
      const attacker = state.heroes.find(h => h.id === encounter.heroId);
      const defender = state.heroes.find(h => h.id === encounter.enemyHeroId);
      activeHeroEncounter = null;
      if (attacker && defender) {
        const result = applyHeroBattleResult(state, attacker, defender, outcome, outcome.survivors, outcome.defenderSurvivors, encounter.prevPos, encounter.targetPos, encounter.moveCost);
        save(state);
        machine.transition(MODES.ADVENTURE_MAP);
        // При поражении герой удалён из активного списка; выбираем другого
        // доступного героя игрока, если он остался.
        if (result.winner === 'attacker') {
          selectContext('hero', attacker.id, true);
        } else {
          const nextPlayerHero = playerHeroes()[0];
          if (nextPlayerHero) selectContext('hero', nextPlayerHero.id, true);
          else {
            selectedContext = { type: 'hero', id: '' };
            selectedHeroId = '';
            syncContextButton();
          }
        }
        hud();
        if (result.winner === 'attacker') {
          const followUp = visitTile(state, attacker);
          const townBattle = followUp.find(event => event.type === 'town_encounter');
          const townEntry = followUp.find(event => event.type === 'enter_town');
          if (townBattle) {
            const town = state.towns.find(t => t.id === townBattle.townId);
            if (town) openTownEncounterModal(town, encounter.prevPos);
          } else if (townEntry) {
            selectContext('town', townEntry.townId, true);
            machine.transition(MODES.TOWN_SCREEN, { townId: townEntry.townId });
            say(attacker.name + ' победил ' + defender.name + '. Город захвачен.');
          } else {
            say(attacker.name + ' победил ' + defender.name + '.');
          }
        } else {
          say(defender.name + ' победил ' + attacker.name + '. Нападавший отступил.');
        }
        view.requestFrame();
        return;
      }
    }
    if (activeTownEncounter) {
      const encounter = activeTownEncounter;
      const town = state.towns.find(t => t.id === encounter.townId);
      const h = state.heroes.find(x => x.id === encounter.heroId);
      activeTownEncounter = null;
      if (town && h) {
        const result = applyTownBattleResult(state, h, town, outcome, outcome.survivors, outcome.defenderSurvivors, encounter.prevPos);
        save(state);
        machine.transition(MODES.ADVENTURE_MAP);
        if (result.captured) {
          selectContext('town', town.id, true);
          machine.transition(MODES.TOWN_SCREEN, { townId: town.id });
          say(`Гарнизон разбит. Город ${town.name} захвачен.`);
        } else {
          selectContext('hero', h.id, true);
          say(`Гарнизон удержал город ${town.name}. Герой отступил.`);
        }
        hud();
        return;
      }
    }
    let guardedRewardMessage = '';
    if (activeEncounter) {
      const encounter = activeEncounter;
      const currentHero = hero();
      if (currentHero) {
        applyBattleResult(state, currentHero, encounter.monster, outcome, outcome.survivors, encounter.prevPos);
        if (outcome.winner === 'attacker') {
          const rewardEvents = visitTile(state, currentHero);
          const rewards = [];
          for (const ev of rewardEvents) {
            if (ev.type === 'pickup') {
              sfx.play('pickup');
              view.addPopup(currentHero.x, currentHero.y, `+${ev.amount} ${RESOURCES[ev.resource].short}`, '#fde047');
              rewards.push(`+${ev.amount} ${RESOURCES[ev.resource].name.toLowerCase()}`);
            } else if (ev.type === 'capture_mine') {
              sfx.play('capture');
              view.addPopup(currentHero.x, currentHero.y, `Шахта +${ev.dailyIncome}/д`, '#86efac');
              rewards.push(`захвачена ${RESOURCES[ev.resource].mineName.toLowerCase()} (+${ev.dailyIncome}/д)`);
            }
          }
          if (rewards.length) guardedRewardMessage = ` Победа! ${rewards.join(' · ')}.`;
        }
      }
      activeEncounter = null;
    }
    save(state);
    machine.transition(MODES.ADVENTURE_MAP);
    if (outcome.winner === 'attacker') {
      say((outcome.isQuick ? 'Быстрый бой завершён победой!' : 'Победа в бою! Отряд повержен.') + guardedRewardMessage);
    } else {
      say('Поражение. Герой вернулся на предыдущую клетку без армии.');
    }
  }
});

/**
 * Перерисовка только canvas-элементов открытого окна встречи (без пересоздания DOM и обработчиков).
 */
function paintEncounterCanvases() {
  if (!encounterEl || encounterEl.hidden || !activeEncounter?.monster) return;
  const monster = activeEncounter.monster;
  const dpr = window.devicePixelRatio || 1;
  /** @param {HTMLCanvasElement | null} cv @param {number} size @param {(ctx: CanvasRenderingContext2D) => void} fn */
  const paintBox = (cv, size, fn) => {
    if (!cv) return;
    cv.width = Math.round(size * dpr);
    cv.height = Math.round(size * dpr);
    cv.style.width = `${size}px`;
    cv.style.height = `${size}px`;
    const ctx = cv.getContext('2d');
    if (ctx) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, size, size);
      fn(ctx);
    }
  };
  const currentHero = hero();
  if (currentHero) {
    paintBox(/** @type {HTMLCanvasElement | null} */ (document.getElementById('enc-hero-cv')), 42,
      (ctx) => drawHeroPortrait(ctx, 21, 21, 40, '#b91c1c', currentHero.gender));
  }
  paintBox(/** @type {HTMLCanvasElement | null} */ (document.getElementById('enc-enemy-cv')), 46,
    (ctx) => drawUnitSprite(ctx, monster.creatureId, 23, 24, 40, -1, { side: 'defender', context: 'portrait' }));
  encounterEl.querySelectorAll('canvas.enc-icon').forEach((node) => {
    const cv = /** @type {HTMLCanvasElement} */ (node);
    const cid = cv.dataset.cid ?? 'spearman';
    paintBox(cv, 26, (ctx) => drawUnitSprite(ctx, cid, 13, 14, 24, 1, { side: 'attacker', context: 'portrait' }));
  });
}

/**
 * Перерисовка активного экрана после загрузки атласа спрайтов.
 */
function requestRedraw() {
  if (machine.mode === MODES.ADVENTURE_MAP) view.requestFrame();
  else if (machine.mode === MODES.TOWN_SCREEN) townView.render();
  else if (machine.mode === MODES.COMBAT_SCREEN && !combatView.cv.hidden) combatView.render();
  if (heroModalEl && !heroModalEl.hidden) heroView.render();
  if (encounterEl && !encounterEl.hidden && activeEncounter) paintEncounterCanvases();
}

onAssetReady(requestRedraw);
addEventListener('homm-asset-loaded', requestRedraw);
if (typeof location === 'object' && new URLSearchParams(location.search).get('tune') === '1') {
  import('./render/scale-tuner.js')
    .then(({ initScaleTuner }) => initScaleTuner({ onChange: requestRedraw }))
    .catch(() => {});
}
if (bridgeTestMode) {
  import('./render/bridge-test-map.js')
    .then(({ createBridgeTestState, initBridgeTestDiagnostics, BRIDGE_TEST_MAP_CENTER, BRIDGE_TEST_MAP_WIDTH, BRIDGE_TEST_MAP_HEIGHT }) => {
      state = createBridgeTestState();
      selectedContext = { type: 'hero', id: state.heroes[0].id };
      selectedHeroId = state.heroes[0].id;
      selectedTownId = '';
      if (view.w > 0 && view.h > 0) {
        const fitT = Math.floor(Math.min(view.w / BRIDGE_TEST_MAP_WIDTH, view.h / BRIDGE_TEST_MAP_HEIGHT));
        view.tile = Math.max(24, Math.min(72, fitT));
      }
      view.centerOn(BRIDGE_TEST_MAP_CENTER.x, BRIDGE_TEST_MAP_CENTER.y);
      initBridgeTestDiagnostics({ view, getMap: () => state.map });
      view.requestFrame();
      say('Диагностика мостов (?bridgeTest=1): сохранение отключено.');
    })
    .catch(() => {
      say('Не удалось загрузить диагностическую карту мостов.');
    });
}
if (typeof location === 'object' && new URLSearchParams(location.search).get('perf') === '1') {
  import('./render/perf-monitor.js')
    .then(({ initPerfDiagnostics }) => initPerfDiagnostics({ view }))
    .catch(() => {});
}

function buildEnemyArmy(monster) {
  const def = CREATURES[monster.creatureId];
  return [createCreatureStack(monster.creatureId, monster.count, def.hp)];
}

function openTownEncounterModal(town, prevPos) {
  const h = hero();
  if (!h) return;
  activeTownEncounter = { townId: town.id, prevPos, heroId: h.id };
  const attackers = h.army.filter(s => s && s.count > 0);
  const defenders = (town.garrison ?? []).filter(s => s && s.count > 0);
  const stackList = stacks => stacks.map(s => {
    const def = CREATURES[s.creatureId];
    return '<div class="enc-stack-row"><span>' + (def?.name ?? s.creatureId) + ' ×' + s.count + '</span></div>';
  }).join('');
  encounterEl.innerHTML = `
    <div class="modal-card">
      <h2>Гарнизон города: ${town.name}</h2>
      <div class="enc-versus">
        <div class="enc-side">
          <div class="enc-side-title">${h.name} · атакующий</div>
          <div class="enc-stacks">${stackList(attackers) || '<div class="enc-side-sub">Нет войск</div>'}</div>
        </div>
        <div class="enc-side">
          <div class="enc-side-title">Защитники · гарнизон</div>
          <div class="enc-stacks">${stackList(defenders)}</div>
        </div>
      </div>
      <div class="odds-wrap">
        <div id="enc-odds" class="modal-odds">Оценка шансов: расчёт…</div>
        <div class="odds-track"><div id="enc-odds-fill" class="odds-fill"></div></div>
      </div>
      <div class="modal-actions">
        <button id="enc-fight" class="primary" type="button">В бой</button>
        <button id="enc-quick" type="button">Быстрый бой</button>
        <button id="enc-retreat" type="button">Отступить</button>
      </div>
    </div>`;
  encounterEl.hidden = false;
  say(`Город ${town.name} защищён гарнизоном. Выберите действие.`);
  const token = ++oddsToken;
  const schedule = typeof requestIdleCallback === 'function'
    ? fn => requestIdleCallback(fn)
    : fn => setTimeout(fn, 16);
  schedule(() => {
    if (token !== oddsToken || encounterEl.hidden) return;
    const pct = estimateWinChance(h.army, town.garrison, { attackerAttack: h.attack, attackerDefense: h.defense });
    const displayPct = Math.round(pct / 10) * 10;
    const oddsEl = document.getElementById('enc-odds');
    const fillEl = document.getElementById('enc-odds-fill');
    const color = displayPct >= 70 ? '#82e678' : displayPct >= 40 ? '#facc15' : '#ef6456';
    if (oddsEl) {
      oddsEl.textContent = `Ориентировочный прогноз: ~${displayPct}%`;
      oddsEl.style.color = color;
    }
    if (fillEl) {
      fillEl.style.width = `${displayPct}%`;
      fillEl.style.background = color;
    }
  });
  document.getElementById('enc-fight').onclick = () => {
    sfx.play('click');
    encounterEl.hidden = true;
    machine.transition(MODES.COMBAT_SCREEN, { townBattle: true, quick: false });
  };
  document.getElementById('enc-quick').onclick = () => {
    sfx.play('click');
    encounterEl.hidden = true;
    machine.transition(MODES.COMBAT_SCREEN, { townBattle: true, quick: true });
  };
  document.getElementById('enc-retreat').onclick = () => {
    sfx.play('click');
    retreatFromEncounter(h, prevPos);
    activeTownEncounter = null;
    encounterEl.hidden = true;
    save(state);
    hud();
    view.centerOn(h.x, h.y);
    say('Отступление от города. Очки хода не возвращаются.');
  };
}

function openHeroExchangeModal(otherHero) {
  const current = hero();
  if (!current || !otherHero || current.owner !== otherHero.owner) return;
  const rows = (army, side) => army.map((stack, index) => {
    if (!stack || stack.count <= 0) return '';
    const name = CREATURES[stack.creatureId]?.name ?? stack.creatureId;
    return `<div class="enc-stack-row"><span>${name} ×${stack.count}</span><input id="exchange-${side}-${index}" type="number" min="1" max="${stack.count}" value="${stack.count}" style="width:64px"><button type="button" data-transfer="${side}" data-slot="${index}">${side === 'left' ? '→' : '←'}</button></div>`;
  }).join('');
  encounterEl.innerHTML = `<div class="modal-card"><h2>Обмен между героями</h2><div class="enc-versus">
    <div class="enc-side"><div class="enc-side-title">${current.name}</div><div class="enc-stacks">${rows(current.army, 'left') || 'Нет войск'}</div></div>
    <div class="enc-side"><div class="enc-side-title">${otherHero.name}</div><div class="enc-stacks">${rows(otherHero.army, 'right') || 'Нет войск'}</div></div>
    </div><div class="modal-actions"><button id="exchange-close" class="primary" type="button">Готово</button></div></div>`;
  encounterEl.hidden = false;
  encounterEl.querySelectorAll('[data-transfer]').forEach(button => {
    button.onclick = () => {
      const side = button.dataset.transfer, index = Number(button.dataset.slot);
      const from = side === 'left' ? current : otherHero, to = side === 'left' ? otherHero : current;
      const input = document.getElementById(`exchange-${side}-${index}`);
      const amount = Math.max(1, Math.min(from.army[index]?.count ?? 0, Number(input?.value) || 1));
      const result = transferArmyStack(from.army, to.army, index, amount);
      if (!result.ok) return say(result.reason ?? 'Не удалось передать отряд.');
      save(state); hud(); openHeroExchangeModal(otherHero);
    };
  });
  document.getElementById('exchange-close').onclick = () => { encounterEl.hidden = true; save(state); hud(); view.requestFrame(); };
  say(`Герои встретились: ${current.name} и ${otherHero.name}. Можно передавать войска в обе стороны.`);
}

function openEncounterModal(monster, prevPos) {
  const h = hero();
  if (!h) return;
  activeEncounter = { monster, prevPos };
  const def = CREATURES[monster.creatureId];
  const stacks = h.army.filter(/** @return {s is NonNullable<typeof s>} */ s => !!s && s.count > 0);
  const heroStacksHtml = stacks.length
    ? stacks.map(s => `<div class="enc-stack-row"><canvas class="enc-icon" data-cid="${s.creatureId}" data-side="attacker" width="26" height="26"></canvas><span>${CREATURES[s.creatureId]?.name ?? s.creatureId} ×${s.count}</span></div>`).join('')
    : '<div class="enc-side-sub">Нет войск</div>';
  const enemyStats = def
    ? `Атк ${def.attack} · Защ ${def.defense} · Урон ${def.minDmg}–${def.maxDmg} · ОЗ ${def.hp} · Скор ${def.speed}`
    : '';

  encounterEl.innerHTML = `
    <div class="modal-card">
      <h2>Встреча с нейтральным отрядом</h2>
      <div class="enc-versus">
        <div class="enc-side">
          <div class="enc-side-head">
            <canvas id="enc-hero-cv" class="hero-avatar" width="42" height="42"></canvas>
            <div>
              <div class="enc-side-title">${h.name}</div>
              <div class="enc-side-sub">Атк ${h.attack} · Защ ${h.defense}</div>
            </div>
          </div>
          <div class="enc-stacks">${heroStacksHtml}</div>
        </div>
        <div class="enc-side">
          <div class="enc-side-head">
            <canvas id="enc-enemy-cv" class="unit-portrait" width="46" height="46"></canvas>
            <div>
              <div class="enc-side-title">${def?.name ?? monster.creatureId} ×${monster.count}</div>
              <div class="enc-side-sub">${enemyStats}</div>
            </div>
          </div>
        </div>
      </div>
      <div class="odds-wrap">
        <div id="enc-odds" class="modal-odds">Оценка шансов: расчёт…</div>
        <div class="odds-track"><div id="enc-odds-fill" class="odds-fill"></div></div>
      </div>
      <div class="modal-actions">
        <button id="enc-fight" class="primary" type="button">В бой</button>
        <button id="enc-quick" type="button">Быстрый бой</button>
        <button id="enc-retreat" type="button">Отступить</button>
      </div>
    </div>
  `;
  encounterEl.hidden = false;
  paintEncounterCanvases();

  say(`Обнаружен отряд: ${def?.name ?? monster.creatureId} ×${monster.count}. Выберите действие.`);

  const token = ++oddsToken;
  const enemyArmy = buildEnemyArmy(monster);
  const schedule = typeof requestIdleCallback === 'function'
    ? (/** @type {() => void} */ fn) => requestIdleCallback(fn)
    : (/** @type {() => void} */ fn) => setTimeout(fn, 16);
  schedule(() => {
    if (token !== oddsToken || encounterEl.hidden) return;
    const pct = estimateWinChance(h.army, enemyArmy, { attackerAttack: h.attack, attackerDefense: h.defense });
    const displayPct = Math.round(pct / 10) * 10;
    const oddsEl = document.getElementById('enc-odds');
    const fillEl = document.getElementById('enc-odds-fill');
    const verdict = displayPct >= 70 ? 'Уверенная победа' : displayPct >= 40 ? 'Шансы равны' : 'Опасный противник';
    const col = displayPct >= 70 ? '#82e678' : displayPct >= 40 ? '#facc15' : '#ef6456';
    if (oddsEl) {
      oddsEl.textContent = `Ориентировочный прогноз: ~${displayPct}% · ${verdict}`;
      oddsEl.style.color = col;
    }
    if (fillEl) {
      fillEl.style.width = `${displayPct}%`;
      fillEl.style.background = col;
    }
  });

  /** @type {HTMLButtonElement} */ (document.getElementById('enc-fight')).onclick = () => {
    sfx.play('click');
    encounterEl.hidden = true;
    machine.transition(MODES.COMBAT_SCREEN, { monster, quick: false });
  };
  /** @type {HTMLButtonElement} */ (document.getElementById('enc-quick')).onclick = () => {
    sfx.play('click');
    encounterEl.hidden = true;
    machine.transition(MODES.COMBAT_SCREEN, { monster, quick: true });
  };
  /** @type {HTMLButtonElement} */ (document.getElementById('enc-retreat')).onclick = () => {
    sfx.play('click');
    encounterEl.hidden = true;
    retreatFromEncounter(hero(), prevPos);
    activeEncounter = null;
    save(state);
    hud();
    view.centerOn(hero().x, hero().y);
    say('Отступление на предыдущую клетку. Очки хода не возвращаются.');
  };
}

machine
  .register(MODES.ADVENTURE_MAP, {
    enter: () => {
      resetNavTap();
      townEl.hidden = true;
      combatEl.hidden = true;
      mapEl.hidden = false;
      barEl.hidden = false;
      view.resize();
      selectContext(selectedContext.type, selectedContext.id, true);
      view.resume();
      hud();
    },
    exit: () => {
      setPending(null);
      mapEl.hidden = true;
      barEl.hidden = true;
      view.suspend();
    }
  })
  .register(MODES.TOWN_SCREEN, {
    enter: (payload) => {
      resetNavTap();
      const targetId = payload?.townId ?? activeTown()?.id ?? state.towns[0]?.id;
      if (targetId) selectContext('town', targetId, false);
      mapEl.hidden = true;
      barEl.hidden = true;
      combatEl.hidden = true;
      townEl.hidden = false;
      townView.open(targetId);
      hud();
    },
    exit: () => {
      townEl.hidden = true;
    }
  })
  .register(MODES.COMBAT_SCREEN, {
    enter: (payload) => {
      const monster = payload?.monster;
      const quick = payload?.quick;
      const aiBattle = payload?.aiBattle ?? null;
      const aiTownDefense = payload?.aiTownDefense === true;
      const aiHeroDefense = payload?.aiHeroDefense === true;
      const heroEncounter = payload?.heroBattle ? activeHeroEncounter : null;
      const townEncounter = payload?.townBattle ? activeTownEncounter : null;
      resetNavTap();
      heroView.close();
      mapEl.hidden = true;
      barEl.hidden = true;
      townEl.hidden = true;
      combatEl.hidden = false;
      const h = aiBattle ? state.heroes.find(x => x.id === activeAiEncounter?.heroId)
        : heroEncounter ? state.heroes.find(x => x.id === heroEncounter.heroId)
          : townEncounter ? state.heroes.find(x => x.id === townEncounter.heroId) : hero();
      if (!h) return;
      const town = townEncounter
        ? state.towns.find(t => t.id === townEncounter.townId)
        : aiTownDefense ? state.towns.find(t => t.id === activeAiEncounter?.townId) : null;
      const enemyHero = heroEncounter ? state.heroes.find(x => x.id === heroEncounter.enemyHeroId) : null;
      const battle = aiBattle ?? (enemyHero
        ? createBattle(h.army, enemyHero.army, Math.random, { attackerAttack: h.attack, attackerDefense: h.defense, defenderAttack: enemyHero.attack, defenderDefense: enemyHero.defense })
        : town
          ? createBattle(h.army, town.garrison ?? [], Math.random, { attackerAttack: h.attack, attackerDefense: h.defense })
          : createBattle(h.army, buildEnemyArmy(monster), Math.random, { attackerAttack: h.attack, attackerDefense: h.defense }));
      if (aiBattle) {
        combatView.outcomeContext = aiTownDefense ? 'town-defense' : aiHeroDefense ? 'hero-defense' : null;
        const playerSide = (aiTownDefense || aiHeroDefense) ? 'defender' : 'attacker';
        combatView.startManual(battle, { playerSide });
        combatView.autoMode = !(aiTownDefense || aiHeroDefense);
        combatView.updateControls();
        if (aiTownDefense) {
          say('Оборона города ' + (town?.name ?? ''));
        } else if (aiHeroDefense) {
          say('Защита героя ' + (state.heroes.find(x => x.id === activeAiEncounter?.heroId)?.name ?? 'ИИ') + ': твой герой — защитник.');
        } else {
          combatView.scheduleNextAi();
          say('Автобой ИИ: ' + h.name + ' против нейтрального отряда.');
        }
      } else if (quick) {
        const result = runToEnd(battle);
        const survivors = getSurvivingAttackerStacks(battle);
        const defenderSurvivors = getSurvivingDefenderStacks(battle);
        combatView.showOutcomeScreen(result, survivors, true, defenderSurvivors);
        say(town ? 'Быстрый бой за город завершён.' : 'Быстрый бой завершён.');
      } else {
        combatView.startManual(battle);
        say(enemyHero
          ? 'Столкновение героев: ' + h.name + ' против ' + enemyHero.name + '.'
          : town ? 'Бой с гарнизоном города. Тапните подсвеченный гекс для хода или атаки.' : 'Бой: тапните подсвеченный гекс для хода или атаки.');
      }
      hud();
    },
    exit: () => {
      combatView.clearTimer();
      combatEl.hidden = true;
    }
  });

view.onTap = (tx, ty) => {
  if (bridgeTestMode) return;
  if (moving || !encounterEl.hidden || !heroModalEl.hidden || machine.mode !== MODES.ADVENTURE_MAP) return;
  resetNavTap();
  const h = hero();
  if (!h) return say('У игрока не осталось героев.');
  const tappedHero = state.heroes.find(x => x.x === tx && x.y === ty);
  const tappedTown = playerTowns().find(t => t.x === tx && t.y === ty);

  if (selectedContext.type === 'town') {
    if (tappedTown) {
      setPending(null);
      sfx.play('click');
      if (tappedTown.id === selectedContext.id) {
        machine.transition(MODES.TOWN_SCREEN, { townId: tappedTown.id });
        return say(`Город ${tappedTown.name}: постройка и найм.`);
      }
      selectContext('town', tappedTown.id, true);
      return say(`Замок ${tappedTown.name}: тапните снова, чтобы войти.`);
    }
    if (tappedHero) {
      setPending(null);
      sfx.play('click');
      if (tappedHero.owner !== h.owner) {
        selectContext('hero', h.id, false);
        const attackPath = planMove(state, h, tappedHero.x, tappedHero.y);
        if (!attackPath) return say('К вражескому герою нельзя пройти.');
        setPending(attackPath);
        return say('Атака: повторное нажатие на мечи — подойти и вступить в бой.');
      }
      selectContext('hero', tappedHero.id, true);
      return say(`Герой ${tappedHero.name}: 2-й тап — меню героя.`);
    }
    selectContext('hero', h.id, false);
    const p = planMove(state, h, tx, ty);
    if (!p) { setPending(null); return say('Туда не пройти.'); }
    setPending(p);
    return;
  }

  // Режим героя: повторный тап по конечной точке маршрута запускает движение (в том числе к замку)
  if (pending && pending.target.x === tx && pending.target.y === ty) {
    return go();
  }

  if (tappedHero) {
    sfx.play('click');
    if (tappedHero.id !== h.id && tappedHero.owner !== h.owner) {
      selectContext('hero', h.id, false);
      const attackPath = planMove(state, h, tappedHero.x, tappedHero.y);
      if (!attackPath) return say('К вражескому герою нельзя пройти.');
      setPending(attackPath);
      return say('Атака: повторное нажатие на мечи — подойти и вступить в бой.');
    }
    if (tappedHero.id !== h.id && tappedHero.owner === h.owner) {
      selectContext('hero', h.id, false);
      if (tappedHero.x === h.x && tappedHero.y === h.y) return openHeroExchangeModal(tappedHero);
      const meetingPath = planMove(state, h, tappedHero.x, tappedHero.y);
      if (!meetingPath) return say('К герою нельзя пройти.');
      setPending(meetingPath);
      return;
    }
    setPending(null);
    if (tappedHero.id === selectedContext.id) {
      openHeroModal(tappedHero);
      return say(`Меню героя ${tappedHero.name}.`);
    }
    selectContext('hero', tappedHero.id, true);
    return say(`Герой ${tappedHero.name}: 2-й тап — меню героя.`);
  }

  const p = planMove(state, h, tx, ty);
  if (!p) { setPending(null); return say('Туда не пройти.'); }
  setPending(p);
};

function go() {
  const p = /** @type {NonNullable<typeof pending>} */ (pending), h = hero();
  if (!h) { setPending(null); return say('У игрока не осталось героев.'); }
  const steps = reachableSteps(p.tiles, h.movementPoints);
  if (steps === 0) return say('Не хватает очков хода. Заверши ход.');
  moving = true; let i = 0;
  view.setHeroMoving(true);
  /** @type {string[]} */
  const stepNotes = [];
  const tick = () => {
    const prevPos = { x: h.x, y: h.y };
    const nextTile = p.tiles[i];
    const hostileHero = nextTile && state.heroes.find(other =>
      other.id !== h.id && other.owner !== h.owner && other.x === nextTile.x && other.y === nextTile.y
    );
    if (i < steps && hostileHero && !(hostileHero.army ?? []).some(stack => stack && stack.count > 0)) {
      // Совместимость со старыми сохранениями: пустой вражеский герой
      // считается уже разбитым и не должен открывать пустой тактический бой.
      state.heroes = state.heroes.filter(other => other.id !== hostileHero.id);
    }
    if (i < steps && hostileHero && state.heroes.some(other => other.id === hostileHero.id)) {
      if (!(h.army ?? []).some(stack => stack && stack.count > 0)) {
        moving = false;
        view.setHeroMoving(false);
        setPending(null);
        save(state);
        say('У героя нет войск для нападения. Сначала наймите или передайте армию.');
        return;
      }
      moving = false;
      view.setHeroMoving(false);
      setPending(null);
      hud();
      activeHeroEncounter = {
        heroId: h.id,
        enemyHeroId: hostileHero.id,
        prevPos,
        targetPos: { x: nextTile.x, y: nextTile.y },
        moveCost: nextTile.cost
      };
      save(state);
      machine.transition(MODES.COMBAT_SCREEN, { heroBattle: true });
      return;
    }
    if (i < steps && stepHero(h, nextTile)) {
      view.setHeroFacing(h.x - prevPos.x);
      i++;
      const events = visitTile(state, h);
      let hadSpecialEvent = false;
      for (const ev of events) {
        if (ev.type === 'pickup') {
          hadSpecialEvent = true;
          sfx.play('pickup');
          const msg = `+${ev.amount} ${RESOURCES[ev.resource].short}`;
          view.addPopup(h.x, h.y, msg, '#fde047');
          stepNotes.push(`+${ev.amount} ${RESOURCES[ev.resource].name.toLowerCase()}`);
        } else if (ev.type === 'capture_mine') {
          hadSpecialEvent = true;
          sfx.play('capture');
          view.addPopup(h.x, h.y, `Шахта +${ev.dailyIncome}/д`, '#86efac');
          stepNotes.push(`захвачена ${RESOURCES[ev.resource].mineName.toLowerCase()} (+${ev.dailyIncome}/д)`);
        }
      }
      if (!hadSpecialEvent) sfx.play('step');
      const meeting = events.find(ev => ev.type === 'hero_meeting');
      if (meeting) {
        moving = false; view.setHeroMoving(false); save(state); setPending(null); hud();
        const other = state.heroes.find(x => x.id === meeting.otherHeroId);
        if (other) openHeroExchangeModal(other);
        return;
      }
      const enc = events.find(ev => ev.type === 'encounter');
      if (enc) {
        moving = false;
        view.setHeroMoving(false);
        save(state);
        setPending(null);
        hud();
        view.centerOn(h.x, h.y);
        openEncounterModal(enc.monster, prevPos);
        return;
      }
      const heroEncounter = events.find(ev => ev.type === 'hero_encounter');
      if (heroEncounter) {
        moving = false;
        view.setHeroMoving(false);
        save(state);
        setPending(null);
        hud();
        view.centerOn(h.x, h.y);
        const enemy = state.heroes.find(other => other.id === heroEncounter.enemyHeroId);
        activeHeroEncounter = {
          heroId: h.id, enemyHeroId: heroEncounter.enemyHeroId, prevPos,
          targetPos: { x: enemy?.x ?? h.x, y: enemy?.y ?? h.y }, moveCost: 0
        };
        machine.transition(MODES.COMBAT_SCREEN, { heroBattle: true });
        return;
      }
      const townEncounter = events.find(ev => ev.type === 'town_encounter');
      if (townEncounter) {
        moving = false;
        view.setHeroMoving(false);
        save(state);
        setPending(null);
        hud();
        view.centerOn(h.x, h.y);
        const town = state.towns.find(t => t.id === townEncounter.townId);
        if (town) openTownEncounterModal(town, prevPos);
        return;
      }
      const entered = events.find(ev => ev.type === 'enter_town');
      hud(); view.centerOn(h.x, h.y);
      if (entered) {
        moving = false;
        view.setHeroMoving(false);
        save(state);
        setPending(null);
        machine.transition(MODES.TOWN_SCREEN, { townId: entered.townId });
        const town = state.towns.find(t => t.id === entered.townId);
        say(`Вход в город ${town?.name ?? ''}.${stepNotes.length ? ' ' + stepNotes.join(' · ') : ''}`);
        return;
      }
      view.setPath({ tiles: p.tiles.slice(i) }, Math.max(0, steps - i));
      setTimeout(tick, 110);
    } else {
      moving = false; view.setHeroMoving(false); save(state);
      if (h.x === p.target.x && h.y === p.target.y) {
        setPending(null);
        say(stepNotes.length ? `События: ${stepNotes.join(' · ')}.` : 'Герой прибыл.');
      } else {
        setPending(planMove(state, h, p.target.x, p.target.y));
        if (stepNotes.length) say(`В пути: ${stepNotes.join(' · ')}.`);
      }
    }
  };
  tick();
}

$('end').onclick = async () => {
  if (bridgeTestMode || processingDay) return;
  if (moving || !encounterEl.hidden || !heroModalEl.hidden || machine.mode !== MODES.ADVENTURE_MAP) return;
  resetNavTap();
  sfx.play('click');
  processingDay = true;
  try {
    const aiBattleNotes = [];
    const ev = await endDayCycleAnimated(state, endTurn, async (turnState, player, playerIndex) => {
      if (!player?.isAI) return [];
      const result = await runAiTurnAnimated(
        turnState,
        player.id ?? playerIndex,
        async (step) => {
          if (step.type === 'ai_battle') {
            return await new Promise(resolve => {
              const defendingHero = step.enemyHeroId ? state.heroes.find(candidate => candidate.id === step.enemyHeroId) : null;
              const aiHeroDefense = step.battleKind === 'hero' && defendingHero?.owner === 0;
              activeAiEncounter = { kind: aiHeroDefense ? 'hero_defense' : 'auto_battle', heroId: step.heroId, townId: step.townId, resolve };
              machine.transition(MODES.COMBAT_SCREEN, { aiBattle: step.battle, aiBattleKind: step.battleKind, aiHeroDefense, aiTownDefense: false });
              say('ИИ атакует твоего героя: ' + step.name + ' против ' + (step.opponentName ?? 'твой герой') + '.');
            });
          }
          if (step.type === 'ai_town_battle') {
            return await new Promise(resolve => {
              activeAiEncounter = { kind: 'town_defense', heroId: step.heroId, townId: step.townId, resolve };
              machine.transition(MODES.COMBAT_SCREEN, { aiBattle: step.battle, aiTownDefense: true });
              say('Вражеский герой ' + step.name + ' атакует гарнизон города ' + step.opponentName + '.');
            });
          }
          if (step.type === 'ai_battle_result') {
            const outcome = step.outcome;
            const won = outcome?.winner === 'attacker';
            const survivors = outcome?.survivors ?? [];
            const survivingCount = survivors.reduce((sum, stack) => sum + (stack?.count ?? 0), 0);
            const battleLabel = step.battleKind === 'town' ? 'бой за город ' : step.battleKind === 'hero' ? 'бой с героем ' : 'бой с нейтральным отрядом';
            const note = step.name + ': ' + (won ? 'победа' : 'поражение') + ' — ' + battleLabel + (step.opponentName ?? '') + (won ? ' · осталось существ: ' + survivingCount : '') + '.';
            aiBattleNotes.push(note);
            say(note);
            return;
          }
          // Follow the AI hero so each movement is visible on the same adventure map.
          view.centerOn(step.x, step.y);
          view.requestFrame();
          say('Ход ИИ · ' + step.name + ': ' + (step.x + 1) + ', ' + (step.y + 1));
        },
        260
      );
      return [{ type: 'ai_turn', player: player.id ?? playerIndex, summary: result }];
    }, save);
    const humanDefeat = ev.find(event => event.type === 'player_defeated' && event.player === 0);
    if (humanDefeat || player0()?.defeated) {
      showHumanDefeatScreen();
      save(state);
      say('Поражение. Семидневный срок восстановления истёк.');
      return;
    }
    const c = calendar(state.day);
    hud();
    if (pending) {
      const currentHero = hero();
      if (currentHero) setPending(planMove(state, currentHero, pending.target.x, pending.target.y));
      else setPending(null);
    }
    const incEv = ev.find(e => e.type === 'income' && e.player === 0);
    const incParts = incEv
      ? RESOURCE_IDS.filter(id => incEv.resources[id] > 0).map(id => `+${incEv.resources[id]} ${RESOURCES[id].short}`)
      : [];
    const incText = incParts.length ? ` Доход: ${incParts.join(', ')}.` : '';
    const aiEvent = ev.find(e => e.type === 'ai_turn');
    const aiText = aiEvent
      ? ' ИИ: перемещений ' + aiEvent.summary.moved + ', боёв ' + aiEvent.summary.battles + ', захватов ' + aiEvent.summary.captured + '.'
        + (aiBattleNotes.length ? ' ' + aiBattleNotes.join(' ') : '')
      : '';
    const humanHero = hero();
    if (humanHero) view.centerOn(humanHero.x, humanHero.y);
    say((ev.some(e => e.type === 'growth')
      ? `Неделя ${c.week}: прирост войск.`
      : `День ${c.dayOfWeek}. Ходы восстановлены.`) + aiText + incText);
  } catch (error) {
    console.error('AI day cycle failed', error);
    say('Ход ИИ прерван. Последнее сохранение не изменено; повторите завершение хода после проверки.');
  } finally {
    processingDay = false;
    view.requestFrame();
    hud();
  }
};

btnHero.onclick = () => {
  if (moving || !encounterEl.hidden || !heroModalEl.hidden || machine.mode !== MODES.ADVENTURE_MAP) return;
  sfx.play('click');
  resetNavTap('town');
  const heroes = playerHeroes();
  const curHero = hero();
  if (!curHero) return;

  const slot = navTap.hero;
  const now = performance.now();
  const dt = now - slot.lastTapAt;

  // Быстрый повторный тап (<= 350 мс): отменяем ожидающее переключение и открываем уже выбранного героя.
  if (slot.lastTapAt > 0 && dt <= DOUBLE_TAP_MS) {
    resetNavTap('hero');
    setPending(null);
    openHeroModal(curHero);
    return say(`Меню героя: ${curHero.name}.`);
  }

  // Первое нажатие (или переключение фокуса с замка): выбираем и центрируем текущего героя.
  if (!slot.armed || selectedContext.type !== 'hero') {
    clearNavTimer('hero');
    slot.armed = true;
    slot.lastTapAt = now;
    selectContext('hero', curHero.id, true);
    return say(`Герой ${curHero.name}: тап — след., 2× — меню`);
  }

  // Кнопка уже активна: ждём окно двойного тапа, и только затем переключаем по кругу.
  clearNavTimer('hero');
  slot.lastTapAt = now;
  const tappedId = curHero.id;
  slot.cycleTimer = window.setTimeout(() => {
    slot.cycleTimer = null;
    if (moving || !encounterEl.hidden || !heroModalEl.hidden || machine.mode !== MODES.ADVENTURE_MAP) return;
    if (!slot.armed || selectedContext.type !== 'hero') return;
    const list = playerHeroes();
    if (!list.length) return;
    const idx = list.findIndex(x => x.id === tappedId);
    const next = list.length > 1 ? list[(idx >= 0 ? idx + 1 : 0) % list.length] : list[0];
    setPending(null);
    selectContext('hero', next.id, true);
    say(`Герой: ${next.name} (2× — меню)`);
  }, CYCLE_DELAY_MS);
};

btnTown.onclick = () => {
  if (moving || !encounterEl.hidden || !heroModalEl.hidden || machine.mode !== MODES.ADVENTURE_MAP) return;
  sfx.play('click');
  resetNavTap('hero');
  setPending(null);
  const towns = playerTowns();
  const curTown = activeTown();
  if (!towns.length || !curTown) return say('Нет замков.');

  const slot = navTap.town;
  const now = performance.now();
  const dt = now - slot.lastTapAt;

  // Быстрый повторный тап (<= 350 мс): отменяем ожидающее переключение и входим в уже выбранный замок.
  if (slot.lastTapAt > 0 && dt <= DOUBLE_TAP_MS) {
    resetNavTap('town');
    selectContext('town', curTown.id, false);
    machine.transition(MODES.TOWN_SCREEN, { townId: curTown.id });
    return say(`Город ${curTown.name}: постройка и найм.`);
  }

  // Первое нажатие (или возврат с героя): выбираем и центрируем текущий замок.
  if (!slot.armed || selectedContext.type !== 'town') {
    clearNavTimer('town');
    slot.armed = true;
    slot.lastTapAt = now;
    selectContext('town', curTown.id, true);
    return say(`Замок ${curTown.name}: тап — след., 2× — войти`);
  }

  // Кнопка уже активна: ждём окно двойного тапа, и только затем переключаем замок по кругу.
  clearNavTimer('town');
  slot.lastTapAt = now;
  const tappedId = curTown.id;
  slot.cycleTimer = window.setTimeout(() => {
    slot.cycleTimer = null;
    if (moving || !encounterEl.hidden || !heroModalEl.hidden || machine.mode !== MODES.ADVENTURE_MAP) return;
    if (!slot.armed || selectedContext.type !== 'town') return;
    const list = playerTowns();
    if (!list.length) return;
    const idx = list.findIndex(t => t.id === tappedId);
    const next = list.length > 1 ? list[(idx >= 0 ? idx + 1 : 0) % list.length] : list[0];
    selectContext('town', next.id, true);
    say(`Замок: ${next.name} (2× — войти)`);
  }, CYCLE_DELAY_MS);
};

const soundBtn = /** @type {HTMLButtonElement} */ ($('sound'));
const syncSoundLabel = () => {
  soundBtn.textContent = sfx.enabled ? 'Звук: Вкл' : 'Звук: Выкл';
  soundBtn.setAttribute('aria-pressed', String(sfx.enabled));
};
syncSoundLabel();
soundBtn.onclick = () => { sfx.toggle(); syncSoundLabel(); };

const settingsBtn = /** @type {HTMLButtonElement} */ ($('settings'));
const closeSettings = () => { settingsModalEl.hidden = true; };
const savedScenarioChoice = (() => {
  try { return localStorage.getItem('homm-proto-new-game-scenario'); } catch { return null; }
})();
scenarioSelect.value = ['classic', 'large'].includes(savedScenarioChoice ?? '')
  ? savedScenarioChoice
  : (state.scenarioId ?? 'classic');
settingsBtn.onclick = () => {
  if (moving || !encounterEl.hidden || !heroModalEl.hidden) return;
  sfx.play('click');
  settingsModalEl.hidden = false;
};
$('settings-close').onclick = closeSettings;
$('settings-done').onclick = closeSettings;
scenarioSelect.onchange = () => {
  try { localStorage.setItem('homm-proto-new-game-scenario', scenarioSelect.value); } catch {}
};
settingsModalEl.addEventListener('click', event => {
  if (event.target === settingsModalEl) closeSettings();
});

$('reset').onclick = () => {
  if (bridgeTestMode) return;
  if (moving) return;
  resetNavTap();
  sfx.play('click');
  settingsModalEl.hidden = true;
  encounterEl.hidden = true;
  heroView.close();
  activeEncounter = null;
  clearSave();
  state = ensureTownGarrisons(createScenarioState(scenarioSelect.value || 'classic'));
  initializeTownRecoveryState(state);
  save(state);
  defeatEl.hidden = true;
  selectedTownId = state.towns[0]?.id ?? 't1';
  selectContext('hero', state.heroes[0]?.id ?? 'h1', true);
  if (machine.mode !== MODES.ADVENTURE_MAP) machine.transition(MODES.ADVENTURE_MAP);
  setPending(null); hud();
  const newHero = hero();
  if (newHero) view.centerOn(newHero.x, newHero.y);
  say(`Новая игра: ${scenarioSelect.options[scenarioSelect.selectedIndex]?.text ?? 'Классическая карта'}.`);
};
$('defeat-new-game').onclick = () => $('reset').click();
addEventListener('resize', () => {
  if (machine.mode === MODES.ADVENTURE_MAP) view.resize();
  else if (machine.mode === MODES.COMBAT_SCREEN) combatView.resize();
  else if (machine.mode === MODES.TOWN_SCREEN) {
    const t = state.towns.find(x => x.id === townView.townId);
    if (t) townView.paintPanorama(t);
  }
});
addEventListener('visibilitychange', () => { if (document.hidden) persistGameState(); });

hud();
if (!bridgeTestMode && player0()?.defeated) {
  showHumanDefeatScreen();
  say('Поражение. Начните новую игру, чтобы сыграть снова.');
}
if (!bridgeTestMode) {
  const startingHero = hero();
  if (startingHero) {
    selectContext('hero', startingHero.id, true);
    say('Тап — путь, 2-й тап — идти. Герой/Замок: 2× — меню.');
  } else if (activeTown()) {
    selectContext('town', activeTown().id, true);
    say('У игрока не осталось героев. Можно управлять городами.');
  } else {
    say('У игрока не осталось героев или городов.');
  }
}
if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
