// @ts-check
// Логика города без DOM: проверка пререквизитов, постройка (лимит 1/день) и найм существ в 7 слотов героя.
import { RESOURCE_IDS, canAfford, spend, createCreatureStack } from '../data/types.js';
import { getCreatureStackTotalHp, mergeCreatureStacks, splitCreatureStack } from './army.js';
import { BUILDINGS } from '../data/buildings.js';
import { CREATURES } from '../data/creatures.js';
import { FACTIONS } from '../data/factions.js';

/**
 * Determines whether a building belongs to this town's faction.
 * Common buildings are available to every registered or future faction.
 * @param {import('../data/types.js').Town} town
 * @param {string} buildingId
 * @returns {boolean}
 */
export function isBuildingAvailableToTown(town, buildingId) {
  const def = BUILDINGS[buildingId];
  if (!def) return false;
  const creatureDef = def.creatureId ? CREATURES[def.creatureId] : null;
  if (def.creatureId && !creatureDef) return false;
  if (def.faction && creatureDef?.faction && def.faction !== creatureDef.faction) return false;
  const effectiveFaction = def.faction ?? creatureDef?.faction;
  if (def.creatureId && !effectiveFaction) return false;
  return !effectiveFaction || effectiveFaction === town.faction;
}

/**
 * Lists only native creatures with a dwelling or stored recruitment stock.
 * Foreign troops already in a mixed garrison/army are deliberately unaffected.
 * @param {import('../data/types.js').Town} town
 * @returns {string[]}
 */
export function getTownRecruitableCreatureIds(town) {
  const faction = FACTIONS[town.faction];
  if (!faction || faction.rules?.recruitment !== 'native_roster_only') return [];
  return Object.keys(CREATURES).filter(id => CREATURES[id].faction === town.faction
    && ((town.dwellings?.[id] !== undefined) || town.buildings?.[`dwelling_${id}`]));
}

/**
 * Проверяет возможность строительства здания в городе.
 * @param {import('../data/types.js').Town} town
 * @param {import('../data/types.js').ResourcePool} playerResources
 * @param {string} buildingId
 * @returns {{ok: boolean, reason?: string}}
 */
export function canBuild(town, playerResources, buildingId) {
  const def = BUILDINGS[buildingId];
  if (!def) return { ok: false, reason: 'Неизвестное здание' };
  const creatureDef = def.creatureId ? CREATURES[def.creatureId] : null;
  if (def.creatureId && !creatureDef) return { ok: false, reason: 'Неизвестное существо для здания' };
  if (def.faction && creatureDef?.faction && def.faction !== creatureDef.faction) {
    return { ok: false, reason: 'Фракция здания не совпадает с фракцией существа' };
  }
  const effectiveFaction = def.faction ?? creatureDef?.faction;
  if (def.creatureId && !effectiveFaction) return { ok: false, reason: 'У существа не указана фракция' };
  if (effectiveFaction && town.faction !== effectiveFaction) {
    return { ok: false, reason: 'Здание принадлежит другой фракции' };
  }
  if (town.buildings?.[buildingId]) return { ok: false, reason: 'Уже построено' };
  if (town.builtToday) return { ok: false, reason: 'Сегодня уже велось строительство' };
  const missing = def.requires.filter(req => !town.buildings?.[req]);
  if (missing.length > 0) {
    const names = missing.map(id => BUILDINGS[id]?.name ?? id).join(', ');
    return { ok: false, reason: `Требуется: ${names}` };
  }
  if (!canAfford(playerResources, def.cost)) return { ok: false, reason: 'Недостаточно ресурсов' };
  return { ok: true };
}

/**
 * Строит здание в городе, списывает ресурсы, ставит builtToday = true и открывает прирост существ.
 * @param {import('../data/types.js').Town} town
 * @param {{resources: import('../data/types.js').ResourcePool}} player
 * @param {string} buildingId
 * @returns {{ok: boolean, reason?: string, building?: import('../data/buildings.js').BuildingDef}}
 */
