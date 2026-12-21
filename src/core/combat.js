// @ts-check
// Чистый тактический движок боя на гексагональной сетке 15x11 (odd-r), без DOM и без Math.random внутри.
import { CREATURES } from '../data/creatures.js';
import {
  RANGED_MELEE_PENALTY,
  applyDamage,
  calcDamage,
  canRetaliate,
  defendDefense,
  initiativeOrder,
  resetRetaliation,
  waitOrder
} from '../rules/formulas.js';

export const BATTLE_W = 15;
export const BATTLE_H = 11;
export const DEFAULT_MAX_ROUNDS = 100;

const EVEN_DIRS = [[1, 0], [0, -1], [-1, -1], [-1, 0], [-1, 1], [0, 1]];
const ODD_DIRS  = [[1, 0], [1, -1], [0, -1], [-1, 0], [0, 1], [1, 1]];

/** @param {number} x @param {number} y */
export const inHexBounds = (x, y) => x >= 0 && y >= 0 && x < BATTLE_W && y < BATTLE_H;

/** Преобразование координат odd-r в кубические (q, r, s). */
export function oddRToCube(x, y) {
  const q = x - ((y - (y & 1)) >> 1);
  const r = y;
  return { q, r, s: -q - r };
}

/** Расстояние между двумя гексами odd-r. */
export function hexDistance(a, b) {
  const ca = oddRToCube(a.x, a.y);
  const cb = oddRToCube(b.x, b.y);
  return Math.max(Math.abs(ca.q - cb.q), Math.abs(ca.r - cb.r), Math.abs(ca.s - cb.s));
}

/** Соседние гексы в пределах поля 15x11. */
export function hexNeighbors(x, y) {
  const dirs = (y & 1) ? ODD_DIRS : EVEN_DIRS;
  /** @type {{x:number, y:number}[]} */
  const out = [];
  for (const [dx, dy] of dirs) {
    const nx = x + dx, ny = y + dy;
    if (inHexBounds(nx, ny)) out.push({ x: nx, y: ny });
  }
  return out;
}

/**
 * Все гексы, занимаемые стеком (size 2: голова в (pos.x, pos.y), хвост позади по горизонтали).
 * @param {{size: 1|2, side: 'attacker'|'defender', x:number, y:number}} unit
 * @param {{x:number, y:number}} [pos]
 */
export function unitHexes(unit, pos = unit) {
  if (unit.size === 2) {
    const rearX = pos.x + (unit.side === 'attacker' ? -1 : 1);
    return [{ x: pos.x, y: pos.y }, { x: rearX, y: pos.y }];
  }
  return [{ x: pos.x, y: pos.y }];
}

/** Проверяет, может ли стек занять позицию (x, y) с учётом границ, препятствий и других стеков. */
export function canOccupy(battle, unit, x, y) {
  const footprint = unitHexes(unit, { x, y });
  for (const h of footprint) {
    if (!inHexBounds(h.x, h.y)) return false;
    if (battle.obstacles?.has(`${h.x},${h.y}`)) return false;
  }
  for (const other of battle.units) {
    if (other.id === unit.id || other.count <= 0) continue;
    for (const oh of unitHexes(other)) {
      if (footprint.some(fh => fh.x === oh.x && fh.y === oh.y)) return false;
    }
  }
  return true;
}

/** Минимальное расстояние в гексах между двумя стеками (учитывает size: 2). */
export function unitDistance(a, b) {
  let best = Infinity;
  for (const ha of unitHexes(a)) {
    for (const hb of unitHexes(b)) {
      const d = hexDistance(ha, hb);
      if (d < best) best = d;
    }
  }
  return best;
}

export const unitsAdjacent = (a, b) => unitDistance(a, b) === 1;

/** Проверяет, стоит ли рядом с юнитом хотя бы один живой враг. */
export function hasAdjacentEnemy(battle, unit) {
  return battle.units.some(other => other.side !== unit.side && other.count > 0 && unitsAdjacent(unit, other));
}

