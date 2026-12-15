// @ts-check
export const SAVE_VERSION = 3;
const KEY = 'homm-proto-save';

export function save(state) {
  try { localStorage.setItem(KEY, JSON.stringify({ ...state, version: SAVE_VERSION })); return true; }
  catch { return false; }
}
export function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const s = JSON.parse(raw);
    return s.version === SAVE_VERSION ? s : null; // миграции добавим при смене версии
  } catch { return null; }
}
export const clearSave = () => { try { localStorage.removeItem(KEY); } catch {} };
