# AI Slice G — Force Concentration Specification

## Status

- Scope: specification only; no gameplay implementation.
- Base: `develop` after Slice F (PR #49).
- Proposed implementation follows only after explicit approval of this specification.
- No Production changes.

## Goal

Reduce the AI's tendency to split its heroes across unrelated offensive targets when a coordinated attack by multiple heroes has a materially better projected outcome.

The first pass is a bounded, deterministic, turn-local offensive plan. It does not add persistent hero roles, target fields, or save data.

## Target scope

Eligible shared targets are:

- enemy-owned towns, including their hostile heroes physically stationed on the town tile and the town garrison;
- enemy heroes.

Do not include neutral monsters, resources, unowned mines, or owned defensive sites as force-concentration targets. Existing town and mine defense assignments retain higher priority.

A target must be reachable by at least two eligible living AI heroes using the existing pathfinder and each hero's actual adventure blockers. Do not change pathfinding, movement costs, or blocker semantics.

## Proposed planning model

1. Build one plan at the beginning of the AI movement phase, before heroes begin moving.
2. Exclude heroes already required for a High/Critical town defense or an eligible mine-defense assignment. A defensive assignment always wins over offensive concentration.
3. For each eligible target, collect heroes that can reach it and evaluate their projected sequential assault in the same deterministic order used by AI movement (army strength descending, stable hero ID tie-break).
4. Estimate the assault with 20 deterministic samples. Each hero attacks with its own army and hero attack/defense values; after each simulated battle, surviving defenders carry into the next hero's attack. An eliminated attacking hero contributes no later force. This models sequential battles without merging armies or changing battle rules.
5. Compare the combined projection with the best single-hero projection against the same target.
6. Select at most one shared offensive target for the turn. Require at least two participating heroes and a material improvement over the best solo projection. The target score must remain bounded and use existing strategic objective value, combined win rate, expected losses, and travel cost.
7. Reserve the selected target for its participating heroes for this AI turn. Other heroes continue using existing independent objective selection.
8. Re-evaluate whether a participant is still eligible immediately before movement. If the target is captured/defeated, becomes unreachable, or the participant is needed for an urgent defensive assignment, release that participant from the offensive plan.
9. Do not force a hero to waste movement when it cannot make progress toward the shared target. Existing no-objective behavior remains unchanged in this slice.

## Initial acceptance thresholds

These are proposed conservative defaults for implementation and scenario testing:

- At least 2 eligible heroes.
- Combined projected win rate at least 70%, OR combined win rate improves the best solo projection by at least 20 percentage points and reaches at least 50%.
- No participant may be assigned if its own town/mine defensive obligation has higher priority.
- At most 1 shared offensive target per AI player turn.
- Stable tie-break order: target type, target ID after strategic score and projected outcome.
- Use the existing 20-run deterministic combat sample count; do not add unbounded search or Monte Carlo loops.

The implementation PR may recommend threshold adjustments only with concrete test fixtures and documented rationale. Do not silently widen the target scope.

## Combat and execution invariants

- Do not merge hero armies into one synthetic stack.
- Do not change battle resolution, encounter order, casualty rules, town capture, or mine capture.
- Sequential projected attacks are an estimate only; actual battles continue through the existing combat engine and existing AI turn flow.
- Do not move heroes between armies or transfer creatures as part of concentration.
- Do not change map generation, terrain, roads, bridges, shoreline, pathfinding, movement costs, or collision rules.
- No persistent roles, target reservations, or save-schema changes; `SAVE_VERSION = 4` remains unchanged.
- Preserve deterministic behavior and stable ordering.

## Required tests

1. Two individually insufficient heroes can form a qualifying sequential assault against an enemy town.
2. Combined projection carries surviving defenders from one simulated hero attack into the next.
3. Combined projection does not carry one hero's surviving army into another hero's army.
4. A clearly suicidal combined assault is rejected.
5. A combined assault that does not materially improve on the best solo projection is rejected.
6. An enemy hero/town with no reachable second participant is not selected.
7. High/Critical town defense and eligible mine defense take precedence over offensive assignment.
8. Only one shared target is reserved per turn; participating heroes use stable deterministic order.
9. Target defeated/captured or participant invalidated releases the relevant turn-local assignment.
10. Planning is deterministic and does not mutate game state.
11. Existing objective selection and combat behavior remain unchanged when no qualifying concentration plan exists.

## Explicit non-goals

- No persistent multi-turn siege/escort role.
- No general regroup, patrol, recruit, or wait policy (Slice H remains separate).
- No castle-recovery timer or seven-turn defeat logic.
- No new difficulty scaling or faction-specific strategic personalities.
- No Production release.

## Approval boundary

This PR documents the proposed Slice G only. Approval authorizes implementation planning, not merging this documentation PR or implementing gameplay. Merge and implementation remain separate explicit steps.
