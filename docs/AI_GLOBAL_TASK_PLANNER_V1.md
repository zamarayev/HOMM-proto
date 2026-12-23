# AI Global Task Planner v1

## Purpose

Introduce a shared, turn-local task ledger so AI hero decisions can reserve and coordinate work across the faction instead of relying on unrelated local sets.

## Implemented

- Every living/eligible hero can hold at most one active task assignment in the current turn.
- Defensive town and mine tasks reserve their target against duplicate assignments.
- Ordinary strategic objectives share one reservation namespace, preventing another hero from independently claiming a target already assigned to a coordinated assault.
- Existing force-concentration participants may intentionally share the same target through an explicit group ID.
- Task records carry a stable task type, target ID, and priority metadata.
- The AI turn loop now uses the ledger for town defense, mine defense, force concentration, ordinary objectives, regroup, recruitment fallback, and town-defense fallback reservations.

## Compatibility boundaries

- Planning remains turn-local; no save fields or persistent hero/task state are added.
- Existing town/mine defense selectors, force-concentration simulation, objective scoring, objective commitment margin, route valuation, regroup/recruitment fallback, pathfinding, movement, and combat remain authoritative.
- Hero processing order and state re-evaluation after each hero's actions are unchanged.
- The ledger is a coordination/reservation layer, not yet a global optimizer that changes target scores or rearranges the hero execution order.
- No changes to SAVE_VERSION, map data, movement costs, combat semantics, town capture, or Production configuration.

## Validation

Dedicated unit tests cover one-task-per-hero, exclusive target reservations, shared force-concentration groups, conflicting group rejection, and invalid claims. The full repository CI remains the final test/lint/build gate for the PR.
