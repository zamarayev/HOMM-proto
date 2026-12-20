# Package 3.3C5.1 — Bridge Visual Rendering Trace & Targeted Fix

## 1. Статус пакета
- **Статус:** `COMPLETED_LOCAL` (не опубликовано; без `git commit` и `git push`).
- **Репозиторий / ветка:** `zamarayev/HOMM-proto` / `main`.

## 2. Фактический базовый HEAD и состояние Git
- **Ожидаемый в задании SHA (C4):** `2dd6ac0ab73db49b09c311aa0011277da214abb0`.
- **Фактический `HEAD` (GitHub API):** `314887910f091ad0b98a0d48824a6d65ab5a4d78` (`feat(render): refine bridge visual style and update cache version`, SW `homm-proto-v33`).
- **Предыдущие коммиты:** `0c9b509c78b133cf1a350ce1dc4171c268444936` (опубликованный C5, SW `homm-proto-v32`), `2dd6ac0ab73db49b09c311aa0011277da214abb0` (C4, SW `homm-proto-v31`).
- **Локальное рабочее дерево:** `.git` отсутствует; ветки не переключались, `reset`/`rebase`/`commit`/`push` не выполнялись.
- **Совместимость:** `31488791` уже включает полную переработку геометрии `bridge` из предыдущего прохода C5.1; текущее исправление минимально дополняет его по результатам трассировки обычной стартовой карты.

## 3. Диагноз проблемы C5 (фактическая установленная причина)
**Две подтверждённые кодом причины**, почему на реальной карте изменения C5 почти не читались:
1. **Главная причина — стартовая игровая карта вообще не содержит ни одного `bridge`-сегмента.**
   - `src/main.js:56` вызывает `createDemoMap()` без аргумента.
   - `src/data/mapgen.js:44` задаёт `seed = 7` по умолчанию (`export function createDemoMap(seed = 7)`).
   - На `createDemoMap(7)` классификация C4 (`collectBridgeDecks`) возвращает **`0 bridge` и `6 shorewalk`**. Все 6 прибрежных сегментов (`(13,10)→(14,10) [end]`, `(14,10)→(14,11) [start]`, `(15,11)→(16,12) [end]`, `(16,12)→(17,12) [full]`, `(17,12)→(18,13) [full]`, `(18,13)→(19,13) [start]`) идут вдоль берега озера, но не пересекают воду с двух сторон.
   - Следовательно, **ни одна** команда отрисовки капитального `bridge` (ни в C5 `0c9b509c`, ни в C5.1 `31488791`) не выполнялась на обычной стартовой карте (`geom.bridge.spans.length === 0`).
   - По выборке `seeds = 1..100`: `70` карт содержат `bridge`, `25` — только `shorewalk` (включая `seed = 7`), `5` — ни того, ни другого.
2. **Вторая причина — `shorewalk` прятался внутри обычной дороги.**
   - Обычная дорога: тень `0.34 T` (`16.32 px`), край `0.26 T` (`12.48 px`), полотно `0.21 T` (`10.08 px`, `#b99d6c`).
   - В опубликованном C5 (`0c9b509c`) **`shorewalk`** имел ширины `0.265 / 0.245 / 0.205 T` (`12.72 / 11.76 / 9.84 px`) — **меньше обычной дороги на каждом слое**, оставляя поверх дороги лишь поперечные швы `0.58 px` (`alpha = 0.26`).
   - В `31488791` **`shorewalk`** (`0.29 / 0.26 / 0.22 T`, `#b08e61`) всё ещё оставался внутри тени дороги (`0.34 T`), совпадал с её краем (`0.26 T`), а RGB-дистанция настила от дороги `#b99d6c` упала с `51.1` до **`20.7`**.
3. **Почему unit-тесты C5 проходили:** тесты `3.3C5-1..3.3C5-5` проверяли `bridge` на синтетических картах `makeMap(...)`, а тест `3.3C5-6` явно проверял, что на `seed = 7` `bridge.spans.length === 0`.

## 4. Проверка runtime-цепочки и Service Worker
- Порядок в `AdventureView`: `drawTerrainTile` → `drawShorelines` → `drawTacticalGrid` → `drawRoads` (`line 2773`) → `m.objects` (поверх `(18,13)` на `seed=7` лежит только `monster`). Повторной отрисовки дороги поверх моста нет; `globalAlpha` и `globalCompositeOperation` не нарушены; `save`/`restore` сбалансированы (`1/1`); `transform = 0`.
- На `seed = 1` (где есть `5` настоящих `bridge`) `drawRoads()` реально вызывает все 10 `bridge`-слоёв (`18` `stroke()` всего: 4 дороги + 4 `shorewalk` + 10 `bridge`).
- `dist/src/render/adventure-view.js` совпадает с `src/render/adventure-view.js`.
- `sw.js` содержит `./src/render/adventure-view.js` в `ASSETS`, вызывает `skipWaiting()` и `clients.claim()`. Поднят с `homm-proto-v33` до `homm-proto-v34`. *(Примечание: `sw.js` работает по схеме cache-first без явного `registration.update()`, поэтому уже открытая вкладка мобильного браузера может показывать старую версию до полной перезагрузки/активации SW — это дополнительный риск, но не основная установленная причина.)*

