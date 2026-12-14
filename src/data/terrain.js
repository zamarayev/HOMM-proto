// @ts-check
// Стоимость входа на тайл в очках хода (по модели HoMM3).
export const TERRAIN = [
  { id: 0, key: 'grass',  name: 'Трава',   cost: 100, passable: true,  color: '#4d7a3a' },
  { id: 1, key: 'dirt',   name: 'Земля',   cost: 100, passable: true,  color: '#7a5c3a' },
  { id: 2, key: 'sand',   name: 'Песок',   cost: 150, passable: true,  color: '#cdb36a' },
  { id: 3, key: 'snow',   name: 'Снег',    cost: 150, passable: true,  color: '#dfe6ea' },
  { id: 4, key: 'swamp',  name: 'Болото',  cost: 175, passable: true,  color: '#3f5a4a' },
  { id: 5, key: 'rough',  name: 'Бездорожье', cost: 125, passable: true, color: '#8a7a5c' },
  { id: 6, key: 'water',  name: 'Вода',    cost: Infinity, passable: false, color: '#2d4f7a' }
];
export const ROAD_COST = 75;
export const DIAGONAL_MULT = 1.41;
