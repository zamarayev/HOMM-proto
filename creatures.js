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
 */
/** @type {Record<string, CreatureDef>} */
export const CREATURES = {
  spearman: { id: 'spearman', name: 'Копейщик', attack: 4, defense: 5, minDmg: 1, maxDmg: 3, hp: 10, speed: 4, size: 1, ranged: false, growth: 14, cost: { gold: 60 } },
  archer:   { id: 'archer',   name: 'Стрелок',  attack: 6, defense: 3, minDmg: 2, maxDmg: 3, hp: 10, speed: 4, size: 1, ranged: true,  growth: 9,  cost: { gold: 100 } },
  swordsman:{ id: 'swordsman',name: 'Мечник',   attack: 10,defense: 12,minDmg: 6, maxDmg: 9, hp: 35, speed: 5, size: 1, ranged: false, growth: 4,  cost: { gold: 300 } },
  griffin:  { id: 'griffin',  name: 'Грифон',   attack: 8, defense: 8, minDmg: 3, maxDmg: 6, hp: 25, speed: 6, size: 2, ranged: false, growth: 7,  cost: { gold: 200 } }
};
