# Package 3.3C7 — Complete Road, Bridge & Shorewalk Tile Set Redesign

- **Status**: `PUBLISHED` (included in `main` at commit `7ae620a03408a7b55e2c8c874fae01d95e00f7bf`)
- **Repository / Branch**: `zamarayev/HOMM-proto` (`main`)
- **Base commit**: `dcab6118734ca3e8d21368d369c69cf1a5be762a` (`feat(render): redesign road, shorewalk, and bridge visuals`, SW `homm-proto-v37`).
- **Published commit**: `7ae620a03408a7b55e2c8c874fae01d95e00f7bf` (`feat(assets): add road and shorewalk tile atlases`, SW `homm-proto-v38`).
- **Service Worker Cache**: `homm-proto-v38`
- **Real Browser / Mobile Visual Acceptance**: `NOT PERFORMED` (`chromium` / `google-chrome` / `playwright` are not installed in this environment)

## 1. Root Cause Analysis

Measured segment distribution across `seeds = 1..100`:
- `plain` roads: `2905` (`72.1%`)
- `shorewalk`: `853` (`21.2%`)
- `bridge`: `271` (`6.7%`)
- On default `seed = 7`: `39` total segments (`33` plain, `6` shorewalk, `0` bridge).

Prior to C7, only `bridge` segments used a raster atlas (`public/assets/atlas/bridges.png`). Over `93.3%` of all road segments (`100%` on `seed = 7`) remained Canvas2D vector strokes, which caused roads and shorewalks to still read as flat strips rather than cohesive game-world tile sets.

## 2. Graphic Tile Set Architecture

Three cohesive PNG32 RGBA top-down atlases (128×128 px per frame, 0 residual magenta pixels):

| Atlas | Size | Bytes | Frames | SHA-256 |
| --- | --- | ---: | ---: | --- |
| `public/assets/atlas/roads.png` | `1024×128` | `131,562` | 8 | `9cd3380726a32c1b9423e50f5de129bd3409993e77ddfcbc35e79b16db397c7d` |
| `public/assets/atlas/roads.json` | — | `1,024` | 8 | `628d2bd804afc22f980b6298ddeb5c17d798d7d9f112acd9ff19d2f2c7b5e648` |
| `public/assets/atlas/shorewalks.png` | `896×128` | `92,237` | 7 | `5586990e9bd2a64323953d6ffb2905c4d358ddf1da96a6daaff905f598249ace` |
| `public/assets/atlas/shorewalks.json` | — | `944` | 7 | `b6ec4d990b37a1124186680ed6e7097949ccf8ad9ac40f2b52ff26ffefcf2b54` |
| `public/assets/atlas/bridges.png` (untouched) | `640×128` | `85,339` | 5 | `7dd44d99559ea0c2991bf397e0d416691947d0bc52924ece633e109d63bfbf02` |
| `public/assets/atlas/bridges.json` (untouched) | — | `694` | 5 | `681a211368802771e949da3f1baf8419a88b9150dde7078aa4f31f9c4fe7728f` |

- **`roads.png`** frames: `road.straight_mid`, `road.diagonal`, `road.corner_90`, `road.corner_diag`, `road.t_junction`, `road.crossroads`, `road.dead_end`, `road.bridge_join`.
- **`shorewalks.png`** frames: `shorewalk.straight_mid`, `shorewalk.diagonal`, `shorewalk.corner_90`, `shorewalk.junction_hub`, `shorewalk.dead_end`, `shorewalk.road_join`, `shorewalk.bridge_join`.
- **`bridges.png`** frames (preserved untouched): `bridge.straight_mid`, `bridge.straight_end`, `bridge.diagonal`, `bridge.corner_90`, `bridge.junction_hub`.

Raw intermediate source JPGs (`src/assets/images/`) were removed after atlas packing so `dist/` contains no extra raw assets.

## 3. Code Changes

- `src/data/assetMap.js`: registered all `road.*` (8) and `shorewalk.*` (7) frames and exported `ROAD_ATLAS*` / `SHOREWALK_ATLAS*` metadata.
- `src/render/assets.js`: added `getRoadAtlasStatus()`, `prepareRoadAtlasFrame()`, `getShorewalkAtlasStatus()`, `prepareShorewalkAtlasFrame()` reusing `getAtlas()` cache and the zero-allocation `NOT_READY_TILE_FRAME` singleton.
- `src/render/adventure-view.js`:
  - Added pure planners `selectRoadTilePlan(segments, decks, plazaCells)` and `selectShorewalkTilePlan(decks, segments)` with exported style constants `ROAD_TILE_STYLE` and `SHOREWALK_TILE_STYLE`.
  - Updated `drawRoads(c, m, x0, y0, x1, y1, T, cam, bridgeCtx, roadCtx, shorewalkCtx)` to render all three layers from raster tile atlases when ready, while preserving the complete C6.2/C5.1 Canvas2D fallback when any atlas is `!ready` or fails.
  - Kept `save()`/`restore()` strictly balanced via `try/finally` around every `drawFrame()`.
  - Extended `_lastBridgeDiagStats` non-breakingly with `roadSegments`, `roadUsedModular`, `roadDrawSuccess`, `roadTileCounts`, `shorewalkUsedModular`, `shorewalkDrawSuccess`, `shorewalkTileCounts`.
  - Updated `AdventureView.draw()` to pass `bridgeCtx`, `roadCtx`, `shorewalkCtx` into `drawRoads()`.
