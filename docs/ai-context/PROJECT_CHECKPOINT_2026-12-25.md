# HOMM-proto — Full Technical Audit Checkpoint

**Audit timestamp:** 2026-12-25 22:55:20 Europe/Kyiv (UTC+02:00)  
**Repository:** https://github.com/zamarayev/HOMM-proto  
**Audit type:** source, GitHub, CI, Vercel, architecture, gameplay, AI, persistence, PWA and documentation review  
**Audit branch:** this checkpoint is added to the existing PR #117 branch, docs/project-context-transfer-2026-12.  
**PR:** https://github.com/zamarayev/HOMM-proto/pull/117

> This is a dated evidence snapshot, not a live status endpoint. Re-check mutable GitHub and Vercel facts before the next release action.

## Status vocabulary

- **VERIFIED** — directly checked against current GitHub/Vercel responses or source at the stated branch head.
- **OWNER DECISION** — requires an explicit product/release decision from the owner.
- **PARTIAL** — some implementation exists, but the full acceptance path is incomplete or not proven.
- **NOT VERIFIED** — not checked or not measurable with the available environment/tools.
- **HYPOTHESIS** — plausible risk inferred from source, not reproduced in a running browser.
- **HISTORICAL** — a past observation or test result, not proof of current runtime behavior.
- **BLOCKED** — the requested check could not be completed because of an identified tool/environment limitation.

## 1. Executive verdict

### Overall state

- **VERIFIED:** Production and Stage deployments are both READY and point to the current HEAD of their respective source branches.
- **VERIFIED:** The latest queried Quality Checks on main, develop, preprod, and PR #117 passed tests, lint, and build.
- **VERIFIED:** No Production or Stage deployment, alias, branch, or game-code file was changed during this audit.
- **VERIFIED:** No confirmed P0 defect in the deployed Production source was established by this source/CI/deployment audit.
- **PARTIAL:** The global human-and-AI seven-day defeat lifecycle exists on develop, but not on main or preprod. It also lacks a corresponding human victory presentation when the AI is defeated.
- **VERIFIED:** The AI-only forced last-town breakthrough is present on main and preprod, but absent from the current develop head. This is a material branch-content divergence.
- **VERIFIED:** The current demo scenario has two player-side heroes (Orin and Nastenka) and one AI hero (Vargard). The older statement that the current scenario has one hero per side does not match current source.
- **HYPOTHESIS:** The service-worker precache list is incomplete for the AI module graph. Offline startup immediately after installation or a cache-version update may fail before all modules have been fetched and cached.
- **VERIFIED:** Save loading rejects a save whose version differs from SAVE_VERSION. A rejected/corrupt save is treated as absent; a later persistence event can overwrite it with a new game. This is a real recovery risk, not an observed Production data-loss incident.
- **BLOCKED:** Local npm test/lint/build could not be run because the repository is not mounted in the audit container and outbound DNS cannot resolve github.com. CI logs were inspected instead.
- **NOT VERIFIED:** No browser automation, Android PWA session, visual acceptance test, or current INP measurement was available in this audit.

### Readiness

The project is technically suitable for continued narrow-scope development, but the three branches must not be treated as interchangeable. Before another Stage/Production candidate is prepared, reconcile the AI-only breakthrough missing from develop and decide how the develop-only global defeat lifecycle should be completed or kept out of release scope. Save fallback and PWA precache risks deserve separate, tested tasks.

## 2. GitHub repository state

### Branch heads

| Branch | Current HEAD | Latest commit purpose | Relation |
|---|---|---|---|
| main | 9ec5b8a7f87ccc7b55eb01c4acbdc3441e97bbeb | Merge PR #116: Production release of tested AI last-town breakthrough | Production |
| develop | 594098b7c41b8b1f37edd7bc73e1f5adc9f5a94f | Merge PR #111: prioritize nearby undefended enemy towns | Development |
| preprod | 11beb2f88c4ae7db45da41da3770089291e663b1 | Merge PR #115: keep forced last-town recovery on the town assault | Stage |

**VERIFIED branch divergence:**

- develop relative to main: 156 commits ahead, 10 behind.
- preprod relative to main: 136 commits ahead, 7 behind.
- preprod relative to develop: 139 commits ahead, 156 behind.
- These are diverged histories, not a linear promotion chain.
- Do not merge develop wholesale into preprod or main. Do not synchronize preprod and main without a separate explicit owner decision.

### Latest branch commits

- **main:** PR #116, “Production: ship tested AI last-town breakthrough”. Merge SHA 9ec5b8a7f87ccc7b55eb01c4acbdc3441e97bbeb.
- **develop:** PR #111, “Prioritize nearby undefended enemy towns”. HEAD SHA 594098b7c41b8b1f37edd7bc73e1f5adc9f5a94f.
- **preprod:** PR #115, “Stage: keep forced last-town recovery on the town assault”. HEAD SHA 11beb2f88c4ae7db45da41da3770089291e663b1.

