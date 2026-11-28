import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freshState, sanitizeState, DONE } from '../js/core/model.js';
import { mergeStates } from '../js/core/merge.js';
import { effectiveMinutes, pendingCheckIns, addableSlots, lessonFromSlot, lessonIdForSlot, checkInKey } from '../js/core/schedule.js';
import { summary, coursePace, nextUp, smartPick, remainingTime, totalExamPace } from '../js/core/plan.js';
import { buildEvent, buildIcs, googleCalendarUrl } from '../js/core/calendar.js';
import { parseBackup, exportBackup } from '../js/core/backup.js';
import { addDays, mondayOf, formatHours, normalizeUrl, escapeHtml, daysBetween } from '../js/core/util.js';

const T0 = '2026-11-01T10:00:00.000Z';
const T1 = '2026-11-02T10:00:00.000Z';
const T2 = '2026-11-03T10:00:00.000Z';
const NOW = Date.parse('2026-11-28T12:00:00Z');

function course(over = {}) {
  return { id: 'c_ana', name: 'Analisi 2', color: '#2563EB', examDate: '', schedule: [], createdAt: '2026-11-01', updatedAt: T0, ...over };
}
function lesson(over = {}) {
  return { id: 'l_1', courseId: 'c_ana', date: '2026-11-10', type: 'Lezione', duration: 90, stage: 0, progress: 0, topic: '', url: '', notes: '', scheduled: '', updatedAt: T0, ...over };
}
function st(over = {}) {
  return { ...freshState(), onboarded: true, courses: [course()], lessons: [lesson()], ...over };
}

// ---------------------------------------------------------------- util
test('date: addDays, mondayOf, daysBetween', () => {
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(mondayOf('2026-11-29'), '2026-11-23'); // domenica → lunedì precedente
  assert.equal(mondayOf('2026-11-23'), '2026-11-23');
  assert.equal(daysBetween('2026-11-28', '2026-12-01'), 3);
});

test('formatHours e url sicuri', () => {
  assert.equal(formatHours(135), '2h 15m');
  assert.equal(formatHours(45), '45m');
  assert.equal(formatHours(120), '2h');
  assert.equal(normalizeUrl('javascript:alert(1)'), '');
  assert.equal(normalizeUrl('webeep.polimi.it/x'), 'https://webeep.polimi.it/x');
  assert.equal(escapeHtml('<b x="1">'), '&lt;b x=&quot;1&quot;&gt;');
});

// ---------------------------------------------------------------- model
test('sanitize: scarta dati non validi e lezioni orfane', () => {
  const s = sanitizeState({
    courses: [course(), { id: 'bad id!', name: 'X' }, { id: 'c_empty', name: '   ' }],
    lessons: [
      lesson(),
      lesson({ id: 'l_orphan', courseId: 'c_missing' }),
      lesson({ id: '"><img>', courseId: 'c_ana' }),
      lesson({ id: 'l_2', stage: 7, duration: 99999, progress: -3, url: 'javascript:x', scheduled: 'boh' })
    ],
    settings: { speed: 3, dailyMinutes: 5, durationRule: 'nope', theme: 'pink' }
  }, NOW);
  assert.deepEqual(s.courses.map(c => c.id), ['c_ana']);
  assert.deepEqual(s.lessons.map(l => l.id), ['l_1', 'l_2']);
  const l2 = s.lessons[1];
  assert.equal(l2.stage, 0);
  assert.equal(l2.duration, 600);
  assert.equal(l2.progress, 0);
  assert.equal(l2.url, '');
  assert.equal(l2.scheduled, '');
  assert.deepEqual(s.settings, { speed: 1.25, dailyMinutes: 15, durationRule: 'perHour', theme: 'light', checkIn: true });
});

test('sanitize: elimina lapidi e check-in scaduti', () => {
  const s = sanitizeState(st({
    deleted: { l_old: '2026-01-01T00:00:00Z', l_new: '2026-11-20T00:00:00Z' },
    checkIns: { '2026-01-05|c_ana|s_1': { s: 'attended', t: '2026-01-05T12:00:00Z' }, '2026-11-25|c_ana|s_1': { s: 'none', t: '2026-11-25T12:00:00Z' } }
  }), NOW);
  assert.deepEqual(Object.keys(s.deleted), ['l_new']);
  assert.deepEqual(Object.keys(s.checkIns), ['2026-11-25|c_ana|s_1']);
});

// ---------------------------------------------------------------- merge
test('merge: vince la modifica più recente', () => {
  const a = st({ lessons: [lesson({ stage: 1, progress: 30, updatedAt: T1 })] });
  const b = st({ lessons: [lesson({ stage: 2, updatedAt: T2 })] });
  assert.equal(mergeStates(a, b, NOW).lessons[0].stage, 2);
  assert.equal(mergeStates(b, a, NOW).lessons[0].stage, 2);
});

