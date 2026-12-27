# HOMM-proto — Current Project State

> **Audit snapshot:** 2026-12-25 23:01:42 Europe/Kyiv (UTC+02:00). This state was refreshed during a full source/GitHub/Vercel audit. It is a dated snapshot, not a live API. Re-check mutable facts before acting.
>
> Full audit: [PROJECT_CHECKPOINT_2026-12-25.md](./PROJECT_CHECKPOINT_2026-12-25.md).
>
> Labels: **VERIFIED** = checked against current source or live service response; **PARTIAL** = implementation incomplete or runtime proof missing; **NOT VERIFIED** = not checked; **HISTORICAL** = older snapshot/observation; **OWNER DECISION** = requires explicit owner approval; **BLOCKED** = tool/environment limitation.

## 1. Repository and branch heads

Repository: https://github.com/zamarayev/HOMM-proto

| Ref | Current HEAD | Latest purpose |
|---|---|---|
| main | **VERIFIED:** 9ec5b8a7f87ccc7b55eb01c4acbdc3441e97bbeb | PR #116 — Production: ship tested AI last-town breakthrough |
| develop | **VERIFIED:** 594098b7c41b8b1f37edd7bc73e1f5adc9f5a94f | PR #111 — prioritize nearby undefended enemy towns |
| preprod | **VERIFIED:** 11beb2f88c4ae7db45da41da3770089291e663b1 | PR #115 — keep forced last-town recovery on the town assault |

**VERIFIED branch relations:**

- develop relative to main: 156 commits ahead, 10 behind.
- preprod relative to main: 136 commits ahead, 7 behind.
- preprod relative to develop: 139 commits ahead, 156 behind.
- The branches are materially diverged. Do not merge develop wholesale into preprod/main or sync preprod to main without explicit owner approval.

The earlier 2026-12-25 snapshot did not record exact develop/preprod HEADs. Those exact SHAs are now verified above.

## 2. Open PRs

**VERIFIED at audit start:** PR #117 is the only open PR found.

- https://github.com/zamarayev/HOMM-proto/pull/117
- Title: “Docs: package project context for a new ChatGPT Project”.
- Base: main at 9ec5b8a7f87ccc7b55eb01c4acbdc3441e97bbeb.
- Head branch: docs/project-context-transfer-2026-12.
- Initial audit head: 29f207002256bcf3431b9f71dae13fe452ab975a.
- At audit start: open, not draft, mergeable true, 3 commits ahead / 0 behind, 3 files changed, documentation only.
- No review submissions or inline review threads were present at audit start.
- This audit checkpoint and refreshed state file are being added to the same PR #117 branch, not to a second PR.
- After the audit additions, PR #117 head was 8a87520468cafde243c861bf52da0ed0b83f3a00; open, mergeable true, 7 commits ahead / 0 behind, 4 files changed, 999 additions / 0 deletions. Quality Checks #1178 passed (506 tests, 0 failed/skipped/todo; lint/build passed). P0.1 Army Stack #103, P0.2 End-Day Cycle #115, and P0.3 AI Opponent #124 also passed. These results apply to head 8a875 before this state-file refresh commit; this commit moves the PR head and its new checks must be re-checked before merge.

## 3. Production

**VERIFIED:**

- URL: https://homm-proto.vercel.app/
- Deployment ID: dpl_HCyfvqDgpNaco6vzeESLoZTu9XTD.
- State: READY; target: production.
- Source: branch main, commit 9ec5b8a7f87ccc7b55eb01c4acbdc3441e97bbeb.
- Aliases: homm-proto.vercel.app and homm-proto-git-main-ivan-4c58.vercel.app.
- Deployment source commit equals current main HEAD.
- PR #116 is the Production merge that shipped the AI-only forced last-town breakthrough.

**HISTORICAL:** owner manually tested the Production deployment after PR #116 and reported «Всё ок». This is not a current browser test.

Production was not changed during the audit.

## 4. Stage

**VERIFIED:**

- Stable Stage alias: https://homm-proto-ivan-4c58.vercel.app/
- Deployment ID: dpl_3hpfea3s6HKgY4aa8YChs7Hx6rQH.
- State: READY; target: staging.
- Source: branch preprod, commit 11beb2f88c4ae7db45da41da3770089291e663b1.
- Deployment URL: homm-proto-5jt92ze7m-ivan-4c58.vercel.app.
- Aliases include homm-proto-ivan-4c58.vercel.app and homm-proto-git-preprod-ivan-4c58.vercel.app.
- Deployment commit equals current preprod HEAD. The stable Stage alias is not stale relative to preprod.
- This is the PR #115 Stage build, not the exact PR #116 Production build.
- Stage is 7 commits behind main and the branches are otherwise diverged.

