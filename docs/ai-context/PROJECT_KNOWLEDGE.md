# HOMM-proto — Project Knowledge

> This file stores durable architecture, gameplay rules, owner decisions, and lessons learned. It is not a live status dashboard. For current branch/PR/deployment state, see `PROJECT_STATE.md` and verify it live.
>
> Status labels: **CONFIRMED** = verified in current source or explicit owner decision; **DESIGN DECISION** = owner-approved target behavior; **HYPOTHESIS** = plausible explanation not yet proven; **HISTORICAL** = useful past observation, not necessarily current behavior.

## 1. Project overview

**CONFIRMED:** HOMM-proto is a browser game inspired by Heroes of Might and Magic II. It uses a Canvas 2D rendering surface and a PWA shell.

**CONFIRMED from current source:**
- Vanilla JavaScript ES modules, with `// @ts-check` and JSDoc types.
- Express 5 server in `server.js`.
- Node's built-in test runner (`node:test`).
- `package.json` scripts: `dev`, `start`, `build`, `lint`, `test`, `serve`.
- Build script copies the app into `dist/`.
- Save format is JSON in local storage; `SAVE_VERSION = 4`.
- No backend/auth/cloud-save/payment service is present in the current architecture.
- Service worker uses a cache-first strategy; inspect `sw.js` before changing shipped assets.

Useful entry points:
- `src/main.js` — game bootstrap, state, UI wiring, turn flow.
- `src/core/ai-player.js` — AI turn orchestration and hero/town actions.
- `src/core/ai-task-manager.js` — task lifecycle and reservations.
- `src/core/ai-global-task-planner.js` — compatibility facade used by the AI turn loop.
- `src/core/ai-task-persistence.js` — serializable task snapshots.
- `src/core/ai-town-defense.js` — town threat and recoverability assessment.
- `src/core/ai-force-concentration.js` — multi-hero assault evaluation/planning.
- `src/core/ai-town-recovery.js` — AI lost-town records and AI-only forced breakthrough timer.
- `src/core/ai-town-surveillance.js` — repeated enemy proximity observations and counter-pressure.
- `src/core/ai-kingdom-development.js` — shared kingdom development/recruitment scoring.
- `src/core/ai-strategy.js`, `ai-strategic-scoring.js`, `ai-scoring-categories.js` — strategic objective valuation.
- `src/core/ai-combat-risk.js`, `ai-combat-evaluation.js` — combat forecast and engagement gates.
- `src/core/ai-route-value.js`, `ai-resource-strategy.js`, `ai-replanning.js` — route/resource valuation and commitment replanning.
- `src/core/adventure.js`, `pathfinding.js`, `combat.js`, `town.js`, `turn-system.js` — core game rules.

Do not assume these modules are the complete call graph; trace imports and callers for the task at hand.

## 2. Gameplay and data rules

- **CONFIRMED owner decision:** any captured city/town counts as a castle. There is no requirement to recapture an original-faction town or build a special structure.
- Town recruitment uses the town's native faction/creature dwellings; hero armies and town garrisons can contain mixed creature stacks.
- A town has a seven-slot garrison. A hero also has a seven-slot army.
- The current demo fixture has two player-side heroes (Orin and Nastenka) and one AI hero (Vargard). The normal AI opponent currently operates with one hero; future tavern recruitment may add more. Keep current AI behavior one-hero-correct while ensuring task assignments/reservations remain extensible to multiple AI heroes.
- Existing saves are version 4. Optional AI metadata should initialize lazily and remain JSON-compatible.
- The user has used Orin (`h1`) and Nastenka (`h2-demo-nastenka`) as player-side heroes in observed save scenarios; do not move them to AI ownership.

## 3. AI architecture and desired behavior

### Kingdom-wide planning

**DESIGN DECISION:** AI is one kingdom-wide strategic system with coordinated domains:
- Hero operations: map exploration, pickups, mines, town capture/recapture, combat, regrouping, reinforcement, defense.
- Kingdom development: construction, upgrades, recruitment, garrison growth, army distribution.
- Global planning: current goals and relative urgency.
- Shared resource management: one pool, projected income, useful spending, and opportunity cost.

Town development can execute independently of hero movement, but it must support current strategic needs. Do not build only economy/mage guilds while neglecting creature production, upgrades, and defensive garrisons.

### Hero roles

Roles are responsibilities and priority weights, not exclusive commands:
- `main_attacker`: Expansion and Combat.
- `explorer`: Economy and Exploration.
- `defender`: Defense and Recruitment.
- `support`: reinforcement and coordinated operations.
- `reinforcement`: Recruitment and Defense.

A single hero may have compatible roles simultaneously. The defender role matters now because the AI currently has one mobile hero serving as its only defender. Roles should remain extensible to multiple AI heroes later, but must not prohibit off-role actions; they should mainly break ties and adjust priorities.

The strategic design doc proposes a modest role multiplier (initial target 1.2 for aligned categories, otherwise 1.0; for multiple roles use the maximum applicable multiplier, not a product). Verify the live implementation before treating the exact multiplier as current runtime behavior.

