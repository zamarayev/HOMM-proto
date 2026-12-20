# Package 3.3C6 — Modular Bridge Tile Rendering

## Статус
`COMPLETED_LOCAL` (не закоммичено и не запушено; `NOT COMMITTED / NOT PUSHED`).

## База
- Репозиторий: `zamarayev/HOMM-proto`, ветка `main`.
- Фактический GitHub HEAD до правок: `ae7ce5bbe01482ba94e72bf36e8c1027f7299a0b` (`fix(render): improve shorewalk styling and bump cache to v34`, SW `homm-proto-v34`).
- Локальная директория `.git` отсутствует, поэтому локальный HEAD/diff/status недоступны.

## Созданные графические ассеты
- `public/assets/atlas/bridges.png` — `640×128`, PNG32 RGBA (`bitDepth=8`, `colorType=6`), `85 339` байт (~`83.3 KB`), `alpha_min=0`, `alpha_max=1`, `residual_magenta_px=0`.
- `public/assets/atlas/bridges.json` — `694` байт, `width: 640`, `height: 128`, `tileWidth: 128`, `tileHeight: 128`, `frameCount: 5`.
- Временные исходные JPG (`src/assets/images/bridge_*.jpg`, ~3.1 MB) удалены до сборки `dist/`.

| Индекс | Ключ (`ASSET_MAP`) | Координаты в атласе | Назначение |
| --- | --- | --- | --- |
| 0 | `bridge.straight_mid` | `(0, 0, 128, 128)` | Прямой пролёт `0°`/`90°` (`bbox=128×64+0+32`) |
| 1 | `bridge.straight_end` | `(128, 0, 128, 128)` | Береговая опора с крыльями (`bbox=92×64+0+32`, 0-px совпадение левой кромки с `straight_mid`) |
| 2 | `bridge.diagonal` | `(256, 0, 128, 128)` | Диагональный пролёт `±45°` (исходный `-45°`, `len_u=114.6px`, `thick_n=67.9px`) |
| 3 | `bridge.corner_90` | `(384, 0, 128, 128)` | Синтетический скруглённый угол `90°` (`anchorX=93/128`, `anchorY=36.5/128`) |
| 4 | `bridge.junction_hub` | `(512, 0, 128, 128)` | Восьмиугольный деревянный узел с железными скобами для `135°` и `deg>=3` |

## Изменённые файлы
- `public/assets/atlas/bridges.png` (новый)
- `public/assets/atlas/bridges.json` (новый)
- `src/data/assetMap.js` — экспорт `BRIDGE_ATLAS`, `BRIDGE_ATLAS_SIZE`, `BRIDGE_ATLAS_KEYS` и регистрация 5 кадров `bridge.*` в `ASSET_MAP`.
- `src/render/assets.js` — добавлены `prepareBridgeAtlasFrame()` (переиспользует кэш `getAtlas('bridges')`, без создания `Image`/`Canvas` в draw-цикле) и `getBridgeAtlasStatus()`.
- `src/render/adventure-view.js` — экспорт `BRIDGE_TILE_STYLE` и чистой функции `selectBridgeTilePlan(decks)`, интеграция модульной отрисовки в `drawRoads(..., bridgeCtx)` с `try/finally` для `save/restore` и fallback на прежний батчевый Canvas2D-рендер моста при `!bridgeCtx.ready`.
- `sw.js` — добавлены `'./assets/atlas/bridges.png'` и `'./assets/atlas/bridges.json'` в `ASSETS`, `CACHE` поднят до `homm-proto-v35`.
- `tests/bridge-tiles.test.js` (новый, 12 тестов).
- `tests/bridge-visual.test.js` — ослаблены проверки точного имени `homm-proto-v34` → `>= v34` и точной подстроки вызова `this.drawRoads(...)` (поддержка опционального `bridgeCtx`).
- `docs/CP_PACKAGE_3_3C6_MODULAR_BRIDGE_TILES.md`, `docs/CP_PROGRESS.md`.

## Логика выбора и отрисовки тайлов
1. Обычные дороги (`traceRoadGraph()`, `#b99d6c`, `0.21 T`) и упрощённый `shorewalk` (из C5.1 Trace Fix) **не изменены**.
2. Классификация C4 (`collectBridgeDecks`) **не изменена**: по `seeds = 1..100` точно `271 bridge` и `853 shorewalk` (`210` концов, `0` углов `90°`, `114` узлов `junction_hub`: `110` поворотов `135°` + `4` развилки `deg=3`).
3. Для `kind === 'bridge'`:
   - `bridgeCtx` готовится 1 раз на кадр в `AdventureView.render()` (или fallback при `!ready`).
   - Под всеми пролётами рисуется 1 батчевая мягкая тень на воде (`rgba(14, 9, 4, 0.32)`, `0.46 T`, сдвиг `0.012/0.035 T`).
   - Затем порядок слоёв: `spans` (`straight_mid` / `diagonal`, ширина ровно `0.44 T`) → `endpoints` (`straight_end`, сдвиг `-0.02 T` для бесшовного нахлёста к берегу) → `junctions` (`corner_90` для `90°`, `junction_hub` для `135°` и `deg>=3`).
   - `bridge.diagonal` выравнивается аффинным преобразованием (`rotate(angle) → scale(len/diagNormLen, 0.44/diagNormThick) → rotate(+π/4)`), что сохраняет строгую ортогональность досок и точную ширину `0.44 T` на всей длине `√2 T`.

## Проверки и бенчмарк (Node CPU mock, НЕ браузер/GPU)
- `node --check` всех изменённых файлов — OK.
- `npm test` — `124/124` PASS.
- `npm run lint`, `npm run build` — OK (`dist/` = `8.0M`, `dist/assets/atlas/bridges.png` = `85 339` байт).
- Node CPU mock (`drawRoads()`, `T=48`, `20 000` вызовов после `1 000` прогрева):
  - `seed=7` (`0 bridge`): `0.02168 ms`, `ops=149`, `stroke=8`, `drawImage=0` (без изменений).
  - `seed=1` (`5 bridge`): `0.03523 ms` (`modular_ready`: `ops=260`, `stroke=9`, `drawImage=10`, `transform=21`) vs `0.03296 ms` (`fallback`: `ops=351`, `stroke=18`, `drawImage=0`).
  - `seed=23` (`3 bridge`): `0.03951 ms` (`modular_ready`: `ops=280`, `stroke=9`, `drawImage=6`, `transform=15`) vs `0.03185 ms` (`fallback`: `ops=345`, `stroke=18`, `drawImage=0`).
  - `seed=3` (`3 bridge`): `0.04045 ms` (`modular_ready`: `ops=314`, `stroke=9`, `drawImage=7`, `transform=14`) vs `0.03687 ms` (`fallback`: `ops=361`, `stroke=18`, `drawImage=0`).

## Проверка визуала и ограничения
- Проведены статические визуальные проверки через `view_file` по `public/assets/atlas/bridges.png` и ImageMagick-композитам (с точным `AffineProjection`) для `seed=1`, `seed=3`, `seed=23`, синтетических `90°` и `deg=3` поверх реального водного тайла `terrain_expansion.png`.
- **Не проверено в реальном браузере и на мобильном устройстве** (Chromium/Playwright и устройство недоступны); реальный Canvas2D-рендеринг, загрузка `bridges.png` по сети и офлайн-поведение Service Worker требуют проверки владельцем.
- На карте по умолчанию `seed=7` по-прежнему `0 bridge` и `6 shorewalk`, поэтому новые модульные мосты видны только на картах с `bridge` (например, `seed=1`, `seed=3`, `seed=23`).
