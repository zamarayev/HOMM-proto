# Package 3.3B4 — Snow Rendering Optimization & Visual Consistency

## 1. Базовая версия и статус
- **Статус:** `COMPLETED_LOCAL` (не опубликовано; без `git commit` и `git push`).
- **Репозиторий / ветка:** `zamarayev/HOMM-proto`, `main`.
- **Проверенная база (GitHub API):** `40f64d3d767168440c88bffafdeb13181249b5ce` (parent `51820858b0ab0d180ad27ca8c2dcca30f2187fb8`, Package 3.3B3 audit).
- **Сверка исходников:** локальные `src/render/adventure-view.js`, `src/render/assets.js` и `sw.js` побитово (SHA-256) совпадали с `40f64d3d767168440c88bffafdeb13181249b5ce` до начала правок.
- **Service Worker:** `homm-proto-v28` → `homm-proto-v29` (`ASSETS` не изменён).

## 2. Изменённые файлы
- `src/render/assets.js`
- `src/render/adventure-view.js`
- `sw.js`
- `tests/snow-render-opt.test.js` (новый)
- `tests/shoreline-fast-path.test.js` (обновлена проверка версии SW с точного `v28` на `>= v28`)
- `docs/CP_PROGRESS.md`
- `docs/CP_PACKAGE_3_3B4_SNOW_RENDERING_OPTIMIZATION.md` (новый)

## 3. Подтверждённые причины проблемы
1. **Неоднократный `multiply #d8e7f4` на каждом кадре:** `drawBiomeBase` (для `tid === 3`) и `drawTerrainLayersHelper` (для `layer.tid === 3`) заново выполняли `globalCompositeOperation = 'multiply'` с фиксированным цветом `#d8e7f4` над одними и теми же неизменными текстурами снега (`4` варианта `62×62` из `terrain_expansion.png` и `1` fallback `51×51` из `tiles.png`). На `SNOW (24,16)` @ `T=48` это давало `70` `multiply`-проходов и `39` лишних `save/clip(rect)/restore` на базовых снежных тайлах.
2. **Несоответствие яркости между основной снежной поверхностью и `softPath`:** `drawBiomeBase` и `layer.path` применяли `multiply #d8e7f4` (`L 241.0 → 216.2`, `-24.7 L`), а `layer.softPath` (`globalAlpha = 0.14`, `FEATHER_OFFSET = 0.055`) рисовал **сырой неумноженный снег** (`+3.4..+3.5 L` ярче умноженного варианта на всех границах, кроме песка, где `softAlpha = 0`).
3. **Избыточный фоновый `fillRect` под полностью непрозрачными атласами:** декодирование всех PNG-кадров подтвердило `minAlpha = 255` (`0` прозрачных/полупрозрачных пикселей) для **всех 28 кадров** `terrain_expansion.png` и **всех 5 `tile.*` кадров** `tiles.png`. При этом `drawBiomeBase` всегда заливал `fillRect(px, py, T + 0.8, T + 0.8)` до `drawImage(..., T + 0.6, T + 0.6)`.
4. **Zoom-out (`T=24`):** `imageSmoothingEnabled`/`imageSmoothingQuality` в коде не задаются (defaults Canvas2D: `true`, `'low'`); на `T=24` (`DPR=2`) атлас `62×62` переходит в downsampling (`0.39×` CSS / `0.77×` device px), а постоянная `1 px` сетка `drawTacticalGrid` занимает `4.17%` ширины тайла (`0.93%` при `T=108`).

## 4. Реализованные оптимизации
1. **`src/render/assets.js` — ленивое ограниченное предзапекание снежных вариантов (`createTintedTileCache`):**
   - Экспортированы `SNOW_TINT_COLOR = '#d8e7f4'` и `createTintedTileCache(maxEntries = 8)`.
   - Исходный атлас не изменяется. Для каждого реально отрисованного варианта снега (`exp:0..3` и `fb`) один раз создаётся отдельный оффскрин-Canvas (`62×62` или `51×51`) с точным **Canvas2D `multiply #d8e7f4`** (без приближённого тинта).
   - Поскольку `multiply(C, K) = C * K` линейно по `C`, предзапекание до масштабирования эквивалентно runtime-фильтру в пределах округления ±1 LSB при билинейной фильтрации.
   - При смене источника/размеров прямоугольника запись обновляется с освобождением старого Canvas (`width = 0; height = 0`). При достижении лимита старейшая запись вытесняется с освобождением буфера. При отсутствии или ошибке `document.createElement('canvas')` возвращается `null` (безопасный fallback).
   - `prepareTerrainAtlasFrame(biomeKeys, snowTintCache = null)` сохраняет обратную совместимость и добавляет метод `drawSnowTinted(c, variant, dx, dy, dw, dh)`.
2. **`src/render/adventure-view.js` — использование запечённого снега и очистка:**
   - В конструкторе создаётся `this._snowTintCache = createTintedTileCache(8)`, в `destroy()` выполняется `this._snowTintCache.clear()` (обнуление буферов).
   - `draw()` передаёт `this._snowTintCache` в `prepareTerrainAtlasFrame`.
   - `drawBiomeBase` и `drawTerrainLayersHelper` (и для **`path`**, и для **`softPath`**) используют `drawSnowTinted`. Если `drawSnowTinted` вернул `false` (fallback), в `drawBiomeBase` и `path` сохраняется прежний runtime `multiply #d8e7f4`.
   - **Согласованность `softPath`:** в браузере, где активен `drawSnowTinted`, мягкая снежная кромка теперь использует тот же оттенок `#d8e7f4`, что и основная снежная поверхность (без умножения травы под ней).