/**
 * BFS достижимых позиций (головных гексов) для юнита в пределах его Speed.
 * @returns {Map<string, {x:number, y:number, dist:number, parent:string|null}>}
 */
export function reachableHexes(battle, unit) {
  const startKey = `${unit.x},${unit.y}`;
  /** @type {Map<string, {x:number, y:number, dist:number, parent:string|null}>} */
  const visited = new Map();
  visited.set(startKey, { x: unit.x, y: unit.y, dist: 0, parent: null });
  const queue = [{ x: unit.x, y: unit.y, dist: 0 }];

  for (let head = 0; head < queue.length; head++) {
    const cur = queue[head];
    if (cur.dist >= unit.speed) continue;
    const curKey = `${cur.x},${cur.y}`;
    for (const n of hexNeighbors(cur.x, cur.y)) {
      const nKey = `${n.x},${n.y}`;
      if (visited.has(nKey)) continue;
      if (!canOccupy(battle, unit, n.x, n.y)) continue;
      visited.set(nKey, { x: n.x, y: n.y, dist: cur.dist + 1, parent: curKey });
      queue.push({ x: n.x, y: n.y, dist: cur.dist + 1 });
    }
  }
  return visited;
}

/**
 * Возвращает достижимые позиции, с которых unit может ударить target в ближнем бою.
 */
export function attackPositionsForTarget(battle, unit, target, reachMap = reachableHexes(battle, unit)) {
  const targetHexes = unitHexes(target);
  /** @type {{x:number, y:number, dist:number}[]} */
  const out = [];
  for (const pos of reachMap.values()) {
    const uHexes = unitHexes(unit, pos);
    const adj = uHexes.some(uh => targetHexes.some(th => hexDistance(uh, th) === 1));
    if (adj) out.push({ x: pos.x, y: pos.y, dist: pos.dist });
  }
  out.sort((a, b) => a.dist - b.dist || a.y - b.y || a.x - b.x);
  return out;
}

function rowSlots(count) {
  if (count <= 1) return [5];
  if (count === 2) return [3, 7];
  if (count === 3) return [2, 5, 8];
  if (count === 4) return [1, 4, 6, 9];
  return [1, 3, 5, 7, 9, 2, 8];
}

function makeUnits(army, side, prefix, heroStats) {
  const valid = [];
  army.forEach((s, slot) => {
    if (s && s.count > 0 && CREATURES[s.creatureId]) valid.push({ stack: s, slot });
  });
  const rows = rowSlots(valid.length);
  return valid.map(({ stack, slot }, idx) => {
    const def = CREATURES[stack.creatureId];
    const y = rows[idx % rows.length];
    const x = side === 'attacker'
      ? (def.size === 2 ? 1 : 0)
      : (def.size === 2 ? BATTLE_W - 2 : BATTLE_W - 1);
    return {
      id: `${prefix}_${idx}`,
      side,
      slot,
      creatureId: def.id,
      name: def.name,
      count: stack.count,
      initialCount: stack.count,
      hp: def.hp,
      topHp: stack.topHp ?? def.hp,
      attack: def.attack + (heroStats?.attack ?? 0),
      defense: def.defense + (heroStats?.defense ?? 0),
      minDmg: def.minDmg,
      maxDmg: def.maxDmg,
      speed: def.speed,
      size: def.size,
      ranged: def.ranged,
      x,
      y,
      retaliationsLeft: 1,
      defending: false,
      waited: false,
      acted: false
    };
  });
}

function rebuildQueue(battle) {
  const alive = battle.units.filter(u => u.count > 0);
  if (!battle.inWaitPhase) {
    const normal = initiativeOrder(alive.filter(u => !u.acted && !u.waited));
    const waited = waitOrder(alive.filter(u => !u.acted && u.waited));
    battle.queue = [...normal, ...waited].map(u => u.id);
    if (normal.length === 0 && waited.length > 0) {
      battle.inWaitPhase = true;
    }
  } else {
    const waited = waitOrder(alive.filter(u => !u.acted && u.waited));
    battle.queue = waited.map(u => u.id);
  }
  battle.activeId = battle.queue[0] ?? null;
}

