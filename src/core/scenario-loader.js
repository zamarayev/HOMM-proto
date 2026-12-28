// @ts-check
import { getScenarioDefinition } from '../scenarios/index.js';
import { ensureDemoCpB1Entities } from '../data/mapgen.js';
import { updateAiTownRecoveryState } from './ai-town-recovery.js';

/**
 * Создаёт новую игру из подключённого сценария.
 * Сценарий отвечает за стартовые сущности и карту; игровые системы остаются общими.
 * @param {string} scenarioId
 * @param {number} [seed]
 */
export function createScenarioState(scenarioId = 'classic', seed) {
  const scenario = getScenarioDefinition(scenarioId);
  if (!scenario) throw new Error(`Unknown scenario: ${scenarioId}`);
  const state = seed === undefined ? scenario.createState() : scenario.createState(seed);
  state.scenarioId = scenario.id;
  state.scenarioVersion = scenario.version;
  // Seed AI ownership snapshots at scenario creation so a town captured before
  // the AI's first turn is still recognized as a real last-town loss.
  for (const player of state.players ?? []) {
    if (player?.isAI && player.id != null) updateAiTownRecoveryState(state, player.id);
  }
  return state;
}

/**
 * Совместимость с сохранениями до появления сценариев.
 * Старые saves считаются классической картой; их фактическая карта не пересоздаётся.
 * Демонстрационная нормализация применяется только к таким legacy saves.
 * @param {any} state
 */
export function normalizeLoadedScenarioState(state) {
  if (!state || !state.map) return state;
  if (!state.scenarioId) {
    ensureDemoCpB1Entities(state);
    state.scenarioId = 'classic';
    state.scenarioVersion = 1;
  } else if (!Number.isInteger(state.scenarioVersion) || state.scenarioVersion < 1) {
    state.scenarioVersion = 1;
  }
  // Настенька — фиксированный персонаж игрока; восстановить её имя и женский пол
  // даже в сохранениях, созданных до появления/фикса gender.
  const nastenka = Array.isArray(state.heroes)
    ? state.heroes.find(hero => hero.id === 'h2-demo-nastenka')
    : null;
  if (nastenka) {
    nastenka.name = 'Настенька';
    nastenka.gender = 'female';
  }
  return state;
}
