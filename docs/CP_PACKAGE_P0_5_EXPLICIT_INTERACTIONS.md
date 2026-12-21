# Package P0.5 — Explicit map interactions and obstacle-aware movement

## Status
`NEEDS_REVIEW` — implementation committed to the consolidated release branch; browser/mobile acceptance and CI are pending.

## Rules implemented
- Map objects, towns and other heroes are treated as blocked cells during ordinary route planning.
- A selected object/hero remains reachable as the final path cell, but A* cannot use occupied cells as intermediate transit cells.
- The same obstacle rules are used by player path planning and AI objective routing.
- Reaching a mine or town is now a deliberate endpoint interaction; walking a route past it no longer captures/enters it.
- Reaching a neutral stack is a deliberate endpoint encounter; the route cannot pass through it.
- The endpoint marker distinguishes combat (crossed swords), town/mine entry or capture (raised mounted-hero marker), and friendly-hero meeting (exchange symbol).
- Friendly heroes can meet on one tile and open a two-way army transfer panel. Transfer uses the existing stack split/merge logic and preserves aggregate HP.

## Compatibility and scope
- No map generation, terrain, road, movement-cost, save schema or A* cost rules were changed.
- No SAVE_VERSION change.
- Existing town garrison and combat flows are reused.
- Enemy-hero combat is not introduced by this package; the exchange action applies to heroes belonging to the same player.

## Validation
- Added regression coverage for routing around mines/towns/other heroes and for explicitly selecting an occupied object as the destination.
- GitHub Actions validation pending on this commit.
- Browser/mobile visual acceptance pending.

## Release controls
- Only `release/2026-12-21-mainline` is updated.
- `main` remains unchanged.
- PR #20 remains Draft until all gameplay and visual acceptance is complete.
- No Vercel deployment has been run.
