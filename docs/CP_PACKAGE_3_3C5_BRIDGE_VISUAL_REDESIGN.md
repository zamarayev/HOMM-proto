# Package 3.3C5 — Bridge Visual Redesign on Existing Game Map

## 1. Статус пакета
- **Статус:** `COMPLETED_LOCAL` (не опубликовано; без `git commit` и `git push`).
- **Репозиторий / ветка:** `zamarayev/HOMM-proto` / `main`.
- **Область работ:** непосредственно на существующей игровой карте; без создания отдельной демонстрационной карты и без `?bridgePreview=1`.

## 2. Проверенный базовый SHA
- **Фактический `HEAD` (GitHub API):** `2dd6ac0ab73db49b09c311aa0011277da214abb0` (`feat(render): fix bridge and shorewalk geometry and update SW to v31`).
- **Родительский commit:** `44199001e0afc15ffca9715d031f0b3e822867a2` (Package 3.3C3).
- **SW cache базы:** `homm-proto-v31` → `homm-proto-v32`.

## 3. Подтверждение наличия изменений Package 3.3C4
- В базе `2dd6ac0ab73db49b09c311aa0011277da214abb0` присутствуют и сохранены без изменений: `collectBridgeDecks(m, x0, y0, x1, y1, precomputedSegments)` (5175 симв., byte-identical), разделение на `bridge` и `shorewalk`, массив `planks` и классификация на `seeds = 1..100` (`271 bridge`, `853 shorewalk`).

## 4. Изменённые и добавленные файлы
- `src/render/adventure-view.js` — добавлены константа `BRIDGE_VISUAL_STYLE` и чистая экспортируемая функция `buildBridgeRenderGeometry(decks)`; цикл per-plank `save/translate/rotate/fillRect/strokeRect/restore` в `drawRoads()` заменён на батчевую послойную отрисовку.
- `sw.js` — `CACHE` поднят с `homm-proto-v31` до `homm-proto-v32` (`ASSETS` без изменений).
- `tests/bridge-visual.test.js` — новый файл с 6 комплексными тестами (`3.3C5-1..3.3C5-6`).
- `tests/bridge-geometry.test.js` — обновлён `3.3C4-6` (проверка разматывания `save/restore` через исключение в `stroke()` вместо удалённого `fillRect` и проверка `CACHE >= homm-proto-v31`).
- `tests/road-geometry.test.js` — обновлён `3.3C2-15` под батчевые `stroke`-вызовы `shorewalk` (`fillRect === 0` на `seed = 7`).
- `docs/CP_PACKAGE_3_3C5_BRIDGE_VISUAL_REDESIGN.md` — настоящий отчёт.
- `docs/CP_PROGRESS.md` — добавлена запись `Package 3.3C5`.

## 5. Визуальная реализация (`bridge` и `shorewalk`)
Отрисовка выполняется батчами (один `beginPath() + stroke()` на слой, без per-plank трансформаций и без двойной альфы внутри слоя):

- **`shorewalk`** (рисуется первым, визуально проще моста):
  1. Тень: `0.265 T`, `rgba(30, 19, 9, 0.16)`, `lineCap = 'round'`.
  2. Тонкая кромка: `0.245 T`, `#5e3f22`.
  3. Сплошной настил: `0.205 T`, `#9e7b51`.
  4. Мягкие поперечные швы: полуширина `0.096 T`, шаг `~0.165 T`, `lineCap = 'butt'`, `lineWidth = max(0.5, 0.012 T)`, `alpha = 0.16` (`T <= 28`) / `0.26` (`T > 28`). Без массивных боковых балок и крепежа.

- **`bridge`** (рисуется поверх `shorewalk`, многослойная цельная конструкция):
  1. Смещённая тень: `0.40 T`, `rgba(20, 12, 6, 0.26)`, сдвиг `(0.01 T, 0.035 T)`.
  2. Тёмное основание: `0.35 T`, `#3f2713`.
  3. Контур продольных дубовых балок: `0.325 T`, `#613c1d` (концентрично под полотном остаётся ровно `0.055 T` балки с каждой стороны).
  4. Сплошное деревянное полотно: `0.215 T`, `#9b7143`.
  5. Сдержанная вариация оттенков соседних досок: `tintLight` `rgba(176, 136, 86, 0.34)` и `tintDark` `rgba(116, 80, 44, 0.22)` (`0.205 T × 0.115 T`).
  6. Тонкие поперечные швы: полуширина `0.104 T`, шаг `~0.15 T`, `lineWidth = max(0.55, 0.014 T)`, `alpha = 0.24` (`T <= 28`) / `0.38` (`T <= 48`) / `0.46` (`T > 48`).
  7. Световой блик продольных балок (`T >= 42`): на `±0.135 T`, `rgba(125, 82, 44, 0.72)`, `lineWidth = max(0.6, 0.014 T)`.
  8. Шляпки крепежа (`T >= 56`): один общий `beginPath() + fill()`, радиус `0.013 T`, смещение `±0.088 T`, `rgba(42, 24, 10, 0.48)`.

На коллинеарных стыках (`180°`) пролёты и блики балок стыкуются с нулевым зазором, а на изгибах/развилках (`90°`, `135°`, `deg=3`, `deg=4`) отступ швов (`0.13 T`) и бликов (`0.16 T`) исключает перекрестия.