No Stage deployment or alias change was made during the audit.

## 5. Latest CI and Actions

| Branch / PR | Run | Tests | Lint | Build | Result |
|---|---:|---:|---|---|---|
| develop | Quality Checks #1154 | 505 passed, 0 failed, 0 skipped, 0 todo | passed | passed | success |
| preprod | Quality Checks #1171 | 506 passed, 0 failed, 0 skipped, 0 todo | passed | passed | success |
| main | Quality Checks #1173 | 506 passed, 0 failed, 0 skipped, 0 todo | passed | passed | success |
| PR #117 audit head 8a87520468cafde243c861bf52da0ed0b83f3a00 | Quality Checks #1178 | 506 passed, 0 failed, 0 skipped, 0 todo | passed | passed | success |

Additional validation workflows on the same PR #117 audit head passed: P0.1 Army Stack #103, P0.2 End-Day Cycle #115, P0.3 AI Opponent #124. The state refresh commit itself moves PR head again; verify its checks before merge.

Warnings in CI:
- DEP0040 punycode deprecation.
- DEP0169 url.parse() deprecation.
- GitHub Actions warning that checkout@v4 and setup-node@v4 target Node.js 20 and are being forced to run on Node.js 24.

**Failed workflow records — cause NOT VERIFIED:**
- deploy-preprod run #457 associated with develop HEAD.
- deploy-preprod runs #465 and #466 associated with main HEAD.
- These runs are completed failures, but the connector returned no job list or logs. Do not infer a deployment occurred or invent the cause.
- No queried branch-head run was still in progress.

Workflow configuration differs between branches: main quality-checks.yml does not list preprod in its triggers, while develop/preprod versions do. The develop deploy workflow still uses the older “Deploy Preprod” name/concurrency group; main/preprod use “Deploy Stage Preview”.

## 6. Current AI feature distribution

### AI-only last-town breakthrough

**VERIFIED on main and preprod:**
- Last-town loss records persist in game state.
- Forced breakthrough activates on crisis day 7: the loss day is day 1, followed by six additional game days.
- AI selects the weakest reachable enemy town using town garrison plus defending hero strength and route reachability.
- Forced mode overrides ordinary objectives, stale mine/resource tasks, detours, and ordinary combat safety.
- One-hero AI pursues the selected town directly; multi-hero force concentration is supported.
- Capturing any town clears the recovery timer on the next AI recovery-state reconciliation.
- No townless recruitment/reinforcement was added; owner explicitly deferred it.

**Important branch drift:** the current develop HEAD does not contain the main/preprod forced-breakthrough implementation. Its ai-town-recovery.js lacks isAiForcedTownRecoveryActive(), and its ai-player.js does not import chooseForcedTownAssaultTarget().

### Global human-and-AI seven-day defeat lifecycle

**VERIFIED on develop only; absent from main and preprod:**
- Shared town-recovery.js tracks human and AI recovery.
- The loss day counts as day 1; the player has through the end of day 7 to capture any town.
- Defeat is applied at the start of the next calendar day if still townless (for a loss on game day 1, the event is on game day 8).
- turn-system.js calls the lifecycle at the canonical day boundary.
- Town ownership changes start/clear recovery.
- Tests verify capture on day 7 prevents defeat and defeat occurs at the day-8 boundary.
- AI stops taking turns after player.defeated is set.

**PARTIAL:** main.js handles the human defeat screen only. No corresponding human victory screen/event for AI defeat was found. Legacy townless v4 saves without everOwnedTown cannot be recognized as having previously owned a town by initializeTownRecoveryState().

Do not treat the global lifecycle as shipped to Production or Stage. It must be a separate release decision.

## 7. Verified architecture and mechanics