main remains at the same SHA recorded in the previous 2026-12-25 snapshot. That snapshot did not record exact develop/preprod HEADs, so their exact code delta relative to it cannot be established. PR #117 is new documentation activity.

### Open PRs

**VERIFIED:** The open PR search returned PR #117 only.

- PR #117: https://github.com/zamarayev/HOMM-proto/pull/117
- Title: “Docs: package project context for a new ChatGPT Project”.
- Base: main at 9ec5b8a7f87ccc7b55eb01c4acbdc3441e97bbeb.
- Head branch: docs/project-context-transfer-2026-12.
- Head SHA at audit start: 29f207002256bcf3431b9f71dae13fe452ab975a.
- State: open; not draft; mergeable true; not merged.
- At audit start: 3 commits ahead, 0 behind; 3 changed files; 442 additions, 0 deletions.
- Initial diff contained only PROJECT_INSTRUCTIONS.md, PROJECT_KNOWLEDGE.md, and PROJECT_STATE.md.
- No review submissions or inline review threads were present at audit time.
- This checkpoint and the refreshed PROJECT_STATE.md are added to this existing documentation PR, not opened as a second independent PR.

### GitHub Actions and CI

| Ref / run | Workflow | Tests | Lint | Build | Result |
|---|---|---:|---|---|---|
| develop HEAD / #1154 | Quality Checks | 505 passed, 0 failed, 0 skipped, 0 todo | passed | passed | success |
| preprod HEAD / #1171 | Quality Checks | 506 passed, 0 failed, 0 skipped, 0 todo | passed | passed | success |
| main HEAD / #1173 | Quality Checks | 506 passed, 0 failed, 0 skipped, 0 todo | passed | passed | success |
| PR #117 head / #1174 | Quality Checks | 506 passed, 0 failed, 0 skipped, 0 todo | passed | passed | success |

Additional validation workflows associated with the PR #117 head were successful:

- P0.1 Army Stack Validation — run #99.
- P0.2 End-Day Cycle Validation — run #111.
- P0.3 AI Opponent Validation — run #120.

These are CI results, not local test executions. The tests are run with Node's built-in test runner.

**Failed workflow records requiring follow-up:**

- deploy-preprod workflow run #457 associated with the develop HEAD.
- deploy-preprod workflow runs #465 and #466 associated with the main HEAD.
- All three are completed with failure. The GitHub connector returned no jobs or job logs for these runs, so the failure cause is **NOT VERIFIED**. Do not infer that a deployment occurred.
- No queried head run remained in progress.
- The deploy-preprod workflow is manual-only and its job has an explicit refs/heads/preprod guard. No deploy was started during this audit.

**Workflow configuration drift:**

- main quality-checks.yml triggers pull requests to develop/main and pushes to develop/main/feature/fix; it does not include preprod.
- develop and preprod quality-checks.yml include preprod; preprod additionally includes promotion branches.
- The develop deploy-preprod.yml still uses the “Deploy Preprod” name and vercel-preprod concurrency group. main/preprod use “Deploy Stage Preview” and vercel-stage.
- This configuration drift is not itself proof of a deployment defect, but it complicates interpretation of historical workflow runs.

**CI warnings (not test failures):**

- Node dependency warnings: DEP0040 punycode deprecated and DEP0169 url.parse() behavior deprecated.
- GitHub Actions warned that actions/checkout@v4 and actions/setup-node@v4 target Node.js 20 and are being forced to run on Node.js 24.
- Project setup uses Node.js 22 in the workflow. The action-runtime warning should be addressed separately from application code.

## 3. Vercel Production and Stage

### Production

- URL: https://homm-proto.vercel.app/
- Deployment ID: dpl_HCyfvqDgpNaco6vzeESLoZTu9XTD.
- State: READY.
- Target: production.
- Source branch: main.
- Source commit: 9ec5b8a7f87ccc7b55eb01c4acbdc3441e97bbeb.
- Aliases: homm-proto.vercel.app and homm-proto-git-main-ivan-4c58.vercel.app.
- **VERIFIED:** deployment commit equals current main HEAD.

### Stage

- Stable URL: https://homm-proto-ivan-4c58.vercel.app/
- Deployment ID: dpl_3hpfea3s6HKgY4aa8YChs7Hx6rQH.
- State: READY.
- Target: staging.
- Source branch: preprod.
- Source commit: 11beb2f88c4ae7db45da41da3770089291e663b1.
- Deployment URL: homm-proto-5jt92ze7m-ivan-4c58.vercel.app.
- Aliases include homm-proto-ivan-4c58.vercel.app and homm-proto-git-preprod-ivan-4c58.vercel.app.
- **VERIFIED:** stable Stage alias resolves to this deployment and its commit equals current preprod HEAD.
- Stage is the PR #115 build, not the Production PR #116 build.
- Stage is not stale relative to preprod. It is intentionally different from main and develop because the branches are diverged.