/**
 * Создаёт состояние тактического боя 15x11.
 * @param {(import('../data/types.js').CreatureStack | null)[]} heroArmy
 * @param {(import('../data/types.js').CreatureStack | null)[]} enemyArmy
 * @param {() => number} [rng]
 * @param {{attackerAttack?:number, attackerDefense?:number, defenderAttack?:number, defenderDefense?:number, maxRounds?:number, obstacles?:{x:number,y:number}[]}} [options]
 */
export function createBattle(heroArmy, enemyArmy, rng = Math.random, options = {}) {
  const attackers = makeUnits(heroArmy, 'attacker', 'a', {
    attack: options.attackerAttack ?? 0,
    defense: options.attackerDefense ?? 0
  });
  const defenders = makeUnits(enemyArmy, 'defender', 'd', {
    attack: options.defenderAttack ?? 0,
    defense: options.defenderDefense ?? 0
  });
  const units = [...attackers, ...defenders];
  resetRetaliation(units);

  const obstacles = new Set((options.obstacles ?? []).map(o => `${o.x},${o.y}`));
  const battle = {
    width: BATTLE_W,
    height: BATTLE_H,
    round: 1,
    maxRounds: options.maxRounds ?? DEFAULT_MAX_ROUNDS,
    inWaitPhase: false,
    finished: false,
    /** @type {'attacker'|'defender'|null} */
    winner: null,
    fled: false,
    timedOut: false,
    units,
    obstacles,
    /** @type {string[]} */
    queue: [],
    /** @type {string|null} */
    activeId: null,
    rng,
    /** @type {string[]} */
    log: [],
    /** @type {any} */
    lastEvent: null
  };

  checkFinished(battle);
  if (!battle.finished) rebuildQueue(battle);
  return battle;
}

export function getActiveUnit(battle) {
  if (!battle.activeId || battle.finished) return null;
  return battle.units.find(u => u.id === battle.activeId && u.count > 0) ?? null;
}

export function getTurnQueue(battle) {
  return battle.queue
    .map(id => battle.units.find(u => u.id === id && u.count > 0))
    .filter(Boolean);
}

function checkFinished(battle) {
  const atkAlive = battle.units.some(u => u.side === 'attacker' && u.count > 0);
  const defAlive = battle.units.some(u => u.side === 'defender' && u.count > 0);
  if (!defAlive) {
    battle.finished = true;
    battle.winner = 'attacker';
    battle.queue = [];
    battle.activeId = null;
    return true;
  }
  if (!atkAlive) {
    battle.finished = true;
    battle.winner = 'defender';
    battle.queue = [];
    battle.activeId = null;
    return true;
  }
  return false;
}

function advanceTurn(battle) {
  if (checkFinished(battle)) return;

  rebuildQueue(battle);
  if (battle.queue.length === 0) {
    battle.round += 1;
    if (battle.round > battle.maxRounds) {
      battle.finished = true;
      battle.winner = 'defender';
      battle.timedOut = true;
      battle.queue = [];
      battle.activeId = null;
      battle.log.push(`Превышен лимит ${battle.maxRounds} раундов — поражение атакующего.`);
      return;
    }
    const alive = battle.units.filter(u => u.count > 0);
    battle.inWaitPhase = false;
    resetRetaliation(alive);
    for (const u of alive) {
      u.acted = false;
      u.waited = false;
    }
    rebuildQueue(battle);
  }

  const next = getActiveUnit(battle);
  if (next) next.defending = false;
}

function pushLog(battle, msg) {
  battle.log.push(msg);
  if (battle.log.length > 30) battle.log.shift();
}

