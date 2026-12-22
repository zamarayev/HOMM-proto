# Architecture Overview

This document records high-level boundaries and contracts. It is not a substitute for code inspection when changing a specific subsystem.

## Application shape
- Browser-based local PWA with offline-first behavior.
- Game state and persistence remain local; current project scope has no remote backend or cloud synchronization.
- Adventure-map rendering, tactical combat, town management, core game rules, data registries and tests are separate concerns.

## Known code areas
- `src/core/`: gameplay rules and state transitions (including town and AI logic).
- `src/data/`: declarative registries and definitions (including factions, creatures and assets).
- `src/render/`: presentation and interaction views (including adventure, town and combat views).
- `tests/`: automated regression coverage.
- `public/assets/`: runtime assets.
- `sw.js`: service-worker caching/offline asset behavior.
- `docs/`: contracts, decisions, roadmap and verification history.

## Dependency and change rules
- UI should call shared core rules rather than reimplementing business/gameplay eligibility.
- Data registries should be validated; unknown IDs or missing required definitions must not silently fall back to an unrelated faction or content source.
- Complex unique behavior belongs in code modules and is referenced from data through stable handler IDs.
- Rendering detail must not mutate logical map coordinates or gameplay rules.
- Persistence changes require explicit migration design and tests; preserve `SAVE_VERSION = 4` unless approved.
- Changes to protected map/movement/combat contracts require a dedicated task and explicit owner agreement.

## Verification expectations
For code changes, run the narrow relevant tests first, then the full test suite, lint and production build when feasible. Inspect CI on the final commit. Browser/mobile visual checks are required for user-facing rendering changes and must be reported separately from automated tests.
