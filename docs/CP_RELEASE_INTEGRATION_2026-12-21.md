# HOMM-proto — Release Integration 2026-12-21

## Status

`NEEDS_REVIEW` — consolidated integration branch is built and passes GitHub Actions. This is not a Production release.

- Repository: `zamarayev/HOMM-proto`
- Base: `main` at `5f2ebbe63192a1be3810ccf2c6f98ac16fd37ef6`
- Integration/test branch: `release/2026-12-21-mainline`
- Verified HEAD: `0f4cc57e34450a09ca75f13ecf1bff3e6d447d7a`
- GitHub Actions run: https://github.com/zamarayev/HOMM-proto/actions/runs/50768088118

## Integrated packages

1. **P0.1 — Army stack HP preservation**
   - Added pure aggregate-HP operations for stack merge/split.
   - Updated hero army UI to use them.
   - Added 11 focused tests.

2. **P0.2 — Bounded end-day cycle**
   - Validates player array and current-player indices.
   - Bounds the cycle and detects non-advancing turns.
   - Preserves synchronous API and adds awaited animated cycle for visible AI turns.

3. **P0.3B / P0.3B.3 — AI and character identities**
   - Adds AI player/faction Duskhold and its creature/building roster.
   - Adds visible AI movement and tactical battle handoff for neutral encounters.
   - Restores player hero Настенька under legacy ID `h2-demo-nastenka`.
   - Adds separate AI hero Варгард under ID `h3-demo-vargard`.
   - Updates ownership migration without overwriting progressed saves.

4. **Package 3.4 — Shoreline polish**
   - Adds deterministic sparse foam marks on the water side of the shoreline.
   - Updates shoreline tests and Service Worker cache to `homm-proto-v45`.

5. **Regression suite**
   - Canvas test doubles now expose `closePath()`.
   - AI identity and save-ownership tests match the P0.3B.3 behavior.
   - Road-turn and road-detail assertions match the current connected renderer and faceted-stone implementation.

## Validation

GitHub Actions run `50768088118` on the exact verified HEAD:

- `npm test`: **195 passed / 0 failed**
- `npm run lint`: **PASS**
- `npm run build`: **PASS**

This confirms automated checks only. It does not establish browser rendering, mobile layout, frame-time performance, or visual acceptance.

## Protected areas and compatibility

- `SAVE_VERSION = 4`; no save schema migration.
- No change to A*, pathfinding costs, combat formulas, road movement cost, or logical grid size.
- `src/data/mapgen.js` is touched only for the demo hero start position, demo hero constructors, and demo identity/ownership migration. The procedural `createDemoMap()` algorithm, terrain/road generation, and map geometry were not changed.
- No backend, cloud sync, auth, or payment system added.

## Known incomplete gameplay

Town entry currently changes town ownership through `visitTile()`. There is no complete enemy-town garrison, siege, or defensive battle system. Do not describe castle capture as fully implemented. This needs a separate design/implementation package before claiming full HOMM-style town capture.

## Release and deployment

- `main` remains unchanged at the time of this report.
- No Vercel Preview or Production deployment was created.
- The integration branch is the only active test target for this release.
- Old feature branches/closed PRs are retained as historical sources; no new per-package branches are to be created.

## Next gates

1. Browser/mobile visual acceptance of map, roads, bridges, shoreline foam, character/faction colors, AI movement, and tactical battle handoff.
2. Owner decision and implementation for garrison/siege/town capture.
3. Final review of save compatibility and PWA update behavior.
4. One integration PR into `main`, then one Production deployment.


## P0.4 validation update
- GitHub Actions run `50770665644`: 208/208 tests PASS, lint PASS, build PASS.
- P0.4 is included in PR #20 on `release/2026-12-21-mainline`.
- No Production merge or Vercel deployment has occurred.