export function computeLosses(battle) {
  /** @type {{attacker: {creatureId:string, name:string, lost:number, left:number}[], defender: {creatureId:string, name:string, lost:number, left:number}[]}} */
  const losses = { attacker: [], defender: [] };
  for (const u of battle.units) {
    const lost = Math.max(0, u.initialCount - u.count);
    const entry = { creatureId: u.creatureId, name: u.name, lost, left: u.count };
    if (u.side === 'attacker') losses.attacker.push(entry);
    else losses.defender.push(entry);
  }
  return losses;
}

export function getSurvivingAttackerStacks(battle) {
  /** @type {(import('../data/types.js').CreatureStack | null)[]} */
  const army = Array(7).fill(null);
  for (const u of battle.units) {
    if (u.side === 'attacker' && u.count > 0 && u.slot >= 0 && u.slot < 7) {
      army[u.slot] = { creatureId: u.creatureId, count: u.count, topHp: u.topHp };
    }
  }
  return army;
}

/** Возвращает выжившие стеки стороны защитника, сохраняя исходные слоты гарнизона. */
export function getSurvivingDefenderStacks(battle) {
  /** @type {(import('../data/types.js').CreatureStack | null)[]} */
  const army = Array(7).fill(null);
  for (const u of battle.units) {
    if (u.side === 'defender' && u.count > 0 && u.slot >= 0 && u.slot < 7) {
      army[u.slot] = { creatureId: u.creatureId, count: u.count, topHp: u.topHp };
    }
  }
  return army;
}

/**
 * Выполняет одно действие активного стека и продвигает очередь ходов.
 * @param {ReturnType<typeof createBattle>} battle
 * @param {{type:'move', x:number, y:number} | {type:'attack', targetId:string, moveTo?:{x:number,y:number}} | {type:'shoot', targetId:string} | {type:'defend'} | {type:'wait'} | {type:'flee'}} action
 */