test('merge: unisce lezioni diverse e rispetta le eliminazioni', () => {
  const a = st({ lessons: [lesson(), lesson({ id: 'l_a' })] });
  const b = st({ lessons: [lesson({ id: 'l_b' })], deleted: { l_1: T1 } });
  const m = mergeStates(a, b, NOW);
  assert.deepEqual(m.lessons.map(l => l.id).sort(), ['l_a', 'l_b']);
  assert.equal(m.deleted.l_1, T1);
});

test("merge: una modifica successiva all'eliminazione la fa rivivere", () => {
  const a = st({ lessons: [lesson({ updatedAt: T2, topic: 'ripresa' })] });
  const b = st({ lessons: [], deleted: { l_1: T1 } });
  assert.equal(mergeStates(a, b, NOW).lessons[0].topic, 'ripresa');
});

test('merge: eliminare una materia elimina anche le sue lezioni', () => {
  const a = st();
  const b = st({ courses: [], lessons: [], deleted: { c_ana: T1, l_1: T1 } });
  const m = mergeStates(a, b, NOW);
  assert.equal(m.courses.length, 0);
  assert.equal(m.lessons.length, 0);
});

test('merge: impostazioni dal dispositivo modificato per ultimo', () => {
  const a = st({ settings: { ...freshState().settings, speed: 1.5 }, settingsUpdatedAt: T1 });
  const b = st({ settings: { ...freshState().settings, speed: 2 }, settingsUpdatedAt: T2 });
  assert.equal(mergeStates(a, b, NOW).settings.speed, 2);
});

// ---------------------------------------------------------------- orario
const SLOT = { id: 's_mar', dow: 2, start: '08:15', end: '11:15', type: 'Lezione' }; // martedì, 3h

test('durate effettive', () => {
  assert.equal(effectiveMinutes(180, 'full'), 180);
  assert.equal(effectiveMinutes(120, 'quarter'), 105);
  assert.equal(effectiveMinutes(120, 'perHour'), 90);
  assert.equal(effectiveMinutes(180, 'perHour'), 135);
});

test('check-in: chiede solo lezioni finite, dalla creazione della materia', () => {
  const s = sanitizeState(st({ courses: [course({ schedule: [SLOT], createdAt: '2026-11-20' })], lessons: [] }), NOW);
  // Martedì 24/11 alle 10:00: la lezione di oggi non è ancora finita, quella del 17 è prima della creazione
  assert.equal(pendingCheckIns(s, new Date(2026, 10, 24, 10, 0)).length, 0);
  // Martedì 24/11 alle 12:00: finita
  const p = pendingCheckIns(s, new Date(2026, 10, 24, 12, 0));
  assert.equal(p.length, 1);
  assert.equal(p[0].date, '2026-11-24');
});

test('check-in: sparisce dopo la risposta o se la lezione è già in lista', () => {
  const now = new Date(2026, 10, 26, 9, 0);
  const base = st({ courses: [course({ schedule: [SLOT], createdAt: '2026-11-20' })], lessons: [] });
  const answered = sanitizeState({ ...base, checkIns: { [checkInKey('2026-11-24', 'c_ana', 's_mar')]: { s: 'attended', t: T2 } } }, NOW);
  assert.equal(pendingCheckIns(answered, now).length, 0);
  const listed = sanitizeState({ ...base, lessons: [lesson({ id: lessonIdForSlot('c_ana', '2026-11-24', 's_mar') })] }, NOW);
  assert.equal(pendingCheckIns(listed, now).length, 0);
  const off = sanitizeState({ ...base, settings: { ...base.settings, checkIn: false } }, NOW);
  assert.equal(pendingCheckIns(off, now).length, 0);
});

test('slot aggiungibili e lezione generata', () => {
  const s = sanitizeState(st({ courses: [course({ schedule: [SLOT] })], lessons: [] }), NOW);
  const slots = addableSlots(s, new Date(2026, 10, 26, 9, 0), 21);
  assert.deepEqual(slots.map(x => x.date), ['2026-11-24', '2026-11-17', '2026-11-10']);
  const l = lessonFromSlot(s.courses[0], SLOT, '2026-11-24', 'perHour', T2);
  assert.equal(l.duration, 135);
  assert.equal(l.id, 'l_ana_20261124_mar');
});

// ---------------------------------------------------------------- piano
test('summary: tempo rimanente con lezione a metà', () => {
  const s = sanitizeState(st({
    settings: { ...freshState().settings, speed: 1.5, dailyMinutes: 60 },
    lessons: [lesson({ duration: 90 }), lesson({ id: 'l_2', duration: 90, stage: 1, progress: 45 }), lesson({ id: 'l_3', stage: DONE })]
  }), NOW);
  const sum = summary(s, '2026-11-28');
  assert.equal(sum.open, 2);
  assert.equal(sum.remaining, 60 + 30); // 90/1.5 + 45/1.5
  assert.equal(sum.daysNeeded, 2);
  assert.equal(sum.catchUpDate, '2026-11-29');
  assert.equal(sum.pct, Math.round((270 - 135) / 270 * 100));
});