### Tasks and reservations

The task manager is a lifecycle/reservation layer, not itself a global optimizer:
- A hero should hold at most one active assignment at a time.
- Targets should be reserved to avoid duplicate independent assignments.
- Coordinated force-concentration participants may share a target with an explicit group ID.
- Task states include proposed, assigned, active, paused, completed, invalid, cancelled, and failed.
- Active and paused task snapshots are serializable and persist through normal save/load; paused tasks retain reservations until resumed or invalidated.
- Reconciliation checks every live task, including paused tasks, against current target validity before resumption.
- Movement is allowed only when the active task target matches the route selected for that hero.
- Strategic selection/scoring, movement execution, combat, and defense selectors remain separate authorities.

The `ai-global-task-planner` module is a compatibility facade delegating to the central task manager. Do not assume every planning decision has been moved into one global optimizer.

### Strategic scoring and resource valuation

Strategic categories include Economy, Expansion, Combat, Exploration, Development, Recruitment, and Defense. Avoid double-counting a town's direct reward, income, creature production, and supporting benefits.

A conceptual action value is:

`positive category value × role multiplier × need multiplier × success probability
− expected losses − travel/time cost − opportunity cost − switching cost`

Not every factor applies to every action. For resource pickups, scarcity premium should apply only to the useful quantity that closes a concrete projected shortage. Projected stock can include current stock, mine income up to arrival, and committed/planned spending. Do not apply the same need multiplier twice.

Combat forecasts are deterministic/bounded simulations (the current code uses a shared combat-risk evaluator; some force-concentration logic uses 20 simulation runs). Ordinary risky combat should not be accepted just because a strategic score is high. Emergency exceptions must be explicit and tested.

### Objective commitment and replanning

**DESIGN DECISION:**
- Keep a useful strategic commitment while the hero makes measurable progress.
- Progress is reduction in remaining path cost, not merely changing coordinates.
- Repeated days without progress should gradually reduce the switching margin; after a bounded number of stalled turns a strictly better objective can replace the stale target.
- Switching resets the no-progress counter to reduce immediate oscillation.
- Short economic detours may be allowed, but must not erase a still-useful strategic objective.
- Avoid stale reservations, repeated trips to the same empty point, and task resumption that blocks a better urgent objective.

The replanning specification describes a four-point reduction per consecutive no-progress day and zero switching margin after two stalled turns. Treat this as the documented intended behavior; inspect current code/tests before relying on exact constants.

### Town defense, threat, and counter-pressure

- Evaluate each owned town's threats using path reachability, enemy movement/ETA, combat power, garrison, and available hero defense.
- Proximity alone is not enough to label a threat critical.
- A Watch-level threat should not interrupt a valuable expedition if the hero can finish the task and return before the enemy arrives.
- Assess whether the hero can realistically retake the town after a temporary loss, accounting for task losses, enemy occupation, and reinforcements.
- If a town is threatened, recruit a passive garrison when affordable/useful; do not always require the hero to remain inside the town.
- After capturing a town, the AI should reassess and reinforce all owned castles, not only the newly captured one.
- Persistent enemy loitering near a town or a town recently lost can justify counter-pressure against an exposed enemy town. Do not let this become a reckless suicide attack or a reflexive retreat.
- Defense and counter-pressure must not create oscillation between the player's castle, AI castle, and mines.

### Aggression, expansion, and empty towns

- The AI should prioritize a reachable, undefended enemy town over a low-value mine/resource objective when the opportunity is genuinely immediate and safe.
- A hard rush is appropriate only when the town can actually be reached/captured in the current turn; a merely nearby town gets a smaller bonus.
- Guarded towns must pass normal path/combat checks.
- The AI may prefer an empty player town over returning to its own empty town when strategically sensible.
- Avoid a blanket two-day expedition limit. If the AI still owns a town, ordinary expeditions should not be artificially day-limited.
- Force-majeure response should be based on actual threat/ETA, strength, garrison, likely outcome, and return/recapture feasibility—not simple distance.
- AI should be bold and strategic, but not passive, suicidal, or trapped in endless castle camping.

### Townless AI and seven-day breakthrough

This is a critical distinction.

**CONFIRMED Production behavior as of the latest verified release snapshot (see state file):** AI-only last-town recovery/breakthrough is shipped. It is not the same as a global player-defeat rule.

Agreed AI-only behavior:
1. Detect when AI loses its final owned town.
2. The loss day counts as day 1.
3. After six further in-game days without regaining any town (day 7 of the crisis), activate forced breakthrough.
4. Choose the weakest reachable enemy town using town garrison plus defending hero strength, with route reachability considered.
5. In multi-hero scenarios, concentrate available heroes when this materially improves the assault; sequential defenders are evaluated.
6. In a one-hero scenario, that hero must pursue the selected town directly.
7. Emergency mode overrides ordinary objectives, stale mine/resource tasks, safe town excursions, and normal combat safety gates.
8. Regaining any town resets the timer and exits emergency mode.
9. Do not divert to neutrals/mines/resources during forced breakthrough.
10. Do not invent townless recruitment/reinforcement behavior. The owner explicitly deferred testing army replenishment to more complex maps.

