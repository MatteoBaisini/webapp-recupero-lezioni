// Modello dati: costanti, stato iniziale e validazione.
// Tutto ciò che arriva da localStorage, da un backup o (in futuro) dal cloud passa da
// sanitizeState, perché id e date finiscono dentro l'HTML.
import { SAFE_ID_RE, ISO_DATE_RE, ISO_LOCAL_DT_RE, TIME_RE, normalizeUrl, clamp, timeToMin } from './util.js';

export const SCHEMA_VERSION = 1;
export const STORAGE_KEY = 'rl_pub_state_v1';

export const STAGES = [
  { id: 0, label: 'Da vedere' },
  { id: 1, label: 'Iniziata' },
  { id: 2, label: 'Completata' }
];
export const DONE = 2;

export const LESSON_TYPES = ['Lezione', 'Esercitazione', 'Laboratorio'];
export const SPEED_OPTIONS = [1, 1.25, 1.5, 1.75, 2];
export const THEMES = ['auto', 'light', 'dark'];

// Quanto dura davvero una lezione rispetto allo slot in orario.
export const DURATION_RULES = {
  full:    { label: 'Tutto lo slot',            hint: '2h di orario = 2h di lezione' },
  quarter: { label: 'Quarto accademico',        hint: 'Si inizia 15 minuti dopo: 2h = 1h 45m' },
  perHour: { label: '15 minuti in meno ogni ora', hint: '2h = 1h 30m · 3h = 2h 15m (es. PoliMi)' }
};

export const COURSE_COLORS = [
  '#2563EB', '#EA580C', '#DB2777', '#7C3AED', '#059669',
  '#CA8A04', '#0891B2', '#DC2626', '#4F46E5', '#65A30D'
];

// Le eliminazioni lasciano una "lapide" per questo tempo, così gli altri dispositivi le scoprono.
export const TOMBSTONE_DAYS = 90;
// Le risposte "hai seguito?" più vecchie di così non servono più.
export const CHECKIN_KEEP_DAYS = 45;
const CHECKIN_ANSWERS = ['attended', 'missed', 'none'];

export const LIMITS = { courses: 40, lessons: 3000, name: 60, topic: 2000, notes: 5000, url: 1000 };

export function defaultSettings() {
  return { speed: 1.25, dailyMinutes: 120, durationRule: 'perHour', theme: 'auto', checkIn: true };
}

export function freshState() {
  return {
    schema: SCHEMA_VERSION,
    onboarded: false,
    settings: defaultSettings(),
    settingsUpdatedAt: null,
    courses: [],
    lessons: [],
    checkIns: {},
    deleted: {},
    updatedAt: null
  };
}

const str = (v, max) => String(v ?? '').slice(0, max);
const isoTs = v => (v && !Number.isNaN(Date.parse(v)) ? new Date(Date.parse(v)).toISOString() : null);

function cleanSlot(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const dow = Number(raw.dow);
  if (!SAFE_ID_RE.test(String(raw.id)) || !Number.isInteger(dow) || dow < 0 || dow > 6) return null;
  if (!TIME_RE.test(String(raw.start)) || !TIME_RE.test(String(raw.end))) return null;
  if (timeToMin(raw.end) - timeToMin(raw.start) < 15) return null;
  return {
    id: String(raw.id),
    dow,
    start: raw.start,
    end: raw.end,
    type: LESSON_TYPES.includes(raw.type) ? raw.type : 'Lezione'
  };
}

export function cleanCourse(raw) {
  if (!raw || typeof raw !== 'object' || !SAFE_ID_RE.test(String(raw.id))) return null;
  const name = str(raw.name, LIMITS.name).trim();
  if (!name) return null;
  return {
    id: String(raw.id),
    name,
    color: /^#[0-9A-Fa-f]{6}$/.test(raw.color) ? raw.color : COURSE_COLORS[0],
    examDate: ISO_DATE_RE.test(String(raw.examDate)) ? raw.examDate : '',
    schedule: (Array.isArray(raw.schedule) ? raw.schedule : []).map(cleanSlot).filter(Boolean).slice(0, 20),
    createdAt: ISO_DATE_RE.test(String(raw.createdAt)) ? raw.createdAt : '2000-01-01',
    updatedAt: isoTs(raw.updatedAt)
  };
}