export function step(battle, action) {
  if (battle.finished) return { ok: false, reason: 'Бой завершён' };
  const unit = getActiveUnit(battle);
  if (!unit) return { ok: false, reason: 'Нет активного стека' };

  unit.defending = false;
  battle.lastEvent = null;

  if (action.type === 'flee') {
    battle.finished = true;
    battle.winner = unit.side === 'attacker' ? 'defender' : 'attacker';
    battle.fled = true;
    battle.queue = [];
    battle.activeId = null;
    pushLog(battle, `${unit.name} бежит с поля боя.`);
    battle.lastEvent = { type: 'flee', actorId: unit.id };
    return { ok: true };
  }

  if (action.type === 'defend') {
    unit.defending = true;
    unit.acted = true;
    pushLog(battle, `${unit.name} занимает оборону (+20% защиты).`);
    battle.lastEvent = { type: 'defend', actorId: unit.id };
    advanceTurn(battle);
    return { ok: true };
  }

  if (action.type === 'wait') {
    if (unit.waited || battle.inWaitPhase) {
      unit.defending = true;
      unit.acted = true;
      pushLog(battle, `${unit.name} занимает оборону.`);
      battle.lastEvent = { type: 'defend', actorId: unit.id };
    } else {
      unit.waited = true;
      pushLog(battle, `${unit.name} ждёт.`);
      battle.lastEvent = { type: 'wait', actorId: unit.id };
    }
    advanceTurn(battle);
    return { ok: true };
  }

  if (action.type === 'move') {
    const reach = reachableHexes(battle, unit);
    if (!reach.has(`${action.x},${action.y}`)) return { ok: false, reason: 'Клетка недостижима' };
    unit.x = action.x;
    unit.y = action.y;
    unit.acted = true;
    pushLog(battle, `${unit.name} перемещается на (${action.x + 1}, ${action.y + 1}).`);
    battle.lastEvent = { type: 'move', actorId: unit.id, x: action.x, y: action.y };
    advanceTurn(battle);
    return { ok: true };
  }

  if (action.type === 'shoot') {
    if (!unit.ranged) return { ok: false, reason: 'Отряд не умеет стрелять' };
    const target = battle.units.find(u => u.id === action.targetId && u.side !== unit.side && u.count > 0);
    if (!target) return { ok: false, reason: 'Цель недоступна' };
    const engaged = hasAdjacentEnemy(battle, unit);
    if (engaged && !unitsAdjacent(unit, target)) {
      return { ok: false, reason: 'Враг вплотную мешает дальней стрельбе' };
    }
    const penalty = engaged ? RANGED_MELEE_PENALTY : 1;
    const effDef = target.defending ? defendDefense(target.defense) : target.defense;
    const dmg = calcDamage({
      count: unit.count,
      minDmg: unit.minDmg,
      maxDmg: unit.maxDmg,
      attack: unit.attack,
      defense: effDef,
      penalty
    }, battle.rng);
    const res = applyDamage(target, target.hp, dmg);
    target.count = res.count;
    target.topHp = res.topHp;
    unit.acted = true;
    const penNote = penalty < 1 ? ' (штраф −50%)' : '';
    pushLog(battle, `${unit.name} стреляет по ${target.name}${penNote}: ${dmg} урона, погибло ${res.killed}.`);
    battle.lastEvent = { type: 'shoot', actorId: unit.id, targetId: target.id, dmg, killed: res.killed };
    advanceTurn(battle);
    return { ok: true };
  }

  if (action.type === 'attack') {
    const target = battle.units.find(u => u.id === action.targetId && u.side !== unit.side && u.count > 0);
    if (!target) return { ok: false, reason: 'Цель недоступна' };
    const reach = reachableHexes(battle, unit);
    if (action.moveTo) {
      if (!reach.has(`${action.moveTo.x},${action.moveTo.y}`)) return { ok: false, reason: 'Позиция для атаки недостижима' };
      const testUnit = { ...unit, x: action.moveTo.x, y: action.moveTo.y };
      if (!unitsAdjacent(testUnit, target)) return { ok: false, reason: 'Цель не рядом с выбранной клеткой' };
      unit.x = action.moveTo.x;
      unit.y = action.moveTo.y;
    } else if (!unitsAdjacent(unit, target)) {
      const spots = attackPositionsForTarget(battle, unit, target, reach);
      if (spots.length === 0) return { ok: false, reason: 'Враг вне досягаемости' };
      unit.x = spots[0].x;
      unit.y = spots[0].y;
    }

    const atkPenalty = unit.ranged ? RANGED_MELEE_PENALTY : 1;
    const targetDef = target.defending ? defendDefense(target.defense) : target.defense;
    const dmg = calcDamage({
      count: unit.count,
      minDmg: unit.minDmg,
      maxDmg: unit.maxDmg,
      attack: unit.attack,
      defense: targetDef,
      penalty: atkPenalty
    }, battle.rng);
    const res = applyDamage(target, target.hp, dmg);
    target.count = res.count;
    target.topHp = res.topHp;

    let retDmg = 0;
    let retKilled = 0;
    if (target.count > 0 && canRetaliate(target)) {
      target.retaliationsLeft -= 1;
      const retPenalty = target.ranged ? RANGED_MELEE_PENALTY : 1;
      retDmg = calcDamage({
        count: target.count,
        minDmg: target.minDmg,
        maxDmg: target.maxDmg,
        attack: target.attack,
        defense: unit.defense,
        penalty: retPenalty
      }, battle.rng);
      const retRes = applyDamage(unit, unit.hp, retDmg);
      unit.count = retRes.count;
      unit.topHp = retRes.topHp;
      retKilled = retRes.killed;
    }

    unit.acted = true;
    const retNote = retDmg > 0 ? ` Ответ: ${retDmg} урона (−${retKilled}).` : '';
    pushLog(battle, `${unit.name} атакует ${target.name}: ${dmg} урона (−${res.killed}).${retNote}`);
    battle.lastEvent = {
      type: 'attack',
      actorId: unit.id,
      targetId: target.id,
      dmg,
      killed: res.killed,
      retDmg,
      retKilled
    };
    advanceTurn(battle);
    return { ok: true };
  }

  return { ok: false, reason: 'Неизвестное действие' };
}

