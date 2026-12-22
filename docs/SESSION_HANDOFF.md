# Session Handoff

## Repository
- GitHub: `zamarayev/HOMM-proto`
- Production: https://homm-proto.vercel.app/
- Production branch: `main`
- Current known published feature: P0-B6 faction-aware town UI.
- Latest known docs/progress content includes the P0-B6 publication record; verify current `main` HEAD before starting work.

## Current task
Branch transition completed; next task is a safe audit of legacy branches before any cleanup.

## Confirmed branch policy
- `main` = Production; Vercel Production tracks it.
- `develop` = integration/development.
- `sandbox` = isolated experiments.
- `feature/*`, `fix/*`, `docs/*` = temporary branches.
- No separate `prod` branch.

## Branch inventory observed during this session
The GitHub branch search returned these 30 names (inventory may be incomplete if the API search is paginated or filtered):
`assets-import`, `audit/p0-3-player-ownership`, `audit/p0-baseline-validation`, `chore/vercel-deploy-control`, `cp-a1`, `cp-a2`, `docs/p0-b2-faction-architecture`, `docs/project-development-spec`, `docs/sync-cp-progress-main-2026-12-22`, `feature/p0-3-ai-opponent`, `feature/p0-3b-ai-faction-visible-turns`, `feature/p0-b3-faction-registry`, `feature/p0-b3-faction-registry-current`, `feature/p0-b4-town-faction-rules`, `feature/p0-b5-ai-faction-priorities`, `feature/p0-b6-town-ui-faction-rules`, `feature/package-3-3c7-1-bridge-junctions`, `feature/package-3-3c7-2-road-width-turns`, `feature/package-3-3c7-3-production-road-renderer`, `feature/package-3-4-water-shoreline-polish`, `fix/p0-1-army-stack-hp`, `fix/p0-2-end-day-cycle-guard`, `fix/p0-3b3-player-hero-and-town-capture`, `fix/p0-6-5-hero-town-lifecycle`, `fix/p0-6-6-defender-ai-turn`, `fix-assetmap`, `fix-paths`, `main`, `release/2026-12-21-mainline`, `test/chatgpt-connector-2026-12-20`.
- No open PRs were returned by the repository PR search at the time of this check.
- Do not delete any listed branch solely because it looks old. Compare its commits with `main`/`develop`, inspect unique commits and check whether it contains unmerged user work first.
- The branch search endpoint did not provide a reliable complete inventory beyond the returned page; re-run inventory through GitHub/Codespaces before destructive cleanup.

## Branch transition completed (2026-12-22)
- PR #25 merged by squash; merge commit `f69117960e6b4239853cabe0aceded5d8e1c78d6`.
- GitHub Actions on PR head `01f05556eff6c4547494d24dc4a45b2616947949`: Quality Checks, P0.1, P0.2 and P0.3 all SUCCESS.
- Created `develop` and `sandbox` from `main` at `f69117960e6b4239853cabe0aceded5d8e1c78d6`.
- Verified both branches are identical to `main` at creation (0 ahead / 0 behind).
- Vercel Production deployment for the merge commit is READY: `dpl_235AFUAPpbiq9FxuiU67sJerkmCd`; canonical alias remains https://homm-proto.vercel.app.

## Immediate next actions
1. Audit all legacy remote branches by ahead/behind comparison and inspect unique commits.
2. Classify each as keep, preserve/review, or safe-to-delete; do not delete anything until the owner approves the specific cleanup set.
3. Use `develop` for subsequent feature work and keep short-lived branches to one per task.

## Constraints
Do not delete legacy branches, force-push, change Vercel settings or deploy without explicit owner approval. Keep `SAVE_VERSION = 4` and protected map/movement/combat contracts unchanged.
