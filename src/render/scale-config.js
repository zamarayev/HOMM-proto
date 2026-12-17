// @ts-check
// Единая постоянная конфигурация масштабов всех игровых объектов.
// Постоянные значения хранятся здесь; временный Scale Tuner (?tune=1) переопределяет их только в памяти на время настройки.

export const DEFAULT_SCALE_CONFIG = Object.freeze({
  resourceMap: 0.4,   // ресурсы на карте приключений (исходный ASSET_SCALE.res)
  mineMap: 1.15,      // шахты и производственные объекты (исходный ASSET_SCALE.mine)
  townMap: 1.3,       // замки и городские объекты на карте (исходный ASSET_SCALE.town)
  heroMap: 1.0,       // герои на карте (процедурный масштаб T / 48)
  unitMap: 1.08,      // отряды на карте приключений (исходный ASSET_SCALE.unitMap)
  unitCombat: 1.05,   // существа на поле боя (исходный ASSET_SCALE.unitCombat)
  unitPortrait: 0.98, // портреты существ в UI и очереди (исходный ASSET_SCALE.unitPortrait)
  heroPortrait: 1.1,  // портреты героев в UI (исходный ASSET_SCALE.portrait)
  townPanorama: 1.0   // масштаб архитектуры на панораме города
});

/** Базовые геометрические множители привязки к клетке/гексу (зафиксированы централизованно). */
export const BASE_LAYOUT_RATIOS = Object.freeze({
  unitMapTile: 0.86,
  unitCombatHex: 1.62,
  unitCombatHexLarge: 2.15
});

/** @typedef {keyof typeof DEFAULT_SCALE_CONFIG} ScaleCategory */

/** @type {ReadonlyArray<{ key: ScaleCategory, label: string, min: number, max: number, step: number, note?: string }>} */
export const SCALE_CATEGORIES = Object.freeze([
  {
    key: 'resourceMap',
    label: 'Ресурсы на карте',
    min: 0.25,
    max: 1.5,
    step: 0.05,
    note: 'Расширен вниз (от 0.25), так как исходный масштаб равен 0.40'
  },
  { key: 'mineMap', label: 'Шахты', min: 0.5, max: 2.0, step: 0.05 },
  {
    key: 'townMap',
    label: 'Замки на карте',
    min: 0.5,
    max: 3.5,
    step: 0.05,
    note: 'Повышен до 3.50 для компенсации прозрачных полей в buildings.png'
  },
  { key: 'heroMap', label: 'Герои на карте', min: 0.5, max: 2.0, step: 0.05 },
  { key: 'unitMap', label: 'Отряды на карте', min: 0.5, max: 2.0, step: 0.05 },
  { key: 'unitCombat', label: 'Существа в бою', min: 0.5, max: 2.0, step: 0.05 },
  {
    key: 'unitPortrait',
    label: 'Портреты существ',
    min: 0.5,
    max: 1.5,
    step: 0.05,
    note: 'Ограничено 1.50 во избежание обрезки внутри рамок UI'
  },
  {
    key: 'heroPortrait',
    label: 'Портреты героев',
    min: 0.5,
    max: 1.5,
    step: 0.05,
    note: 'Ограничено 1.50 во избежание обрезки внутри медальона'
  },
  {
    key: 'townPanorama',
    label: 'Панорама города',
    min: 0.65,
    max: 2.5,
    step: 0.05,
    note: 'Высота панорамы расширяется автоматически при масштабе > 1.00 без обрезки крыш'
  }
]);

/** Текущие активные масштабы (по умолчанию совпадают с постоянным DEFAULT_SCALE_CONFIG). */
const activeScales = { ...DEFAULT_SCALE_CONFIG };

/**
 * Возвращает актуальный коэффициент масштаба для указанной категории.
 * В обычном режиме без ?tune=1 всегда возвращает постоянное значение из DEFAULT_SCALE_CONFIG.
 * @param {ScaleCategory} category
 * @returns {number}
 */
export function getScale(category) {
  return activeScales[category] ?? DEFAULT_SCALE_CONFIG[category] ?? 1;
}

/** @returns {Record<ScaleCategory, number>} */
export function getAllScales() {
  return { ...activeScales };
}

/**
 * Применяет временные переопределения масштабов в памяти (используется только временным Scale Tuner).
 * @param {Partial<Record<ScaleCategory, number>>} overrides
 */
export function setRuntimeScaleOverrides(overrides) {
  for (const def of SCALE_CATEGORIES) {
    const raw = overrides?.[def.key];
    if (typeof raw === 'number' && Number.isFinite(raw)) {
      activeScales[def.key] = Math.max(def.min, Math.min(def.max, Number(raw.toFixed(2))));
    } else {
      activeScales[def.key] = DEFAULT_SCALE_CONFIG[def.key];
    }
  }
}

/** Сбрасывает активные масштабы к постоянным значениям DEFAULT_SCALE_CONFIG. */
export function resetRuntimeScales() {
  for (const def of SCALE_CATEGORIES) {
    activeScales[def.key] = DEFAULT_SCALE_CONFIG[def.key];
  }
}
