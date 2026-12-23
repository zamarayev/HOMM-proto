# AI Progress-Aware Replanning v1

## Purpose

Keep a hero committed to a useful route while it is making progress, but allow it to reconsider a stale objective after repeated turns without positional progress.

## Implemented

- Objective commitments remain runtime-only and do not change save data.
- The existing objective score and deterministic tie-breaking remain authoritative.
- A hero resets its no-progress counter only when its remaining path cost to the committed objective decreases. Moving sideways, looping, or moving farther away does not count as progress.
- Each consecutive day without route-distance progress reduces the normal objective-switch margin by 4 points.
- After two no-progress turns the margin reaches zero: a strictly better reachable objective can replace the stale commitment.
- Switching objectives resets the no-progress counter, so the normal hysteresis is restored and immediate back-and-forth switching is discouraged.
- The policy is bounded and deterministic.

## Compatibility boundaries

- No changes to objective scoring, combat-risk estimates, defense priorities, force-concentration simulation, task reservations, pathfinding, movement, combat, or turn order.
- No persistent hero roles, task assignments, or save-schema fields are introduced.
- This is objective-level replanning only. Dynamic rebuilding of the shared force-concentration plan is intentionally out of scope.

## Validation

Dedicated tests cover progress resets, one-turn hysteresis, repeated no-progress replanning, and fresh/invalid commitments. Full repository CI remains the test, lint, and build gate.


## Distance-aware follow-up

The runtime commitment stores the last evaluated path cost to its target. On the next day, the AI compares the newly computed path cost against that value. This detects route stagnation even when the hero changes tiles, while still recognizing progress around obstacles when the remaining path becomes shorter.
