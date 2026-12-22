# Current Roadmap

Current status snapshot: 2026-12-22. This file lists active work only; historical evidence remains in package reports.

## Verified repository state
- Repository: `zamarayev/HOMM-proto`.
- `main` is Production; `develop` is integration; `sandbox` is isolated experiments.
- Production `main`: `5acd0719fd8e2c7440a7dc25e08ea1af193cec83` — release PR #39 merged.
- PR #40 documentation audit merged into `develop` as `24fedcc5a8a7ca4cf32c80f3ee3296d232fd21ed`.
- Owner manually checked Production after PR #39 and confirmed it works correctly.
- No gameplay implementation is included in PR #40 or the current defense-spec branch.

## Completed recently
- PR #29–38 merged into `develop`: army/faction validation and HP-safe transfers, AI recruitment fallback, AI turn save boundary, objective reachability, strategic objective scoring, 20-run combat-risk estimation.
- PR #39 merged `develop` into Production `main` at `5acd0719`.
- PR #40 refreshed project status and recorded the read-only AI strategy audit; CI passed and the PR was merged into `develop`.
- Owner confirmed Production is functioning correctly.

## Active AI strategy work
- Audit: `docs/AI_STRATEGY_AUDIT_2026-12-22.md`.
- Owned-town defense specification: `docs/AI_TOWN_DEFENSE_SPEC.md` (owner review).
- Agreed direction: assess every owned town; autonomously recruit creatures directly into threatened town garrisons even without a stationed hero; coordinate garrison reinforcement with defensive hero assignment.
- The specification separates threat assessment, autonomous garrison recruitment, hero assignment, and re-evaluation/fallback into isolated implementation slices.
- The current AI already supports hero-less town recruitment in `town.js`; the missing piece is the independent AI town-level decision/pass.
- No gameplay code has been changed for this feature yet.

## Next work order
1. Review/lock the behavior and acceptance criteria in `docs/AI_TOWN_DEFENSE_SPEC.md`.
2. Implement Slice A: deterministic owned-town threat assessment and scenario tests, without changing AI behavior.
3. Implement Slice B: bounded autonomous garrison recruitment and resource reserve policy; prevent double recruitment with the existing hero-stationed flow.
4. Implement Slice C: deterministic hero defense assignments coordinated with garrison strength.
5. Implement Slice D: re-evaluation, no-objective fallback, and multi-town/multi-hero regression tests.
6. Keep castle recovery and the seven-turn loss rule as a separate future specification and approval. Do not implement it incidentally with defense.
7. Reassess threat-aware enemy-hero targeting and broader hero coordination after the defense system is stable.

## Known visual debt
- Bridge/shorewalk C5/C5.1 remains not visually accepted. Do not treat geometry tests or an earlier deployment as visual acceptance. Recover the exact reproduction and acceptance criteria before resuming.

## Release and verification policy
- Work from `develop` using a short-lived branch and PR back to `develop`.
- CI must pass on the final PR head.
- Browser/mobile checks are required for relevant visual changes; test at 390×844 and 360×800.
- Do not change `SAVE_VERSION = 4`, save compatibility, map/grid/terrain/roads/bridges/shoreline, pathfinding/movement costs, collisions, or accepted combat semantics without a separate scoped approval.
- Merge, Production release/deployment, force-push, and branch deletion require explicit owner approval.
- Record code completion, CI, owner acceptance, merge, and Production deployment as separate statuses.