export function cleanLesson(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (!SAFE_ID_RE.test(String(raw.id)) || !SAFE_ID_RE.test(String(raw.courseId)) || !ISO_DATE_RE.test(String(raw.date))) return null;
  const duration = clamp(Math.round(Number(raw.duration) || 90), 5, 600);
  const stage = [0, 1, 2].includes(Number(raw.stage)) ? Number(raw.stage) : 0;
  return {
    id: String(raw.id),
    courseId: String(raw.courseId),
    date: raw.date,
    type: LESSON_TYPES.includes(raw.type) ? raw.type : 'Lezione',
    duration,
    stage,
    // Minuto del video a cui sei arrivato (ha senso solo quando è "Iniziata")
    progress: clamp(Math.round(Number(raw.progress) || 0), 0, duration),
    topic: str(raw.topic, LIMITS.topic),
    url: normalizeUrl(str(raw.url, LIMITS.url)),
    notes: str(raw.notes, LIMITS.notes),
    scheduled: ISO_LOCAL_DT_RE.test(String(raw.scheduled)) ? raw.scheduled : '',
    updatedAt: isoTs(raw.updatedAt)
  };
}

function cleanSettings(raw) {
  const d = defaultSettings();
  if (!raw || typeof raw !== 'object') return d;
  return {
    speed: SPEED_OPTIONS.includes(Number(raw.speed)) ? Number(raw.speed) : d.speed,
    dailyMinutes: Number.isFinite(Number(raw.dailyMinutes)) ? clamp(Math.round(Number(raw.dailyMinutes)), 15, 600) : d.dailyMinutes,
    durationRule: raw.durationRule in DURATION_RULES ? raw.durationRule : d.durationRule,
    theme: THEMES.includes(raw.theme) ? raw.theme : d.theme,
    checkIn: raw.checkIn !== false
  };
}

function uniqueById(list) {
  const seen = new Set();
  return list.filter(x => (seen.has(x.id) ? false : (seen.add(x.id), true)));
}

// Restituisce uno stato nuovo e pulito (non modifica l'input). `now` serve a scartare
// lapidi e check-in scaduti.
export function sanitizeState(raw, now = Date.now()) {
  const s = freshState();
  if (!raw || typeof raw !== 'object') return s;

  s.onboarded = raw.onboarded === true;
  s.settings = cleanSettings(raw.settings);
  s.settingsUpdatedAt = isoTs(raw.settingsUpdatedAt);
  s.updatedAt = isoTs(raw.updatedAt);

  const tombCutoff = now - TOMBSTONE_DAYS * 86400000;
  if (raw.deleted && typeof raw.deleted === 'object' && !Array.isArray(raw.deleted)) {
    for (const [id, ts] of Object.entries(raw.deleted)) {
      const iso = isoTs(ts);
      if (SAFE_ID_RE.test(id) && iso && Date.parse(iso) >= tombCutoff) s.deleted[id] = iso;
    }
  }

  // Eliminato = c'è una lapide non più vecchia dell'ultima modifica del record.
  const alive = rec => !(s.deleted[rec.id] && Date.parse(s.deleted[rec.id]) >= (Date.parse(rec.updatedAt) || 0));
  s.courses = uniqueById((Array.isArray(raw.courses) ? raw.courses : []).map(cleanCourse).filter(Boolean))
    .filter(alive)
    .slice(0, LIMITS.courses);
  const courseIds = new Set(s.courses.map(c => c.id));
  s.lessons = uniqueById((Array.isArray(raw.lessons) ? raw.lessons : []).map(cleanLesson).filter(Boolean))
    .filter(l => courseIds.has(l.courseId) && alive(l))
    .slice(0, LIMITS.lessons);
  // Un record modificato dopo l'eliminazione è tornato in vita: la sua lapide non serve più.
  [...s.courses, ...s.lessons].forEach(rec => { delete s.deleted[rec.id]; });

  const checkCutoff = now - CHECKIN_KEEP_DAYS * 86400000;
  if (raw.checkIns && typeof raw.checkIns === 'object' && !Array.isArray(raw.checkIns)) {
    for (const [key, v] of Object.entries(raw.checkIns)) {
      const t = isoTs(v?.t);
      if (/^\d{4}-\d{2}-\d{2}\|[A-Za-z0-9_-]+\|[A-Za-z0-9_-]+$/.test(key) && CHECKIN_ANSWERS.includes(v?.s) && t && Date.parse(t) >= checkCutoff) {
        s.checkIns[key] = { s: v.s, t };
      }
    }
  }
  return s;
}
