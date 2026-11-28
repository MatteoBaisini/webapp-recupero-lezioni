// Unione di due stati (dispositivi diversi, o un backup importato).
// Regola: per ogni materia/lezione vince la copia modificata più di recente; un'eliminazione
// vince se è più recente dell'ultima modifica. Le impostazioni vanno in blocco.
import { sanitizeState, SCHEMA_VERSION } from './model.js';

const ts = v => (v && Date.parse(v)) || 0;

const byId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const sortedEntries = obj => Object.entries(obj).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));

// Firma del contenuto (ignora l'ordine e `updatedAt` globale): due stati con la stessa firma
// non hanno bisogno di essere sincronizzati.
export function contentSignature(state, now = Date.now()) {
  const s = sanitizeState(state, now);
  return JSON.stringify([
    s.onboarded, s.settings, s.settingsUpdatedAt,
    [...s.courses].sort(byId), [...s.lessons].sort(byId),
    sortedEntries(s.checkIns), sortedEntries(s.deleted)
  ]);
}

export function sameContent(a, b, now = Date.now()) {
  return contentSignature(a, now) === contentSignature(b, now);
}

function mergeRecords(listA, listB, deleted) {
  const byId = new Map();
  for (const item of [...listA, ...listB]) {
    const prev = byId.get(item.id);
    if (!prev || ts(item.updatedAt) > ts(prev.updatedAt)) byId.set(item.id, item);
  }
  return [...byId.values()].filter(item => !(deleted[item.id] && ts(deleted[item.id]) >= ts(item.updatedAt)));
}

export function mergeStates(a, b, now = Date.now()) {
  const A = sanitizeState(a, now);
  const B = sanitizeState(b, now);

  const deleted = { ...A.deleted };
  for (const [id, t] of Object.entries(B.deleted)) {
    if (!deleted[id] || ts(t) > ts(deleted[id])) deleted[id] = t;
  }

  const checkIns = { ...A.checkIns };
  for (const [key, v] of Object.entries(B.checkIns)) {
    if (!checkIns[key] || ts(v.t) > ts(checkIns[key].t)) checkIns[key] = v;
  }

  const settingsSrc = ts(B.settingsUpdatedAt) > ts(A.settingsUpdatedAt) ? B : A;
  const latest = Math.max(ts(A.updatedAt), ts(B.updatedAt));

  return sanitizeState({
    schema: SCHEMA_VERSION,
    onboarded: A.onboarded || B.onboarded,
    settings: settingsSrc.settings,
    settingsUpdatedAt: settingsSrc.settingsUpdatedAt,
    courses: mergeRecords(A.courses, B.courses, deleted),
    lessons: mergeRecords(A.lessons, B.lessons, deleted),
    checkIns,
    deleted,
    updatedAt: latest ? new Date(latest).toISOString() : null
  }, now);
}