test("ritmo per l'esame", () => {
  const s = sanitizeState(st({
    settings: { ...freshState().settings, speed: 1, dailyMinutes: 30 },
    courses: [course({ examDate: '2026-12-08' })],
    lessons: [lesson({ duration: 300 })]
  }), NOW);
  const p = coursePace(s, s.courses[0], '2026-11-28');
  assert.equal(p.days, 10);
  assert.equal(p.perDay, 30);
  assert.equal(p.status, 'ok');
  const late = coursePace(s, s.courses[0], '2026-12-05');
  assert.equal(late.status, 'late');
  assert.equal(totalExamPace(s, '2026-12-05').overBudget, true);
  assert.equal(coursePace(s, s.courses[0], '2026-12-09').status, 'past');
});

test('prossima: pianificata > iniziata > esame più vicino > più vecchia', () => {
  const courses = [course(), course({ id: 'c_fis', name: 'Fisica', examDate: '2026-12-10' })];
  const lessons = [lesson({ id: 'l_old', date: '2026-10-01' }), lesson({ id: 'l_fis', courseId: 'c_fis', date: '2026-11-20' })];
  let s = sanitizeState(st({ courses, lessons }), NOW);
  assert.equal(nextUp(s, '2026-11-28').lesson.id, 'l_fis');
  s = sanitizeState(st({ courses, lessons: [...lessons, lesson({ id: 'l_started', stage: 1, progress: 10 })] }), NOW);
  assert.equal(nextUp(s, '2026-11-28').lesson.id, 'l_started');
  s = sanitizeState(st({ courses, lessons: [...lessons, lesson({ id: 'l_plan', scheduled: '2026-11-29T15:00' })] }), NOW);
  assert.equal(nextUp(s, '2026-11-28').lesson.id, 'l_plan');
});

test('ho X minuti: intere se ci stanno, altrimenti fin dove arrivi', () => {
  const s = sanitizeState(st({
    settings: { ...freshState().settings, speed: 1.5 },
    lessons: [lesson({ duration: 90 }), lesson({ id: 'l_long', duration: 180, date: '2026-11-01' })]
  }), NOW);
  assert.deepEqual(smartPick(s, 60, '2026-11-28').fits.map(l => l.id), ['l_1']);
  const r = smartPick(s, 30, '2026-11-28');
  assert.equal(r.fits.length, 0);
  assert.equal(r.partial.lesson.id, 'l_long');
  assert.equal(r.partial.untilMinute, 45);
  assert.equal(remainingTime(s.lessons[0], 1.5), 60);
});

// ---------------------------------------------------------------- calendario
test('evento .ics valido e link Google', () => {
  const ev = buildEvent(lesson({ topic: 'Serie di Fourier, Parseval; esercizi' }), course(), '2026-11-29T15:00', 75);
  assert.equal(ev.start, '20261129T150000');
  assert.equal(ev.end, '20261129T161500');
  const ics = buildIcs(ev, new Date(T2));
  assert.match(ics, /^BEGIN:VCALENDAR\r\n/);
  assert.match(ics, /Fourier\\, Parseval\\; esercizi/);
  for (const line of ics.split('\r\n')) assert.ok(new TextEncoder().encode(line).length <= 75, line);
  assert.match(googleCalendarUrl(ev, 'Europe/Rome'), /dates=20261129T150000%2F20261129T161500/);
});

// ---------------------------------------------------------------- backup
test('backup: esporta e reimporta', () => {
  const s = sanitizeState(st(), NOW);
  const back = parseBackup(exportBackup(s), '2026-11-28');
  assert.equal(back.lessons.length, 1);
  assert.equal(back.courses[0].name, 'Analisi 2');
});

test('backup: converte il formato della vecchia app', () => {
  const legacy = { lessons: [{ id: 'acso-2026-11-19', courseId: 'ACSO', date: '2026-11-19', type: 'Lezione', duration: 135, stage: 1 }], speed: 1.5, dailyHours: 2.5, theme: 'dark' };
  const s = parseBackup(JSON.stringify(legacy), '2026-11-28');
  assert.equal(s.courses[0].name, 'ACSO');
  assert.equal(s.lessons[0].courseId, s.courses[0].id);
  assert.equal(s.settings.dailyMinutes, 150);
  assert.equal(s.settings.speed, 1.5);
  assert.equal(s.onboarded, true);
});

test('backup: file non valido', () => {
  assert.throws(() => parseBackup('ciao', '2026-11-28'), /non è un backup valido/);
  assert.throws(() => parseBackup('{"foo":1}', '2026-11-28'), /non è un backup di questa app/);
});