### Runtime observations

- Vercel error-cluster query for the previous seven days returned no runtime error clusters.
- Deployment-scoped warning/error/fatal log queries for the last 30 minutes returned no records for either deployment.
- The Vercel Hobby plan retains raw runtime logs for approximately one hour; longer raw-log windows are unavailable. Therefore absence of raw logs is not proof of no historical errors.
- **NOT VERIFIED:** browser-side exceptions, user interaction latency, Android PWA behavior, and actual gameplay in either deployment.

No deployment, alias, environment variable, project setting, or Production resource was changed.

## 4. Architecture and technical structure

### Runtime and build

**VERIFIED from main source:**

- Vanilla JavaScript ES modules; package type is module.
- Canvas 2D rendering.
- Express 5 static server in server.js; no game API/backend.
- Node's built-in test runner (node --test).
- Build script copies index.html, manifest.json, sw.js, icons, src, and public/assets into dist; there is no bundler/transpiler.
- No authentication, cloud save, payment service, or server-side game state was found in the inspected architecture.
- npm scripts:
  - test: node --test
  - lint: node --check server.js, src/main.js, scripts/build.mjs
  - build: the same syntax checks followed by scripts/build.mjs
  - dev/start: node server.js
  - serve: npx serve .
- Important: npm run lint is a narrow syntax check of three entry files, not a full lint/type-check across every module.

### Main modules and responsibilities

- src/main.js — state bootstrap, UI wiring, Canvas view creation, player controls, day-cycle orchestration, save/load, tactical battle presentation.
- src/core/adventure.js — DOM-free movement planning, step execution, tile interaction, battle results, town capture, day-cycle orchestration.
- src/core/pathfinding.js — A* pathfinding and reachable-step calculation.
- src/core/turn-system.js — player turn progression, day boundary, movement refresh, town growth, daily income.
- src/core/town.js — building prerequisites, recruitment, garrison operations, stack transfers.
- src/core/combat.js and src/rules/formulas.js — tactical battle simulation and deterministic seeded simulation helpers.
- src/render/adventure-view.js — adventure Canvas renderer; 4,577 lines on main.
- src/render/town-view.js, combat-view.js, hero-view.js — separate screens/views.
- server.js — Express static hosting and SPA fallback.
- scripts/build.mjs — copies the app into dist.

### Coupling and maintainability

- src/main.js is 1,219 lines and combines state/UI/event orchestration.
- src/core/ai-player.js is 1,414 lines on main and remains the main AI turn orchestrator.
- src/render/adventure-view.js is 4,577 lines and owns extensive terrain/shoreline/road/bridge rendering.
- AI logic has been split into focused modules, but the orchestrator and Canvas renderer remain large.
- The inspected AI dependency graph has clear layering: ai-player orchestrates; strategy/scoring, route valuation, threat evaluation, task management, combat risk, and kingdom development are lower-level collaborators. No obvious direct cycle was found among the inspected modules.
- **NOT VERIFIED:** exhaustive whole-repository circular-import scan, unused-module scan, or automated dependency graph. The repository could not be cloned into the local audit container.

## 5. Game state, saves, and compatibility

### Save format

- **VERIFIED:** SAVE_VERSION = 4.
- Save key: localStorage key homm-proto-save.
- Serialization: JSON.stringify of the game state plus version.
- AI task snapshots, objective commitments, town excursion return data, surveillance observations, and recovery metadata are stored as plain JSON-compatible state properties where implemented.
- ai-task-persistence.js uses structuredClone for task snapshots.
- No required SAVE_VERSION migration was added by the inspected AI work.

### Compatibility behavior and risks

- load() returns null when JSON parsing fails or the stored version is not exactly SAVE_VERSION.
- main.js falls back to newGame() when load() returns null.
- save() catches storage errors and returns false; the main persistence wrapper does not surface that return value to the user.
- There is no separate backup slot or recovery UI for malformed/unsupported saves.
- A rejected legacy/corrupt save is not immediately overwritten at bootstrap, but a later save event (for example, hiding the app) can persist the new game under the same key.
- ensureDemoCpB1Entities() and ensureTownGarrisons() perform compatibility/backfill work for existing v4 saves without incrementing SAVE_VERSION. The demo migration ensures Nastenka/Vargard/town entities and corrects only the untouched starting scenario ownership; it must remain narrowly guarded.
- Service-worker cache deletion does not itself delete localStorage. PWA cache version changes should not directly erase a v4 save.
- **PARTIAL:** global town recovery on develop backfills everOwnedTown for players who currently own a town. It cannot infer past ownership for a legacy v4 save that is already townless and has no everOwnedTown metadata. Such a save will not start the global countdown automatically.
- **OWNER DECISION:** decide how a legacy save that is already townless at the time the global defeat feature is introduced should be treated. Do not guess from the current save alone.