## 5. Что именно исправлено
Сохранив без изменений всю уже усиленную архитектуру капитального `bridge` из `31488791` (`0.54 / 0.48 / 0.43 / 0.31 / 0.29 T`, блики балок на всех масштабах, болты на балках при `T >= 56`), выполнена точечная корректировка `shorewalk` — единственного деревянного перехода на стартовой карте `seed = 7`:
- `shadowWidth`: `0.29 → 0.37 T` (`rgba(24, 16, 8, 0.22)`) — выходит за тень обычной дороги `0.34 T`.
- `baseWidth`: `0.26 → 0.33 T` (`#634124`, `+26.9%` к краю дороги `0.26 T`, оставляет аккуратные деревянные кромки `0.04 T`).
- `deckWidth`: `0.22 → 0.25 T` (`#9f7749`, RGB-дистанция от дороги `#b99d6c` выросла с **`20.7` до `57.8`**; `contrast = 1.56`).
- `seamStep`: `0.22 → 0.20 T`, `seamHalfWidth`: `0.098 → 0.118 T`, `seamBendPad`: `0.14 → 0.15 T`, `alpha`: `0.14` (`T <= 28`) / `0.21` (`T > 28`), `rgba(50, 30, 14, alpha)` (`swDeck / swBase = 2.25` > `swDeck / swSeam48 = 1.32`).
- Иерархия трёх объектов сохранена: **дорога (`0.34 / 0.26 / 0.21 T`) < `shorewalk` (`0.37 / 0.33 / 0.25 T`, без паза/балок/бликов/болтов) < `bridge` (`0.54 / 0.48 / 0.43 / 0.31 / 0.29 T`, две светлые балки и болты)**.

## 6. Изменённые файлы
- `src/render/adventure-view.js` — точечное обновление `BRIDGE_VISUAL_STYLE.shorewalk` и matching `alpha`/цвета швов `shorewalk` в `drawRoads()`.
- `sw.js` — `CACHE` поднят до `homm-proto-v34`.
- `tests/bridge-visual.test.js` — обновлены проверки трёхуровневой прогрессии `road < shorewalk < bridge`, контраста `shorewalk` vs `road`, runtime-вызова `drawRoads()` на дефолтной карте `createDemoMap()` (`seed = 7`) и `sw.js === homm-proto-v34`.
- `docs/CP_PACKAGE_3_3C5_1_BRIDGE_RENDERING_TRACE_FIX.md` — настоящий отчёт.
- `docs/CP_PROGRESS.md` — добавлен подраздел трассировки `Package 3.3C5.1`.

## 7. Сохранность C4-геометрии и классификации
Сверено по SHA-256 с базой `314887910f091ad0b98a0d48824a6d65ab5a4d78`: `0` расхождений по `src/data/mapgen.js`, `src/data/terrain.js`, `src/core/pathfinding.js`, `src/rules/formulas.js`, `src/core/save.js` (`SAVE_VERSION = 4`), `src/core/combat.js`, `src/render/scale-config.js`, `src/render/sprites.js`, `src/render/assets.js`, `src/render/combat-view.js`, `src/main.js`, `server.js`, `index.html`, `package.json`. Тела `collectRoadSegments`, `collectRoadPlazas`, `collectBridgeDecks`, `computeDualVertexShore`, `buildCellWaterLandClip`, `drawTerrainLayersHelper`, `computeWaterWaveStrokes` байт-в-байт идентичны базе. На `seeds = 1..100`: `bridge = 271`, `shorewalk = 853`.

## 8. Тесты и производительность (Node CPU mock)
- `node --check src/render/adventure-view.js sw.js tests/bridge-visual.test.js tests/bridge-geometry.test.js tests/road-geometry.test.js` — ОК.
- `npm test` — **`112/112` pass, `0` fail, `0` skipped** (`duration_ms = 2275.54 ms`).
- `npm run lint` и `npm run build` — ОК.
- **Node CPU mock** (`drawRoads()`, `T = 48`, `1 000` прогрев + `20 000` замеров, не браузер/GPU):
  - `seed = 7`: `0.02041 ms`, `ops = 149`, `beginPath = 3`, `fill = 0`, `stroke = 8`, `save = 1`, `restore = 1`, `transform = 0`.
  - `seed = 1`: `0.03081 ms`, `ops = 351`, `beginPath = 9`, `fill = 0`, `stroke = 18`, `save = 1`, `restore = 1`, `transform = 0`.
  - `seed = 23`: `0.03152 ms`, `ops = 345`, `beginPath = 9`, `fill = 0`, `stroke = 18`, `save = 1`, `restore = 1`, `transform = 0`.
  - `seed = 3`: `0.03705 ms`, `ops = 361`, `beginPath = 9`, `fill = 0`, `stroke = 18`, `save = 1`, `restore = 1`, `transform = 0`.

## 9. Ограничения проверки
- В среде отсутствуют Chromium/Playwright, мобильное устройство и `.git`: **реальная визуальная проверка в браузере, скриншоты и GPU-профилирование не выполнялись**.
- Капитальный `bridge` на стартовой карте `seed = 7` по-прежнему не появляется без изменения `mapgen.js` / `seed` по умолчанию (сохранено по условиям задания).
