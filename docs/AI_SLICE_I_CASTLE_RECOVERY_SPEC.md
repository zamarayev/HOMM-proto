# AI Slice I — Castle Recovery Specification

## Status

- Scope: specification only; no gameplay implementation.
- Base: `develop` at `0aa43568550e60f84ff5e5cdcffb53940b5c8ae2` (after Slice H / PR #53).
- This document formalizes the previously owner-stated requirement that an AI player which loses its castle must recover a castle within seven turns or be defeated.
- No Production changes.

## Goal

Prevent an AI player from treating castle recovery as an ordinary optional objective after losing its last castle. Recovery must become its overriding strategic objective, including when the route or expected battle is risky, because a castle is needed to replenish troops.

The seven-turn rule and AI recovery behavior are related but distinct:
- the defeat countdown is a game-rule/state concern;
- prioritizing a recovery target is an AI strategy concern.

They must use one shared, deterministic definition of when the player is in the recovery state and when recovery succeeds.

## Proposed scope

The first implementation should cover AI players only unless the owner explicitly requests a human-player rule change. Do not change existing human defeat/elimination behavior incidentally.

A recovery target must be a town that the game rules recognize as a valid castle for the recovering player. Do not assume that every town, every faction town, or any town with a particular building qualifies until the existing town model and owner decision establish the exact predicate.

The AI may pursue a valid recovery target even when:
- ordinary objective scoring would reject the target;
- the estimated battle is unfavorable;
- a longer or more dangerous route is required.

However, this is a strategic priority override, not permission to alter pathfinding, movement, combat, capture, or battle resolution.

## Required state model

Before implementation, identify the smallest compatible state representation for:
- whether an AI player currently owns a valid castle;
- whether its recovery countdown is active;
- how many complete player-turn opportunities remain;
- whether recovery has succeeded and the countdown must be cleared.

Prefer deriving castle ownership from existing town ownership/state. Add persistent state only if no reliable existing representation can support the rule. Any new field must be backward-compatible with existing saves and must not change `SAVE_VERSION = 4` without a separately approved migration plan.

The countdown must be deterministic and must advance on the recovering AI player's own turn boundary, not on every global day callback or animation step. It must not decrement twice if an AI turn is resumed or an animated turn is interrupted.

## Proposed lifecycle (owner confirmation required)

1. **Trigger:** when the AI player transitions from owning at least one valid castle to owning none, start the recovery window.
2. **Duration:** the player receives seven complete AI turn opportunities to recover. The exact first counted turn and defeat boundary must be fixed in tests before implementation.
3. **Persistence:** the active countdown survives reload/save-load without being reset or decremented twice.
4. **Recovery:** capturing any town that satisfies the confirmed valid-castle predicate immediately ends the recovery state.
5. **Re-loss:** if the player later loses its last valid castle again, start a fresh seven-turn window.
6. **No valid route:** inability to find a path does not silently pause or reset the countdown. The AI should still select the best legal recovery attempt if one exists; defeat timing remains governed by the countdown.
7. **Defeat:** when the seven-turn opportunity window is exhausted without recovery, apply the existing player defeat/elimination flow. Do not invent a second elimination mechanism.

## AI priority while recovery is active

Proposed priority order:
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

## Required owner decisions — block implementation until answered

1. **What counts as a castle?** Is it any town owned by the player, only the player's original/faction town, or a town with a specific building/state? Confirm whether a captured town of another faction qualifies.
2. **Who is subject to the seven-turn defeat rule?** AI only, or human and AI players alike?
3. **When does the clock start?** Immediately when the last valid castle is captured, at the start of the next owner turn, or after that turn ends?
4. **What exactly is seven turns?** Seven full opportunities beginning with the next AI turn, or the capture turn counts as turn one? Confirm the exact defeat boundary.
5. **Does recovery reset the clock permanently?** Proposed: yes; losing the last valid castle again starts a new seven-turn window.
6. **What happens if no valid castle is reachable?** Proposed: countdown continues and the existing defeat flow triggers at the deadline.
7. **May the AI abandon another threatened castle to pursue recovery?** Proposed: only when recovery is already active and no safer recovery plan exists; otherwise preserve higher-priority defense.

## Required tests before implementation

- Losing the last valid castle starts exactly one recovery window.
- Losing a non-last castle does not start or reset the window.
- Capturing a qualifying castle ends the window immediately.
- Capturing a non-qualifying town does not end it.
- Losing the last castle again after recovery starts a fresh window.
- Save/load preserves the exact remaining opportunity count.
- The counter advances exactly once per AI owner turn, including interrupted/resumed animated turns.
- Seven complete opportunities are available according to the owner-confirmed boundary; defeat occurs exactly once at the specified deadline.
- No-path and unreachable-target scenarios do not reset or pause the counter.
- Active recovery outranks normal objectives and Slice H fallback.
- Existing urgent defense, mine defense, force concentration, and combat execution remain unchanged when recovery is inactive.
- Human-player behavior remains unchanged if the rule is AI-only.
- Existing saves without recovery state load safely.

## Protected invariants and non-goals

- No changes to map generation, grid/geometry, terrain, roads, bridges, shoreline, pathfinding, movement costs, collisions, or battle semantics.
- No new capture bypass, teleport, or synthetic castle.
- No backend/cloud sync/auth/payments.
- Preserve save compatibility and `SAVE_VERSION = 4` unless a migration is separately approved.
- No Production release in this slice.
- Do not tune or change the existing 20-sample combat-risk estimator as part of this specification.

## Approval boundary

This PR records the proposed rules and the unresolved owner decisions only. It does not implement a countdown, defeat rule, recovery override, or save migration. Implementation must wait until the required owner decisions are confirmed.