## 6. Core gameplay mechanics

| Area | Source evidence | Audit status |
|---|---|---|
| Hero movement | adventure.js planMove/stepHero; movement points are spent per tile | VERIFIED in source |
| Pathfinding | pathfinding.js A*, 8 directions, MinHeap, blocked tiles, passable goal exception | VERIFIED in source |
| Terrain costs | terrain.js and formulas.js: grass/dirt 100, rough 125, sand/snow 150, swamp 175, water impassable | VERIFIED in source |
| Roads | road cost 75 when both adjacent tiles are marked road | VERIFIED in source |
| Diagonal movement | multiplier 1.41 | VERIFIED in source |
| Bridges | demo map generation marks road cells and converts impassable water on the road to passable land; bridge deck rendering is visual geometry | VERIFIED in inspected map generation/render path; no separate bridge movement entity found |
| Obstacles | adventure blockers include map objects, towns, and other heroes; the selected goal tile is allowed by pathfinding | VERIFIED in source |
| Resource pickups | visitTile adds the resource to the owning player's resource pool and removes the pickup | VERIFIED in source |
| Mines | visitTile changes mine ownership and reports daily income | VERIFIED in source |
| Town capture | unguarded town changes owner on entry; guarded towns require battle resolution | VERIFIED in source |
| Town garrison | seven slots; garrison recruitment and stack transfers are implemented | VERIFIED in source |
| Recruitment | towns recruit native-faction creatures; hero armies/garrisons may contain mixed stacks | VERIFIED in source |
| Combat | deterministic seeded battle simulation; human-facing AI attacks can pause for tactical combat UI; AI-vs-AI encounters are auto-resolved | VERIFIED in source/tests |
| End-day | each player acts; the day advances after the player cycle; movement resets, town growth and daily income are applied | VERIFIED in source |
| Victory/defeat in Production | AI-only last-town breakthrough exists; no global player elimination/victory lifecycle was found on main | VERIFIED in source scope |
| Global defeat in develop | shared human/AI countdown and player.defeated event exist on develop only | PARTIAL; see section 8 |

The current demo start state is not one hero per side: newGame() creates Orin (player 0), Nastenka (player 0), and Vargard (player 1). The AI currently starts with one hero; the player starts with two. This is a direct source fact and a documentation mismatch with the older one-hero-per-side statement.

## 7. AI architecture and execution chain

### Production AI chain (main)

1. ai-player.js starts the AI turn and reads the current player, towns, heroes, and recovery records.
2. ai-town-recovery.js updates lost-town ownership snapshots and checks the AI-only forced recovery timer.
3. ai-town-surveillance.js records persistent nearby enemy pressure and exposes counterattack bonuses.
4. ai-town-defense.js evaluates reachable threats, ETA, garrison/hero defense, and the hero's ability to return or retake a town.
5. ai-kingdom-development.js ranks building, upgrade, recruitment, and garrison actions from shared kingdom context.
6. ai-global-task-planner.js creates the task ledger using ai-task-manager.js; reservations and lifecycle are separate from objective scoring.
7. ai-hero-roles.js assigns responsibility/priority weights.
8. ai-force-concentration.js evaluates whether multiple heroes materially improve an assault; its bounded combat projection uses 20 samples.
9. ai-strategy.js, ai-strategic-scoring.js, ai-scoring-categories.js, and ai-resource-strategy.js value objectives, scarcity, projected stock, and opportunity cost.
10. ai-route-value.js evaluates safe excursions and intermediate detours.
11. ai-replanning.js and ai-task-arbitration.js govern commitment switching and interruptions.
12. ai-combat-risk.js estimates combat outcomes with 20 deterministic samples; ai-combat-evaluation.js applies ordinary engagement thresholds.
13. ai-player.js executes movement, tile interactions, tactical/automatic battles, town capture, and post-capture reinforcement.

### AI module responsibilities

