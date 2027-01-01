# AI Global Task Planner v1

## Purpose

Coordinate AI hero work through a shared task lifecycle and reservation ledger, while leaving strategic scoring, target selection, tactical decisions, and movement with their existing owners.

## Implemented

- Each hero can hold at most one active assignment at a time.
- Town-defense and fallback-defense tasks share an exclusive town reservation.
- Ordinary objectives share a reservation namespace; coordinated force-concentration participants may share a target only through the same explicit group ID.
- Task records carry type, target, priority, progress, execution metadata, and lifecycle status.
- The AI turn loop uses the ledger for town defense, force concentration, ordinary objectives, regrouping, recruitment fallback, and town-defense fallback.
- Task snapshots are serialized on game state as aiTaskSnapshots and survive normal JSON save/load without changing SAVE_VERSION.
- Paused tasks remain in the snapshot and retain their reservation while another task temporarily takes control of the hero.
- Reconciliation checks all live tasks, including paused tasks restored from a save. A stale paused target is invalidated before the planner can resume it.
- Before movement, the AI verifies that the active assignment's target matches the selected route. An old high-priority assignment cannot authorize movement toward a different objective after a rejected replacement claim.

## Lifecycle and recovery

- pause preserves the interrupted strategic task; it removes the task from the facade's active assignment map but not from the manager or serialized snapshot.
- resumePaused can restore the task only when its reservation remains available and the task has not been invalidated.
- reconcile runs against the current world state before reservations are read and before hero movement is planned.
- Completed, invalid, cancelled, and failed tasks do not retain reservations.
- A temporary town-excursion return route is an execution overlay and is the only movement route intentionally allowed without a matching active task target.

## Compatibility boundaries

- The ledger is a coordination/reservation layer, not a global optimizer that changes target scores or hero execution order.
- Town/mine defense selectors, force-concentration simulation, objective scoring, commitment hysteresis, route valuation, pathfinding, movement, and combat remain authoritative.
- Task metadata and snapshots remain JSON-serializable.
- No save-version change, map-data change, movement-cost change, combat-semantic change, or Production configuration change is included.

## Validation

Dedicated tests cover one-task-per-hero, exclusive and shared reservations, save/load restoration, paused-task invalidation after save/load, and rejection of a route whose target differs from the hero's active assignment. Full repository CI remains the test, lint, and build gate.