3. **`src/render/adventure-view.js` — удаление лишнего `fillRect` под непрозрачным атласом:**
   - В `drawBiomeBase` заливка `fillRect(px, py, T + 0.8, T + 0.8)` и процедурный рисунок выполняются **только если `!tileDrawnFromAtlas`**. Перекрытие `T + 0.6` (`+0.6 CSS px`, `+1.2 dev px` при DPR=2) исключает щели между соседними тайлами и убирает `0.2 px` полосу цвета fallback на краях карты.
4. **Неизменённые параметры и подсистемы:**
   - `SAVE_VERSION = 4`, `mapgen.js`, A*/pathfinding, координаты, дороги/мосты, бой, `scale-config.js`, `TERRAIN_EXPANSION_INSET = 1`, Dual-Grid, `getTransitionBlendConfig` (`softAlpha = 0.14` / `0` на песке), `FEATHER_OFFSET = 0.055`, `FRINGE_OFFSET = 0.085`, `SNOW_TINT_COLOR = '#d8e7f4'`, `drawTacticalGrid`, `drawShorelines`, `imageSmoothingEnabled`, порядок слоёв, fallback-правила и `ASSETS` в `sw.js`. Chunk cache не добавлялся.

## 5. Результаты проверок и тестов
- `node --check src/render/assets.js src/render/adventure-view.js sw.js tests/snow-render-opt.test.js tests/shoreline-fast-path.test.js` — без ошибок.
- `npm test` — `83/83` пройдены (включая `3.3B4-1..3`: однократное запекание и exact `multiply`, eviction и `destroy()` очистка, отсутствие `multiplyOps` и фоновых `fillRect` на `LAND`/`LAKE`/`SNOW`, `1 drawImage / 0 fillRect / 0 save / 0 clip` на чистом снежном тайле, использование запечённого снега и в `softPath`, и в `path`, fallback без атласа и без `createElement`, неизменность Dual-Grid и `sw.js` `homm-proto-v29`).
- `npm run lint`, `npm run build` — без ошибок.

## 6. Сравнение до / после (Node CPU mock, НЕ браузер и НЕ мобильный GPU)
Условия: `createDemoMap(7)`, `390×700`, `DPR=2`, `T=48`, загруженные атласы. Для `AFTER` подключён mock `document.createElement('canvas')`, моделирующий браузерный путь предзапекания.

| Сцена | warmMs (до → после*) | terrainMs (до → после*) | drawImage | clip | fillRect (всего / terrain) | save/restore | multiplyOps | pathSegs | baked |
| --- | --- | --- | ---: | --- | --- | --- | --- | --- | ---: |
| `LAND (3,3)` | `0.215 → 0.117` | `0.117 → 0.052` | `271 → 271` | `157 → 136 (-21)` | `201 → 19` (`terrain: 0`) | `233 → 212 (-21)` | `47 → 0 (-100%)` | `888 → 867` | `4` |
| `LAKE (14,10)` | `0.205 → 0.136` | `0.105 → 0.084` | `308 → 308` | `174 → 174` | `199 → 24` (`terrain: 0`) | `249 → 249` | `0 → 0` | `2610 → 2610` | `0` |
| `SNOW (24,16)` | `0.193 → 0.172` | `0.066 → 0.062` | `333 → 333` | `238 → 199 (-39)` | `239 → 29` (`terrain: 0`) | `335 → 296 (-39)` | `70 → 0 (-100%)` | `1926 → 1887` | `4` |

*\*Числа `warmMs`/`terrainMs` измерены в Node mock после прогрева V8 (600 проходов); на реальном телефоне выигрыш от устранения `70 multiply` и `135–210 fillRect` определяется прежде всего Skia/Canvas2D и GPU fill-rate, а не JS CPU-временем.*
- На одной чистой снежной клетке: `3` отрисовки (`fillRect` + `drawImage` + `multiply fillRect`) и `1` `save/clip/restore` → **`1 drawImage`**.
- Оставшиеся `fillRect` в полном `draw()` (`19` / `24` / `29`) относятся к очистке экрана (`1`), мостикам и спрайтам объектов/героев, не к `drawTerrainTile`.

## 7. Ограничения и риски визуальных регрессий
- Локальный `.git` отсутствует (сверка выполнена через GitHub API).
- Chromium/Playwright и физическое устройство отсутствуют — **браузерный pixel-diff, сглаживание при zoom-out (`T=24`), Skia/GPU-время и реальный FPS не проверялись**.
- Изменения оттенка `softPath` убирают `+3.4..+3.5 L` несоответствие относительно основного снега, но не меняют `softAlpha = 0.14` и естественную переменную ширину Dual-Grid (`0.20..0.335 T`) — если граница покажется всё ещё слишком широкой или яркой, потребуется отдельное визуальное решение по `softAlpha` (и, при необходимости, `drawTacticalGrid` на `T < 36`).
- Удаление фонового `fillRect` опирается на доказанную 100% непрозрачность всех текущих кадров `terrain_expansion.png` и `tiles.png` (`minAlpha = 255`); при добавлении новых прозрачных тайлов потребуется вернуть подложку для них.

## 8. Что проверить на реальном телефоне
1. Убедиться по `?perf=1`, что активировался `homm-proto-v29`.
2. Сравнить скриншоты границ **снег ↔ трава**, **снег ↔ болото**, **снег ↔ песок** при `T = 24`, `48`, `108` (проверить отсутствие просветов между тайлами и равномерность оттенка кромки).
3. Снять `?perf=1` метрики `fps`, `p50/p95 frame time`, `terrain`, `shorelineDraw`, `grid` на `LAND`, `LAKE`, `SNOW` и отдельно оценить визуальное затемнение сетки при `T = 24`.