- ai-task-manager.js — task lifecycle and reservations, not a global optimizer.
- ai-global-task-planner.js — compatibility facade over the task manager.
- ai-task-persistence.js — JSON-compatible task snapshots, objective commitments, and excursion return state.
- ai-town-defense.js — town threat/recoverability and defense assignments.
- ai-force-concentration.js — weakest reachable forced-recovery target and multi-hero assault planning.
- ai-town-recovery.js — AI lost-town records and AI-only forced breakthrough timer.
- ai-town-surveillance.js — repeated enemy proximity and counter-pressure.
- ai-kingdom-development.js — construction/recruitment/garrison valuation.
- ai-strategy.js and scoring modules — strategic objective valuation.
- ai-combat-risk.js / ai-combat-evaluation.js — deterministic combat forecast and engagement gate.
- ai-route-value.js / ai-resource-strategy.js / ai-replanning.js / ai-task-arbitration.js — route, resource, commitment, and task-switch decisions.

### Requirement-by-requirement assessment

| Requirement | Status | Evidence / limitation |
|---|---|---|
| Continuous economic and military development | VERIFIED in code; gameplay quality PARTIAL | Building candidates, recruitment composition, strategic reserve, and garrison actions exist; tests cover key choices |
| Capture accessible enemy towns | PARTIAL | Town objectives and combat checks exist; current AI behavior still needs live scenario acceptance |
| Empty enemy town can outrank a mine | PARTIAL | Hard rush bonus is applied to an undefended town only when it is within half a movement day and capturable this turn; tests cover both empty-town rush and cases where an immediately capturable mine should win |
| Avoid oscillation | PARTIAL | Persistent objective commitments, path-cost progress, switching margin, and stalled-turn replanning exist; no current browser gameplay run was performed |
| Avoid endless castle camping | PARTIAL | Safe excursions and threat/recoverability gates exist; requires live gameplay validation |
| Threat does not automatically cancel expeditions | VERIFIED in code/tests | Town recoverability evaluates complete route/return timing and attack viability |
| Account for army, garrison, ETA, and likely outcome | VERIFIED in code | Threat and combat-risk modules use path reachability, movement ETA, defending armies, and seeded simulations |
| Passive garrison | VERIFIED in code/tests | AI can recruit directly into town garrisons while a hero is away |
| Reinforce all owned towns after capture | VERIFIED in code/tests | Post-capture reinforcement scans owned towns and recruits suitable garrisons |
| Counter-pressure | VERIFIED in code/tests | Surveillance uses a radius of four cells and three consecutive days before persistent pressure bonuses |
| Tasks do not block higher-priority work | PARTIAL | Reservations, stale-task reconciliation, task interruption scoring, and objective replanning exist; no end-to-end gameplay proof |
| Avoid repeated empty/bogus targets | PARTIAL | Generic empty tiles are not objective candidates; task reservations and commitment state reduce repeats; no live scenario test |
| Forced mode ignores mines/resources and stale tasks | VERIFIED on main/preprod | Forced target filters ordinary objectives, stale economic tasks are not resumed, and normal combat gate is bypassed for the emergency target |
| No townless recruitment in forced mode | VERIFIED as intentionally absent | Owner explicitly deferred townless recruitment/reinforcement |

### AI-only last-town breakthrough (main and preprod)

**VERIFIED:**

- AI lost-town ownership snapshots and recovery records are persisted in game state.
- The loss day is the first day of the crisis. The forced mode activates after six additional game days, on crisis day 7.
- isAiForcedTownRecoveryActive() uses the day-minus-lostDay threshold of six.
- chooseForcedTownAssaultTarget() considers enemy towns with a reachable path and sums the strength of the town garrison and every defending hero. Average reachable path cost breaks ties.
- The forced objective is selected directly; ordinary objectives, stale mine/resource tasks, and the ordinary combat safety gate do not divert the AI.
- One AI hero pursues the selected town directly. Multi-hero concentration is supported when it materially improves the assault.
- Capturing any town clears the AI last-town loss timer on the next AI recovery-state reconciliation.
- Townless recruitment/reinforcement is not present and remains an explicit owner-deferred feature.
- Tests cover the day-7 activation, recapture reset, forced target selection, and no-detour behavior.

### Branch-specific AI discrepancy

