// @ts-check
// Persistent recovery records for AI towns lost between the AI's turns.
import { BUILDINGS } from '../data/buildings.js';

/**
 * Detect ownership changes since this player's previous AI turn. The snapshot
 * and recovery records live on game state and therefore survive JSON saves.
 * @param {any} state
 * @param {number|string} playerId
 */
export function updateAiTownRecoveryState(state, playerId) {
  if (!state || typeof state !== 'object' || playerId == null) return {};
  const playerKey = String(playerId);
  if (!state.aiTownOwnershipSnapshots || typeof state.aiTownOwnershipSnapshots !== 'object'
    || Array.isArray(state.aiTownOwnershipSnapshots)) state.aiTownOwnershipSnapshots = {};
  if (!state.aiTownRecoveryRecords || typeof state.aiTownRecoveryRecords !== 'object'
    || Array.isArray(state.aiTownRecoveryRecords)) state.aiTownRecoveryRecords = {};

  const previous = state.aiTownOwnershipSnapshots[playerKey];
  const current = Object.fromEntries((state.towns ?? [])
    .filter(town => town?.id != null)
    .map(town => [String(town.id), town.owner]));
  const records = state.aiTownRecoveryRecords[playerKey]
    && typeof state.aiTownRecoveryRecords[playerKey] === 'object'
    && !Array.isArray(state.aiTownRecoveryRecords[playerKey])
    ? state.aiTownRecoveryRecords[playerKey] : {};

  if (previous && typeof previous === 'object' && !Array.isArray(previous)) {
    for (const town of state.towns ?? []) {
      const id = town?.id == null ? null : Strin¶»§q«^