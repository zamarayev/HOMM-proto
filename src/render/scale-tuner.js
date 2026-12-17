// @ts-check
// Временный инструмент разработчика Scale Tuner (?tune=1).
// Не влияет на обычный режим без ?tune=1 и не хранит данные в игровых сохранениях.
import {
  DEFAULT_SCALE_CONFIG,
  SCALE_CATEGORIES,
  getAllScales,
  setRuntimeScaleOverrides
} from './scale-config.js';

export const TUNER_STORAGE_KEY = 'homm_scale_tuner_v1';

/** @returns {boolean} */
export function isScaleTunerEnabled() {
  if (typeof location !== 'object' || !location.search) return false;
  return new URLSearchParams(location.search).get('tune') === '1';
}

/** @param {number} v */
function round2(v) {
  return Math.round(v * 100) / 100;
}

/** @returns {Partial<Record<import('./scale-config.js').ScaleCategory, number>>} */
function loadOverrides() {
  try {
    const raw = localStorage.getItem(TUNER_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    /** @type {Partial<Record<import('./scale-config.js').ScaleCategory, number>>} */
    const out = {};
    for (const def of SCALE_CATEGORIES) {
      const val = parsed[def.key];
      if (typeof val === 'number' && Number.isFinite(val)) {
        out[def.key] = Math.max(def.min, Math.min(def.max, round2(val)));
      }
    }
    return out;
  } catch {
    return {};
  }
}

/** @param {Record<string, number>} overrides */
function saveOverrides(overrides) {
  try {
    const clean = {};
    let count = 0;
    for (const def of SCALE_CATEGORIES) {
      const v = overrides[def.key];
      if (typeof v === 'number' && Math.abs(v - DEFAULT_SCALE_CONFIG[def.key]) > 0.001) {
        clean[def.key] = round2(v);
        count++;
      }
    }
    if (count === 0) localStorage.removeItem(TUNER_STORAGE_KEY);
    else localStorage.setItem(TUNER_STORAGE_KEY, JSON.stringify(clean));
  } catch {
    // Игнорируем ошибку квоты хранилища в dev-инструменте
  }
}

/**
 * Формирует готовый фрагмент конфигурации для src/render/scale-config.js.
 * @param {'one'|'all'} scope
 * @param {import('./scale-config.js').ScaleCategory} selectedKey
 */
export function buildScaleConfigSnippet(scope, selectedKey) {
  const cur = getAllScales();
  if (scope === 'one') {
    const def = SCALE_CATEGORIES.find(c => c.key === selectedKey) ?? SCALE_CATEGORIES[0];
    const val = round2(cur[def.key]);
    const base = DEFAULT_SCALE_CONFIG[def.key];
    return [
      `// Вставьте в DEFAULT_SCALE_CONFIG (src/render/scale-config.js)`,
      `// ${def.label}: ${base.toFixed(2)} -> ${val.toFixed(2)}`,
      `${def.key}: ${val},`
    ].join('\n');
  }

  const lines = SCALE_CATEGORIES.map((def, i) => {
    const val = round2(cur[def.key]);
    const base = DEFAULT_SCALE_CONFIG[def.key];
    const comma = i < SCALE_CATEGORIES.length - 1 ? ',' : '';
    const changedMark = Math.abs(val - base) > 0.001 ? ` // изменено (было ${base.toFixed(2)})` : '';
    return `  ${def.key}: ${val}${comma}${changedMark}`;
  });
  return [
    `// Скопируйте целиком в src/render/scale-config.js`,
    `export const DEFAULT_SCALE_CONFIG = Object.freeze({`,
    ...lines,
    `});`
  ].join('\n');
}

function ensureTunerStyles() {
  if (document.getElementById('scale-tuner-style')) return;
  const st = document.createElement('style');
  st.id = 'scale-tuner-style';
  st.textContent = `
    .st-panel{position:fixed;right:8px;bottom:108px;width:min(320px,calc(100vw - 16px));z-index:1200;background:rgba(20,17,15,0.95);border:2px solid #c8a45a;border-radius:8px;color:#e8dcc0;font-family:system-ui,sans-serif;font-size:12px;box-shadow:0 8px 24px rgba(0,0,0,0.65);overflow:hidden}
    .st-panel.st-top{top:74px;bottom:auto}
    @media (max-width:560px){.st-panel{bottom:162px}}
    .st-head{display:flex;align-items:center;gap:6px;padding:6px 8px;background:#2a2420;border-bottom:1px solid #3a322b}
    .st-title{font-weight:700;color:#fde68a;flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .st-panel button,.st-panel select{min-height:32px;padding:0 8px;font-size:12px;border:1px solid #574b3f;border-radius:5px;background:#14110f;color:#e8dcc0;cursor:pointer;touch-action:manipulation}
    .st-panel button.st-primary{background:#8f2d2d;border-color:#c8a45a;color:#fef3c7;font-weight:600}
    .st-body{padding:8px;display:flex;flex-direction:column;gap:7px;max-height:min(44dvh,320px);overflow-y:auto}
    .st-body[hidden]{display:none}
    .st-row{display:flex;align-items:center;gap:6px}
    .st-row select{flex:1;min-width:0}
    .st-val{min-width:44px;text-align:center;font-weight:700;color:#fde68a;font-variant-numeric:tabular-nums}
    .st-range{flex:1;min-width:0;accent-color:#c8a45a}
    .st-meta{font-size:11px;color:#a89984;line-height:1.25}
    .st-actions{display:grid;grid-template-columns:1fr 1fr;gap:5px}
    .st-out{width:100%;min-height:74px;max-height:130px;padding:6px;background:#0e0c0a;color:#a7f3d0;border:1px solid #3a322b;border-radius:5px;font-family:monospace;font-size:11px;resize:vertical}
    .st-status{font-size:11px;color:#86efac;min-height:14px}
  `;
  document.head.append(st);
}

/**
 * Инициализирует временный Scale Tuner ТОЛЬКО если в URL есть ?tune=1.
 * @param {{ onChange: () => void }} opts
 */
export function initScaleTuner({ onChange }) {
  if (!isScaleTunerEnabled()) return null;

  ensureTunerStyles();
  /** @type {Partial<Record<import('./scale-config.js').ScaleCategory, number>>} */
  let overrides = loadOverrides();
  setRuntimeScaleOverrides(overrides);
  onChange();

  /** @type {import('./scale-config.js').ScaleCategory} */
  let selectedKey = SCALE_CATEGORIES[0].key;
  let collapsed = false;
  let dockTop = false;
  /** @type {'one'|'all'} */
  let lastScope = 'all';

  const panel = document.createElement('aside');
  panel.id = 'scale-tuner';
  panel.className = 'st-panel';
  panel.setAttribute('aria-label', 'Временный Scale Tuner');

  // Блокируем всплытие событий указателя/колеса к canvas карты под панелью
  for (const ev of ['pointerdown', 'pointermove', 'pointerup', 'wheel', 'touchstart', 'touchmove']) {
    panel.addEventListener(ev, (e) => e.stopPropagation());
  }

  panel.innerHTML = `
    <div class="st-head">
      <span id="st-title" class="st-title">Scale Tuner · dev</span>
      <button id="st-dock" type="button" title="Переместить панель вверх/низ">Вверх</button>
      <button id="st-toggle" type="button">Свернуть</button>
    </div>
    <div id="st-body" class="st-body">
      <div class="st-row">
        <select id="st-cat" aria-label="Категория масштаба"></select>
      </div>
      <div class="st-row">
        <button id="st-dec" type="button" aria-label="Уменьшить">−</button>
        <input id="st-range" class="st-range" type="range" />
        <button id="st-inc" type="button" aria-label="Увеличить">+</button>
        <span id="st-val" class="st-val">1.00</span>
      </div>
      <div id="st-meta" class="st-meta"></div>
      <div class="st-actions">
        <button id="st-reset-one" type="button">Сброс категории</button>
        <button id="st-reset-all" type="button">Сброс всех</button>
      </div>
      <div class="st-actions">
        <button id="st-prep-one" type="button">Подготовить к фиксации</button>
        <button id="st-prep-all" type="button">Подготовить все</button>
      </div>
      <textarea id="st-output" class="st-out" readonly aria-label="Код конфигурации для scale-config.js"></textarea>
      <div class="st-row">
        <button id="st-copy" class="st-primary" type="button" style="flex:1">Скопировать конфигурацию</button>
      </div>
      <div id="st-status" class="st-status">Временные значения (localStorage). Для фиксации перенесите в scale-config.js.</div>
    </div>
  `;
  document.body.append(panel);

  const titleEl = /** @type {HTMLElement} */ (panel.querySelector('#st-title'));
  const dockBtn = /** @type {HTMLButtonElement} */ (panel.querySelector('#st-dock'));
  const toggleBtn = /** @type {HTMLButtonElement} */ (panel.querySelector('#st-toggle'));
  const bodyEl = /** @type {HTMLElement} */ (panel.querySelector('#st-body'));
  const catEl = /** @type {HTMLSelectElement} */ (panel.querySelector('#st-cat'));
  const decBtn = /** @type {HTMLButtonElement} */ (panel.querySelector('#st-dec'));
  const incBtn = /** @type {HTMLButtonElement} */ (panel.querySelector('#st-inc'));
  const rangeEl = /** @type {HTMLInputElement} */ (panel.querySelector('#st-range'));
  const valEl = /** @type {HTMLElement} */ (panel.querySelector('#st-val'));
  const metaEl = /** @type {HTMLElement} */ (panel.querySelector('#st-meta'));
  const resetOneBtn = /** @type {HTMLButtonElement} */ (panel.querySelector('#st-reset-one'));
  const resetAllBtn = /** @type {HTMLButtonElement} */ (panel.querySelector('#st-reset-all'));
  const prepOneBtn = /** @type {HTMLButtonElement} */ (panel.querySelector('#st-prep-one'));
  const prepAllBtn = /** @type {HTMLButtonElement} */ (panel.querySelector('#st-prep-all'));
  const outEl = /** @type {HTMLTextAreaElement} */ (panel.querySelector('#st-output'));
  const copyBtn = /** @type {HTMLButtonElement} */ (panel.querySelector('#st-copy'));
  const statusEl = /** @type {HTMLElement} */ (panel.querySelector('#st-status'));

  const syncSelectLabels = () => {
    const cur = getAllScales();
    const changedCount = SCALE_CATEGORIES.filter(d => Math.abs(cur[d.key] - DEFAULT_SCALE_CONFIG[d.key]) > 0.001).length;
    titleEl.textContent = changedCount > 0 ? `Scale Tuner (изм: ${changedCount})` : 'Scale Tuner · dev';
    if (catEl.options.length !== SCALE_CATEGORIES.length) {
      catEl.replaceChildren(...SCALE_CATEGORIES.map((d) => {
        const opt = document.createElement('option');
        opt.value = d.key;
        return opt;
      }));
    }
    SCALE_CATEGORIES.forEach((d, idx) => {
      const mod = Math.abs(cur[d.key] - DEFAULT_SCALE_CONFIG[d.key]) > 0.001 ? '* ' : '';
      catEl.options[idx].textContent = `${mod}${d.label} (${cur[d.key].toFixed(2)})`;
    });
    catEl.value = selectedKey;
  };

  const syncUI = (refreshSnippet = true) => {
    const def = SCALE_CATEGORIES.find(c => c.key === selectedKey) ?? SCALE_CATEGORIES[0];
    const cur = getAllScales();
    const val = cur[def.key];
    const base = DEFAULT_SCALE_CONFIG[def.key];

    syncSelectLabels();
    rangeEl.min = String(def.min);
    rangeEl.max = String(def.max);
    rangeEl.step = String(def.step);
    rangeEl.value = String(val);
    valEl.textContent = val.toFixed(2);
    metaEl.textContent = `По умолч.: ${base.toFixed(2)} · Диапазон: ${def.min.toFixed(2)}–${def.max.toFixed(2)} (шаг ${def.step.toFixed(2)})${def.note ? ` · ${def.note}` : ''}`;
    if (refreshSnippet) outEl.value = buildScaleConfigSnippet(lastScope, selectedKey);
  };

  /** @param {number} nextVal */
  const applyValue = (nextVal) => {
    const def = SCALE_CATEGORIES.find(c => c.key === selectedKey) ?? SCALE_CATEGORIES[0];
    const clamped = Math.max(def.min, Math.min(def.max, round2(nextVal)));
    if (Math.abs(clamped - DEFAULT_SCALE_CONFIG[def.key]) <= 0.001) {
      delete overrides[def.key];
    } else {
      overrides[def.key] = clamped;
    }
    setRuntimeScaleOverrides(overrides);
    saveOverrides(overrides);
    syncUI(true);
    statusEl.textContent = `${def.label}: ${clamped.toFixed(2)} (временно в localStorage)`;
    onChange();
  };

  catEl.onchange = () => {
    selectedKey = /** @type {import('./scale-config.js').ScaleCategory} */ (catEl.value);
    syncUI(true);
  };

  rangeEl.oninput = () => applyValue(Number(rangeEl.value));
  decBtn.onclick = () => {
    const def = SCALE_CATEGORIES.find(c => c.key === selectedKey) ?? SCALE_CATEGORIES[0];
    applyValue(getAllScales()[selectedKey] - def.step);
  };
  incBtn.onclick = () => {
    const def = SCALE_CATEGORIES.find(c => c.key === selectedKey) ?? SCALE_CATEGORIES[0];
    applyValue(getAllScales()[selectedKey] + def.step);
  };

  resetOneBtn.onclick = () => {
    delete overrides[selectedKey];
    setRuntimeScaleOverrides(overrides);
    saveOverrides(overrides);
    syncUI(true);
    statusEl.textContent = `Категория сброшена к ${DEFAULT_SCALE_CONFIG[selectedKey].toFixed(2)}.`;
    onChange();
  };

  resetAllBtn.onclick = () => {
    overrides = {};
    setRuntimeScaleOverrides(overrides);
    saveOverrides(overrides);
    syncUI(true);
    statusEl.textContent = 'Все категории сброшены к исходным значениям.';
    onChange();
  };

  prepOneBtn.onclick = () => {
    lastScope = 'one';
    outEl.value = buildScaleConfigSnippet('one', selectedKey);
    statusEl.textContent = 'Подготовлен фрагмент выбранной категории для scale-config.js.';
  };

  prepAllBtn.onclick = () => {
    lastScope = 'all';
    outEl.value = buildScaleConfigSnippet('all', selectedKey);
    statusEl.textContent = 'Подготовлена полная конфигурация для scale-config.js.';
  };

  copyBtn.onclick = async () => {
    const text = outEl.value || buildScaleConfigSnippet(lastScope, selectedKey);
    outEl.value = text;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        outEl.select();
        document.execCommand('copy');
      }
      statusEl.textContent = 'Конфигурация скопирована в буфер обмена.';
    } catch {
      outEl.select();
      statusEl.textContent = 'Выделено в поле: скопируйте вручную для переноса в scale-config.js.';
    }
  };

  toggleBtn.onclick = () => {
    collapsed = !collapsed;
    bodyEl.hidden = collapsed;
    toggleBtn.textContent = collapsed ? 'Развернуть' : 'Свернуть';
  };

  dockBtn.onclick = () => {
    dockTop = !dockTop;
    panel.classList.toggle('st-top', dockTop);
    dockBtn.textContent = dockTop ? 'Вниз' : 'Вверх';
  };

  syncUI(true);

  return {
    destroy: () => panel.remove()
  };
}
