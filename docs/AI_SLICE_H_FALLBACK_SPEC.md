# AI Slice H — Regroup, Recruitment Fallback, and Useful Waiting

## Status

- Scope: specification only; no gameplay implementation.
- Base: `develop` after Slice G documentation and implementation.
- Implementation requires separate explicit approval after review.
- No Production changes.

## Goal

Give an AI hero a deliberate, bounded action when ordinary objective selection returns no usable target. Avoid aimless wandering and avoid leaving isolated heroes permanently idle when they could safely recover or support the army.

Slice H is a fallback layer. It does not replace town defense, mine defense, or the offensive force-concentration plan.

## Priority order

For each living AI hero with movement remaining:

1. **Urgent defense:** existing High/Critical town and eligible mine defense assignments retain absolute priority. A hero already holding a Critical town must not leave it for this fallback.
2. **Slice G offensive plan:** a valid shared target assignment remains ahead of fallback behavior.
3. **Normal objective:** use the existing independent objective selection unchanged.
4. **Slice H fallback:** evaluate regrouping, then useful recruitment at a friendly town.
5. **Wait:** if no fallback action is both reachable and useful, do not move.

A fallback must never steal a hero already reserved for a higher-priority assignment. Reassess eligibility against the current state immediately before acting because earlier heroes may have moved, fought, captured a target, or changed a threat level.

## Regrouping

Regrouping is intended for an isolated hero that cannot currently make useful progress alone but can strengthen an existing friendly force for a later turn.

A regroup candidate must satisfy all of the following:

- The destination is a living friendly hero or a legal rally position associated with that hero, using existing occupancy, blockers, and pathfinding behavior.
- The destination is reachable with the current pathfinder and the hero's actual adventure blockers.
- The receiving force is not already in an urgent defensive assignment that would be compromised by the rendezvous.
- The joining hero's projected contribution is strategically useful: it must materially improve the friendly force's ability to pursue at least one existing eligible enemy town/hero objective, using the existing bounded combat-risk model.
- The expected benefit must outweigh travel cost and the opportunity cost of abandoning any current useful objective.
- Prefer a deterministic choice: strongest strategic improvement, then lower path cost, then stable hero ID.

Do not regroup merely because another friendly hero is nearby. Do not create arbitrary patrol routes, wander toward map center, or repeatedly switch rally targets without a material state change.

Regrouping is positional only. Do not merge armies, transfer creatures, create persistent hero roles, or change hero ownership/stacking rules. If current game rules do not permit a legal rendezvous, reject that candidate rather than changing collision or movement semantics.

## Recruitment fallback

If no useful regroup action exists, the hero may travel to an owned friendly town to recruit.

A town is eligible only when:

- It is owned by the AI player and reachable through the existing pathfinder.
- It has at least one currently available dwelling creature that the hero can legally recruit under existing town rules.
- Existing resources can afford a positive recruitment amount.
- The recruitment can add meaningful strength to the hero's current army (including a legal empty stack slot or compatible existing stack).
- The town is not under a defense condition that requires the hero to remain assigned elsewhere.

Use existing `maxRecruitCount`, `canRecruit`, `recruitCreature`, and existing army-transfer behavior. Do not invent a second recruitment economy, bypass faction/dwelling restrictions, or silently spend resources reserved by existing building/defense logic. Recruit at most once per hero per turn and only after the hero actually reaches the town.

Do not recruit into a town garrison as a substitute for hero recruitment unless the existing High/Critical defensive-garrison logic independently authorizes it. This slice must not weaken or duplicate Slice B.

Choose among eligible towns deterministically by projected army-strength gain relative to travel cost, then path cost, then stable town ID. If no positive useful recruitment is available, do not send the hero on a recruitment trip.

## Useful waiting

Waiting is the correct result when:

- no normal objective is reachable;
- no useful regroup candidate exists;
- no eligible friendly town offers meaningful affordable recruitment; or
- all candidate actions have lower value than preserving the hero's current position.

Waiting means no movement and no resource expenditure. It is not a new patrol, defend, heal, or rest mechanic. Do not invent passive healing or recovery rules.

A waiting hero must be reconsidered on the next AI turn from the current game state; no persistent wait counter or role is needed.

## Bounded planning and determinism

- Evaluate only existing friendly heroes and owned towns; do not scan or invent new map-object categories.
- Use existing pathfinding and blockers; do not alter map traversal.
- Keep calculations deterministic with stable tie-breaks.
- Reuse the existing 20-sample combat-risk budget where combat projection is needed; no unbounded simulations or recursive planning.
- At most one fallback destination/action per hero per turn.
- Reassess after prior hero movement and battles; never execute a stale assignment blindly.
- Preserve the existing AI turn order and actual movement/battle execution path.

## Required tests

1. A hero with a valid normal objective continues to use it; Slice H does not override it.
2. A hero assigned to High/Critical town or mine defense is not redirected to regroup or recruitment.
3. A hero already holding a Critical town does not leave for fallback behavior.
4. An isolated hero regroups when the rendezvous is legal and materially improves a concrete future objective projection.
5. Regrouping is rejected when the contribution is immaterial, the route is blocked, the receiving hero is not eligible, or the opportunity cost is higher.
6. Regroup choice is deterministic under equal candidate scores and uses stable IDs.
7. A hero travels to an owned town only when affordable available recruitment can materially strengthen its army.
8. Recruitment occurs only after arrival, uses existing town rules, and is limited to one purchase per hero per turn.
9. No eligible recruitment means no unnecessary trip to town.
10. When no useful action exists, the hero waits without movement or resource expenditure.
11. Earlier hero movement/battles invalidate or update stale fallback candidates before execution.
12. Planning does not mutate game state and does not change save data.
13. Existing town/mine defense, Slice G concentration, objective selection, battle resolution, and movement behavior remain unchanged when fallback is not applicable.

## Explicit non-goals and invariants

- No castle-recovery override or seven-turn defeat timer. That requirement needs a separate specification clarifying recoverable castle eligibility, counter start/reset, no-path behavior, and defeat timing.
- No persistent multi-turn roles, rally targets, wait counters, or save-schema changes; `SAVE_VERSION = 4` remains unchanged.
- No passive healing, rest, patrol, or new recovery mechanics.
- No army merging or creature transfers between heroes.
- No changes to town/mine threat thresholds or defensive recruitment.
- No changes to combat semantics, encounter order, casualties, capture rules, pathfinding, movement costs, blockers, collisions, map generation, terrain, roads, bridges, or shoreline.
- No faction-specific personalities or difficulty scaling.
- No Production release.

## Approval boundary

This PR documents Slice H only. Approval authorizes implementation planning, not merging this documentation PR or implementing gameplay. Documentation merge and gameplay implementation remain separate explicit steps.
