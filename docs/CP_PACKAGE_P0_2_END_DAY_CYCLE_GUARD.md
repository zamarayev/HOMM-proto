# Package P0.2 — Bounded End-of-Day Turn Cycle

## Status
`NEEDS_REVIEW` — implementation and regression tests are committed to the feature branch. Full repository checks have not yet been run. Not merged to `main`.

## Base
- Repository: `zamarayev/HOMM-proto`
- Base branch: `main`
- Verified base HEAD: `9c478e1fb83f420d85ec741e046bcb83dfb34dc2`
- Working branch: `fix/p0-2-end-day-cycle-guard`

## Audit findings
- `src/core/adventure.js` implemented `endDayCycle()` as an unbounded `do/while` loop that called `endTurn(state)` until `state.currentPlayer === 0`.
- A malformed initial player index, empty player list, invalid callback result, or callback that failed to advance the player could leave the loop running indefinitely.
- The current normal game state has two players (human player 0 and AI player 1). The normal cycle starting at player 0 requires two `endTurn()` calls and ends at player 0 on the new day.
- The actual `endTurn()` implementation in `src/core/turn-system.js` increments the player index and resets it to 0 after the last player. That implementation was inspected but not modified.

## Implementation
- Validate that `state.players` is a non-empty array.
- Validate that the initial `currentPlayer` is a safe integer within the player array.
- Bound the loop to at most `players.length` calls.
- Validate the `currentPlayer` returned by each `endTurn()` call.
- Fail immediately if the callback does not advance the player (except that reaching player 0 completes the cycle).
- Throw a descriptive error if the cycle does not return to player 0 within the bound.
- Normal turn order and the existing `endTurn()` implementation remain unchanged.

## Tests
Added `tests/end-day-cycle.test.js` with 9 scenarios:
1. One-player cycle.
2. Normal two-player cycle.
3. Multi-player cycle starting at a non-zero player.
4. Missing/empty players.
5. Invalid initial player index.
6. Callback that does not advance the player.
7. Callback that returns an invalid player index.
8. Callback that cycles without returning to player 0.
9. Integration with the real `endTurn()` implementation for the two-player game.

The tests have been authored but have **not yet been executed against the checked-out branch source**. Full `npm test`, lint and build have not been run.

## Changed files
- `src/core/adventure.js` — bounded and validated `endDayCycle()`.
- `tests/end-day-cycle.test.js` — 9 regression scenarios.
- `docs/CP_PROGRESS.md` — package status and summary.
- `docs/CP_PACKAGE_P0_2_END_DAY_CYCLE_GUARD.md` — this report.

## Protected scope
No changes to `src/core/turn-system.js`, player ownership, AI behavior, demo map entities, save schema/version, map generation, pathfinding, combat, or rendering.

## Git state
- Base: `9c478e1fb83f420d85ec741e046bcb83dfb34dc2`.
- Feature branch: `fix/p0-2-end-day-cycle-guard`.
- Commits:
  - `aeb10f156d09e2a3cd01ab9de2fee180ebfa38d4` — implementation.
  - `2e369fed9800096ec94fd032baa81f64c02456b8` — initial tests.
  - `750558028f8dee64cf5b45cd5986895b2cea7188` — integration test with the real turn system.
  - `790d384bf2da22f844ecbc5f5a413253a977ea65` — initial progress documentation.
  - `1061d7b8039428c4bc2e693b3975e20dd76c0dba` — updated test count.
  - `6f7e9c4baa00da094bed1c8a398876f8bf2eb10f` — package report update.
- Not merged to `main`; no deployment.

## Next step
Run the focused test and full repository checks from this branch, inspect the resulting diff, then decide whether to open a draft PR.
