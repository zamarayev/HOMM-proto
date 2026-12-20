# Package 3.3C7.1 — Dedicated Bridge Junction Tiles

- **Status:** `NEEDS_REVIEW` (automated tests, lint and build pass; real browser/mobile visual acceptance is still pending).
- **Repository:** `zamarayev/HOMM-proto`
- **Branch:** `feature/package-3-3c7-1-bridge-junctions`
- **Base commit:** `7ae620a03408a7b55e2c8c874fae01d95e00f7bf`
- **Main branch:** unchanged.

## 1. Scope

C7 already provided a dedicated atlas for ordinary roads and shorewalks, but the bridge atlas still had only five frames: straight span, endpoint, diagonal span, 90-degree corner and a generic junction hub. T-junctions and four-way bridge crossings therefore reused the same generic octagonal hub.

C7.1 adds separate complete bridge junction artwork without replacing the existing PNG bridge atlas or changing C4 bridge/shorewalk classification.

## 2. Changes

1. Added `public/assets/atlas/bridge_junctions.svg` (384×128, three 128×128 frames):
   - `bridge.bend_135` — dedicated 135-degree bend.
   - `bridge.t_junction` — T-junction with a rotatable missing arm.
   - `bridge.crossroads` — four-way crossing.
2. Added `public/assets/atlas/bridge_junctions.json` and registered the three keys in `src/data/assetMap.js`.
3. Updated `src/render/assets.js`:
   - SVG is loaded through the existing cached Image-atlas path.
   - The additional SVG is lazy-loaded only when a new junction frame is actually drawn.
   - If the SVG is unavailable, the previous `bridge.junction_hub` frame remains a visual fallback; if the original bridge PNG is unavailable, the existing Canvas2D fallback remains in force.
   - Diagnostic status distinguishes unused, loading, ready and failed junction atlas states.
4. Updated `selectBridgeTilePlan()` in `src/render/adventure-view.js`:
   - 135-degree turns use `bridge.bend_135` with rotation derived from actual branch directions.
   - Orthogonal degree-3 nodes use `bridge.t_junction` and select the correct one of four rotations.
   - Orthogonal degree-4 nodes use `bridge.crossroads`.
   - Irregular multi-direction nodes retain the generic hub fallback.
   - Straight spans, endpoint caps, 90-degree corners, road/shorewalk classification and map generation are unchanged.
5. Expanded the isolated `?bridgeTest=1` map with a four-way bridge crossing. It now exercises a 135-degree bend, T-junction and four-way crossing as separate tile types.
6. Updated `sw.js` to `homm-proto-v39` and precached the SVG and JSON metadata.
7. Added/updated tests for 135-degree orientation, all four T-junction rotations, four-way crossroads, SVG metadata/asset-map registration, diagnostics and the isolated bridge test map.

## 3. Verification

- Source changes and file contents were written to the feature branch through GitHub.
- The branch is based on the verified `main` HEAD above; `main` has not been modified.
- **GitHub Actions verification:** run `50662705984` completed successfully on commit `feeb98e546361949e6a2eab814130293a2e74fa0`.
- `npm test`: **139 passed, 0 failed**.
- `npm run lint`: **PASS**.
- `npm run build`: **PASS**.
- Syntax parsing of all six changed JS/test modules and seven isolated planner scenarios also passed; junction-atlas JSON parsed successfully.
- Temporary workflow `.github/workflows/temp-c71-verification.yml` was removed after verification.
- **Not yet performed:** real browser rendering and mobile visual acceptance. Node mocks alone will not be treated as visual acceptance.
- The existing bridge PNG, map generator, save model and `SAVE_VERSION` were not modified.

## 4. Follow-up: ordinary road bend test coverage

A focused follow-up extends the isolated `?bridgeTest=1` map with three separate ordinary-road examples:
- 90-degree orthogonal turn.
- 45-degree travel-direction bend (orthogonal into diagonal).
- 135-degree travel-direction bend (orthogonal into the opposite diagonal).

The map analysis now runs the real `selectRoadTilePlan()` classifier on unclassified road segments and exposes assertions for one `road.corner_90` plus two `road.corner_diag` joints. This is test-map/test-coverage work only; it does not change road generation, road rendering, map data, save data or the production map.

The first automated run exposed that the initial 90-degree example touched an existing bridge approach and was classified as a bridge join. The example was relocated to an isolated map area. Final follow-up verification: GitHub Actions run `50663780678` — `npm test` 139/139 PASS, lint PASS, build PASS. Temporary workflow was removed. The package remains `NEEDS_REVIEW`; browser/mobile visual acceptance is still required.

## 5. Acceptance criteria still pending

1. ~~Run the full test suite, lint and production build.~~ Completed successfully.
2. Open `/?bridgeTest=1` in a real browser and verify the new bend, T-junction and crossroads artwork connects continuously to every arm without gaps, overlaps or exposed water/terrain.
3. Check at desktop and mobile tile scales.
4. Compare frame time on `seed=7`, `seed=1` and `seed=23`; verify the extra SVG does not add work to maps without bridge junctions.
5. Keep the package at `NEEDS_REVIEW` until visual acceptance; do not mark it `PUBLISHED` until the owner confirms integration into `main`.