function stackTotalHp(u) {
  return u.count <= 0 ? 0 : (u.count - 1) * u.hp + u.topHp;
}

/**
 * BFS расстояний от всех допустимых позиций рядом с врагом до достижимых клеток (чтобы обходить препятствия без зацикливания).
 */
function distanceFieldToEnemies(battle, unit, enemies) {
  /** @type {Map<string, number>} */
  const dist = new Map();
  /** @type {{x:number, y:number, d:number}[]} */
  const queue = [];
  for (const e of enemies) {
    for (const eh of unitHexes(e)) {
      for (const n of hexNeighbors(eh.x, eh.y)) {
        // клетка подходит как цель подхода, если юнит может на ней стоять или стоять рядом с врагом
        for (const candidate of [n, { x: n.x + (unit.side === 'attacker' ? 1 : -1), y: n.y }]) {
          if (!inHexBounds(candidate.x, candidate.y)) continue;
          const k = `${candidate.x},${candidate.y}`;
          if (dist.has(k)) continue;
          const uHex = unitHexes(unit, candidate);
          const touchesEnemy = uHex.some(uh => unitHexes(e).some(eh2 => hexDistance(uh, eh2) === 1));
          if (!touchesEnemy) continue;
          if (!canOccupy(battle, unit, candidate.x, candidate.y)) continue;
          dist.set(k, 0);
          queue.push({ x: candidate.x, y: candidate.y, d: 0 });
        }
      }
    }
  }
  for (let head = 0; head < queue.length; head++) {
    const cur = queue[head];
    for (const n of hexNeighbors(cur.x, cur.y)) {
      const k = `${n.x},${n.y}`;
      if (dist.has(k)) continue;
      if (!canOccupy(battle, unit, n.x, n.y)) continue;
      dist.set(k, cur.d + 1);
      queue.push({ x: n.x, y: n.y, d: cur.d + 1 });
    }
  }
  return dist;
}

/**
 * Общая функция ИИ для любой стороны ('attacker' или 'defender').
 * Стек идёт к ближайшему врагу и бьёт, стрелок бьёт самого слабого, ждёт только при тактическом преимуществе.
 * @param {ReturnType<typeof createBattle>} battle
 * @param {'attacker'|'defender'} side
 */
