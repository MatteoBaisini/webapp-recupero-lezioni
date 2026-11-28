// Orario settimanale: durate effettive, "hai seguito?" e lezioni generate dagli slot.
import { addDays, dayOfWeek, timeToMin, nowMinutes, toIsoDate } from './util.js';

export function slotMinutes(slot) {
  return timeToMin(slot.end) - timeToMin(slot.start);
}

// Minuti di lezione reale per uno slot, secondo la regola scelta nelle impostazioni.
export function effectiveMinutes(slotMins, rule) {
  if (rule === 'quarter') return Math.max(15, slotMins - 15);
  if (rule === 'perHour') return Math.max(15, Math.round(slotMins * 0.75));
  return slotMins;
}

export function checkInKey(date, courseId, slotId) {
  return `${date}|${courseId}|${slotId}`;
}

// Id deterministico: se due dispositivi segnano "persa" la stessa lezione, non si duplica.
export function lessonIdForSlot(courseId, date, slotId) {
  return `l_${courseId.replace(/^c_/, '')}_${date.replace(/-/g, '')}_${slotId.replace(/^s_/, '')}`;
}

export function sortSlots(schedule) {
  const key = s => ((s.dow + 6) % 7) * 1440 + timeToMin(s.start); // lunedì per primo
  return [...schedule].sort((a, b) => key(a) - key(b));
}

// Tutti gli slot già passati negli ultimi `lookback` giorni (oggi compreso, se finiti).
export function pastSlots(state, { now = new Date(), lookback = 7, fromCreation = false } = {}) {
  const today = toIsoDate(now);
  const nowMin = nowMinutes(now);
  const out = [];
  for (let back = 0; back <= lookback; back++) {
    const date = addDays(today, -back);
    const dow = dayOfWeek(date);
    for (const course of state.courses) {
      if (fromCreation && date < course.createdAt) continue;
      for (const slot of course.schedule) {
        if (slot.dow !== dow) continue;
        if (back === 0 && timeToMin(slot.end) > nowMin) continue;
        out.push({ date, course, slot, key: checkInKey(date, course.id, slot.id), lessonId: lessonIdForSlot(course.id, date, slot.id) });
      }
    }
  }
  return out.sort((a, b) => b.date.localeCompare(a.date) || timeToMin(a.slot.start) - timeToMin(b.slot.start));
}

// Lezioni dell'orario a cui non hai ancora risposto ("l'hai seguita?").
export function pendingCheckIns(state, now = new Date()) {
  if (!state.settings.checkIn) return [];
  const lessonIds = new Set(state.lessons.map(l => l.id));
  return pastSlots(state, { now, lookback: 7, fromCreation: true })
    .filter(p => !state.checkIns[p.key] && !lessonIds.has(p.lessonId) && !state.deleted[p.lessonId]);
}

// Slot recenti che si possono aggiungere come "persi" (non sono già in lista).
export function addableSlots(state, now = new Date(), lookback = 21) {
  const lessonIds = new Set(state.lessons.map(l => l.id));
  return pastSlots(state, { now, lookback }).filter(p => !lessonIds.has(p.lessonId));
}

export function lessonFromSlot(course, slot, date, rule, nowIso = new Date().toISOString()) {
  return {
    id: lessonIdForSlot(course.id, date, slot.id),
    courseId: course.id,
    date,
    type: slot.type,
    duration: effectiveMinutes(slotMinutes(slot), rule),
    stage: 0,
    progress: 0,
    topic: '',
    url: '',
    notes: '',
    scheduled: '',
    updatedAt: nowIso
  };
}
