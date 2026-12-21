// @ts-check
// Логика города без DOM: проверка пререквизитов, постройка (лимит 1/день) и найм существ в 7 слотов героя.
import { RESOURCE_IDS, canAfford, spend, createCreatureStack } from '../data/types.js';
import { BUILDINGS } from '../data/buildings.js';
import { CREATURES } from '../data/creatures.js';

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
  if (def.faction && town.faction !== def.faction) return { ok: false, reason: 'Здание принадлежит другой фракции' };
  if (town.faction === 'duskhold' && def.creatureId && !def.faction) return { ok: false, reason: 'Сумрачная крепость использует собственный состав войск' };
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
 * Проверяет возможность найма существ в армию героя.
 * @param {import('../data/types.js').Town} town
 * @param {import('../data/types.js').Hero | null | undefined} hero
 * @param {import('../data/types.js').ResourcePool} playerResources
 * @param {string} creatureId
 * @param {number} count
 * @returns {{ok: boolean, reason?: string, slot?: number, cost?: Partial<import('../data/types.js').ResourcePool>}}
 */
export function canRecruit(town, hero, playerResources, creatureId, count) {
  const def = CREATURES[creatureId];
  if (!def) return { ok: false, reason: 'Неизвестное существо' };
  if (def.faction && town.faction !== def.faction) return { ok: false, reason: 'Существо принадлежит другой фракции' };
  if (town.faction === 'duskhold' && !def.faction) return { ok: false, reason: 'Сумрачная крепость нанимает только собственные войска' };
  if (!Number.isInteger(count) || count <= 0) return { ok: false, reason: 'Укажите положительное число' };
  if (!hero) return { ok: false, reason: 'В городе должен находиться герой' };
  if (hero.x !== town.x || hero.y !== town.y || hero.owner !== town.owner) {
    return { ok: false, reason: 'Герой не находится в этом городе' };
  }
  const avail = town.dwellings?.[creatureId] ?? 0;
  if (avail < count) return { ok: false, reason: 'Недостаточно существ для найма' };
  const cost = recruitCost(creatureId, count);
  if (!canAfford(playerResources, cost)) return { ok: false, reason: 'Недостаточно ресурсов' };

  const existingSlot = hero.army.findIndex(s => s && s.creatureId === creatureId);
  if (existingSlot !== -1) return { ok: true, slot: existingSlot, cost };
  const emptySlot = hero.army.findIndex(s => s === null);
  if (emptySlot !== -1) return { ok: true, slot: emptySlot, cost };
  return { ok: false, reason: 'В армии героя нет свободных слотов' };
}

/**
 * Нанимает существ из dwellings города в армию героя (объединяя одинаковые стеки).
 * @param {import('../data/types.js').Town} town
 * @param {import('../data/types.js').Hero | null | undefined} hero
 * @param {{resources: import('../data/types.js').ResourcePool}} player
 * @param {string} creatureId
 * @param {number} count
 * @returns {{ok: boolean, reason?: string, slot?: number, count?: number, creatureId?: string}}
 */
export function recruitCreature(town, hero, player, creatureId, count) {
  const check = canRecruit(town, hero, player.resources, creatureId, count);
  if (!check.ok || check.slot === undefined || !check.cost || !hero) {
    return { ok: false, reason: check.reason ?? 'Найм невозможен' };
  }
  player.resources = spend(player.resources, check.cost);
  town.dwellings[creatureId] -= count;
  const existing = hero.army[check.slot];
  if (existing) {
    existing.count += count;
  } else {
    hero.army[check.slot] = createCreatureStack(creatureId, count, CREATURES[creatureId].hp);
  }
  return { ok: true, slot: check.slot, count, creatureId };
}
