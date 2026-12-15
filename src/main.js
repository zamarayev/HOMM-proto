// @ts-check
import { RESOURCE_IDS, createHero, createTown, createResourcePool, createCreatureStack } from './data/types.js';
import { CREATURES } from './data/creatures.js';
import { RESOURCES } from './data/resources.js';
import { createDemoMap, HERO_START, TOWN_POS } from './data/mapgen.js';
import { calendar, endTurn } from './core/turn-system.js';
import { GameModeMachine, MODES } from './core/state-machine.js';
import {
  applyBattleResult,
  endDayCycle,
  findTownAt,
  planMove,
  retreatFromEncounter,
  stepHero,
  visitTile
} from './core/adventure.js';
import { buildStructure, recruitCreature } from './core/town.js';
import {
  createBattle,
  estimateWinChance,
  getSurvivingAttackerStacks,
  runToEnd
} from './core/combat.js';
import { reachableSteps } from './core/pathfinding.js';
import { save, load, clearSave, SAVE_VERSION } from './core/save.js';
import { AdventureView } from './render/adventure-view.js';
import { TownView } from './render/town-view.js';
import { CombatView } from './render/combat-view.js';

function newGame() {
  const hero = createHero({ id: 'h1', name: 'Орин', x: HERO_START.x, y: HERO_START.y, attack: 5, defense: 4 });
  hero.army[0] = createCreatureStack('spearman', 20, CREATURES.spearman.hp);
  return {
    version: SAVE_VERSION, day: 1, currentPlayer: 0,
    players: [
      { id: 0, name: 'Игрок', isAI: false, resources: createResourcePool({ gold: 10000, wood: 20, ore: 20 }) },
      { id: 1, name: 'ИИ', isAI: true, resources: createResourcePool({ gold: 10000 }) }
    ],
    heroes: [hero],
    towns: [createTown({
      id: 't1',
      name: 'Старый Брод',
      x: TOWN_POS.x,
      y: TOWN_POS.y,
      buildings: { village_hall: true, dwelling_spearman: true },
      dwellings: { spearman: 14 }
    })],
    map: createDemoMap()
  };
}

let state = load() ?? newGame();
const machine = new GameModeMachine(MODES.ADVENTURE_MAP);
const $ = id => /** @type {HTMLElement} */ (document.getElementById(id));
const mapEl = /** @type {HTMLCanvasElement} */ ($('map'));
const townEl = $('town-screen');
const combatEl = $('combat-screen');
const encounterEl = $('encounter-modal');
const barEl = $('bar');

const view = new AdventureView(mapEl, () => state);
/** @type {ReturnType<typeof planMove>} */
let pending = null;
let moving = false;
/** @type {{monster: any, prevPos: {x:number, y:number}} | null} */
let activeEncounter = null;
let oddsToken = 0;

const hero = () => state.heroes[0];
const player0 = () => state.players[0];
function say(t) { $('msg').textContent = t; }

function hud() {
  const c = calendar(state.day), h = hero(), r = player0().resources;
  $('cal').textContent = `День ${c.dayOfWeek} · нед. ${c.week} · мес. ${c.month}`;
  $('mp').textContent = `Ходы: ${h.movementPoints}/${h.movementMax}`;
  $('res').textContent = RESOURCE_IDS.map(id => `${RESOURCES[id].short}: ${r[id]}`).join(' · ');
}

function setPending(p) {
  pending = p; view.setPath(p, p ? p.reach : 0);
  if (!p) return;
  const days = p.reach < p.tiles.length ? ' Остаток пути — в следующие дни.' : '';
  say(`Путь: ${p.tiles.length} шаг., ${Math.round(p.total)} ОД, сегодня ${p.reach}.${days} Тапни точку ещё раз, чтобы идти.`);
}

const townView = new TownView(townEl, {
  getState: () => state,
  onBuild: (townId, buildingId) => {
    const town = state.towns.find(t => t.id === townId);
    if (!town) return;
    const res = buildStructure(town, player0(), buildingId);
    if (!res.ok) return say(res.reason ?? 'Не удалось построить.');
    save(state); hud(); townView.render();
    say(`Построено: ${res.building?.name}.`);
  },
  onRecruit: (townId, creatureId, count) => {
    const town = state.towns.find(t => t.id === townId);
    if (!town) return;
    const h = state.heroes.find(x => x.owner === town.owner && x.x === town.x && x.y === town.y) ?? null;
    const res = recruitCreature(town, h, player0(), creatureId, count);
    if (!res.ok) return say(res.reason ?? 'Найм невозможен.');
    save(state); hud(); townView.render();
    say(`Нанято: ${CREATURES[creatureId].name} ×${count}.`);
  },
  onExit: () => {
    machine.transition(MODES.ADVENTURE_MAP);
    say('Возвращение на карту приключений.');
  }
});