- `src/render/bridge-test-map.js`: updated `#bridge-test-panel` to display status (`READY/LOADING/FAILED`) and `drawFrame` counts for all three atlases (`B`, `R`, `SW`).
- `sw.js`: bumped `CACHE` from `homm-proto-v37` to `homm-proto-v38` and added `roads.png`, `roads.json`, `shorewalks.png`, `shorewalks.json` to `ASSETS` (diagnostic map remains excluded).
- `tests/bridge-tiles.test.js`: updated the `drawRoads(...)` call-signature substring assertion for the new `roadCtx` and `shorewalkCtx` arguments.
- `tests/c7-tileset.test.js`: added 6 tests covering PNG32 RGBA headers/metadata/`ASSET_MAP`, all 8 road tile cases & rotations, all 7 shorewalk tile cases, modular rendering / fallback / error `save/restore` balance, `seeds=1..100` stability (`271/853/2905` preserved), and SW `homm-proto-v38` precache integrity.
- `scripts/build-road-shorewalk-atlases.mjs`: deterministic offline atlas packer (not bundled into `dist/`).

## 4. Verification Results

- `node --check`: OK on all modified JS files.
- `npm test`: **139/139 PASS** (`0` failures).
- `npm run lint`: PASS.
- `npm run build`: PASS (`dist/src/assets` verified absent).
- HTTP smoke check on running server (`127.0.0.1:3000`):
  - `/assets/atlas/roads.png` → `HTTP 200`
  - `/assets/atlas/roads.json` → `HTTP 200`
  - `/assets/atlas/shorewalks.png` → `HTTP 200`
  - `/assets/atlas/shorewalks.json` → `HTTP 200`
  - `/assets/atlas/bridges.png` → `HTTP 200`
  - `/assets/atlas/bridges.json` → `HTTP 200`
  - `/?bridgeTest=1` → `HTTP 200`
- Node CPU mock benchmark (`drawRoads`, `T=48`, `20,000` iters after `1,000` warmup; **NOT** real browser/GPU):
  - `seed=7`: `modular = 54.82 us/call`, `fallback = 42.91 us/call` (`1.28x`)
  - `seed=1`: `modular = 66.17 us/call`, `fallback = 69.94 us/call` (`0.95x`)
  - `seed=23`: `modular = 64.88 us/call`, `fallback = 79.53 us/call` (`0.82x`)
  - `seed=3`: `modular = 73.87 us/call`, `fallback = 101.30 us/call` (`0.73x`)

## 5. Protected Files Integrity (SHA-256 Unchanged)

- `src/data/mapgen.js`: `c81e0ab0bee4c3d8230941790c7524c954cdead495d373bf983b63b1589b18d2`
- `src/core/save.js`: `1c73ab50aba0177a0b92b76de9a2f675d231e4397ea49b53cea3865bfaab0071`
- `src/core/pathfinding.js`: `ca176242409d7ec5d8e2bdc6ef23ce69f591186c74d73f4e572370d111324e6e`
- `src/rules/formulas.js`: `2bc5bcbdcf7dc9841e3b5200d3ece6a3cc7805a4f8dbc6d87d1e0c416a07d674`
- `src/core/combat.js`: `3fb1b2f9170ec9697056bda31c20d8783e84154d81b06f28ca99b242c1228c84`
- `src/render/combat-view.js`: `19f8bd0a84c68be8818dfa3e774ae373e47c34717559b1ae690c8cbe43f507d9`
- `src/render/scale-config.js`: `81c65c86fd266a9a9a5f57e7663d950172dd386272f90e14bef979aa4fbc72a4`
- `src/render/sprites.js`: `32297bf76a039117d7b59e2ee8beb10723a475fb9fd528f78d49dfe326779e9e`
- `public/assets/atlas/bridges.png`: `7dd44d99559ea0c2991bf397e0d416691947d0bc52924ece633e109d63bfbf02`
- `public/assets/atlas/bridges.json`: `681a211368802771e949da3f1baf8419a88b9150dde7078aa4f31f9c4fe7728f`

## 6. Pending Owner Action

- Commit and push changes to `zamarayev/HOMM-proto` (`main`) externally (local `.git` is absent).
- Perform real desktop & mobile browser visual inspection on both the standard map (`seed=7` and a map with bridges such as `seed=1` / `seed=23`) and `/?bridgeTest=1`.
