// @ts-check
export const MODES = Object.freeze({
  ADVENTURE_MAP: 'ADVENTURE_MAP',
  TOWN_SCREEN: 'TOWN_SCREEN',
  COMBAT_SCREEN: 'COMBAT_SCREEN'
});
// TURN_SYSTEM — не экран, а сервис (turn-system.js), общий для всех режимов.
const ALLOWED = {
  ADVENTURE_MAP: ['TOWN_SCREEN', 'COMBAT_SCREEN'],
  TOWN_SCREEN: ['ADVENTURE_MAP'],
  COMBAT_SCREEN: ['ADVENTURE_MAP']
};

export class GameModeMachine {
  constructor(initial = MODES.ADVENTURE_MAP) { this.mode = initial; this.handlers = {}; }
  /** @param {string} mode @param {{enter?: Function, exit?: Function}} h */
  register(mode, h) { this.handlers[mode] = h; return this; }
  transition(to, payload) {
    if (!ALLOWED[this.mode]?.includes(to)) throw new Error(`Переход ${this.mode} -> ${to} запрещён`);
    this.handlers[this.mode]?.exit?.();
    this.mode = to;
    this.handlers[to]?.enter?.(payload);
  }
}
