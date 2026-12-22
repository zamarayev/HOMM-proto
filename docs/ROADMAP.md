# Current Roadmap

Current status snapshot: 2026-12-22. This file lists active work only; historical evidence remains in package reports.

## Verified repository state
- Repository: `zamarayev/HOMM-proto`.
- `main` is Production; `develop` is integration; `sandbox` is isolated experiments.
- Production `main`: `5acd0719fd8e2c7440a7dc25e08ea1af193cec83` — release PR #39 merged.
- PR #40 merged the AI strategy audit into `develop` as `24fedcc5a8a7ca4cf32c80f3ee3296d232fd21ed`.
- PR #41 merged the owned-town defense specification into `develop` as `0052069d9c501aec96a2517d499431d922ae7388`.
- Production remains unchanged; no release of PR #40/#41 or Slice A has been made.

## Completed recently
- PR #29–38 merged into `develop`: army/faction validation and HP-safe transfers, AI recruitment fallback, AI turn save boundary, objective reachability, strategic objective scoring, 20-run combat-risk estimation.
- PR #39 merged `develop` into Production `main` at `5acd0719`; owner manually confirmed Production works.
- PR #40 refreshed project status and recorded the read-only AI strategy audit.
- PR #41 defined owned-town defense and autonomous garrison recruitment; CI passed and the documentation PR was merged.

## Active AI strategy work
- Audit: `docs/AI_STRATEGY_AUDIT_2026-12-22.md`.
- Approved direction/specification: `docs/AI_TOWN_DEFENSE_SPEC.md`.
- Agreed behavior: assess every owned town; autonomously recruit creatures directly into threatened town garrisons even without a stationed hero; coordinate garrison reinforcement with defensive hero assignment.
- **Slice A completed:** PR #42 merged to `develop` as `d7b9e0e098f4a3e5983dc418e28dc78e289a3bc6`; deterministic read-only town threat assessment and scenario tests. No AI behavior change.
- **Slice B completed:** PR #43 merged to `develop` as `ff82bf3a6d2154d6917b848467bf0b623225a9c7`; autonomous garrison recruitment for High/Critical towns, explicit resource reserves, marginal defensive-value scoring, and one successful purchase per town per turn. Hero-stationed recruitment is coordinated to prevent duplicate purchases.
- **Slice C completed:** PR #44 merged to `develop` as `8c397ba716d71db39ad11cd7bc99592f5cd548d2`; deterministic turn-local hero assignments to threatened towns when the hero can arrive in time and materially improve projected defense; critical stationed defenders hold position; one incoming hero per town until reassessment.
- **Slice D in progress:** reassess town threat after each hero's movement/battles; release stale reservations after hero loss, arrival, or threat reduction; allow a later hero to be evaluated against the updated stationed defense; add a Watch-level fallback destination when no ordinary objective is available.
- Existing hero-less town recruitment API in `town.js` is reused in Slice B; no recruitment behavior is changed in Slice A.

## Next work order
1. Complete and CI-verify Slice D: re-evaluation, fallback, and multi-town/multi-hero regression tests.
2. Keep castle recovery and the seven-turn loss rule as a separate future specification and approval. Do not implement it incidentally with defense.
3. Reassess threat-aware enemy-hero targeting and broader hero coordination after the defense system is stable.

## Known visual debt
- Bridge/shorewalk C5/C5.1 remains not visually accepted. Do not treat geometry tests or an earlier deployment as visual acceptance. Recover the exact reproduction and acceptance criteria before resuming.

## Release and verification policy
- Work from `develop` using a short-lived branch and PR back to `develop`.
- CI must pass on the final PR head.
- Browser/mobile checks are required for relevant visual changes; test at 390×844 and 360×800.
- Do not change `SAVE_VERSION = 4`, save compatibility, map/grid/terrain/roads/bridges/shoreline, pathfinding/movement costs, collisions, or accepted combat semantics without a separate scoped approval.
- Merge, Production release/deployment, force-push, and branch deletion require explicit owner approval.
- Record code completion, CI, owner acceptance, merge, and Production deployment as separate statuses.
