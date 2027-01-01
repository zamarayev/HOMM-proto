# AI Slice I — Castle Recovery Specification

## Status

- Scope: global human-and-AI last-town recovery lifecycle and its AI strategic integration.
- **Partially implemented on `develop`; this is not a statement of Production or Stage availability.**
- The current `develop` source contains shared recovery records, day-boundary countdown/defeat processing, town capture/loss transitions, AI recovery prioritization, and regression tests.
- Remaining gaps include AI defeat presentation/victory handling and legacy version-4 saves that are already townless but contain no ownership-history metadata.
- No Production release is implied by this implementation status.

## Goal

Prevent an AI player from treating castle recovery as an ordinary optional objective after losing its last town. Recovery must become its overriding strategic objective, including when the route or expected battle is risky, because a town is needed to replenish troops. The same seven-day defeat rule applies to human and AI players.

The seven-day defeat rule and AI recovery behavior are related but distinct:
- the defeat countdown is a game-rule/state concern;
- prioritizing a recovery target is an AI strategy concern.

They must use one shared, deterministic definition of when the player is in the recovery state and when recovery succeeds.

## Confirmed scope

The seven-day recovery/defeat rule applies equally to human and AI players. AI-specific strategic prioritization applies only to AI; human players retain direct control.

**Any town counts as a castle**, including a captured town of another faction. No original-faction, native-town, or special-building requirement applies. A player is in recovery only when they own no towns at all; capturing any town immediately ends recovery.

The AI may pursue a valid recovery target even when:
- ordinary objective scoring would reject the target;
- the estimated battle is unfavorable;
- a longer or more dangerous route is required.

However, this is a strategic priority override, not permission to alter pathfinding, movement, combat, capture, or battle resolution.

## Required state model

Before implementation, identify the smallest compatible state representation for:
- whether a player currently owns any town;
- whether their recovery countdown is active;
- the seven-day window, measured inclusively from the in-game day on which the player's last town is lost;
- whether recovery has succeeded and the countdown must be cleared.

Prefer deriving castle ownership from existing town ownership/state. Add persistent state only if no reliable existing representation can support the rule. Any new field must be backward-compatible with existing saves and must not change `SAVE_VERSION = 4` without a separately approved migration plan.

The timer is a shared game rule for human and AI players. The day on which the last town is lost is day 1; six further in-game days follow. Defeat is applied only after all seven days have elapsed without capturing any town. Implement against the game's canonical day progression, not per-player animation callbacks, and ensure each day is counted exactly once across save/load or interrupted turns.

## Confirmed lifecycle

1. **Trigger:** when any player (human or AI) loses their last town, start the recovery window immediately.
2. **Duration:** the loss day counts as day 1, followed by six more in-game days. The player has until the end of day 7 to capture any town. Defeat occurs after day 7 has elapsed if they still own no towns.
3. **Persistence:** the active countdown survives reload/save-load without being reset or decremented twice.
4. **Recovery:** capturing any town, regardless of faction/origin/buildings, immediately ends the recovery state.
5. **Re-loss:** if the player later loses its last valid castle again, start a fresh seven-day window.
6. **No valid route:** inability to find a path does not silently pause or reset the countdown. The AI should still select the best legal recovery attempt if one exists; defeat timing remains governed by the countdown.
7. **Defeat:** after the seventh day has fully elapsed without recovery, apply the existing player defeat/elimination flow equally to human and AI players. Do not invent a second elimination mechanism.

## AI priority while recovery is active

Priority order:
1. Preserve any legal action needed to keep the AI alive long enough to recover only if it does not consume the recovery hero's ability to pursue a valid castle.
2. Select a valid enemy-owned or otherwise capturable castle target using existing ownership/capture rules.
3. Prefer a target reachable by a living AI hero; evaluate route cost and combat risk for tie-breaking, but do not discard every target solely because the 20-run estimate is below the ordinary attack threshold.
4. Concentrate available heroes when the existing Slice G planner can materially improve the recovery attempt.
5. Use Slice H regroup/recruitment fallback only when it supports recovery or when no recovery move is currently possible.
6. If no hero can reach any valid target, retain the countdown and wait/reassess next turn; do not wander toward unrelated objectives.

The recovery override must not:
- create a town, teleport a hero, bypass blockers, or bypass capture rules;
- alter battle outcomes or force a battle to be won;
- consume a hero assigned to an immediate High/Critical defense if doing so would cause an otherwise avoidable loss of another valid castle, unless the owner explicitly approves that trade-off;
- change mine-defense, ordinary objective, or fallback behavior when recovery is inactive.

## Confirmed owner decisions

- Any owned town qualifies, including a captured town of another faction; no special building is required.
- The seven-day rule applies equally to human and AI players.
- The day on which the last town is lost counts as day 1, followed by six additional in-game days.
- The player must capture any town by the end of day 7. If day 7 fully elapses and the player still owns no town, defeat is triggered.
- Capturing any town immediately clears recovery; losing the last town again later starts a fresh seven-day window.

## Remaining implementation gaps and verification boundaries

- The canonical day-boundary lifecycle is implemented in `develop`; retain tests proving that capture on day 7 prevents defeat and that defeat is applied only after day 7 has elapsed.
- If no valid route exists, the countdown still continues; defeat occurs at the deadline.
- AI defense trade-off: recovery should override ordinary objectives, but do not sacrifice another owned town to an avoidable loss unless recovery cannot otherwise proceed.
- AI defeat currently lacks the complete player-facing victory/defeat presentation path.
- A legacy version-4 save that is already townless and lacks ownership-history metadata cannot prove whether the player previously owned a town. Do not invent that history; define an explicit compatibility/grace policy before changing this behavior.

## Regression tests to retain and extend

- Losing the last town starts exactly one recovery window for both human and AI.
- Losing a town while at least one other town remains does not start or reset the window.
- Capturing any town, including another faction's town, ends the window immediately.
- The loss day is day 1; six subsequent days complete the seven-day window.
- Losing the last castle again after recovery starts a fresh window.
- Save/load preserves the exact remaining opportunity count.
- The day counter advances exactly once per in-game day for human and AI players, including interrupted/resumed turns.
- Seven complete opportunities are available according to the owner-confirmed boundary; defeat occurs exactly once at the specified deadline.
- No-path and unreachable-target scenarios do not reset or pause the counter.
- Active recovery outranks normal objectives and Slice H fallback.
- Existing urgent defense, mine defense, force concentration, and combat execution remain unchanged when recovery is inactive.
- Human and AI players follow the same countdown and defeat boundary.
- Existing saves without recovery state load safely.

## Protected invariants and non-goals

- No changes to map generation, grid/geometry, terrain, roads, bridges, shoreline, pathfinding, movement costs, collisions, or battle semantics.
- No new capture bypass, teleport, or synthetic castle.
- No backend/cloud sync/auth/payments.
- Preserve save compatibility and `SAVE_VERSION = 4` unless a migration is separately approved.
- No Production release in this slice.
- Do not tune or change the existing 20-sample combat-risk estimator as part of this specification.

## Approval boundary

The implementation described above exists on `develop` only unless a later release snapshot explicitly proves otherwise. This specification records the intended global rules and the remaining gaps; it does not authorize Stage or Production promotion, a save-format migration, or a change to the established defeat boundary.
