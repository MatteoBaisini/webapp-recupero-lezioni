// Backup: file JSON da esportare/importare. Riconosce anche i backup della vecchia app
// personale (lezioni con courseId tipo "ACSO" e nessuna lista di materie).
import { sanitizeState, COURSE_COLORS, SCHEMA_VERSION } from './model.js';
import { SAFE_ID_RE } from './util.js';

export const BACKUP_APP = 'webapp-recupero-lezioni';

export function exportBackup(state, now = new Date()) {
  return JSON.stringify({ app: BACKUP_APP, schema: SCHEMA_VERSION, exportedAt: now.toISOString(), state }, null, 2);
}

function isLegacy(raw) {
  return raw && Array.isArray(raw.lessons) && !Array.isArray(raw.courses);
}

function fromLegacy(raw, todayIso) {
  const ids = [...new Set(raw.lessons.map(l => String(l?.courseId || '')).filter(id => SAFE_ID_RE.test(id)))];
  const map = new Map(ids.map(id => [id, `c_${id.toLowerCase().replace(/[^a-z0-9]/g, '')}`]));
  return {
    schema: SCHEMA_VERSION,
    onboarded: true,
    settings: {
      speed: raw.speed,
      dailyMinutes: Math.round((Number(raw.dailyHours) || 2) * 60),
      durationRule: 'perHour',
      theme: raw.theme === 'dark' ? 'dark' : 'auto',
      checkIn: true
    },
    courses: ids.map((id, i) => ({ id: map.get(id), name: id, color: COURSE_COLORS[i % COURSE_COLORS.length], schedule: [], createdAt: todayIso })),
    lessons: raw.lessons.map(l => ({ ...l, courseId: map.get(String(l?.courseId)) })),
    checkIns: {},
    deleted: {},
    updatedAt: raw.updatedAt || null
  };
}

// Restituisce uno stato valido, oppure lancia un errore con un messaggio leggibile.
export function parseBackup(text, todayIso) {
  let raw;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('Il file non è un backup valido');
  }
  if (raw?.app === BACKUP_APP && raw.state) raw = raw.state;
  if (isLegacy(raw)) raw = fromLegacy(raw, todayIso);
  if (!raw || !Array.isArray(raw.courses)) throw new Error('Il file non è un backup di questa app');
  const s = sanitizeState(raw);
  s.onboarded = true;
  return s;
}