export function buildStructure(town, player, buildingId) {
  const check = canBuild(town, player.resources, buildingId);
  if (!check.ok) return { ok: false, reason: check.reason };
  const def = BUILDINGS[buildingId];
  player.resources = spend(player.resources, def.cost);
  town.buildings = town.buildings || {};
  town.buildings[buildingId] = true;
  town.builtToday = true;
  if (def.creatureId && CREATURES[def.creatureId]) {
    town.dwellings = town.dwellings || {};
    town.dwellings[def.creatureId] = (town.dwellings[def.creatureId] ?? 0) + CREATURES[def.creatureId].growth;
  }
  return { ok: true, building: def };
}

/**
 * Суммарная стоимость найма count существ creatureId.
 * @param {string} creatureId
 * @param {number} count
 * @returns {Partial<import('../data/types.js').ResourcePool>}
 */
export function recruitCost(creatureId, count) {
  const def = CREATURES[creatureId];
  if (!def || count <= 0) return {};
  /** @type {Partial<import('../data/types.js').ResourcePool>} */
  const total = {};
  for (const id of RESOURCE_IDS) {
    const perUnit = def.cost[id] ?? 0;
    if (perUnit > 0) total[id] = perUnit * count;
  }
  return total;
}

/**
 * Максимальное число существ, которое можно нанять по запасу в городе и ресурсам игрока.
 * @param {import('../data/types.js').Town} town
 * @param {import('../data/types.js').ResourcePool} playerResources
 * @param {string} creatureId
 */
export function maxRecruitCount(town, playerResources, creatureId) {
  const avail = town.dwellings?.[creatureId] ?? 0;
  const def = CREATURES[creatureId];
  if (!def || avail <= 0) return 0;
  let max = avail;
  for (const id of RESOURCE_IDS) {
    const perUnit = def.cost[id] ?? 0;
    if (perUnit > 0) max = Math.min(max, Math.floor((playerResources[id] ?? 0) / perUnit));
  }
  return Math.max(0, max);
}

/**
 * Проверяет возможность найма существ в независимый гарнизон города.
 * Герой в городе не требуется: найм всегда попадает в один из 7 слотов гарнизона.
 * @param {import('../data/types.js').Town} town
 * @param {import('../data/types.js').Hero | null | undefined} _hero
 * @param {import('../data/types.js').ResourcePool} playerResources
 * @param {string} creatureId
 * @param {number} count
 * @returns {{ok: boolean, reason?: string, slot?: number, cost?: Partial<import('../data/types.js').ResourcePool>}}
 */
export function canRecruit(town, _hero, playerResources, creatureId, count) {
  const def = CREATURES[creatureId];
  if (!def) return { ok: false, reason: 'Неизвестное существо' };
  const faction = FACTIONS[town.faction];
  if (!faction || faction.rules?.recruitment !== 'native_roster_only') {
    return { ok: false, reason: 'Неизвестная фракция города или правила найма' };
  }
  if (!def.faction || def.faction !== town.faction) {
    return { ok: false, reason: 'Город может нанимать только существ своей фракции' };
  }
  if (!Number.isInteger(count) || count <= 0) return { ok: false, reason: 'Укажите положительное число' };
  const avail = town.dwellings?.[creatureId] ?? 0;
  if (avail < count) return { ok: false, reason: 'Недостаточно существ для найма' };
  const cost = recruitCost(creatureId, count);
  if (!canAfford(playerResources, cost)) return { ok: false, reason: 'Недостаточно ресурсов' };
  const garrison = Array.isArray(town.garrison) ? town.garrison : [];
  const existingSlot = garrison.findIndex(s => s && s.creatureId === creatureId);
  if (existingSlot !== -1) return { ok: true, slot: existingSlot, cost };
  const emptySlot = garrison.findIndex(s => s === null);
  if (emptySlot !== -1) return { ok: true, slot: emptySlot, cost };
  return { ok: false, reason: 'В гарнизоне нет свободных слотов' };
}

/**
 * Нанимает существ непосредственно в гарнизон — герой в городе не обязателен.
 * @param {import('../data/types.js').Town} town
 * @param {import('../data/types.js').Hero | null | undefined} _hero
 * @param {{resources: import('../data/types.js').ResourcePool}} player
 * @param {string} creatureId
 * @param {number} count
 * @returns {{ok: boolean, reason?: string, slot?: number, count?: number, creatureId?: string}}
 */
