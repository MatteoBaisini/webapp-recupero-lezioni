// Stato condiviso dell'app e salvataggio su questo dispositivo (localStorage).
import { STORAGE_KEY, freshState, sanitizeState } from './core/model.js';

export let state = freshState();
let storageOk = true;
const listeners = new Set();

export function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    state = raw ? sanitizeState(JSON.parse(raw)) : freshState();
  } catch {
    storageOk = false;
    state = freshState();
  }
  return state;
}

export function isStorageOk() {
  return storageOk;
}

function persist() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    storageOk = true;
  } catch {
    storageOk = false;
  }
}

export function onChange(fn) {
  listeners.add(fn);
}

function notify() {
  listeners.forEach(fn => fn(state));
}

// Ogni modifica passa da qui: aggiorna i timestamp, salva e ridisegna.
// `touch` = record (materia o lezione) modificati, `settings` = impostazioni cambiate.
export function commit(mutate, { settings = false } = {}) {
  const nowIso = new Date().toISOString();
  const touched = mutate(state, nowIso) || [];
  touched.forEach(rec => { if (rec) rec.updatedAt = nowIso; });
  if (settings) state.settingsUpdatedAt = nowIso;
  state.updatedAt = nowIso;
  state = sanitizeState(state);
  persist();
  notify();
}

export function replaceState(next) {
  state = sanitizeState(next);
  persist();
  notify();
}

// Un'altra scheda dello stesso browser ha salvato: ricarica.
export function watchOtherTabs() {
  window.addEventListener('storage', e => {
    if (e.key !== STORAGE_KEY || !e.newValue) return;
    try {
      state = sanitizeState(JSON.parse(e.newValue));
      notify();
    } catch { /* ignora dati illeggibili */ }
  });
}
