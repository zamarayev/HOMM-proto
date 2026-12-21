# Package P0.6 — AI Quick Battles & Hostile Hero Encounters

## Status
`NEEDS_REVIEW` — implementation committed to `release/2026-12-21-mainline`. GitHub Actions run 50788692118 passed 213/213 tests, lint, and build. Browser/mobile acceptance is pending. Not merged to `main`; no Vercel deployment.

## Problems addressed
1. AI battles were yielded as `ai_battle` events and the main loop opened the tactical combat screen, interrupting the player's turn.
2. `visitTile()` only checked the town garrison. An enemy hero occupying the town tile was ignored, so the player could capture/open the town without first fighting the hero.
3. Town UI could show the friendly hero army panel and expose transfers even when a hostile hero was co-located due to an earlier inconsistent state.

## Implementation
- `runAiTurnAnimated()` now resolves AI encounters with the existing `runToEnd()` combat engine and emits a non-blocking `ai_battle_result` notification. It returns surviving attacker stacks to the AI turn generator.
- The end-turn summary includes each AI hero's quick-battle result and surviving creature count.
- `visitTile()` detects a hostile hero on the current tile before processing map objects or town ownership, and emits `hero_encounter`.
- Player movement routes that event into the existing tactical combat screen using both heroes' armies and attack/defense stats.
- `applyHeroBattleResult()` preserves the winner's surviving stacks; the defeated hero loses its army and retreats to the tile from which the attacker entered.
- If the player wins on a town tile, town garrison/capture processing runs immediately after the hero battle.
- Town screen suppresses the friendly hero army panel when a hostile hero is present; town build/recruit/transfer callbacks enforce player ownership, and transfer is blocked while an enemy hero occupies the town.

## Regression coverage
- AI animated encounter resolves without exposing a tactical `ai_battle` step.
- Enemy hero on a town tile blocks capture and town entry until battle.
- Attacker victory preserves attacker survivors and retreats the defender.
- Defender victory preserves defender survivors and retreats the attacker.

## Explicitly unchanged
- `SAVE_VERSION` and save schema.
- Map generation, coordinates, terrain, pathfinding costs, and movement costs.
- Town garrison slot count and stack transfer arithmetic.
- Combat engine formulas and tactical battle rules.

## Automated validation
- GitHub Actions run 50788692118: `npm test` 213/213 PASS; `npm run lint` PASS; `npm run build` PASS.

## Follow-up P0.6.1 — Playtest corrections
- AI deliberately targets hostile heroes and quick-resolves those encounters.
- AI attacks on guarded towns quick-resolve against the town garrison before ownership can change.
- Player taps on hostile heroes are routed as attacks and show crossed-swords endpoint markers; friendly hero targets retain the exchange marker.
- Automated coverage added for AI hero and town-garrison combat. Browser/mobile verification is still required.

## Release gate
Inspect the three reported scenarios in Codespaces on desktop/mobile viewport. Do not merge to `main` or deploy to Vercel until all gates and owner acceptance pass.