export function recruitCreature(town, _hero, player, creatureId, count) {
  town.garrison = Array.isArray(town.garrison) ? town.garrison : Array(7).fill(null);
  const check = canRecruit(town, null, player.resources, creatureId, count);
  if (!check.ok || check.slot === undefined || !check.cost) {
    return { ok: false, reason: check.reason ?? 'Найм невозможен' };
  }
  player.resources = spend(player.resources, check.cost);
  town.dwellings[creatureId] -= count;
  const existing = town.garrison[check.slot];
  if (existing) existing.count += count;
  else town.garrison[check.slot] = createCreatureStack(creatureId, count, CREATURES[creatureId].hp);
  return { ok: true, slot: check.slot, count, creatureId };
}

/**
 * Перемещает часть или весь стек между армией героя и гарнизоном.
 * Одинаковые существа объединяются с сохранением суммарного HP.
 * @param {(import('../data/types.js').CreatureStack|null)[]} source
 * @param {(import('../data/types.js').CreatureStack|null)[]} target
 * @param {number} sourceSlot
 * @param {number} count
 * @returns {{ok:boolean,reason?:string,fromSlot?:number,toSlot?:number,count?:number}}
 */
export function transferArmyStack(source, target, sourceSlot, count) {
  if (!Array.isArray(source) || !Array.isArray(target) || source.length !== 7 || target.length !== 7) {
    return { ok: false, reason: 'Некорректная армия или гарнизон' };
  }
  if (source === target) return { ok: false, reason: 'Нельзя перемещать отряд внутри одной армии' };
  if (!Number.isInteger(sourceSlot) || sourceSlot < 0 || sourceSlot >= 7) return { ok: false, reason: 'Некорректный слот' };
  const stack = source[sourceSlot];
  if (!stack || !Number.isSafeInteger(stack.count) || stack.count <= 0) return { ok: false, reason: 'В выбранном слоте нет существ' };
  if (!Number.isSafeInteger(count) || count <= 0 || count > stack.count) return { ok: false, reason: 'Некорректное количество существ' };
  const def = CREATURES[stack.creatureId];
  if (!def) return { ok: false, reason: 'Неизвестный тип существа' };
  if (getCreatureStackTotalHp(stack, def.hp) === null) {
    return { ok: false, reason: 'Некорректное здоровье исходного отряда' };
  }
  const targetSlot = target.findIndex(s => s && s.creatureId === stack.creatureId);
  const emptySlot = target.findIndex(s => s === null);
  const destination = targetSlot >= 0 ? targetSlot : emptySlot;
  if (destination < 0) return { ok: false, reason: 'Нет свободного слота для этого отряда' };
  const split = count === stack.count
    ? { remaining: null, split: { creatureId: stack.creatureId, count: stack.count, topHp: stack.topHp ?? def.hp } }
    : splitCreatureStack(stack, def.hp, count);
  if (!split) return { ok: false, reason: 'Не удалось разделить отряд' };
  const currentTarget = target[destination];
  const merged = currentTarget ? mergeCreatureStacks(currentTarget, split.split, def.hp) : split.split;
  if (!merged) return { ok: false, reason: 'Не удалось объединить отряды с сохранением здоровья' };
  target[destination] = merged;
  source[sourceSlot] = split.remaining;
  return { ok: true, fromSlot: sourceSlot, toSlot: destination, count };
}

/** Добавляет отсутствующие гарнизоны в старые сохранения без изменения SAVE_VERSION. */
export function ensureTownGarrisons(state) {
  for (const town of state?.towns ?? []) {
    if (!Array.isArray(town.garrison) || town.garrison.length !== 7) {
      town.garrison = Array.isArray(town.garrison)
        ? [...town.garrison.slice(0, 7), ...Array(Math.max(0, 7 - town.garrison.length)).fill(null)]
        : Array(7).fill(null);
    }
  }
  return state;
}
