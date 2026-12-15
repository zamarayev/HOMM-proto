// @ts-check
import { RESOURCE_IDS, createHero, createTown, createResourcePool, createCreatureStack } from './data/types.js';
import { CREATURES } from './data/creatures.js';
import { RESOURCES } from './data/resources.js';
import { createDemoMap, HERO_START, TOWN_POS } from './data/mapgen.js';
import { calendar, endTurn } from './core/turn-system.js';
import { GameModeMachine, MODES } from './core/state-machine.js';
import { planMove, stepHero, visitTile, findTownAt, endDayCycle } from './core/adventure.js';
import { buildStructure, recruitCreature } from './core/town.js';
import { reachableSteps } from './core/pathfinding.js';
import { save, load, clearSave, SAVE_VERSION } from './core/save.js';
import { AdventureView } from './render/adventure-view.js';
import { TownView } from './render/town-view.js';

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
const barEl = $('bar');

const view = new AdventureView(mapEl, () => state);
/** @type {ReturnType<typeof planMove>} */
let pending = null;
let moving = false;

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

machine
  .register(MODES.ADVENTURE_MAP, {
    enter: () => {
      townEl.hidden = true;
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
      townEl.hidden = false;
      townView.open(payload?.townId ?? state.towns[0]?.id);
      hud();
    },
    exit: () => {
      townEl.hidden = true;
    }
  });

view.onTap = (tx, ty) => {
  if (moving || machine.mode !== MODES.ADVENTURE_MAP) return;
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
  /** @type {string[]} */
  const stepNotes = [];
  const tick = () => {
    if (i < steps && stepHero(h, p.tiles[i])) {
      i++;
      const events = visitTile(state, h);
      for (const ev of events) {
        if (ev.type === 'pickup') {
          stepNotes.push(`+${ev.amount} ${RESOURCES[ev.resource].name.toLowerCase()}`);
        } else if (ev.type === 'capture_mine') {
          stepNotes.push(`захвачена ${RESOURCES[ev.resource].mineName.toLowerCase()} (+${ev.dailyIncome}/д)`);
        }
      }
      const entered = events.find(ev => ev.type === 'enter_town');
      hud(); view.centerOn(h.x, h.y);
      if (entered) {
        moving = false;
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
      moving = false; save(state);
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
  if (moving || machine.mode !== MODES.ADVENTURE_MAP) return;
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
  clearSave();
  state = newGame();
  if (machine.mode !== MODES.ADVENTURE_MAP) machine.transition(MODES.ADVENTURE_MAP);
  setPending(null); hud(); view.centerOn(hero().x, hero().y);
  say('Новая игра.');
};
addEventListener('resize', () => { if (machine.mode === MODES.ADVENTURE_MAP) view.resize(); });
addEventListener('visibilitychange', () => { if (document.hidden) save(state); });

hud(); view.centerOn(hero().x, hero().y);
say('Тапни точку на карте: появится путь. Тап по ней же — идти. Тяни карту пальцем.');
if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
