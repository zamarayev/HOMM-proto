# Package 3.3C7.2 — Connected Road & Bridge Turns

## Status
- `NEEDS_REVIEW`; isolated branch, not merged.
- Base main: `cf3ac85dca9c91e86a5c496dc58ded3e5c6609d7`.

## Visual correction
The first version used two extended straight strips. Owner correctly rejected this: the overlap looked like two bars crossing, not a proper road bend.

This revision replaces that approach in the diagnostic renderer:
- Assemble connected segments into continuous polylines.
- Render the road's shadow, edge and surface as one connected Canvas path with miter joins and square caps.
- Render bridge shadow, base, beams and deck through the same connected-path approach.
- Preserve individual plank detailing while keeping the bridge deck silhouette continuous.
- Set 75% as the default test width; retain 100% and 50% controls.
- Only the `?bridgeTest=1` diagnostic view enables this rendering. Normal production rendering remains on its existing modular atlas path.

## Surface texture pass
- Keep the accepted connected-polyline turn geometry and 75% width unchanged.
- Add denser deterministic gravel and scattered flat, irregular stones embedded in the road surface.
- Render surface details from zoom level `T >= 20` so the road does not become a featureless strip on common map scales.
- Keep stones restrained and irregular rather than creating a regular cobblestone grid; detail is batched per road segment and does not alter path topology.
- Service Worker cache advanced to `homm-proto-v42`.

## Tests
Existing geometry tests cover 90°, 45°, 135° turns and T-junction path assembly. Added checks that subpixel pebble arrays remain empty, stone placement is deterministic, and stones stay clear of the shared junction. Tests/lint/build still require execution against the latest commit.

## Visual acceptance
Open `/?bridgeTest=1`. Verify that 90°, 45° and 135° turns read as one continuous road/bridge ribbon, with no doubled bars, central blobs, gaps, or sudden widening. Check T-junctions, crossroads, endpoints and shorewalks for regressions. Keep the package at `NEEDS_REVIEW` until the owner approves the visual result.