Implementation locations include `ai-town-recovery.js`, `ai-force-concentration.js`, and `ai-player.js`. Tests are in the AI recovery/force-concentration/player test files. Verify exact implementation and edge cases before editing.

**Not confirmed shipped:** the global seven-day defeat/elimination rule for both human and AI players. The old specification in `docs/AI_SLICE_I_CASTLE_RECOVERY_SPEC.md` describes that broader rule, but the Production AI breakthrough does not imply the global rule is implemented. The current `main` release manifest excludes global `town-recovery` lifecycle, defeat events/UI, and `player.defeated` handling.

## 4. Important owner decisions and constraints

- Keep current one-hero gameplay simple while preserving future multi-hero extensibility.
- Do not introduce army reinforcement while townless as part of the seven-day breakthrough; the owner wants to test replenishment on more complex maps separately.
- The AI should continue expansion while it owns a town; don't lock it at home due to a speculative threat.
- If AI can finish a nearby valuable objective and retake a town soon enough, allow the expedition when the combat/ETA model supports it.
- The AI should leave a small but credible passive garrison when appropriate and return if the threat is real.
- A captured town of any faction resets last-town recovery.
- The owner values bold, aggressive behavior; Stage build at SHA `945f69f2800a3083b0d5ad5ecc91c4e00b103139` on 2026-12-24 was praised as especially bold (“очень круто и дерзко”). This is historical acceptance of that build, not a promise that later builds behave identically.
- The owner reported that a townless AI may have very little chance of winning the forced breakthrough; they accepted shipping the current tested behavior without adding recruitment and want army replenishment tested on harder maps later.
- Do not confuse an AI-only forced attack with a guaranteed victory. It forces the strategic attempt, not battle outcomes.

## 5. Known gameplay observations and regression candidates

Historical owner-reported issues; re-check current tests/code before assuming they remain:

- AI hero stood one move away from an empty player town but went to mines instead. Desired: capture an available empty enemy town should outrank mines/resources when reachable and strategically appropriate.
- AI sometimes oscillated between the player's town and AI's town, or repeatedly targeted an empty non-resource tile.
- AI sometimes ignored nearby resources/mines.
- After a castle exchange, AI could repeatedly revisit mines due to mine-defense/recovery task behavior.
- AI could camp in its castle after a failed mine trip or when the player hero was nearby.
- AI occasionally passed its first turn.
- The user's save scenario on day 9 had a 28×20 map; player Orin at (6,6), town “Старый Брод”, and AI resources included 15,500 gold and 8 wood. Treat this as a historical test fixture description, not current live state.
- AI has sometimes failed to capture an empty enemy castle that was one turn away; later changes added empty-town rush priorities. Keep a regression scenario if it remains reproducible.

When investigating a new observation:
1. Preserve the map/save/day/hero/town context.
2. Trace target enumeration, pathfinding, combat gating, scoring, task reservation, commitment hysteresis, and turn execution in that order.
3. Determine whether the target was actually reachable and capturable that turn.
4. Check whether an old active task or exclusion set hid the target.
5. Add a test reproducing the precise sequence, not just a simplified score assertion.

## 6. Historical PR milestones

These PRs are useful for locating intent and implementation history. Their current merge/deploy status must be verified live if it matters.

- PR #76–80: early AI action sequences, hero roles, global task planner work.
- PR #102: Stage AI behavior praised by owner as bold/aggressive (2026-12-24).
- PR #107: reinforce all AI castles immediately after town capture.
- PR #109: passive garrison reinforcement / counter-pressure package context.
- PR #111: nearby undefended enemy town priority.
- PR #112: align Stage app baseline with Production while preserving Stage-only workflow/policy files.
- PR #113: Stage empty-town priority.
- PR #114: AI-only forced last-town breakthrough.
- PR #115: keep forced breakthrough on town assault; prevent stale mine-task and detour regressions.
- PR #116: Production release of tested AI last-town breakthrough.

The exact current Production merge and Stage deployment are in `PROJECT_STATE.md`.

## 7. Documentation caveats

- Older docs such as `docs/SESSION_HANDOFF.md`, `docs/CP_PROGRESS.md`, and earlier AI specifications contain stale branch SHAs and historical plans. Do not treat them as current state.
- At the last live inspection, `docs/PRODUCTION_DEPLOYMENT_POLICY.md` and `docs/PRODUCTION_RELEASE_MANIFEST.md` still contained a sentence that broadly described the seven-day defeat/recovery behavior as excluded from the current Production candidate. The global human/AI defeat lifecycle is excluded, but AI-only forced breakthrough was subsequently shipped by PR #116. This is a documentation drift to reconcile carefully; do not rewrite release policy or manifest without checking the intended current wording and owner scope.
- The repository's `README.md` was not found on `main` during the latest inspection. Do not assume it exists.
