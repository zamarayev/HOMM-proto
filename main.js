// @ts-check
import { createHero, createTown, createResourcePool, createCreatureStack } from './data/types.js';
import { CREATURES } from './data/creatures.js';
import { createDemoMap, HERO_START, TOWN_POS } from './data/mapgen.js';
import { calendar, endTurn } from './core/turn-system.js';
import { GameModeMachine, MODES } from './core/state-machine.js';
import { planMove, stepHero, endDayCycle } from './core/adventure.js';
import { reachableSteps } from './core/pathfinding.js';
import { save, load, clearSave, SAVE_VERSION } from './core/save.js';
import { AdventureView } from './render/adventure-view.js';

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
    towns: [createTown({ id: 't1', name: 'Старый Брод', x: TOWN_POS.x, y: TOWN_POS.y, dwellings: { spearman: 14 } })],
    map: createDemoMap()
  };
}

let state = load() ?? newGame();
const machine = new GameModeMachine(MODES.ADVENTURE_MAP);
const $ = id => /** @type {HTMLElement} */ (document.getElementById(id));
const view = new AdventureView(/** @type {HTMLCanvasElement} */ ($('map')), () => state);
/** @type {ReturnType<typeof planMove>} */
let pending = null;
let moving = false;

const hero = () => state.heroes[0];
function say(t) { $('msg').textContent = t; }

function hud() {
  const c = calendar(state.day), h = hero();
  $('cal').textContent = `День ${c.dayOfWeek} · неделя ${c.week} · месяц ${c.month}`;
  $('mp').textContent = `Ходы: ${h.movementPoints}/${h.movementMax}`;
  $('gold').textContent = `Золото: ${state.players[0].resources.gold}`;
}
function setPending(p) {
  pending = p; view.setPath(p, p ? p.reach : 0);
  if (!p) return;
  const days = p.reach < p.tiles.length ? ' Остаток пути — в следующие дни.' : '';
  say(`Путь: ${p.tiles.length} шаг., ${Math.round(p.total)} ОД, сегодня ${p.reach}.${days} Тапни точку ещё раз, чтобы идти.`);
}

view.onTap = (tx, ty) => {
  if (moving) return;
  const h = hero();
  if (pending && pending.target.x === tx && pending.target.y === ty) return go();
  if (tx === h.x && ty === h.y) { setPending(null); return say('Герой здесь. Тапни точку на карте.'); }
  const p = planMove(state, h, tx, ty);
  if (!p) { setPending(null); return say('Туда не пройти.'); }
  setPending(p);
};

function go() {
  const p = /** @type {NonNullable<typeof pending>} */ (pending), h = hero();
  const steps = reachableSteps(p.tiles, h.movementPoints);
  if (steps === 0) return say('Не хватает очков хода. Заверши ход.');
  moving = true; let i = 0;
  const tick = () => {
    if (i < steps && stepHero(h, p.tiles[i])) {
      i++; view.setPath({ tiles: p.tiles.slice(i) }, Math.max(0, steps - i)); hud(); view.centerOn(h.x, h.y);
      setTimeout(tick, 110);
    } else {
      moving = false; save(state);
      if (h.x === p.target.x && h.y === p.target.y) { setPending(null); say('Герой прибыл.'); }
      else { setPending(planMove(state, h, p.target.x, p.target.y)); }
    }
  };
  tick();
}

$('end').onclick = () => {
  if (moving) return;
  const ev = endDayCycle(state, endTurn), c = calendar(state.day);
  save(state); hud();
  if (pending) setPending(planMove(state, hero(), pending.target.x, pending.target.y));
  say(ev.some(e => e.type === 'growth') ? `Новая неделя ${c.week}: прирост существ в городе.` : `Наступил день ${c.dayOfWeek}. Очки хода восстановлены.`);
};
$('center').onclick = () => view.centerOn(hero().x, hero().y);
$('reset').onclick = () => { if (moving) return; clearSave(); state = newGame(); setPending(null); hud(); view.centerOn(hero().x, hero().y); say('Новая игра.'); };
addEventListener('resize', () => view.resize());
addEventListener('visibilitychange', () => { if (document.hidden) save(state); });

hud(); view.centerOn(hero().x, hero().y);
say('Тапни точку на карте: появится путь. Тап по ней же — идти. Тяни карту пальцем.');
if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
