// @ts-check
/**
 * @typedef {Object} CreatureDef
 * @property {string} id @property {string} name
 * @property {number} attack @property {number} defense
 * @property {number} minDmg @property {number} maxDmg
 * @property {number} hp @property {number} speed
 * @property {1|2} size  Сколько гексов занимает юнит в бою
 * @property {boolean} ranged @property {number} growth  Прирост в неделю
 * @property {Record<string, number>} cost
 * @property {string} faction
 */
/** @type {Record<string, CreatureDef>} */
export const CREATURES = {
  spearman: { id: 'spearman', name: 'Копейщик', attack: 4, defense: 5, minDmg: 1, maxDmg: 3, hp: 10, speed: 4, size: 1, ranged: false, growth: 14, cost: { gold: 60 }, faction: 'castle' },
  archer:   { id: 'archer',   name: 'Стрелок',  attack: 6, defense: 3, minDmg: 2, maxDmg: 3, hp: 10, speed: 4, size: 1, ranged: true,  growth: 9,  cost: { gold: 100 }, faction: 'castle' },
  swordsman:{ id: 'swordsman',name: 'Мечник',   attack: 10,defense: 12,minDmg: 6, maxDmg: 9, hp: 35, speed: 5, size: 1, ranged: false, growth: 4,  cost: { gold: 300 }, faction: 'castle' },
  griffin:  { id: 'griffin',  name: 'Грифон',   attack: 8, defense: 8, minDmg: 3, maxDmg: 6, hp: 25, speed: 6, size: 2, ranged: false, growth: 7,  cost: { gold: 200 }, faction: 'castle' },
  duskguard: { id: 'duskguard', name: 'Сумрачный страж', attack: 5, defense: 7, minDmg: 2, maxDmg: 4, hp: 14, speed: 4, size: 1, ranged: false, growth: 12, cost: { gold: 90, ore: 1 }, faction: 'duskhold' },
  shadebow: { id: 'shadebow', name: 'Теневой лучник', attack: 7, defense: 4, minDmg: 2, maxDmg: 4, hp: 12, speed: 5, size: 1, ranged: true, growth: 8, cost: { gold: 160, wood: 1 }, faction: 'duskhold' },
  wraith: { id: 'wraith', name: 'Призрачный клинок', attack: 9, defense: 6, minDmg: 4, maxDmg: 6, hp: 22, speed: 7, size: 1, ranged: false, growth: 5, cost: { gold: 360, mercury: 1 }, faction: 'duskhold' },
  nightstalker: { id: 'nightstalker', name: 'Ночной ужас', attack: 13, defense: 11, minDmg: 8, maxDmg: 12, hp: 48, speed: 8, size: 2, ranged: false, growth: 2, cost: { gold: 900, crystal: 2, gems: 1 }, faction: 'duskhold' }
};
