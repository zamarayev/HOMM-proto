# P0.3 — AI Opponent Implementation

## Status
`IN_PROGRESS` — first implementation milestone committed to an isolated feature branch. Full AI opponent is not yet complete, visually reviewed, or published.

## Branch and dependency
- Branch: `feature/p0-3-ai-opponent`
- Base: P0.2 branch `fix/p0-2-end-day-cycle-guard`
- Base SHA: `74233c96c93da876171c8b7bf7cd29e318872929`
- P0.2 PR #12 must be merged before this branch can be cleanly integrated into `main`; no merge was performed or requested.
- `main` remains unchanged.

## Implemented in this milestone

### 1. AI ownership of the second demo faction
- New games now assign `Настенька` and `Лазурный Шпиль` to player 1.
- Missing demo entities added while repairing a save are created with owner 1.
- A narrow compatibility migration changes both demo owners from 0 to 1 only when the full initial day-one state is intact: human hero remains at its start with full movement, player-0 resources exactly match initial values, currentPlayer is 0, and both demo entities remain at their original coordinates.
- Progressed saves, changed-resource saves, moved-hero saves, and saves where either demo entity has already changed owner are preserved.
- `SAVE_VERSION = 4` and the serialized schema are unchanged.

### 2. Deterministic AI turn logic
New module: `src/core/ai-player.js`.
- AI builds the next affordable town-hall economy upgrade.
- If an AI hero is in an owned town, it recruits the strongest available dwelling creature stack that can be afforded.
- AI heroes choose the nearest reachable resource pile, unowned mine, or enemy town using the existing A* pathfinder.
- Movement respects current movement points and existing terrain/road costs.
- Neutral monster encounters along the chosen path are auto-resolved with the existing deterministic combat simulator and a seeded RNG.
- Successful encounters preserve surviving stacks and remove defeated neutral monsters through the existing battle-result helper.
- AI collects resources, captures mines, and captures towns through the existing `visitTile` logic.
- The AI is bounded: each hero follows one selected objective per turn, and combat simulation uses the existing bounded battle engine.

### 3. Turn-cycle integration
- `endDayCycle(state, endTurn, processPlayerTurn)` now supports an optional per-player callback before that player's end-turn transition.
- Main game flow invokes the AI callback for players marked `isAI`.
- The end-day message reports AI movement, battles, and captures.
- The existing P0.2 turn-cycle validation and player-index guards are retained.

## New tests
File: `tests/ai-player.test.js`.
- AI callback ignores human player.
- AI town hall upgrade.
- Recruitment at an owned town.
- Resource collection goes to AI resources, not human resources.
- Mine capture ownership.
- Automatic neutral encounter resolution.
- AI callback runs inside end-day cycle before day rollover.
- Safe migration for an untouched day-one demo save.
- Progressed saves retain their existing ownership.

## Deliberate limitations / next implementation work
This is the first functional opponent pass, not feature completion. Further P0.3 work should add:
1. Strategic target scoring (town defense, mines vs resources, hero threat and army strength).
2. AI recruitment/build priorities across all available faction structures, not only town-hall economy upgrades and one available stack.
3. Defensive behavior and safe town-capture rules; current shared `visitTile` captures a town immediately and has no garrison/siege phase.
4. Robust multi-hero coordination and no-objective / blocked-path behavior.
5. Explicit human-turn ownership gates if turn control is later made asynchronous or multi-step.
6. Browser/mobile playtest for turn pacing, feedback, and whether the AI feels meaningfully competitive.

## Scope protections
No changes to:
- `SAVE_VERSION = 4` or save data format;
- map generation, terrain, roads, bridges, pathfinding costs, or movement rules;
- renderer, combat rules, unit stats, or battle engine;
- backend, cloud sync, authentication, or payments.

## Validation
- GitHub Actions workflow: `.github/workflows/p0-3-validation.yml`
- Run: https://github.com/zamarayev/HOMM-proto/actions/runs/50681081629
- Validated HEAD: `768dd2283bdd92bd567b7aac1cf520a2b4578491`.
- Run: https://github.com/zamarayev/HOMM-proto/actions/runs/50681210707 — completed.
- Dependency install: PASS.
- `npm test`: 154 PASS / 15 FAIL (169 total). All 10 P0.3 AI tests pass. The same 15 failing tests are present in the controlled base run on `main` (149 total, 134 PASS / 15 FAIL); they are pre-existing road/bridge/rendering failures, not introduced by this package.
- `npm run lint`: PASS.
- `npm run build`: PASS.
- An earlier test run exposed three incorrect test expectations; these were corrected and the latest run above is the final validation for this HEAD.
- No browser/mobile visual verification has been performed.

## Final status
`IN_PROGRESS`. No PR created yet; no merge or push to `main`.
