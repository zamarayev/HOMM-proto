# Package P0.2 — Bounded End-of-Day Turn Cycle

## Status
`NEEDS_REVIEW` — P0.2 is integrated into `release/2026-12-21-mainline`. Its 10 focused tests pass, and the consolidated release CI passes all 195 tests, lint, and build. Not yet merged to `main`.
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
Added `tests/end-day-cycle.test.js` with 10 scenarios:
1. One-player cycle.
2. Normal two-player cycle.
3. Multi-player cycle starting at a non-zero player.
4. Missing/empty players.
5. Invalid initial player index.
6. Callback that does not advance the player.
7. Callback that returns an invalid player index.
8. Callback that cycles without returning to player 0.
9. Integration with the real `endTurn()` implementation for the two-player game.
10. Single-player callback that fails to advance the day.

**Isolated execution:** 10/10 focused tests passed in a temporary Node.js harness. The harness used the exact `endDayCycle()` function and the actual `endTurn()` implementation copied from the branch/default-branch source, with minimal supporting data modules. The repository could not be cloned into the runtime because DNS resolution for `github.com` failed; therefore this was not a full checkout run. Full-project checks were subsequently run in GitHub Actions; see the CI validation section below.

## Changed files
- `src/core/adventure.js` — bounded and validated `endDayCycle()`.
- `tests/end-day-cycle.test.js` — 10 regression scenarios.
- `docs/CP_PROGRESS.md` — package status and summary.
- `docs/CP_PACKAGE_P0_2_END_DAY_CYCLE_GUARD.md` — this report.

## Protected scope
No changes to `src/core/turn-system.js`, player ownership, AI behavior, demo map entities, save schema/version, map generation, pathfinding, combat, or rendering.

## Git state
- Base: `9c478e1fb83f420d85ec741e046bcb83dfb34dc2`.
- Feature branch: `fix/p0-2-end-day-cycle-guard`.
- Commits:
  - `aeb10f156d09e2a3cd01ab9de2fee180ebfa38d4` — initial implementation.
  - `53efb9618343f7bbb432f6921100a36d2f2bfe3f` — fix for no-progress detection.
  - `2e369fed9800096ec94fd032baa81f64c02456b8` — initial tests.
  - `750558028f8dee64cf5b45cd5986895b2cea7188` — integration test with the real turn system.
  - `1e47d68d631680e13a0be8a57ba9f4fd056758c0` — single-player no-progress test.
  - `790d384bf2da22f844ecbc5f5a413253a977ea65` — initial progress documentation.
  - `1061d7b8039428c4bc2e693b3975e20dd76c0dba` — initial progress test-count update.
  - `ccf37aff30912c28b35055e87df19d3c0eae7fa6` — report update with isolated test results.
  - `73c479d5362bc3d29a2b69ece4353acf73fcf670` — final progress update.
  - `6f7e9c4baa00da094bed1c8a398876f8bf2eb10f` — package report update.
- Not merged to `main`; no deployment.

## Next step
Focused isolated tests have been run (10/10 pass). Remaining: run the complete repository test/lint/build from a real checkout, review the full integration diff, then decide whether the PR can leave draft state.


## GitHub Actions validation (2026-12-20)

- Validated feature HEAD: `061b2b510488e6867100d86e3638c064f62d84b3`.
- Workflow: `.github/workflows/p0-2-validation.yml`.
- Run (pull_request): https://github.com/zamarayev/HOMM-proto/actions/runs/50680059470
- Install dependencies (`npm install --no-audit --no-fund`): PASS.
- `npm test`: FAIL, 144 passed / 15 failed (159 total).
- `npm run lint`: PASS.
- `npm run build`: PASS.
- All 10 tests in `tests/end-day-cycle.test.js` pass in the full-suite run.
- Baseline control run on base commit `9c478e1fb83f420d85ec741e046bcb83dfb34dc2`: https://github.com/zamarayev/HOMM-proto/actions/runs/50680311672 — 134 passed / the same 15 failed (149 total).
- The same 15 failing test names occur on baseline and feature branch. No additional failing test is attributable to P0.2 in this comparison.
- Baseline workflow was run from isolated branch `audit/p0-baseline-validation`; `main` was not modified.
- Remaining limitation: full test suite remains red because of the 15 baseline failures, mostly legacy road/bridge/rendering assertions. These are outside P0.2 scope and were not changed.
- Status remains `NEEDS_REVIEW`; PR #12 remains Draft and unmerged.


## Consolidated release validation (2026-12-21)
- Integration branch: `release/2026-12-21-mainline`.
- Verified HEAD at validation: `0f4cc57e34450a09ca75f13ecf1bff3e6d447d7a`.
- GitHub Actions run: https://github.com/zamarayev/HOMM-proto/actions/runs/50768088118.
- Full suite: `195/195 PASS`; lint: PASS; build: PASS.
- This validation supersedes the historical branch-level report above. No merge to `main` or deployment is implied.