export function chooseAction(battle, side) {
  const unit = getActiveUnit(battle);
  if (!unit || unit.side !== side) {
    return { type: 'defend' };
  }
  const enemies = battle.units.filter(u => u.side !== side && u.count > 0);
  if (enemies.length === 0) return { type: 'defend' };

  // Стрелок: если враг вплотную — бьёт самого слабого из смежных; иначе — самого слабого из всех врагов
  if (unit.ranged) {
    const adjEnemies = enemies.filter(e => unitsAdjacent(unit, e));
    const pool = adjEnemies.length > 0 ? adjEnemies : enemies;
    const weakest = [...pool].sort((a, b) => stackTotalHp(a) - stackTotalHp(b) || a.id.localeCompare(b.id))[0];
    return { type: 'shoot', targetId: weakest.id };
  }

  // Ближний бой: проверяем, до кого можно дотянуться и ударить прямо сейчас
  const reach = reachableHexes(battle, unit);
  /** @type {{target: any, pos: {x:number,y:number,dist:number}, score: number}[]} */
  const strikeOptions = [];
  for (const e of enemies) {
    const spots = attackPositionsForTarget(battle, unit, e, reach);
    if (spots.length === 0) continue;
    const bestSpot = spots[0];
    // Приоритет: можно добить / меньше HP у цели / цель стрелок / ближе шаг
    const targetScore = (e.ranged ? 500 : 0) - stackTotalHp(e) * 0.1 - bestSpot.dist;
    strikeOptions.push({ target: e, pos: bestSpot, score: targetScore });
  }
  if (strikeOptions.length > 0) {
    strikeOptions.sort((a, b) => b.score - a.score || a.target.id.localeCompare(b.target.id));
    const best = strikeOptions[0];
    return { type: 'attack', targetId: best.target.id, moveTo: { x: best.pos.x, y: best.pos.y } };
  }

  // Ни до кого не достаём в этом ходу: проверяем, выгодно ли «Ждать»
  const minDistToEnemy = Math.min(...enemies.map(e => unitDistance(unit, e)));
  if (!unit.waited && !battle.inWaitPhase) {
    const canBait = enemies.some(e => !e.acted && !e.ranged && minDistToEnemy <= unit.speed + e.speed + 1);
    if (canBait) return { type: 'wait' };
  }

  // Идём к ближайшему врагу строго в сторону сокращения пути (без колебаний и зависаний)
  const field = distanceFieldToEnemies(battle, unit, enemies);
  const curFieldDist = field.get(`${unit.x},${unit.y}`) ?? Infinity;
  let bestMove = null;
  let bestScore = Infinity;

  for (const pos of reach.values()) {
    if (pos.dist === 0) continue;
    const fd = field.get(`${pos.x},${pos.y}`);
    if (fd !== undefined) {
      if (fd < curFieldDist && fd < bestScore) {
        bestScore = fd;
        bestMove = pos;
      } else if (fd === bestScore && bestMove && pos.dist > bestMove.dist) {
        bestMove = pos;
      }
    }
  }

  if (bestMove) {
    return { type: 'move', x: bestMove.x, y: bestMove.y };
  }

  // Запасной вариант (если путь к смежному гексу заблокирован, но есть приближение по гексовому расстоянию)
  const curHexDist = minDistToEnemy;
  let bestFallback = null;
  let bestFallbackDist = curHexDist;
  for (const pos of reach.values()) {
    if (pos.dist === 0) continue;
    const testU = { ...unit, x: pos.x, y: pos.y };
    const d = Math.min(...enemies.map(e => unitDistance(testU, e)));
    if (d < bestFallbackDist) {
      bestFallbackDist = d;
      bestFallback = pos;
    }
  }
  if (bestFallback) {
    return { type: 'move', x: bestFallback.x, y: bestFallback.y };
  }

  return { type: 'defend' };
}

/**
 * Прогоняет бой до конца (ИИ управляет обеими сторонами через chooseAction).
 * @param {ReturnType<typeof createBattle>} battle
 * @param {number} [maxRounds]
 */
export function runToEnd(battle, maxRounds = battle.maxRounds ?? DEFAULT_MAX_ROUNDS) {
  battle.maxRounds = maxRounds;
  const maxSteps = maxRounds * Math.max(2, battle.units.length) * 4;
  let steps = 0;

  while (!battle.finished && steps < maxSteps) {
    const unit = getActiveUnit(battle);
    if (!unit) break;
    const action = chooseAction(battle, unit.side);
    const res = step(battle, action);
    if (!res.ok) step(battle, { type: 'defend' });
    steps++;
  }

  if (!battle.finished) {
    battle.finished = true;
    battle.winner = 'defender';
    battle.timedOut = true;
    battle.queue = [];
    battle.activeId = null;
  }

  return {
    winner: /** @type {'attacker'|'defender'} */ (battle.winner),
    losses: computeLosses(battle),
    rounds: battle.round,
    fled: battle.fled,
    timedOut: battle.timedOut
  };
}

/** Простой детерминированный ГПСЧ (Mulberry32) для симуляций и тестов. */
export function createSeededRng(seed) {
  let s = seed | 0;
  return () => {
    s = (s + 0x6D2B79F5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Оценка вероятности победы атакующего (0..100%) по N прогонам runToEnd.
 */
export function estimateWinChance(heroArmy, enemyArmy, options = {}, runs = 100) {
  let wins = 0;
  for (let i = 0; i < runs; i++) {
    const b = createBattle(heroArmy, enemyArmy, createSeededRng(1000 + i * 7919), options);
    const res = runToEnd(b, options.maxRounds ?? DEFAULT_MAX_ROUNDS);
    if (res.winner === 'attacker') wins++;
  }
  return Math.round((wins / runs) * 100);
}
