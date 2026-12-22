# Production release candidate — AI strategy package

Status: **CANDIDATE — NOT APPROVED FOR PRODUCTION**
Branch: `release/ai-production-candidate-2026-12`
Base: `main` at `5acd0719fd8e2c7440a7dc25e08ea1af193cec83`
Integration source audited: `develop` after PR #63 merge (`f62c4c2ede49d992cbe50222e26d2f0bf85a9048`)
Target: `main` (Production)

## Purpose

This branch is an allow-list release assembled from the Production baseline. It is **not** a merge of `develop`.
Only the AI strategy/defense changes listed below are candidates for Production. New work on `develop` must not silently enter this release.

## Included

- AI town threat assessment and defensive assignments (PRs #42–45; final code in `ai-town-defense.js` and `ai-player.js`).
- Enemy-hero threat valuation (PR #47).
- Owned-mine defense (PR #49).
- Force concentration on shared offensive targets (PR #51).
- Regroup/recruitment fallback (PR #53).
- Final strategic priority and defensive-threshold refinements (PRs #57–61), using the final state only; superseded intermediate scoring is not restored.
- Objective commitment to reduce target oscillation (PR #62; runtime-only WeakMap, no persisted save field).
- One-turn High/Critical town defense hold (PR #63; merged to develop as `f62c4c2`).
- Corresponding AI modules, tests, and relevant AI specifications/audit notes.

## Explicitly excluded

- PRs #55–56 town/castle recovery lifecycle and seven-day defeat timer. These are **not part of this release**: they introduce persistent player state, save compatibility work, turn/capture hooks, UI and defeat-flow changes. They require a separate approved package and save migration review.
- `src/core/town-recovery.js`, town-recovery integration tests, and town-recovery hooks in `adventure.js`, `turn-system.js`, `main.js`, and `index.html`.
- The `player.defeated` AI-turn guard introduced alongside town recovery; it is deliberately omitted because its state dependency belongs to the excluded recovery feature.
- Intermediate/superseded AI scoring patches, unrelated docs churn, and any other changes present only on `develop`.
- Map generation, grid/geometry, terrain, roads, bridges, shoreline, pathfinding, movement costs, collisions, battle semantics, save schema, and `SAVE_VERSION = 4` changes.

## Release assembly rules

1. Production baseline is always `main`; `develop` is an integration source, never a Production release base.
2. Release content is selected by this document's allow-list, not by branch ancestry or "merge all develop".
3. Every included file must be reviewed for dependencies on excluded features.
4. Excluded work stays excluded even if it is already merged into `develop`.
5. A new PR or feature after this manifest is created is not included unless explicitly added and reviewed.
6. No deployment follows from creating this branch or PR. Production deployment requires a separate explicit owner decision after review and green CI.

## Validation checklist

- [ ] Review exact diff against `main`; verify only allow-listed files and docs are present.
- [ ] Confirm no town-recovery imports, hooks, timer, UI, defeat flow, or persistent fields.
- [ ] Confirm no changes to map/pathfinding/movement/battle/save semantics.
- [ ] Run full test suite, lint, and production build on the assembled candidate.
- [ ] Review CI results and any test gaps.
- [ ] Owner approves PR merge to `main`.
- [ ] Owner separately approves Production deployment.

## Current assembly notes

The candidate copies the final AI modules/tests from `develop`, while omitting the town-recovery-only `player.defeated` guard from `ai-player.js`. Existing `main` implementations of adventure, turn system, main UI, and HTML remain untouched.
