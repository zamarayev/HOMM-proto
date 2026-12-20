# Package 3.3C7.3 — Production Connected Road & Bridge Renderer

## Status
- `IN_PROGRESS`; implementation moved into the production renderer on an isolated branch.
- Base main: `2000690b0718f7ad74acbff2e4f8f9a136f22cb8`.

## Visual correction
The first version used two extended straight strips. Owner correctly rejected this: the overlap looked like two bars crossing, not a proper road bend.

This revision replaces that approach in the diagnostic renderer:
- Assemble connected segments into continuous polylines.
- Render the road's shadow, edge and surface as one connected Canvas path with miter joins and square caps.
- Render bridge shadow, base, beams and deck through the same connected-path approach.
- Preserve individual plank detailing while keeping the bridge deck silhouette continuous.
- Set 75% as the default test width; retain 100% and 50% controls.
- The same connected-polyline renderer is now the default in `AdventureView`, so ordinary gameplay uses it without `?bridgeTest=1`.
- Production default width is 75%; the diagnostic view retains its width controls for comparison.
- The modular atlas road/bridge path is bypassed for these surfaces so it cannot silently restore the old turn tiles. Shorewalk atlas rendering remains unchanged.

## Surface texture pass
- Keep the accepted connected-polyline turn geometry and 75% width unchanged.
- Add denser deterministic gravel and scattered flat, irregular stones embedded in the road surface.
- Render surface details from zoom level `T >= 20` so the road does not become a featureless strip on common map scales.
- Keep stones restrained and irregular rather than creating a regular cobblestone grid; detail is batched per road segment and does not alter path topology.
- Service Worker cache advanced to `homm-proto-v44`.

## Tests
Existing geometry tests cover 90°, 45°, 135° turns and T-junction path assembly. Added checks that subpixel pebble arrays remain empty, stone placement is deterministic, and stones stay clear of the shared junction. Tests/lint/build still require execution against the latest commit.

## Visual acceptance
Open `/?bridgeTest=1`. Verify that 90°, 45° and 135° turns read as one continuous road/bridge ribbon, with no doubled bars, central blobs, gaps, or sudden widening. Check T-junctions, crossroads, endpoints and shorewalks for regressions. Keep the package at `NEEDS_REVIEW` until the owner approves the visual result.

## Production integration (C7.3)
- `AdventureView` initializes `_continuousRoadTurns` and `_roadWidthScale` from the exported `ROAD_RENDER_DEFAULTS`.
- Regression test asserts the production defaults are `{ continuousTurns: true, widthScale: 0.75 }`.
- The `?bridgeTest=1` route remains a diagnostic tool only; it is no longer required to activate the accepted road/bridge geometry.
- Required verification: `npm test`, `npm run build`, and live mobile inspection of the normal production map, including 90°, 45°, 135° bends, T-junctions, bridges, and shorewalk transitions.
