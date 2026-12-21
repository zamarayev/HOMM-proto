# P0.3B — Vargard, Duskhold and visible AI turns

## Status
`IN_PROGRESS` — implementation milestone on an isolated branch. Not merged or published.

## Branch and PR
- Branch: `feature/p0-3b-ai-faction-visible-turns`
- PR #14: https://github.com/zamarayev/HOMM-proto/pull/14
- Head at validation: `d0cb96fc2576a4c7fd04b3e7c6ef65866a5ed56d`
- Base: `main` at `9c478e1fb83f420d85ec741e046bcb83dfb34dc2`
- PR is Draft. No merge performed.

## Implemented
1. Replaced the temporary demo hero identity with **Варгард**. The old entity ID `h2-demo-nastenka` is retained for save compatibility; the hero is male.
2. Renamed the AI town to **Сумрачная крепость** and assigned faction ID `duskhold`. Existing saves receive the new name/faction while retaining their current owner.
3. Added a purple Duskhold castle fallback on the adventure map, a matching purple owner banner, and purple/stone accents in the town panorama.
4. Refactored AI movement through a shared generator:
   - `runAiTurn()` remains synchronous for compatibility and deterministic tests.
   - `runAiTurnAnimated()` yields after each hero tile.
5. Added `endDayCycleAnimated()`, preserving the existing synchronous `endDayCycle()`.
6. The End Day UI now awaits the AI turn, follows the AI hero on the adventure map, redraws between movement steps, and only then advances the day.
7. Added focused tests for Vargard/Duskhold identity, save migration ownership preservation, visible movement steps, and awaited day-cycle sequencing.

## Validation
GitHub Actions run:
https://github.com/zamarayev/HOMM-proto/actions/runs/50685385479

- Dependency install: PASS
- `npm test`: 159 PASS / 15 FAIL (174 total)
- `npm run lint`: PASS
- `npm run build`: PASS
- All new P0.3B tests pass.
- The 15 failing tests are the existing road/bridge/renderer test failures also present on the controlled main baseline; this milestone does not modify those systems.
- No browser/mobile visual verification has been performed yet.

## Compatibility and scope
- `SAVE_VERSION = 4` and serialized save schema unchanged.
- Legacy AI hero ID retained.
- No changes to map generation, roads, bridges, pathfinding costs, combat rules, unit stats, or backend.
- Existing synchronous AI/day-cycle APIs retained.

## P0.3B.1 — Duskhold roster and dwelling progression
- Added four faction-locked creatures: Сумрачный страж, Теневой лучник, Призрачный клинок, Ночной ужас.
- Added faction-specific dwellings and build/recruit validation.
- The town UI offers Duskhold units/buildings in the Duskhold castle; legacy generic dwelling stocks cannot be recruited there.
- AI development prioritizes faction dwellings after economy/fortification.
- Vargard starts with Duskhold units; existing saves gain the basic dwelling and stock without changing save version.

## Validation for P0.3B.1
- Added tests for faction-specific data, build/recruit restrictions, AI recruitment and dwelling growth.
- GitHub Actions validation required before acceptance. No Vercel preview requested.

## Remaining work
1. Add visible AI battle presentation rather than silently auto-resolving neutral encounters.
2. Add visible AI battle presentation rather than silently auto-resolving neutral encounters.
3. Add defensive behavior, garrison/siege handling, human-hero interactions, and richer AI strategy.
4. Verify movement pacing, map camera behavior, castle art, and mobile layout in a browser/phone preview.
5. Only mark `PUBLISHED` after the owner explicitly confirms merge.


## P0.3B.2 — Visible AI battles
- AI neutral encounters yield the live tactical battle state to the UI instead of resolving immediately.
- The existing tactical battle renderer runs both sides in auto mode; the AI turn waits for the result screen to be acknowledged, then resumes the adventure-map turn.
- Synchronous AI callers retain the deterministic run-to-end fallback.
- A focused test covers the battle event and result handoff.