- **main:** AI-only forced breakthrough is present (PR #116).
- **preprod:** AI-only forced breakthrough is present (PR #115), but Stage is not the exact PR #116 Production build.
- **develop:** the current ai-town-recovery.js does not expose isAiForcedTownRecoveryActive(), and ai-player.js does not import chooseForcedTownAssaultTarget(). Develop has ordinary lost-town records and recapture scoring, but not the current Production forced breakthrough.
- Therefore, the current develop branch is missing a feature already in Production. A future release from develop must selectively carry the tested AI-only breakthrough forward; do not assume it is already present.

## 8. Global human-and-AI seven-day defeat lifecycle (develop only)

This is separate from the AI-only forced breakthrough above.

**VERIFIED on develop:**

- town-recovery.js implements a shared lifecycle for human and AI players.
- Losing the final town starts recovery immediately through town-ownership hooks.
- The loss day counts as day 1.
- deadlineDay is startedDay + 7. The player has the full seventh crisis day to capture any town; if still townless, defeat is applied at the start of the next calendar day (for a loss on game day 1, the defeat event is on game day 8).
- turn-system.js calls advanceTownRecoveryDay() after the canonical day increment, not from per-player animation callbacks.
- Capturing any town clears recovery; losing the final town again starts a new window.
- Tests verify the full seventh-day opportunity, defeat at the day-8 boundary, and a capture on day 7 preventing defeat.
- AI turn orchestration on develop checks player.defeated and stops that AI from acting after defeat.

**PARTIAL / gaps:**

- This implementation exists only on develop; it is absent from main and preprod.
- main.js handles the player-0 defeat event and shows the human defeat screen. No corresponding AI-defeat victory screen or player-victory event was found. When the AI is marked defeated, it stops taking turns, but the human is not shown a completed victory state.
- initializeTownRecoveryState() backfills everOwnedTown only for players who currently own a town. A legacy save that is already townless and lacks this field cannot be recognized as a previously town-owning player.
- The global feature does not imply townless recruitment. That remains unimplemented and owner-deferred.
- The source spec docs/AI_SLICE_I_CASTLE_RECOVERY_SPEC.md still says “specification only” and “does not implement” the lifecycle, which is stale relative to develop.

**OWNER DECISION:** before any Stage/Production promotion of the global lifecycle, confirm the AI-defeat victory UX and the intended treatment of legacy v4 saves that are already townless. Do not silently merge this develop-only feature into the release candidate.

## 9. PWA and performance

### Service worker

- main and preprod use cache name homm-proto-v47.
- develop uses homm-proto-v46.
- Strategy is cache-first: search Cache Storage, otherwise fetch and cache the response; on fetch failure return index.html.
- Activation deletes every cache except the current cache name.
- The precache list includes the main entry, base game modules, data, render modules, and assets.
- It does not include ai-player.js, ai-task-manager.js, ai-global-task-planner.js, ai-task-persistence.js, ai-town-defense.js, ai-force-concentration.js, ai-town-recovery.js, ai-kingdom-development.js, or the other AI modules imported by the main entry.
- The service worker is registered at the end of src/main.js, after the module entry and its static imports have already been loaded on the initial page visit.

**HYPOTHESIS — offline update gap:** on a fresh install or after a cache-version change, the new cache can be activated without the AI module graph in its precache. Those modules are cached lazily only when fetched under service-worker control while online. If the installed PWA is taken offline before that controlled fetch has happened, the app may fail to load its AI imports. This was not reproduced in a browser.

**NOT VERIFIED:** installed Android PWA cache contents, update prompt behavior, offline cold-start, and whether all modules have been fetched into the current v47 cache.

### Rendering and responsiveness

- AdventureView uses requestAnimationFrame scheduling, visible-tile culling, terrain/transition caches, and optional per-subsystem performance hooks.
- The draw path records timings for terrain, shoreline, grid, roads, objects, heroes, paths, and other subsystems when a performance monitor is attached.
- AI combat-risk and force-concentration use bounded 20-sample simulations. AI turn orchestration runs on the main thread; runAiTurnAnimated yields between visible steps with a delay, but the computation inside each generator step is synchronous.
- No Web Worker was found in the inspected execution path.
- **HISTORICAL:** mobile INP around 926 ms was previously reported. It is not a current measurement.
- **HYPOTHESIS:** repeated pathfinding and 20-sample combat projections over multiple candidate towns/armies may create noticeable main-thread work on slower phones. No current profiling or INP test was performed.

## 10. Documentation drift

1. docs/PRODUCTION_RELEASE_MANIFEST.md on main says the included AI recovery is only lost-town ownership records/recapture priority and broadly excludes seven-day recovery. PR #116 actually shipped the AI-only forced breakthrough. Clarify the distinction between AI-only breakthrough (shipped) and global human/AI defeat lifecycle (not shipped on main).
2. docs/PRODUCTION_DEPLOYMENT_POLICY.md on main broadly says the town/castle recovery lifecycle and seven-day defeat timer are excluded. This is correct for the global lifecycle but should explicitly distinguish the shipped AI-only breakthrough.
3. docs/AI_SLICE_I_CASTLE_RECOVERY_SPEC.md on develop still labels itself specification-only and says no implementation exists; develop now contains town-recovery.js, turn-system hooks, adventure ownership hooks, and tests.
4. docs/AI_GLOBAL_TASK_PLANNER_V1.md says no save fields or persistent task state are added. Current ai-task-persistence.js and ai-global-task-planner.js persist serializable task snapshots on game state.
5. docs/AI_PROGRESS_AWARE_REPLANNING_V1.md says objective commitments remain runtime-only. Current ai-player.js persists aiObjectiveCommitments in the normal JSON save.
6. PROJECT_KNOWLEDGE.md says the current normal scenario has one hero per side. Current newGame() creates two player heroes and one AI hero.
7. The previous PROJECT_STATE.md did not contain exact develop/preprod HEADs and reported no open PRs; it also did not verify current head CI. This checkpoint supersedes those volatile facts.
8. docs/SESSION_HANDOFF.md and docs/CP_PROGRESS.md are historical progress records, not current operational state.

No documentation outside the existing PR #117 context package was rewritten in this audit.

## 11. Risk register

### P0 — critical

**No confirmed P0 defect was established in the deployed Production source by this audit.**

This is not a guarantee of defect-free gameplay: no browser acceptance, Android PWA, or live game session was performed.

### P1 — high

| Risk | Evidence / location | Reproducibility | Impact | Confidence | Recommendation |
|---|---|---|---|---|---|
| Unsupported/corrupt save can be silently treated as a new game | src/core/save.js: load() returns null on JSON parse failure or version mismatch; src/main.js falls back to newGame(); persistence later writes to the same key | Deterministic with a stored version mismatch or malformed JSON; not run against a real user save | Existing progress can become inaccessible and later be overwritten | High | Separate save-hardening task: preserve rejected raw data, show a recovery warning, never overwrite without confirmation, add tests |
| AI module graph is absent from SW precache | sw.js ASSETS omits ai-player and AI imports; service worker is registered after static imports in src/main.js | Source condition confirmed; offline failure not browser-reproduced | Installed PWA may fail on offline cold-start after install/cache update | High for omission; medium for user-visible failure | Separate PWA task: precache complete static import graph, bump cache version, test fresh install/update/offline cold-start on Android |
| Global defeat implementation is incomplete on develop | src/main.js handles player-0 defeat only; no AI victory presentation/event found | Source inspection; not runtime-tested | AI can be marked defeated and stop acting without a clear human victory state | High | Complete victory UX/event and tests before promoting global lifecycle |

### P2 — medium

| Risk | Evidence / location | Reproducibility | Impact | Confidence | Recommendation |
|---|---|---|---|---|---|
| Branch divergence and feature skew | branch comparisons; AI-only forced breakthrough is in main/preprod but absent from develop; global defeat is develop-only | Deterministic from current refs | A broad merge can silently regress shipped AI behavior or include unapproved global defeat | High | Selectively reconcile features in small reviewed PRs; no wholesale branch merge |
| Legacy townless save cannot be inferred by global recovery backfill | develop src/core/town-recovery.js initializeTownRecoveryState() only sets everOwnedTown for current town owners | Deterministic for a townless legacy save lacking metadata | Global countdown may not start for that save | High | Decide legacy-save policy and test it before release |
| Silent save-write failure | src/core/save.js returns false on storage errors; persistGameState ignores result | Reproducible with storage disabled/quota, not tested | User may continue after a failed save believing progress was persisted | High | Surface save failure in UI and test storage-denied/quota cases |
| Mobile main-thread load from AI simulation | ai-combat-risk.js and ai-force-concentration.js use 20 samples; AI runs on main thread | Source confirmed; latency not measured | Potential long task / input delay on slower phones or larger maps | Medium | Profile on Android with real scenarios before optimizing; keep deterministic regression tests |
| Large orchestration/render modules | ai-player.js 1,414 lines; AdventureView 4,577 lines; main.js 1,219 lines | Deterministic source fact | Higher regression surface and review cost | High | Continue incremental extraction only when a concrete task needs it; avoid broad rewrite |
| Lint script has narrow coverage | package.json lint script runs node --check only on server.js, src/main.js, and scripts/build.mjs | Deterministic from package.json; not a full lint run | Errors in other modules may not be caught by lint alone | High | Add project-wide syntax/static checks in a separate tooling task |
| Workflow failure records lack diagnostics | deploy-preprod runs #457/#465/#466 completed failure, connector returned no jobs/logs | Failure records confirmed; cause unknown | Reduced confidence in manual Stage deployment automation | High for failed status; low for cause | Inspect exact run pages/logs in GitHub before relying on the workflow again |

### P3 — low

| Risk | Evidence / location | Reproducibility | Impact | Confidence | Recommendation |
|---|---|---|---|---|---|
| Release manifest/policy wording is stale or too broad | docs/PRODUCTION_RELEASE_MANIFEST.md and docs/PRODUCTION_DEPLOYMENT_POLICY.md | Confirmed by comparing docs with PR #116 source | Future readers may misunderstand what shipped | High | Documentation-only reconciliation after owner review |
| AI design docs lag persisted implementation | AI_GLOBAL_TASK_PLANNER_V1.md and AI_PROGRESS_AWARE_REPLANNING_V1.md | Confirmed by source imports/state writes | Incorrect assumptions during future code changes | High | Update only the specific durable implementation facts |
| Scenario hero-count statement is stale | PROJECT_KNOWLEDGE.md versus newGame()/mapgen.js | Confirmed | Misleading AI threat/role assumptions | High | Correct in a separately reviewed knowledge-doc update |
| CI deprecation warnings | CI logs | Confirmed | Future runner/action compatibility maintenance | High | Upgrade pinned actions/dependencies in a dedicated workflow task |

## 12. What is confirmed to work

- Production deployment is READY and tracks current main HEAD.
- Stage deployment is READY and tracks current preprod HEAD.
- Quality Checks pass on all three current branch heads and on PR #117.
- Current CI test totals: develop 505/505; preprod 506/506; main 506/506; PR #117 506/506.
- A* pathfinding, terrain/road movement costs, tile blockers, movement-point spending, pickups, mine capture, town capture, garrison combat, and turn/day progression exist in source and are covered by the project test suite.
- Native-faction recruitment, seven-slot hero armies/town garrisons, mixed stacks, tactical human town defense, and automatic AI-vs-AI combat are implemented.
- AI kingdom construction/recruitment/garrison planning, threat assessment, task reservations, objective commitment/replanning, counter-pressure, and post-capture garrison reinforcement are implemented and have focused tests.
- AI-only forced last-town breakthrough is implemented and tested on main/preprod.
- Global human/AI seven-day defeat timing is implemented and tested on develop, but the full victory/elimination UX is incomplete and the feature is not on main/preprod.

## 13. Not verified / blocked

- Local npm test, npm run lint, and npm run build: **BLOCKED**. No repository checkout was present; git ls-remote failed because the audit container could not resolve github.com.
- Browser startup, map rendering, full game loop, tactical combat UI, and real gameplay on Production/Stage: **NOT VERIFIED**.
- Installed Android PWA update behavior, cache contents, and offline cold-start: **NOT VERIFIED**.
- Current mobile INP and long-task measurements: **NOT VERIFIED**; the 926 ms observation is historical.
- Complete static cycle/unused-module analysis: **NOT VERIFIED**.
- Vercel raw runtime logs older than the one-hour Hobby retention window: **NOT VERIFIED**.
- Runtime parity between the deployed artifact and the source tree at every file/hash: **NOT VERIFIED**; deployment source commit matches branch HEAD, but no artifact checksum audit was performed.
- The three failed deploy-preprod workflow causes: **NOT VERIFIED** because no job data/logs were returned.

## 14. Owner decisions required before related future work

1. **Global defeat release boundary:** the design rule is documented and code exists on develop, but it is not approved as a Production/Stage release by virtue of existing there. Decide only when preparing that separate release.
2. **AI defeat victory UX:** confirm the intended human-facing victory presentation/event before promoting the global lifecycle.
3. **Legacy townless v4 saves:** decide whether they should receive a recovery countdown, remain grandfathered, or require an explicit player choice. Current state cannot infer past ownership reliably.
4. **Branch reconciliation:** choose the next candidate baseline and selectively restore the Production AI-only forced breakthrough into develop before using develop as a release source.
5. **PWA offline guarantee:** confirm whether immediate offline cold-start after install/update is a required acceptance condition; source currently suggests that it should be tested and the precache list completed.

No decision is needed to keep Production unchanged, keep aliases unchanged, or avoid a wholesale branch sync; those restrictions remain in force.

## 15. Recommended next work — do not start automatically

1. Review and merge the documentation-only PR #117 after owner approval. It now contains this checkpoint and the refreshed state file.
2. Create a narrow develop PR that selectively restores the already-shipped AI-only forced breakthrough behavior from main/preprod, with its tests. Do not merge all of main or preprod.
3. Complete the global defeat lifecycle separately: AI victory event/UI, legacy townless-save behavior, save/load tests, and day-7/day-8 boundary tests. Keep it out of Stage/Production until explicitly accepted.
4. Fix save rejection/write-failure handling without changing SAVE_VERSION unless a migration plan is separately approved.
5. Complete the service-worker precache graph and run Android PWA fresh-install, update, and offline cold-start tests.
6. Measure current mobile INP and AI turn long tasks on the real Stage build before optimizing.
7. Expand the test map and AI scenarios only after the current branch baseline is reconciled.
8. Reconcile release policy/manifest and stale AI design documents in a documentation-only task.

## 16. Audit change boundary

- No game code, tests, save format, game mechanics, or runtime configuration was changed.
- No main/develop/preprod branch was moved or synchronized.
- No merge was performed.
- No Production or Stage deployment was started.
- No alias or Vercel setting was changed.
- Only this audit checkpoint and PROJECT_STATE.md are added/updated on the existing PR #117 documentation branch.
