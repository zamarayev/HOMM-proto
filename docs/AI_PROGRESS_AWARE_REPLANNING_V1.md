# AI Progress-Aware Replanning v1

## Purpose

Keep a hero committed to a useful route while it makes measurable progress, but allow the AI to reconsider a stale objective after repeated turns without route progress.

## Implemented

- Objective commitments are stored as plain data in state.aiObjectiveCommitments and survive normal JSON save/load.
- The existing objective score and deterministic tie-breaking remain authoritative.
- A hero resets its no-progress counter only when the remaining path cost to the committed objective decreases. Moving sideways, looping, or moving farther away does not count as progress.
- Each consecutive day without route-distance progress reduces the normal objective-switch margin by 4 points.
- After two no-progress turns the margin reaches zero: a strictly better reachable objective can replace the stale commitment.
- Switching objectives resets the no-progress counter, restoring normal hysteresis and discouraging immediate back-and-forth switching.
- The shared task ledger separately persists active and paused task snapshots in state.aiTaskSnapshots.
- When a defense interruption ends, a paused task is reconciled against current target ownership/existence before it can resume.
- A route is executed only when the hero has an active task for that same target. A rejected replacement claim cannot leave an old task silently authorizing a different route.

## Compatibility boundaries

- Objective scoring, combat-risk estimates, defense priorities, force-concentration simulation, task reservations, pathfinding, movement, combat, and turn order remain owned by their existing systems.
- Objective commitments and task snapshots use JSON-compatible state fields; no save-version migration is required.
- This is objective-level replanning and task-lifecycle coordination, not dynamic rebuilding of the shared force-concentration plan.

## Validation

Dedicated tests cover progress resets, one-turn hysteresis, repeated no-progress replanning, fresh/invalid commitments, task persistence, paused-task invalidation, and route-target consistency. Full repository CI remains the test, lint, and build gate.

## Distance-aware behavior

The runtime commitment stores the last evaluated path cost to its target. On the next day, the AI compares the newly computed path cost against that value. This detects route stagnation even when the hero changes tiles, while recognizing progress around obstacles when the remaining path becomes shorter.
