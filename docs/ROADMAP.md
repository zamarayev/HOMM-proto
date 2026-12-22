# Current Roadmap

Current status snapshot: 2026-12-22. This file lists active work only; historical evidence remains in package reports.

## Verified repository state
- Repository: `zamarayev/HOMM-proto`.
- `main` is Production; `develop` is integration; `sandbox` is isolated experiments.
- Production `main`: `5acd0719fd8e2c7440a7dc25e08ea1af193cec83` — release PR #39 merged.
- Integration `develop`: `c098d1f96da764d5fe4cc226c20d9aab213e079a` — includes PRs #29–38.
- Owner manually checked Production after PR #39 and confirmed it works correctly.
- PR #39 CI passed before merge. No post-merge workflow run was returned immediately after the merge.
- No gameplay work is included in the documentation audit branch.

## Completed recently
- PR #29–38 merged into `develop`: army/faction validation and HP-safe transfers, AI recruitment fallback, AI turn save boundary, objective reachability, strategic objective scoring, 20-run combat-risk estimation.
- PR #39 merged `develop` into Production `main` at `5acd0719`.
- Owner confirmed Production is functioning correctly.

## Active audit
- Read-only AI strategy audit: `docs/AI_STRATEGY_AUDIT_2026-12-22.md`.
- Findings: no explicit owned-town defense objective; no castle-recovery override after losing a castle; no independent garrison recruitment without a stationed hero; enemy heroes have a low baseline objective score; heroes lack role/force coordination; no deliberate fallback when no offensive objective is reachable.
- First implementation candidate: **AI-STRAT-01 — defense of owned towns**.
- No gameplay implementation has started or been authorized by this audit.

## Next work order
1. Define and approve the narrow behavior/acceptance criteria for AI-STRAT-01 (defend owned towns under credible threat).
2. Implement it as an isolated feature branch and regression tests; preserve map, movement, combat, save, and recruitment contracts.
3. Treat castle recovery and the seven-turn loss rule as a separate specification and approval. Do not implement it incidentally with defense.
4. Decide separately whether AI towns should recruit into garrisons without a stationed hero.
5. Reassess threat-aware hero targeting, no-objective fallback, and multi-hero coordination after defense/recovery priorities are defined.

## Known visual debt
- Bridge/shorewalk C5/C5.1 remains not visually accepted. Do not treat geometry tests or an earlier deployment as visual acceptance. Recover the exact reproduction and acceptance criteria before resuming.

## Release and verification policy
- Work from `develop` using a short-lived branch and PR back to `develop`.
- CI must pass on the final PR head.
- Browser/mobile checks are required for relevant visual changes; test at 390×844 and 360×800.
- Do not change `SAVE_VERSION = 4`, save compatibility, map/grid/terrain/roads/bridges/shoreline, pathfinding/movement costs, collisions, or accepted combat semantics without a separate scoped approval.
- Merge, Production release/deployment, force-push, and branch deletion require explicit owner approval.
- Record code completion, CI, owner acceptance, merge, and Production deployment as separate statuses.
