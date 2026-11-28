// Piccoli helper puri: id, date, formattazione. Niente DOM, testabili con Node.

export const SAFE_ID_RE = /^[A-Za-z0-9_-]{1,100}$/;
export const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const ISO_LOCAL_DT_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
export const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export const DAY_NAMES = ['Domenica', 'Lunedì', 'Martedì', 'Mercoledì', 'Giovedì', 'Venerdì', 'Sabato'];
export const DAY_SHORT = ['Dom', 'Lun', 'Mar', 'Mer', 'Gio', 'Ven', 'Sab'];
const MONTH_SHORT = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];

export function uid(prefix) {
  const raw = globalThis.crypto?.randomUUID
    ? globalThis.crypto.randomUUID()
    : Math.random().toString(36).slice(2) + Date.now().toString(36);
  return `${prefix}_${raw.replace(/-/g, '').slice(0, 12)}`;
}

// ---------- Date (sempre in ora locale, formato YYYY-MM-DD) ----------
export function toIsoDate(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function parseIsoLocal(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(iso, n) {
  const d = parseIsoLocal(iso);
  d.setDate(d.getDate() + n);
  return toIsoDate(d);
}

export function daysBetween(fromIso, toIso) {
  return Math.round((parseIsoLocal(toIso) - parseIsoLocal(fromIso)) / 86400000);
}

export function dayOfWeek(iso) {
  return parseIsoLocal(iso).getDay();
}

export function mondayOf(iso) {
  const dow = dayOfWeek(iso);
  return addDays(iso, dow === 0 ? -6 : 1 - dow);
}

export function timeToMin(t) {
  const [h, m] = String(t).split(':').map(Number);
  return h * 60 + m;
}

export function nowMinutes(d = new Date()) {
  return d.getHours() * 60 + d.getMinutes();
}

// ---------- Formattazione ----------
export function formatHours(mins) {
  const m = Math.max(0, Math.round(mins));
  const h = Math.floor(m / 60);
  const r = m % 60;
  if (h === 0) return `${r}m`;
  return r === 0 ? `${h}h` : `${h}h ${String(r).padStart(2, '0')}m`;
}

export function formatDate(iso) {
  if (!iso) return '—';
  const d = parseIsoLocal(iso);
  return `${DAY_SHORT[d.getDay()].toLowerCase()} ${d.getDate()} ${MONTH_SHORT[d.getMonth()]}`;
}

export function formatDayMonth(iso) {
  if (!iso) return '—';
  const d = parseIsoLocal(iso);
  return `${d.getDate()} ${MONTH_SHORT[d.getMonth()]}`;
}

export function formatScheduled(dt) {
  if (!dt) return '';
  const [date, time] = dt.split('T');
  return `${formatDate(date)} ${time}`;
}

export function relativeDay(iso, todayIso) {
  const diff = daysBetween(iso, todayIso);
  if (diff === 0) return 'oggi';
  if (diff === 1) return 'ieri';
  if (diff === -1) return 'domani';
  if (diff < 0) return `tra ${-diff} giorni`;
  return `${diff} giorni fa`;
}

export function escapeHtml(str) {
  return String(str ?? '').replace(/[&<>"']/g, s => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[s]));
}

export function normalizeUrl(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (/^https?:\/\//i.test(s)) return s;
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(s)) return ''; // javascript:, data:, ecc.
  return `https://${s}`;
}

export function clamp(n, min, max) {
  return Math.min(max, Math.max(min, n));
}
