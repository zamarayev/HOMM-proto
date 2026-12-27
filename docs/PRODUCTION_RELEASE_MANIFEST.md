# Production release candidate — Stage gameplay and world presentation

Status: **CANDIDATE — NOT APPROVED FOR PRODUCTION**
Branch: `release/stage-gameplay-graphics-2026-12`
Base: `main` at `53bce5afabd59e3ce5809ea49c4d29cf0a5fca63`
Source: `preprod` at `d9e9f9fa8bf41594c236dcf83b0b27d6a3bd2495`
Target: `main` (Production)

## Purpose

Bring the reviewed Stage-only game and presentation changes into a release branch based on the current Production baseline. This is a selective file-level promotion, not a merge of all Stage, develop, or historical feature branches.

## Included

- Modular scenario loading with the existing classic scenario and the new 56×40 large-map scenario, including scenario selection in the settings UI.
- Large-map generation: four starting areas, connected roads, resource/mine placement, neutral guards, natural obstacles, and deterministic generation.
- Map feature data and pathfinding support for forests/mountains as blocking scenery; prevent diagonal corner-cutting through two blocked cells.
- Guarded mine/resource interactions: underlying rewards are not granted while a neutral guard remains.
- Connected forest and mountain rendering, including normal and snowy atlases and their metadata.
- Unified mine/resource artwork for the seven resource types.
- Updated mobile toolbar/settings layout.
- Service-worker cache version and precache entries for the newly shipped modules and atlases.
- Focused scenario, pathfinding, bridge/rendering, terrain-transition, performance-monitor, and feature-component regression tests.

## Already present in Production

The AI task-planning, defense/recruitment, empty-town priority, and AI-only seven-day last-town breakthrough implementation are already present in `main`. Their source/test blobs were checked against `preprod` and are identical; this candidate does not need to copy them again.

## Explicitly excluded

- The global seven-day townless defeat/recovery lifecycle for both human and AI players, including `src/core/town-recovery.js`, defeat UI/events, and related turn-system hooks. This is not the AI-only forced breakthrough already shipped.
- Stage deployment workflow changes and Stage-specific workflow configuration. Production's `.github/workflows/deploy-preprod.yml` and `.github/workflows/quality-checks.yml` remain based on `main`.
- Stage's alternate branch/deployment policy text. This candidate updates the Production policy only to clarify the current release scope.
- Unmerged or unrelated work that exists only on `develop` or other feature branches.
- Save-format changes: `SAVE_VERSION` remains `4`; no required migration is introduced.
- Changes to combat semantics, economy balance, or unrelated AI behavior beyond the verified current Production baseline.

## Release assembly and review rules

1. The branch is based on the exact current `main` HEAD.
2. Only the reviewed Stage file set is copied; no branch merge or history rewrite is performed.
3. Main-only project context documents are preserved.
4. Production deployment and merge remain subject to the owner's explicit approvals.
5. After release, syncing `preprod` to `main` is a separate, reviewed operation.

## Validation checklist

- [ ] Review every changed file against `main`; confirm the candidate contains only the scope above.
- [ ] Confirm the global human-and-AI defeat lifecycle remains absent.
- [ ] Confirm `SAVE_VERSION = 4` and legacy saves without scenario metadata still load as the classic scenario.
- [ ] Confirm Stage deployment workflow and Production CI workflow were not replaced by Stage variants.
- [ ] Run full `npm test`, `npm run lint`, and `npm run build` through GitHub Actions.
- [ ] Inspect CI results and resolve any failures.
- [ ] Review visual/runtime behavior where an available deployment or browser check permits it.
- [ ] Wait for explicit owner approval before merging to `main`.
- [ ] Wait for separate explicit approval before Production deployment.
