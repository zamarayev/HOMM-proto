# HOMM-proto — Current Project State

> **Snapshot:** 2026-12-28 (GitHub state verified during PR #148 preparation). This is a dated snapshot, not a live API. Re-check branch heads, PRs, CI, deployments, and runtime behavior before acting.
>
> Labels: **VERIFIED** = checked against current source or live service response; **PARTIAL** = implementation incomplete or runtime proof missing; **NOT VERIFIED** = not checked; **HISTORICAL** = older observation; **OWNER DECISION** = requires explicit owner approval.

## 1. Repository and branch heads

Repository: https://github.com/zamarayev/HOMM-proto

| Ref | Verified HEAD | Purpose |
|---|---|---|
| main | `eb6b74a245c7aee69c2635c47501de8762033be5` | Production |
| preprod | `77ef1f085d7ecf202f47e28790ed5db7c66681d3` | Stage candidate |
| develop | `c209b8f9cd94c6488dc1b10925e94b3f38981e20` | Development/integration |

- No branch synchronization or deployment was performed during the current task.
- Do not merge all of develop into preprod or main as a shortcut.
- After an approved Production release, preprod should be synchronized to the exact main HEAD only as part of that approved release plan.

## 2. Pull requests

**PR #147 — merged into develop**
- Title: AI: retain forced town target and detect early town loss.
- Merge commit: `c209b8f9cd94c6488dc1b10925e94b3f38981e20`.
- Pre-merge Tests, Lint, and Build checks passed.
- It preserves the forced town-assault target while valid and seeds AI town ownership snapshots at scenario creation, so a last-town loss before the AI's first turn is detected.
- No save-version change; no Stage or Production promotion.

**PR #148 — open, targeting develop**
- URL: https://github.com/zamarayev/HOMM-proto/pull/148
- Title: AI: invalidate stale paused tasks before resuming.
- Branch: `fix/ai-paused-task-validation`.
- The PR head changes as documentation and validation updates are committed; use the live PR page for its current SHA.
- Scope: reconcile paused tasks restored from save; require the active task target to match the selected route; add regression tests and correct AI/project documentation.
- CI was queued/in progress at the last check. Re-check the live PR before merge.
- **Do not merge without explicit owner approval.**

No other open PRs were found at the time of this snapshot.

## 3. Branch and release boundaries

- `main` = Production.
- `preprod` = Stage.
- `develop` = development/integration.
- Production URL: https://homm-proto.vercel.app/
- Stable Stage URL: https://homm-proto-ivan-4c58.vercel.app/
- Deployment IDs, current aliases, and live deployment-to-branch relationships were **not re-verified** during the PR #148 task. Do not treat older deployment IDs as current.
- No Stage or Production deployment, alias change, or branch update was performed during PR #148 preparation.

## 4. Current AI implementation

### Task lifecycle and reservations

**VERIFIED in develop source:**
- `ai-task-manager.js` owns task lifecycle and reservations; `ai-global-task-planner.js` is its compatibility facade.
- Task states: proposed, assigned, active, paused, completed, invalid, cancelled, failed.
- Active and paused task snapshots are serialized in `state.aiTaskSnapshots`; objective commitments are stored in `state.aiObjectiveCommitments`.
- Paused tasks retain their reservation while an urgent defense task temporarily takes control of the hero.
- Before PR #148, reconciliation only inspected active facade assignments and therefore skipped paused tasks restored from a save.
- Before PR #148, the route guard checked whether the hero had any assignment, not whether that assignment matched the selected target. A stale higher-priority task could therefore authorize a route to another target.
- PR #148 adds paused-task reconciliation and a target-specific movement guard. Treat the change as pending until CI and review are complete.

### Town recovery

**AI-only forced breakthrough:** present in current develop source and in the Production/Stage histories. It is separate from the global human-and-AI defeat lifecycle. The forced assault prioritizes a viable town recapture; it does not guarantee a battle win.

**Global human-and-AI seven-day recovery/defeat lifecycle:**
- Present on develop only; not confirmed in main or preprod.
- The loss day counts as day 1; capture of any town ends recovery.
- The canonical day-boundary lifecycle and regression tests exist in develop.
- **PARTIAL:** the AI defeat flow lacks complete player-facing victory/defeat presentation.
- **PARTIAL:** a legacy version-4 save already townless and lacking ownership-history metadata cannot prove whether that player previously owned a town. Do not infer the missing history.
- Keep the global lifecycle out of Stage/Production until the remaining gaps are resolved and a separate release is approved.

### Scenario and hero setup

- The current demo fixture has two player-side heroes (Orin and Nastenka) and one AI hero (Vargard).
- The normal AI opponent currently operates with one hero. Keep current AI behavior one-hero-correct while preserving future multi-hero extensibility.
- Force-concentration/task reservations support coordinated multiple-hero assignments in the task architecture.

## 5. Architecture and compatibility

- Vanilla JavaScript ES modules, Canvas 2D PWA, Express server, Node built-in test runner.
- Saves are JSON/localStorage; `SAVE_VERSION = 4`.
- No backend, authentication, or cloud-save service in the current architecture.
- Preserve existing saves; no incidental save-version bump or migration.
- Game state and AI metadata must remain JSON-serializable.
- Service worker is cache-first. Inspect `sw.js` and update its cache key when required for shipped module/asset changes.
- Do not alter map generation, terrain, roads/bridges, grid geometry, pathfinding, movement costs, or combat semantics incidentally.
- Codespaces is unavailable to the owner. Prefer GitHub Actions and connected GitHub/Vercel tools; do not ask the owner to run commands there.

## 6. Validation boundaries

- PR #147 pre-merge quality checks passed.
- PR #148 quality checks were queued/in progress at the time of this snapshot; verify the latest run and its jobs before reporting a result.
- Local `npm test`, `npm run lint`, and `npm run build` were not run in the current tool environment. Do not claim local validation.
- No browser, Android PWA, or installed-PWA gameplay test was performed for PR #148.
- No current Vercel deployment or alias verification was performed during this task.

## 7. Known documentation and gameplay follow-ups

- PR #148 updates the global task planner and progress-aware replanning docs to describe persisted task snapshots, paused-task reconciliation, and route-target validation.
- The castle-recovery specification now distinguishes the partially implemented develop-only global lifecycle from Production/Stage behavior and records the known UI/legacy-save gaps.
- Historical observations of AI oscillation, ignored resources, castle camping, and first-turn pass remain regression candidates; re-check against current source/tests before assuming they persist.
- Do not conflate the AI-only forced breakthrough with the global human-and-AI defeat lifecycle.

## 8. Owner approval boundaries

No merge, Stage deployment, Production deployment, alias change, branch synchronization, save-format change, or release promotion is authorized by this snapshot. PR #148 may be reviewed and tested, but merging requires explicit approval.
