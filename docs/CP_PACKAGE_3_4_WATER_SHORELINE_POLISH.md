# Package 3.4 — Water Surface & Shoreline Polish

## Status
- `NEEDS_REVIEW`; implementation is integrated into `release/2026-12-21-mainline`.
- Base: `main` at `5f2ebbe63192a1be3810ccf2c6f98ac16fd37ef6`.
- Consolidated HEAD: `0f4cc57e34450a09ca75f13ecf1bff3e6d447d7a`.
- No merge to `main` or Vercel deployment has occurred.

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

## Automated validation
- GitHub Actions run `50768088118`: `npm test` 195/195 PASS, lint PASS, build PASS.

## Visual validation still required
- Inspect normal map at seeds 7, 1, and 23 at zoom levels that produce tile sizes around 24, 48, and 72 px.
- Confirm foam is subtle, remains on water only, does not form a continuous white outline, and does not shimmer during camera movement.
- Confirm mobile frame-time impact; Node geometry tests are not a substitute for browser/GPU profiling.

## Deployment policy
No Vercel deployment is part of this package. Use GitHub Actions for automated validation and the existing Codespaces preview for manual inspection.


## Consolidated release validation (2026-12-21)
- Package 3.4 is integrated with P0.1/P0.2/P0.3B/P0.3B.3 on `release/2026-12-21-mainline`.
- Full CI passed: 195/195 tests, lint and build.
- Visual inspection at seeds 7, 1 and 23, mobile frame-time review and browser acceptance remain outstanding.
- No production deployment or visual acceptance is claimed.
