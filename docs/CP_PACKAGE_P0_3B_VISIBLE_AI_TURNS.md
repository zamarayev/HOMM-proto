# P0.3B — Vargard, Duskhold and visible AI turns

## Status
`NEEDS_REVIEW` — P0.3B and P0.3B.3 are integrated into `release/2026-12-21-mainline`; consolidated CI passes. Not merged to `main` or published.

## Branch and PR
- Branch: `feature/p0-3b-ai-faction-visible-turns`
- Historical source PRs: #14 and #16 (now closed after integration).
- Consolidated test branch: `release/2026-12-21-mainline`.
- Verified integration HEAD: `0f4cc57e34450a09ca75f13ecf1bff3e6d447d7a`.
- Base: `main` at `5f2ebbe63192a1be3810ccf2c6f98ac16fd37ef6`.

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
- Historical branch CI had 15 rendering failures. Those test doubles and stale expectations were reconciled during release integration.
- Consolidated GitHub Actions run `50768088118`: `npm test` 195/195 PASS; lint PASS; build PASS.
- Browser/mobile visual verification has not been performed yet.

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


## P0.3B.3 and consolidated release correction (2026-12-21)
- Настенька is restored as a player-owned hero; Варгард is a separate AI-owned hero and the Duskhold faction remains AI-controlled.
- P0.2 end-day guard and animated AI turn sequencing are included in the same integration branch.
- Current automated validation: 195/195 tests, lint and build PASS on `release/2026-12-21-mainline` (HEAD `0f4cc57e34450a09ca75f13ecf1bff3e6d447d7a`).
- Known gameplay gap: town entry currently changes ownership immediately. Full garrison, siege and defensive battle rules are not implemented.
- No browser/mobile visual acceptance, merge to `main`, or Vercel deployment is claimed.
