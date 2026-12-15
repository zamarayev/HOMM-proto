// @ts-check
/** @typedef {import('./types.js').ResourceId} ResourceId */

/**
 * Метаданные ресурсов, названий шахт и базового ежедневного дохода.
 * @type {Record<ResourceId, {id: ResourceId, name: string, short: string, mineName: string, dailyIncome: number, color: string, accent: string}>}
 */
export const RESOURCES = {
  wood:    { id: 'wood',    name: 'Дерево',    short: 'Дер', mineName: 'Лесопилка',       dailyIncome: 2,    color: '#8b5a2b', accent: '#cfa876' },
  ore:     { id: 'ore',     name: 'Руда',      short: 'Руд', mineName: 'Каменоломня',     dailyIncome: 2,    color: '#7f8c8d', accent: '#cbd5e1' },
  mercury: { id: 'mercury', name: 'Ртуть',     short: 'Рту', mineName: 'Лаборатория',     dailyIncome: 1,    color: '#60a5fa', accent: '#dbeafe' },
  sulfur:  { id: 'sulfur',  name: 'Сера',      short: 'Сер', mineName: 'Серный карьер',   dailyIncome: 1,    color: '#eab308', accent: '#fef08a' },
  crystal: { id: 'crystal', name: 'Кристаллы', short: 'Кри', mineName: 'Кристальная жила',dailyIncome: 1,    color: '#ec4899', accent: '#fbcfe8' },
  gems:    { id: 'gems',    name: 'Самоцветы', short: 'Сам', mineName: 'Копи самоцветов', dailyIncome: 1,    color: '#06b6d4', accent: '#a5f3fc' },
  gold:    { id: 'gold',    name: 'Золото',    short: 'Зол', mineName: 'Золотой прииск',  dailyIncome: 1000, color: '#eab308', accent: '#fef08a' }
};
