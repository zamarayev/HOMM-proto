// @ts-check
import { createHero, createTown, createResourcePool, createCreatureStack } from '../../data/types.js';
import { CREATURES } from '../../data/creatures.js';
import { SAVE_VERSION } from '../../core/save.js';
import { createLargeMap, LARGE_STARTS } from './map.js';

function makeHero(id, name, owner, pos, stacks) {
  const hero = createHero({
    id, name, owner, gender: id === 'large-player-hero-2' ? 'female' : 'male',
    x: pos.x, y: pos.y, attack: 4, defense: 4, power: 2, knowledge: 2
  });
  for (let i = 0; i < stacks.length; i++) {
    const [creatureId, count] = stacks[i];
    hero.army[i] = createCreatureStack(creatureId, count, CREATURES[creatureId].hp);
  }
  return hero;
}

function makeTown(id, name, owner, faction, pos, creatureId, count) {
  return createTown({
    id, name, owner, faction, x: pos.x, y: pos.y,
    buildings: { village_hall: true, [`dwelling_${creatureId}`]: true },
    dwellings: { [creatureId]: count }
  });
}

export const largeScenario = Object.freeze({
  id: 'large',
  version: 1,
  name: 'Большая карта · 56×40',
  description: 'Четыре стартовых замка и четыре героя в разнесённых зонах.',
  createState(seed = 29) {
    const towns = [
      makeTown('large-player-town-1', 'Старый Брод', 0, 'castle', LARGE_STARTS[0].town, 'spearman', 14),
      makeTown('large-player-town-2', 'Солнечный Берег', 0, 'castle', LARGE_STARTS[1].town, 'spearman', 14),
      makeTown('large-ai-town-1', 'Сумрачная крепость', 1, 'duskhold', LARGE_STARTS[2].town, 'duskguard', 14),
      makeTown('large-ai-town-2', 'Чёрный Предел', 1, 'duskhold', LARGE_STARTS[3].town, 'duskguard', 14)
    ];
    return {
      version: SAVE_VERSION, scenarioId: 'large', scenarioVersion: 1, day: 1, currentPlayer: 0,
      players: [
        { id: 0, name: 'Игрок', isAI: false, resources: createResourcePool({ gold: 12000, wood: 20, ore: 20 }) },
        { id: 1, name: 'ИИ', isAI: true, resources: createResourcePool({ gold: 12000, wood: 20, ore: 20 }) }
      ],
      heroes: [
        makeHero('h1', 'Орин', 0, LARGE_STARTS[0].hero, [['spearman', 20]]),
        makeHero('h2-demo-nastenka', 'Настенька', 0, LARGE_STARTS[1].hero, [['archer', 12], ['spearman', 10]]),
        makeHero('h3-demo-vargard', 'Варгард', 1, LARGE_STARTS[2].hero, [['shadebow', 8], ['duskguard', 12]]),
        makeHero('large-ai-hero-2', 'Морвен', 1, LARGE_STARTS[3].hero, [['shadebow', 8], ['duskguard', 12]])
      ],
      towns,
      map: createLargeMap(seed)
    };
  }
});