const combatView = new CombatView(combatEl, {
  onSay: say,
  onComplete: (outcome) => {
    if (activeEncounter) {
      applyBattleResult(state, hero(), activeEncounter.monster, outcome, outcome.survivors, HERO_START);
      activeEncounter = null;
    }
    save(state);
    machine.transition(MODES.ADVENTURE_MAP);
    if (outcome.winner === 'attacker') {
      say(outcome.isQuick ? 'Быстрый бой завершён победой!' : 'Победа в бою! Отряд повержен.');
    } else {
      say('Поражение. Герой вернулся на старт без армии.');
    }
  }
});

function buildEnemyArmy(monster) {
  const def = CREATURES[monster.creatureId];
  return [createCreatureStack(monster.creatureId, monster.count, def.hp)];
}

function openEncounterModal(monster, prevPos) {
  activeEncounter = { monster, prevPos };
  const def = CREATURES[monster.creatureId];
  const h = hero();
  const armyText = h.army
    .filter(s => s && s.count > 0)
    .map(s => s ? `${CREATURES[s.creatureId]?.name ?? s.creatureId} ×${s.count}` : '')
    .join(', ') || 'нет войск';

  encounterEl.innerHTML = `
    <div class="modal-card">
      <h2>На пути отряд: ${def?.name ?? monster.creatureId} ×${monster.count}</h2>
      <div class="modal-meta">Ваша армия: ${armyText}</div>
      <div id="enc-odds" class="modal-odds">Оценка шансов: расчёт…</div>
      <div class="modal-actions">
        <button id="enc-fight" class="primary" type="button">В бой</button>
        <button id="enc-quick" type="button">Быстрый бой</button>
        <button id="enc-retreat" type="button">Отступить</button>
      </div>
    </div>
  `;
  encounterEl.hidden = false;
  say(`Обнаружен отряд: ${def?.name ?? monster.creatureId} ×${monster.count}. Выберите действие.`);

  const token = ++oddsToken;
  const enemyArmy = buildEnemyArmy(monster);
  const schedule = typeof requestIdleCallback === 'function'
    ? (/** @type {() => void} */ fn) => requestIdleCallback(fn)
    : (/** @type {() => void} */ fn) => setTimeout(fn, 16);
  schedule(() => {
    if (token !== oddsToken || encounterEl.hidden) return;
    const pct = estimateWinChance(h.army, enemyArmy, { attackerAttack: h.attack, attackerDefense: h.defense }, 100);
    const oddsEl = document.getElementById('enc-odds');
    if (oddsEl) oddsEl.textContent = `Прогноз: ~${pct}% победа`;
  });

  /** @type {HTMLButtonElement} */ (document.getElementById('enc-fight')).onclick = () => {
    encounterEl.hidden = true;
    machine.transition(MODES.COMBAT_SCREEN, { monster, quick: false });
  };
  /** @type {HTMLButtonElement} */ (document.getElementById('enc-quick')).onclick = () => {
    encounterEl.hidden = true;
    machine.transition(MODES.COMBAT_SCREEN, { monster, quick: true });
  };
  /** @type {HTMLButtonElement} */ (document.getElementById('enc-retreat')).onclick = () => {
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
      townEl.hidden = true;
      combatEl.hidden = true;
      mapEl.hidden = false;
      barEl.hidden = false;
      view.resize();
      view.centerOn(hero().x, hero().y);
      hud();
    },
    exit: () => {
      setPending(null);
      mapEl.hidden = true;
      barEl.hidden = true;
    }
  })
  .register(MODES.TOWN_SCREEN, {
    enter: (payload) => {
      mapEl.hidden = true;
      barEl.hidden = true;
      combatEl.hidden = true;
      townEl.hidden = false;
      townView.open(payload?.townId ?? state.towns[0]?.id);
      hud();
    },
    exit: () => {
      townEl.hidden = true;
    }
  })
  .register(MODES.COMBAT_SCREEN, {
    enter: ({ monster, quick }) => {
      mapEl.hidden = true;
      barEl.hidden = true;
      townEl.hidden = true;
      combatEl.hidden = false;
      const h = hero();
      const battle = createBattle(h.army, buildEnemyArmy(monster), Math.random, {
        attackerAttack: h.attack,
        attackerDefense: h.defense
      });
      if (quick) {
        const result = runToEnd(battle);
        const survivors = getSurvivingAttackerStacks(battle);
        combatView.showOutcomeScreen(result, survivors, true);
        say('Быстрый бой завершён.');
      } else {
        combatView.startManual(battle);
        say('Тактический бой: тапни подсвеченный гекс для хода или атаки.');
      }
      hud();
    },
    exit: () => {
      combatView.clearTimer();
      combatEl.hidden = true;
    }
  });

