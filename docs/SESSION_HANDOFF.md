# Session Handoff

## Repository
- GitHub: `zamarayev/HOMM-proto`
- Production: https://homm-proto.vercel.app/
- Production branch: `main`
- Latest known published gameplay package: P0.6.6, PR #22.
- Current Production deployment: `dpl_235AFUAPpbiq9FxuiU67sJerkmCd`, state `READY`, commit `f69117960e6b4239853cabe0aceded5d8e1c78d6`.

## Verified refs — 2026-12-22
- `main`: `f69117960e6b4239853cabe0aceded5d8e1c78d6`.
- `develop`: `058b996c6c0cc6ceb22e8ca153f704811dac603a`.
- `sandbox`: 3 documentation-only commits ahead and 1 behind current `develop`; no gameplay code in its ahead delta.
- `fix/develop-ci-coverage`: 2 commits ahead and 2 behind current `develop`; it contains differences in the CI workflow and branch audit document. Preserve pending explicit review; do not delete automatically.
- PR #27 (`docs: synchronize project status and handoff`) is merged to `develop` as `058b996c6c0cc6ceb22e8ca153f704811dac603a`. Its source branch remains on GitHub; no branch deletion was performed.
- No open pull requests were returned by the latest repository query.
- `develop` is 17 commits ahead of `main`, with no unique commits on `main`. The compared file changes are documentation and CI workflow only.

## Current task and next steps
- Documentation status synchronization is complete via PR #27. Post-merge Quality Checks run `51037467578` succeeded.
- No gameplay package is currently approved or in progress.
- P0-B3–B6 implementation and regression coverage are included in PR #24; P0-B6 owner visual acceptance is explicitly recorded. Do not infer that every P0-B7 mixed-faction scenario is already tested.
- P0-B7 is a candidate test package. Define its exact matrix and obtain owner approval before implementation.
- P0-B8 / a third full faction remains undecided.
- Bridge / shorewalk C5/C5.1 visual results remain unaccepted. Do not treat geometry tests or a successful deployment as visual acceptance.

## Published gameplay lineage
- PR #20 merged P0.1–P0.6 release chain to `main` at `4493d6cc167c2c8d08ff25e7181241fe47fc707a`.
- PR #21 merged P0.6.5 at `7dcb5a5953405e71bd8db3156422e66101c09bed`; owner browser acceptance confirmed player control in both hero defense and town-garrison defense.
- PR #22 merged P0.6.6 at `16bad2d6bc2b8b8771501e8c3637e06ea7553c72`; owner confirmed manual control in both defender-side battles.
- PR #24 merged P0-B3–B6 faction implementation and regression coverage; P0-B6 town UI was visually accepted by the owner.
- PR #26 merged the develop CI correction. Latest known Quality Checks run on `develop`: `51033474006`, success.

## Confirmed branch policy
- `main` = Production; Vercel Production tracks it.
- `develop` = integration/development.
- `sandbox` = isolated experiments.
- `feature/*`, `fix/*`, `docs/*` = temporary branches.
- No separate `prod` branch.
- Work from `develop` on a short-lived branch and use a reviewed PR back to `develop`.
- Merge, Production deployment, force-push, and branch deletion require explicit owner approval.

## Workspace state
- Latest Codespaces path previously observed: `/workspaces/HOMM-proto`.
- Current local/Codespaces uncommitted state is UNKNOWN; no current `git status` was available in this audit. Verify before any implementation work.

## Protected project constraints
- Preserve `SAVE_VERSION = 4` and existing save compatibility.
- Do not rewrite the app from scratch.
- Keep map/grid/geometry, terrain, roads/bridges/shoreline, pathfinding, movement costs, collisions and established combat semantics unchanged unless a separately approved task requires a targeted change.
- No backend, cloud sync, auth, payments or network game services in the current scope.
- Keep RU/UK/EN localization supported.
- Do not claim tests or visual checks that were not actually run. Node/mock tests do not establish browser/mobile visual acceptance.
