# Package 3.4 — Water Surface & Shoreline Polish

## Status
- `IN_PROGRESS` / `NEEDS_REVIEW`; implementation is isolated on `feature/package-3-4-water-shoreline-polish`.
- Base: `main` at `5f2ebbe63192a1be3810ccf2c6f98ac16fd37ef6`.
- No merge, Production deployment, or Vercel Preview requested.

## Audit
- The current renderer already has a Dual-Grid shoreline, water-side clipped shoreline strokes, four deterministic terrain-water variants, and sparse animated wave marks on open water.
- The existing shoreline edge was visually very uniform: two continuous strokes with no small-scale foam breakup.
- The new pass deliberately does not alter terrain IDs, map generation, shoreline topology, pathfinding, bridge classification, or save data.

## Implementation
- Added exported pure helper `computeShoreFoamMark(vx, vy, curveIndex, curve)`.
- Foam marks are deterministic per shoreline vertex/curve, sparse, low-alpha, and offset to the water side (shore curves are oriented with land on the right).
- Added the marks inside the existing water-side even-odd clip in `drawShorelines()`; land pixels remain excluded by the existing clip.
- Added `tests/shoreline-foam.test.js` for determinism, water-side orientation, finite coordinates, and invalid/degenerate input.
- Bumped Service Worker cache from `homm-proto-v44` to `homm-proto-v45`.

## Explicitly unchanged
- `src/data/mapgen.js`, terrain distribution and terrain IDs.
- Dual-Grid shoreline geometry and cache signatures.
- Road/bridge/shorewalk renderers and their accepted connected-polyline geometry.
- `SAVE_VERSION`, save schema, movement, and gameplay.

## Validation still required
- `npm test`, `npm run lint`, `npm run build` against the branch.
- Inspect normal map at seeds 7, 1, and 23 at zoom levels that produce tile sizes around 24, 48, and 72 px.
- Confirm foam is subtle, remains on water only, does not form a continuous white outline, and does not shimmer during camera movement.
- Confirm mobile frame-time impact; Node geometry tests are not a substitute for browser/GPU profiling.

## Deployment policy
No Vercel deployment is part of this package. Use GitHub Actions for automated validation and the existing Codespaces preview for manual inspection.
