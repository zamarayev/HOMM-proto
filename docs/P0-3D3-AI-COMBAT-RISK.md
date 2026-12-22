# P0.3D3 — AI combat risk and objective scoring

## Scope

Estimate battle risk while the AI ranks reachable strategic objectives. This does not change tactical battle rules, combat formulas, movement/pathfinding, encounter execution, survivor application, or save data.

## Simulation budget

- 20 deterministic simulations per combat objective.
- Seeds derive from day, player, attacking hero, target, sample, and sequential defender index.
- A sample carries the surviving attacker army into the next defender stage.
- Source armies and game state are never mutated by the estimator.
- The 20-run budget is the initial default. Reduce to 10 only if measured turn-time or profiling shows a material performance problem; do not reduce pre-emptively.

## Combat inputs

- Neutral monster: actual creature stack, attack, and defense.
- Enemy hero: actual army and hero attack/defense.
- Enemy town: hostile heroes on the town tile in the same order used by live encounter processing, followed by the town garrison. Each stage starts with the attacker's survivors from the previous stage.
- The attacker's army and hero attack/defense are taken from the current AI hero.

The estimator uses the existing `createBattle()` and `runToEnd()` implementation. It does not apply simulated survivors to live state.

## Risk model

Each objective receives:
- estimated attacker win rate (0–100%, sampled in 5-point increments);
- average fraction of the attacker's initial total HP lost across all samples.

Strategic score penalties:
- win rate below 50%: 35 points;
- win rate from 50% through 69%: 12 points;
- win rate 70% or higher: no fixed risk penalty;
- additional expected-loss penalty: average HP-loss fraction × 10.

Enemy hero base value is 8, keeping it below economic objectives unless the risk is low. Existing town, mine, resource, and neutral-guard base values remain unchanged. Existing distance cost and deterministic ID tie-break remain unchanged.

These are heuristic preference weights, not guarantees or statistical confidence intervals. Twenty samples are intentionally coarse.

## Performance fallback

Keep 20 samples unless actual profiling demonstrates that AI turn processing becomes materially slow on representative maps. If that happens, compare 20 versus 10 samples using the same scenarios and seeds, document runtime and decision stability, and change the default only after review.

## Explicitly unchanged

- Player-facing preliminary forecast remains 20 simulations (PR #37).
- AI quick battle still resolves one actual battle and applies its actual survivors.
- Tactical battle action selection, damage, retaliation, round limit, and all other combat semantics remain unchanged.
- `SAVE_VERSION = 4`; no save schema changes.
