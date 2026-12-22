# HISTORICAL AUDIT — NOT CURRENT IMPLEMENTATION GUIDANCE

> This audit describes the repository at base commit `9c478e1fb83f420d85ec741e046bcb83dfb34dc2`. It is preserved as historical evidence only. Re-audit the current `develop` code before making implementation decisions. Status remains `NEEDS_OWNER_DECISION`; no implementation approval is implied.

# P0.3 — Player Ownership & AI Turn Audit

## Status
`NEEDS_OWNER_DECISION` — audit only. No game source, ownership values, save data, or gameplay behavior changed. No merge to `main`.

## Audit base
- Repository: `zamarayev/HOMM-proto`
- Base branch: `main`
- Verified base HEAD: `9c478e1fb83f420d85ec741e046bcb83dfb34dc2`
- Audit branch: `audit/p0-3-player-ownership`

## Executive finding
The current project has a two-player data structure (`Игрок` id 0 and `ИИ` id 1), but it does not currently implement a functioning second-side AI. The second demo hero and second demo town are both assigned to owner 0, so all four starting demo entities belong to the human player. The UI and action handlers are also largely hard-wired to player 0.

Changing only the two owner values to 1 would not implement AI. It would make those entities visible as non-player entities, but most player controls would stop exposing/selecting them, and no AI turn logic would move or manage them.

## Confirmed findings

### P0.3-A — Demo ownership is currently all player 0
File: `src/main.js`
- `newGame()` creates player 0 (`isAI: false`) and player 1 (`isAI: true`).
- The initial hero `Орин` and town `Старый Брод` use the default owner 0.
- `createDemoHero2()` creates `Настенька` with explicit `owner: 0`.
- `createDemoTown2()` creates `Лазурный Шпиль` with explicit `owner: 0`.
- Therefore the initial state has two heroes and two towns, all owned by player 0; player 1 starts with no hero or town.

File: `src/data/mapgen.js`
- Lines around `createDemoHero2()` and `createDemoTown2()` explicitly set owner 0.
- `ensureDemoCpB1Entities()` creates missing entities using those factories.
- If an entity already exists in a save, the function preserves its existing owner; it does not normalize ownership. Thus changing factory defaults alone would not migrate existing saved entities.

### P0.3-B — The UI only exposes player-0 heroes and towns
File: `src/main.js`
- `playerHeroes()` filters `state.heroes` by `owner === 0`.
- `playerTowns()` filters `state.towns` by `owner === 0`.
- Hero and town navigation cycles only those filtered lists.
- Map tap selection uses those same filtered lists. A hero or town owned by player 1 can be drawn, but is not selectable through the normal player navigation/tap path.
- `hero()` falls back to `state.heroes[0]`; it is not a current-player resolver.
- `activeTown()` also resolves only player-0 towns.

File: `src/render/adventure-view.js`
- The renderer draws every hero in `state.heroes` and uses owner-based flag colors (owner 0 red, positive owner blue). Rendering an entity does not make it controllable.

### P0.3-C — Economy and town actions are hard-wired to player 0
File: `src/main.js`
- `player0()` returns `state.players[0]`.
- HUD resources are always read from player 0.
- Town build and recruitment callbacks pass `player0()`, regardless of the selected town's owner.
- Recruitment hero lookup is constrained to the town owner, but the resource account passed to recruitment is still player 0.
- This would become incorrect as soon as player-1 towns become actionable.

File: `src/render/town-view.js`
- Town display resolves the displayed treasury by `town.owner`, so the displayed account can differ from the account used by the main action callbacks. This is a UI/action consistency risk if non-player towns are made interactive.

Files: `src/core/town.js`, `src/core/turn-system.js`
- Core town functions accept a player/resource pool explicitly and can operate on a supplied player.
- Daily income is calculated per player ID from owned towns and mines. These are useful foundations; the current main UI wiring does not consistently use them.

### P0.3-D — There is no actual AI turn implementation
Files: `src/core/turn-system.js`, `src/core/adventure.js`, `src/main.js`
- `endTurn()` advances the player index and performs day rollover after the last player.
- The current `endDayCycle()` on the audited main base loops through turns until currentPlayer returns to 0; its comment explicitly says the AI currently skips its turn.
- No AI decision module or AI action/strategy loop exists in the audited source tree.
- `isAI: true` is currently a player marker, not evidence of implemented AI behavior.
- There is no turn-ownership gate around the human adventure-map interactions. This is masked by the current synchronous end-day cycle, which immediately advances through the AI slot and returns to player 0.

### P0.3-E — Town capture is immediate and has no garrison/defense phase
File: `src/core/adventure.js`
- `visitTile()` changes a town's owner to the visiting hero's owner as soon as the hero reaches its tile, then emits `enter_town`.
- No garrison, siege, defender, or AI response is checked in this path.
- This may be acceptable for a prototype, but it is not equivalent to HOMM-style defended town capture and should not be silently changed as part of ownership wiring.

### P0.3-F — Existing saves need an explicit compatibility policy
File: `src/data/mapgen.js`
- `ensureDemoCpB1Entities()` adds missing demo entities but preserves owner values on existing entities.
- `SAVE_VERSION = 4` is outside this audit and must remain unchanged unless the owner explicitly authorizes a save migration.
- If the intended ownership of `Настенька` / `Лазурный Шпиль` changes, a factory-only edit will affect new games and missing-entity repair, but not existing saves that already contain those entities.

## Scope and regression risk
No changes were made to:
- `SAVE_VERSION` or save format;
- map generation, coordinates, terrain, roads, pathfinding, movement, combat, rendering, or turn rules;
- current owner values in new-game factories or existing saves;
- player resources or AI behavior.

No ownership/AI-specific test file was found in the audited test inventory. Existing tests cover combat, formulas, pathfinding, rendering, geometry, and prior package behavior, but do not establish multi-player ownership/UI/AI correctness.

## Decision required before implementation

The code supports multiple possible product intentions. These are not interchangeable:

1. **Two human-side demo entities:** Keep `Настенька` and `Лазурный Шпиль` owned by player 0. Treat player 1 as a placeholder only; do not advertise an active AI opponent.
2. **A real opponent placeholder (ownership only):** Assign the second hero and second town to player 1, but first implement/define visibility, selection, player-specific economy, turn ownership, and save compatibility. This still does not create AI behavior.
3. **Playable AI opponent:** Define the minimum AI turn responsibilities (hero movement/target selection, town economy/build/recruit, end-turn behavior, and handling when no valid action exists), then implement in a separate package after the ownership model is agreed.

Recommended safe sequence after the owner decision:
- P0.3.1: define owner/player lookup contract and UI behavior; add focused tests; no AI decisions yet.
- P0.3.2: wire all player-facing actions and resources to the active human player/owned entity; preserve current single-human behavior.
- P0.3.3: only if requested, implement a bounded, deterministic minimum AI turn.
- Save compatibility: preserve version 4 unless a separately approved migration is necessary. Do not silently rewrite owners in loaded saves.

## Final status
`NEEDS_OWNER_DECISION`. Audit complete; implementation intentionally not started.
