// @ts-check
import { createHero, createTown, createResourcePool, createCreatureStack } from '../../data/types.js';
import { CREATURES } from '../../data/creatures.js';
import { createDemoMap, createDemoHero2, createDemoAiHero, createDemoTown2, HERO_START, TOWN_POS } from '../../data/mapgen.js';
import { SAVE_VERSION } from '../../core/save.js';

export const classicScenario = Object.freeze({
  id: 'classic',
  version: 1,
  name: 'Классическая карта · 28×20',
  description: 'Исходная демонстрационная карта.',
  createState(seed = 7) {
    const hero = createHero({ id: 'h1', name: 'Орин', gender: 'male', x: HERO_START.x, y: HERO_START.y, attack: 5, defense: 4 });
    hero.army[0] = createCreatureStack('spearman', 20, CREATURES.spearman.hp);
    const playerHero2 = createDemoHero2();
    const rivalHero = createDemoAiHero();
    const rivalTown = createDemoTown2();
    rivalTown.owner = 1;
    return {
      version: SAVE_VERSION, scenarioId: 'classic', scenarioVersion: 1, day: 1, currentPlayer: 0,
      players: [
        { id: 0, name: 'Игрок', isAI: false, resources: createResourcePool({ gold: 10000, wood: 20, ore: 20 }) },
        { id: 1, name: 'ИИ', isAI: true, resources: createResourcePool({ gold: 10000 }) }
      ],
      heroes: [hero, playerHero2, rivalHero],
      towns: [
        createTown({
          id: 't1',
          name: 'Старый Брод',
          faction: 'castle',
          x: TOWN_POS.x,
          y: TOWN_POS.y,
          buildings: { village_hall: true, dwelling_spearman: true },
          dwellings: { spearman: 14 }
        }),
        rivalTown
      ],
      map: createDemoMap(seed)
    };
  }
});
