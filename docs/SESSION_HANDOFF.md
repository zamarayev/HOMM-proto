# Session Handoff

## Repository
- GitHub: `zamarayev/HOMM-proto`
- Production: https://homm-proto.vercel.app/
- Production branch: `main`
- Current known published feature: P0-B6 faction-aware town UI.
- Latest known docs/progress content includes the P0-B6 publication record; verify current `main` HEAD before starting work.

## Current task
Stabilize project documentation and branch workflow.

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

## Immediate next actions
1. Review the documentation PR generated from this session.
2. After it is accepted, create `develop` from the verified current `main` HEAD and create `sandbox` from `develop` (or from `main` if the integration branch has not yet been established).
3. Audit all remote branches by ahead/behind comparison; classify as keep, merge/preserve, or safe-to-delete.
4. Delete only branches proven fully integrated or explicitly abandoned, after owner confirmation.
5. Use `develop` for subsequent feature work and keep short-lived branches to one per task.

## Constraints
Do not merge this PR, delete branches, force-push, change Vercel settings or deploy without explicit owner approval. Keep `SAVE_VERSION = 4` and protected map/movement/combat contracts unchanged.
