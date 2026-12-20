# Package 3.3C7.2 — Road & Bridge Width / Continuous Turns

## Status
- Package: `NEEDS_REVIEW`.
- Branch: `feature/package-3-3c7-2-road-width-turns`.
- Base: `cf3ac85dca9c91e86a5c496dc58ded3e5c6609d7` (current `main` after C7.1 merge).
- Isolated visual-review package; not merged into `main`.

## Owner feedback addressed
1. Roads and bridges look too thick compared with Heroes III.
2. Separate circular corner sprites create a round blob at bends. The target is a continuous road/bridge with straight, stable edges and consistent width.

## Changes
- Added 100%, 75%, and 50% width controls to the existing `?bridgeTest=1` diagnostic panel.
- The selected width applies to ordinary roads and bridge decks in this diagnostic view. It does not alter map data, path costs, save data, map generation, or default production rendering.
- Added an opt-in continuous-turn mode:
  - Ordinary-road 90-degree and diagonal bend joints omit the round `road.corner_90` / `road.corner_diag` sprites.
  - Straight road strips extend into bends and overlap, maintaining strip width.
  - Bridge 90-degree and diagonal bend joints omit the separate corner/hub tile; straight deck spans overlap at the turn. The bridge shadow also uses square caps in this mode so it cannot leave a round dark node.
  - T-junctions, crossroads, endpoints, and shorewalk rendering retain their existing paths.
- Normal rendering keeps legacy behavior unless the diagnostic view explicitly enables `_continuousRoadTurns`.
- Service Worker cache: `homm-proto-v40`.

## Files
- `src/render/adventure-view.js`
- `src/render/bridge-test-map.js`
- `tests/road-width-turns.test.js`
- `sw.js`

## Automated checks
Focused planner tests were added for road 90-degree/diagonal bends, bridge bends, and legacy behavior without the opt-in flag. Tests, lint, and build have **not yet been run** for this package; use the CI result after the branch commit.

## Visual acceptance required
Open `/?bridgeTest=1` on the preview deployment and compare 100%, 75%, and 50%:
1. Ordinary roads: horizontal, vertical, diagonal, 90-degree, 45-degree, and 135-degree turns.
2. Bridges: horizontal, vertical, diagonal, 90-degree, and diagonal bends.
3. No circular center blob, gaps, abrupt widening, or inconsistent strip width.
4. No regressions in T-junctions, crossroads, endpoints, or shorewalks.
5. Check desktop and mobile scales.

Keep this package at `NEEDS_REVIEW` until the owner confirms visual acceptance. Do not merge or mark it `PUBLISHED` without that confirmation.