- Vanilla JavaScript ES modules, Canvas 2D, Express 5 static server, Node test runner, localStorage JSON saves.
- SAVE_VERSION = 4; save key homm-proto-save.
- No game backend, authentication, cloud save, or payment service in the inspected architecture.
- Pathfinding uses A* over eight directions; terrain costs, roads, diagonal movement, and blockers are implemented.
- Roads use cost 75 when both adjacent cells are road cells; diagonal multiplier is 1.41; water is impassable except map-generation road cells converted to passable terrain for bridge crossings.
- Towns have seven garrison slots; heroes have seven army slots; towns recruit native-faction creatures; mixed army/garrison stacks are supported.
- Town capture, mine capture, resource pickups, guarded-town battles, tactical player defense, AI auto-battles, end-day income, movement refresh, and weekly creature growth are implemented.
- Current demo scenario has two player-side heroes (Orin and Nastenka) and one AI hero (Vargard). This supersedes the older “one hero per side” statement for the current demo setup.
- AI kingdom development/recruitment/garrison logic, threat/recoverability, task reservations, strategic scoring, route valuation, objective replanning, counter-pressure, and post-capture garrison reinforcement exist in source and have focused tests.
- AI modules are split, but ai-player.js remains 1,414 lines; src/main.js 1,219 lines; AdventureView 4,577 lines.

## 8. Save, PWA, and performance risks

### Saves

- load() returns null for malformed JSON or a version mismatch; main.js then creates a new game.
- A later persistence event can overwrite the rejected save. No backup slot or recovery UI exists.
- save() returns false on storage errors, but the persistence wrapper does not surface that failure.
- Existing v4 saves receive lazy field/entity backfills; SAVE_VERSION remains 4.
- Service-worker cache cleanup does not delete localStorage.
- Global recovery cannot infer past ownership for an already-townless legacy v4 save without metadata.

### PWA

- main/preprod use service-worker cache v47; develop uses v46.
- Cache-first service worker precaches the main entry and base modules but omits ai-player.js and its AI module dependency graph.
- Service worker registration occurs at the end of src/main.js after static imports have loaded.
- **HYPOTHESIS:** offline cold-start after install/cache update can fail before missing AI modules have been fetched under service-worker control. Android browser reproduction is NOT VERIFIED.

### Performance

- AdventureView uses requestAnimationFrame, visible-tile culling, render caches, and optional performance hooks.
- AI combat risk and force concentration use 20-sample deterministic projections on the main thread; runAiTurnAnimated yields between visible steps but each computation segment is synchronous.
- Historical mobile INP around 926 ms is not a current measurement. No current Android profiling was performed.

## 9. Documentation drift

- docs/PRODUCTION_RELEASE_MANIFEST.md describes only AI lost-town records/recapture priority as included and broadly excludes seven-day recovery; PR #116 shipped the AI-only forced breakthrough. Clarify AI-only vs global lifecycle.
- docs/PRODUCTION_DEPLOYMENT_POLICY.md broadly excludes the town/castle recovery lifecycle and seven-day timer; clarify that this refers to the global lifecycle, not the shipped AI-only breakthrough.
- docs/AI_SLICE_I_CASTLE_RECOVERY_SPEC.md on develop still says specification-only, although develop now contains the global lifecycle implementation and tests.
- docs/AI_GLOBAL_TASK_PLANNER_V1.md says no persistent task state, while current task snapshots are serialized on game state.
- docs/AI_PROGRESS_AWARE_REPLANNING_V1.md says objective commitments are runtime-only, while current ai-player.js persists aiObjectiveCommitments.
- PROJECT_KNOWLEDGE.md says one hero per side; current demo source creates two player heroes and one AI hero.
- docs/SESSION_HANDOFF.md and docs/CP_PROGRESS.md remain historical records.

## 10. Current open work

1. Review the full audit checkpoint: [PROJECT_CHECKPOINT_2026-12-25.md](./PROJECT_CHECKPOINT_2026-12-25.md).
2. Re-check PR #117 head/mergeability and CI after the audit documentation commits; do not merge without explicit owner approval.
3. Selectively reconcile the AI-only forced breakthrough missing from develop before using develop as a release source.
4. Keep the develop-only global defeat lifecycle out of Stage/Production until AI victory UX and legacy townless-save policy are resolved.
5. Create separate scoped tasks for save recovery hardening, PWA precache/offline testing, and Android performance profiling.
6. Reconcile release manifest/policy and stale AI design docs in a documentation-only task.

## 11. Verification boundaries

**BLOCKED:** local npm test/lint/build. The audit container had no repository checkout, and git ls-remote failed because it could not resolve github.com. CI results above are the available validation evidence.

**NOT VERIFIED:** browser/visual gameplay, Android PWA cache/update behavior, current INP, exhaustive circular/unused-module scan, and runtime logs older than the Hobby one-hour retention window.

**OWNER DECISION:** no merge, branch synchronization, Stage deployment, Production deployment, alias change, save-format change, or gameplay change is authorized by this audit snapshot.