view.onTap = (tx, ty) => {
  if (moving || !encounterEl.hidden || machine.mode !== MODES.ADVENTURE_MAP) return;
  const h = hero();
  if (tx === h.x && ty === h.y) {
    setPending(null);
    const town = findTownAt(state, tx, ty);
    if (town && town.owner === h.owner) {
      machine.transition(MODES.TOWN_SCREEN, { townId: town.id });
      return say(`Город ${town.name}: постройка и найм.`);
    }
    return say('Герой здесь. Тапни точку на карте.');
  }
  if (pending && pending.target.x === tx && pending.target.y === ty) return go();
  const p = planMove(state, h, tx, ty);
  if (!p) { setPending(null); return say('Туда не пройти.'); }
  setPending(p);
};

function go() {
  const p = /** @type {NonNullable<typeof pending>} */ (pending), h = hero();
  const steps = reachableSteps(p.tiles, h.movementPoints);
  if (steps === 0) return say('Не хватает очков хода. Заверши ход.');
  moving = true; let i = 0;
  view.setHeroMoving(true);
  /** @type {string[]} */
  const stepNotes = [];
  const tick = () => {
    const prevPos = { x: h.x, y: h.y };
    if (i < steps && stepHero(h, p.tiles[i])) {
      view.setHeroFacing(h.x - prevPos.x);
      i++;
      const events = visitTile(state, h);
      for (const ev of events) {
        if (ev.type === 'pickup') {
          const msg = `+${ev.amount} ${RESOURCES[ev.resource].short}`;
          view.addPopup(h.x, h.y, msg, '#fde047');
          stepNotes.push(`+${ev.amount} ${RESOURCES[ev.resource].name.toLowerCase()}`);
        } else if (ev.type === 'capture_mine') {
          view.addPopup(h.x, h.y, `Шахта +${ev.dailyIncome}/д`, '#86efac');
          stepNotes.push(`захвачена ${RESOURCES[ev.resource].mineName.toLowerCase()} (+${ev.dailyIncome}/д)`);
        }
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

$('end').onclick = () => {
  if (moving || !encounterEl.hidden || machine.mode !== MODES.ADVENTURE_MAP) return;
  const ev = endDayCycle(state, endTurn), c = calendar(state.day);
  save(state); hud();
  if (pending) setPending(planMove(state, hero(), pending.target.x, pending.target.y));
  const incEv = ev.find(e => e.type === 'income' && e.player === 0);
  const incParts = incEv
    ? RESOURCE_IDS.filter(id => incEv.resources[id] > 0).map(id => `+${incEv.resources[id]} ${RESOURCES[id].short}`)
    : [];
  const incText = incParts.length ? ` Доход: ${incParts.join(', ')}.` : '';
  say(ev.some(e => e.type === 'growth')
    ? `Новая неделя ${c.week}: прирост существ в городе.${incText}`
    : `Наступил день ${c.dayOfWeek}. Очки хода восстановлены.${incText}`);
};
$('center').onclick = () => view.centerOn(hero().x, hero().y);
$('reset').onclick = () => {
  if (moving) return;
  encounterEl.hidden = true;
  activeEncounter = null;
  clearSave();
  state = newGame();
  if (machine.mode !== MODES.ADVENTURE_MAP) machine.transition(MODES.ADVENTURE_MAP);
  setPending(null); hud(); view.centerOn(hero().x, hero().y);
  say('Новая игра.');
};
addEventListener('resize', () => {
  if (machine.mode === MODES.ADVENTURE_MAP) view.resize();
  else if (machine.mode === MODES.COMBAT_SCREEN) combatView.resize();
});
addEventListener('visibilitychange', () => { if (document.hidden) save(state); });

hud(); view.centerOn(hero().x, hero().y);
say('Тапни точку на карте: появится путь. Тап по ней же — идти. Тяни карту пальцем.');
if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
