import test from 'node:test';
import assert from 'node:assert/strict';
import { runAiTurnAnimated } from '../src/core/ai-player.js';
import { endDayCycleAnimated } from '../src/core/adventure.js';
import { endTurn } from '../src/core/turn-system.js';
import { createHero, createTown, createResourcePool, createCreatureStack, createTileMap } from '../src/data/types.js';
import { CREATURES } from '../src/data/creatures.js';

function stateFixture() {
  const map = createTileMap(8, 5, 0);
  const hero = createHero({ id: 'ai-vargard', name: 'Варгард', owner: 1, x: 1, y: 2, attack: 10, defense: 10 });
  hero.army[0] = createCreatureStack('spearman', 100, CREATURES.spearman.hp);
  const town = createTown({ id: 'duskhold', name: 'Сумрачная крепость', owner: 1, faction: 'duskhold', x: 7, y: 4,
    buildings: { village_hall: true }, dwellings: {} });
  map.objects.push({ type: 'resource', id: 'ai-resource', x: 3, y: 2, resource: 'gold', amount: 100 });
  return {
    day: 1, currentPlayer: 0,
    players: [
      { id: 0, name: 'Игрок', isAI: false, resources: createResourcePool({ gold: 100 }) },
      { id: 1, name: 'ИИ', isAI: true, resources: createResourcePool({ gold: 10000 }) }
    ],
    heroes: [createHero({ id: 'human', name: 'Орин', x: 0, y: 0 }), hero],
    towns: [town],
    map
  };
}

test('animated AI turn yields each hero tile before completing the turn', async () => {
  const state = stateFixture();
  const visibleSteps = [];
  const result = await runAiTurnAnimated(state, 1, step => {
    visibleSteps.push({ x: step.x, y: step.y, name: step.name });
  }, 0);
  assert.ok(visibleSteps.length > 0);
  assert.ok(visibleSteps.every(step => step.name === 'Варгард'));
  assert.equal(visibleSteps.at(-1).x, state.heroes[1].x);
  assert.ok(result.moved > 0);
  assert.equal(state.players[1].resources.gold, 7600); // 10000 start - 2500 town hall + 100 resource
});

test('animated day cycle awaits the AI callback before advancing to the next day', async () => {
  const state = stateFixture();
  const order = [];
  const events = await endDayCycleAnimated(state, endTurn, async (current, player) => {
    if (!player?.isAI) return [];
    order.push('ai-start');
    await new Promise(resolve => setTimeout(resolve, 0));
    order.push('ai-finish');
    return [{ type: 'ai_turn' }];
  });
  assert.deepEqual(order, ['ai-start', 'ai-finish']);
  assert.equal(events.filter(event => event.type === 'ai_turn').length, 1);
  assert.equal(state.currentPlayer, 0);
  assert.equal(state.day, 2);
});
