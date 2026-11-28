// Eventi di calendario per una sessione di recupero: link Google Calendar e file .ics.
// Gli orari sono "locali" (senza fuso): il calendario li legge nell'ora del dispositivo.
import { formatDayMonth, normalizeUrl } from './util.js';

function compact(d) {
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}T${p(d.getHours())}${p(d.getMinutes())}00`;
}

export function buildEvent(lesson, course, startLocal, minutes) {
  const start = new Date(`${startLocal}:00`);
  const end = new Date(start.getTime() + minutes * 60000);
  const url = normalizeUrl(lesson.url);
  return {
    uid: `${lesson.id}@webapp-recupero-lezioni`,
    title: `Recupero ${course.name} · ${lesson.type.toLowerCase()} del ${formatDayMonth(lesson.date)}`,
    details: [
      lesson.topic && `Argomento: ${lesson.topic}`,
      url && `Registrazione: ${url}`,
      lesson.notes && `Note: ${lesson.notes}`
    ].filter(Boolean).join('\n'),
    start: compact(start),
    end: compact(end)
  };
}

export function googleCalendarUrl(ev, timeZone) {
  const q = new URLSearchParams({ action: 'TEMPLATE', text: ev.title, dates: `${ev.start}/${ev.end}`, details: ev.details });
  if (timeZone) q.set('ctz', timeZone);
  return `https://calendar.google.com/calendar/render?${q}`;
}

function icsText(s) {
  return String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}

// Le righe .ics non devono superare 75 byte (UTF-8): si spezzano con "a capo + spazio",
// senza tagliare a metà un carattere accentato.
const utf8Len = ch => new TextEncoder().encode(ch).length;
function fold(line) {
  const out = [];
  let cur = '';
  let bytes = 0;
  for (const ch of line) {
    const n = utf8Len(ch);
    if (bytes + n > 74) {
      out.push(cur);
      cur = ' ';
      bytes = 1;
    }
    cur += ch;
    bytes += n;
  }
  out.push(cur);
  return out.join('\r\n');
}

export function buildIcs(ev, nowUtc = new Date()) {
  const stamp = nowUtc.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//webapp-recupero-lezioni//IT',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    `UID:${ev.uid}`,
    `DTSTAMP:${stamp}`,
    `DTSTART:${ev.start}`,
    `DTEND:${ev.end}`,
    `SUMMARY:${icsText(ev.title)}`,
    `DESCRIPTION:${icsText(ev.details)}`,
    'END:VEVENT',
    'END:VCALENDAR'
  ].map(fold).join('\r\n') + '\r\n';
}
