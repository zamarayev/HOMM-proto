// @ts-check
/** @typedef {import('./types.js').ResourcePool} ResourcePool */
/** @typedef {import('./types.js').Town} Town */

/**
 * @typedef {Object} BuildingDef
 * @property {string} id
 * @property {string} name
 * @property {string} desc
 * @property {string[]} requires
 * @property {Partial<ResourcePool>} cost
 * @property {string} [creatureId]
 * @property {number} [goldIncome]
 * @property {string} [faction]
 */

/** @type {Record<string, BuildingDef>} */
export const BUILDINGS = {
  village_hall: {
    id: 'village_hall',
    name: 'Сельский совет',
    desc: 'Базовый доход города: +500 золота в день.',
    requires: [],
    cost: { gold: 0 },
    goldIncome: 500
  },
  town_hall: {
    id: 'town_hall',
    name: 'Ратуша',
    desc: 'Доход города возрастает до 1000 золота в день.',
    requires: ['village_hall'],
    cost: { gold: 2500 },
    goldIncome: 1000
  },
  city_hall: {
    id: 'city_hall',
    name: 'Магистрат',
    desc: 'Доход города возрастает до 2000 золота в день.',
    requires: ['town_hall'],
    cost: { gold: 5000, wood: 5, ore: 5 },
    goldIncome: 2000
  },
  capitol: {
    id: 'capitol',
    name: 'Капитолий',
    desc: 'Доход города возрастает до 4000 золота в день.',
    requires: ['city_hall'],
    cost: { gold: 10000, wood: 10, ore: 10 },
    goldIncome: 4000
  },
  tavern: {
    id: 'tavern',
    name: 'Трактир',
    desc: 'Место отдыха путников и городских новостей.',
    requires: [],
    cost: { gold: 500, wood: 5 }
  },
  marketplace: {
    id: 'marketplace',
    name: 'Рынок',
    desc: 'Торговая площадь города.',
    requires: [],
    cost: { gold: 500, wood: 5 }
  },
  fort: {
    id: 'fort',
    name: 'Частокол',
    desc: 'Укрепления города; открывает постройку старших казарм.',
    requires: [],
    cost: { gold: 2000, wood: 10, ore: 10 }
  },
  citadel: {
    id: 'citadel',
    name: 'Цитадель',
    desc: 'Увеличивает недельный прирост существ в городе на 50%.',
    requires: ['fort'],
    cost: { gold: 3000, ore: 10 }
  },
  dwelling_spearman: {
    id: 'dwelling_spearman',
    name: 'Казарма копейщиков',
    desc: 'Позволяет нанимать копейщиков (+14 в неделю).',
    requires: [],
    cost: { gold: 500, wood: 5 },
    creatureId: 'spearman'
  },
  dwelling_archer: {
    id: 'dwelling_archer',
    name: 'Стрельбище',
    desc: 'Позволяет нанимать стрелков (+9 в неделю).',
    requires: ['dwelling_spearman'],
    cost: { gold: 1000, wood: 5, ore: 5 },
    creatureId: 'archer'
  },
  dwelling_griffin: {
    id: 'dwelling_griffin',
    name: 'Гнездовье грифонов',
    desc: 'Позволяет нанимать грифонов (+7 в неделю).',
    requires: ['fort', 'dwelling_archer'],
    cost: { gold: 1500, wood: 5, ore: 10 },
    creatureId: 'griffin'
  },
  dwelling_swordsman: {
    id: 'dwelling_swordsman',
    name: 'Оружейная палата',
    desc: 'Позволяет нанимать мечников (+4 в неделю).',
    requires: ['fort', 'dwelling_archer'],
    cost: { gold: 2500, wood: 10, ore: 10, crystal: 3 },
    creatureId: 'swordsman'
  },
  dwelling_duskguard: { id: 'dwelling_duskguard', name: 'Казармы сумрачных стражей', desc: 'Обучают тяжёлых стражей Сумрачной крепости (+12 в неделю).', requires: [], cost: { gold: 500, ore: 5 }, creatureId: 'duskguard', faction: 'duskhold' },
  dwelling_shadebow: { id: 'dwelling_shadebow', name: 'Башня теневых лучников', desc: 'Обучает стрелков, поражающих врагов из тени (+8 в неделю).', requires: ['dwelling_duskguard', 'fort'], cost: { gold: 1200, wood: 5, ore: 5 }, creatureId: 'shadebow', faction: 'duskhold' },
  dwelling_wraith: { id: 'dwelling_wraith', name: 'Некрополь клинков', desc: 'Призывает быстрых призрачных воинов (+5 в неделю).', requires: ['dwelling_shadebow', 'citadel'], cost: { gold: 2400, mercury: 5, crystal: 3 }, creatureId: 'wraith', faction: 'duskhold' },
  dwelling_nightstalker: { id: 'dwelling_nightstalker', name: 'Обитель ночных ужасов', desc: 'Выращивает огромных крылатых хищников (+2 в неделю).', requires: ['dwelling_wraith', 'citadel'], cost: { gold: 5000, crystal: 5, gems: 3 }, creatureId: 'nightstalker', faction: 'duskhold' }
};

export const BUILDING_ORDER = [
  'village_hall',
  'town_hall',
  'city_hall',
  'capitol',
  'tavern',
  'marketplace',
  'fort',
  'citadel',
  'dwelling_spearman',
  'dwelling_archer',
  'dwelling_griffin',
  'dwelling_swordsman',
  'dwelling_duskguard',
  'dwelling_shadebow',
  'dwelling_wraith',
  'dwelling_nightstalker'
];

/**
 * Возвращает ежедневный доход золота от построек города.
 * @param {Town} town
 * @returns {number}
 */
export function townDailyGold(town) {
  const b = town.buildings || {};
  if (b.capitol) return BUILDINGS.capitol.goldIncome ?? 4000;
  if (b.city_hall) return BUILDINGS.city_hall.goldIncome ?? 2000;
  if (b.town_hall) return BUILDINGS.town_hall.goldIncome ?? 1000;
  return BUILDINGS.village_hall.goldIncome ?? 500;
}