## 6. Проверка масштабов (`T = 24, 48, 72, 108`)

| Масштаб `T` | `bridge` тень / основание / балки / каждая балка / полотно (px) | `bridge` швы `w / alpha` | Блик балок (`T >= 42`) | Крепёж (`T >= 56`) | `shorewalk` тень / край / полотно (px) | `shorewalk` швы `w / alpha` |
|---:|---|---|---|---|---|---|
| 24 | 9.6 / 8.4 / 7.8 / 1.32 / 5.16 | 0.55 px / 0.24 | выкл. | выкл. | 6.36 / 5.88 / 4.92 | 0.50 px / 0.16 |
| 48 | 19.2 / 16.8 / 15.6 / 2.64 / 10.32 | 0.67 px / 0.38 | вкл. (0.67 px) | выкл. | 12.72 / 11.76 / 9.84 | 0.58 px / 0.26 |
| 72 | 28.8 / 25.2 / 23.4 / 3.96 / 15.48 | 1.01 px / 0.46 | вкл. (1.01 px) | вкл. (r=0.94 px) | 19.08 / 17.64 / 14.76 | 0.86 px / 0.26 |
| 108 | 43.2 / 37.8 / 35.1 / 5.94 / 23.22 | 1.51 px / 0.46 | вкл. (1.51 px) | вкл. (r=1.40 px) | 28.62 / 26.46 / 22.14 | 1.30 px / 0.26 |

## 7. Результаты тестов и сборки
- `node --check src/render/adventure-view.js sw.js tests/bridge-visual.test.js tests/bridge-geometry.test.js tests/road-geometry.test.js` — ОК.
- `npm test` — **`112/112` pass, `0` fail, `0` skipped** (`duration_ms = 2044.41 ms`).
- `npm run lint` — ОК.
- `npm run build` — ОК.
- Статистика `buildBridgeRenderGeometry` на `seeds = 1..100`: `bridge.spans = 271`, `bridge.seams = 2092`, `tintLight = 982`, `tintDark = 839`, `railHighlights = 542`, `nails = 3642`; `shorewalk.spans = 853`, `shorewalk.seams = 4303`; `0` NaN, `0` перекрестий швов.

## 8. Производительность (Node CPU mock, не браузер/GPU)
Методика: `AdventureView.prototype.drawRoads()` на полной карте при `T = 48`, `1 000` прогрев + `20 000` замеров, фиктивный Canvas2D-контекст с подсчётом вызовов (`ops`). Измеряет только JS-время и количество вызовов Canvas API, **не** включает GPU/растеризацию.

| Seed | `bridge / shorewalk` | `ops` C4 (BEFORE) | `ops` C5 (AFTER) | Δ `ops` | `avgMs` C4 (BEFORE) | `avgMs` C5 (AFTER) |
|---:|---|---:|---:|---:|---:|---:|
| 7 | 0 / 6 | 229 | 153 | -33.2% | 0.01805 ms | 0.02543 ms |
| 1 | 5 / 10 | 551 | 395 | -28.3% | 0.02763 ms | 0.04187 ms |
| 23 | 3 / 12 | 633 | 391 | -38.2% | 0.02928 ms | 0.04506 ms |
| 3 | 3 / 15 | 623 | 403 | -35.3% | 0.02789 ms | 0.04825 ms |

Количество Canvas-операций снижено на `28.3%–38.2%` за счёт отказа от per-plank `save/translate/rotate/fillRect/strokeRect/restore`. Абсолютное JS-время в Node CPU mock выросло на `+0.007..+0.020 ms` (из-за выделения `Map` и массивов в `buildBridgeRenderGeometry` на каждом кадре), что составляет `< 0.3%` бюджета кадра `16.67 ms` при 60 fps.

## 9. Неизменность запрещённых компонентов
Сверено по SHA-256 с базой `2dd6ac0ab73db49b09c311aa0011277da214abb0`: `src/data/mapgen.js`, `src/data/terrain.js`, `src/core/pathfinding.js`, `src/rules/formulas.js`, `src/core/save.js` (`SAVE_VERSION = 4`), `src/core/combat.js`, `src/render/scale-config.js`, `src/render/sprites.js`, `src/render/assets.js`, `src/render/combat-view.js`, `src/main.js`, `server.js`, `index.html`, `package.json` — **0 расхождений**. Тела функций `collectRoadSegments`, `collectRoadPlazas`, `collectBridgeDecks`, `computeDualVertexShore`, `buildCellWaterLandClip`, `drawTerrainLayersHelper`, `computeWaterWaveStrokes` в `src/render/adventure-view.js` байт-в-байт идентичны базе. Код `?bridgePreview` и showcase-карт отсутствует.

## 10. Ограничения и непроверенные моменты
- В среде отсутствуют Chromium/Playwright, мобильное устройство и локальный `.git`: реальная визуальная проверка в браузере, проверка на мобильном экране и GPU-профилирование **не выполнялись**.
- Не проверено визуально наложение скруглённых торцов `lineCap = 'round'` на реальном DPI экрана при `T = 24..108` и контраст мостов поверх светлой/тёмной воды.
