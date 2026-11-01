// Browser autosave. Every call is wrapped in try/catch because storage can be blocked or full.
import { validateProject } from './schema.js';

export const KEY = 'callmint-builder-m1:project';

export function loadSaved(store = globalThis.localStorage) {
  try {
    const raw = store && store.getItem(KEY);
    if (!raw) return null;
    const v = validateProject(raw);
    return v.ok ? v.data : null;
  } catch { return null; }
}
export function save(data, store = globalThis.localStorage) {
  try { store.setItem(KEY, JSON.stringify({ format: 'callmint-builder', version: 1, savedAt: Date.now(), data })); return true; }
  catch { return false; }
}
export function clearSaved(store = globalThis.localStorage) {
  try { store.removeItem(KEY); return true; } catch { return false; }
}

// M3-e: project versions. Before the page is replaced (new draft, import, or opening an older version) the current
// page is kept here, newest first, so no work is lost. Browser only, at most MAX_HISTORY versions, each re-checked on load.
export const HISTORY_KEY = 'callmint-builder-m1:history';
export const MAX_HISTORY = 8;
function readHistory(store) { try { const a = JSON.parse((store && store.getItem(HISTORY_KEY)) || '[]'); return Array.isArray(a) ? a : []; } catch { return []; } }
export function loadHistory(store = globalThis.localStorage) {
  return readHistory(store).map((e, index) => { try { const v = validateProject(JSON.stringify(e)); return v.ok ? { index, savedAt: e.savedAt, data: v.data } : null; } catch { return null; } }).filter(Boolean);
}
export function pushHistory(data, store = globalThis.localStorage) {
  try {
    if (!data) return false;
    const list = readHistory(store);
    if (list.length && JSON.stringify(list[0].data) === JSON.stringify(data)) return true;   // same page twice: keep one
    list.unshift({ format: 'callmint-builder', version: 1, savedAt: Date.now(), data });
    store.setItem(HISTORY_KEY, JSON.stringify(list.slice(0, MAX_HISTORY))); return true;
  } catch { return false; }
}
export function takeFromHistory(index, store = globalThis.localStorage) {
  try {
    const list = readHistory(store), [e] = list.splice(index, 1);
    if (!e) return null;
    const v = validateProject(JSON.stringify(e));
    store.setItem(HISTORY_KEY, JSON.stringify(list));
    return v.ok ? v.data : null;
  } catch { return null; }
}
