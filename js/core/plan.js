// Calcoli di pianificazione: tempo rimanente, "in pari entro", ritmo per l'esame,
// prossima lezione da guardare, "ho X minuti".
import { DONE } from './model.js';
import { addDays, daysBetween, formatScheduled, relativeDay } from './util.js';

// Minuti di video ancora da guardare (a velocità 1x).
export function remainingVideo(l) {
  if (l.stage === DONE) return 0;
  return Math.max(0, l.duration - (l.stage === 1 ? l.progress : 0));
}

// Minuti reali che ti servono alla velocità scelta.
export function remainingTime(l, speed) {
  return Math.round(remainingVideo(l) / speed);
}

export function openLessons(state, courseId = null) {
  return state.lessons.filter(l => l.stage !== DONE && (!courseId || l.courseId === courseId));
}

export function daysToExam(course, todayIso) {
  return course.examDate ? daysBetween(todayIso, course.examDate) : null;
}

export function summary(state, todayIso, courseId = null) {
  const { speed, dailyMinutes } = state.settings;
  const all = courseId ? state.lessons.filter(l => l.courseId === courseId) : state.lessons;
  const open = all.filter(l => l.stage !== DONE);
  const remaining = open.reduce((s, l) => s + remainingTime(l, speed), 0);
  const remainingAt1x = open.reduce((s, l) => s + remainingVideo(l), 0);
  const daysNeeded = remaining > 0 ? Math.ceil(remaining / dailyMinutes) : 0;
  // Avanzamento pesato sui minuti: una lezione a metà conta metà.
  const totalMin = all.reduce((s, l) => s + l.duration, 0);
  const pct = totalMin ? Math.round(((totalMin - remainingAt1x) / totalMin) * 100) : 100;
  return {
    total: all.length,
    open: open.length,
    started: open.filter(l => l.stage === 1).length,
    done: all.length - open.length,
    scheduled: open.filter(l => l.scheduled).length,
    remaining,
    remainingAt1x,
    daysNeeded,
    // Si conta da oggi: con 1 giorno di lavoro sei in pari stasera.
    catchUpDate: daysNeeded ? addDays(todayIso, daysNeeded - 1) : null,
    pct
  };
}

// Ritmo necessario per arrivare all'esame con tutto recuperato.
// status: none (nessuna data) · clear (niente da recuperare) · ok · late (serve più del tuo tempo
// giornaliero) · past (esame passato).
export function coursePace(state, course, todayIso) {
  const { speed, dailyMinutes } = state.settings;
  const remaining = openLessons(state, course.id).reduce((s, l) => s + remainingTime(l, speed), 0);
  const days = daysToExam(course, todayIso);
  if (days === null) return { status: remaining ? 'none' : 'clear', remaining, days, perDay: null };
  if (days < 0) return { status: 'past', remaining, days, perDay: null };
  if (!remaining) return { status: 'clear', remaining, days, perDay: 0 };
  const perDay = Math.ceil(remaining / Math.max(1, days)); // il giorno dell'esame non si conta
  return { status: perDay > dailyMinutes ? 'late' : 'ok', remaining, days, perDay };
}

// Somma dei ritmi di tutte le materie con un esame in arrivo.
export function totalExamPace(state, todayIso) {
  const paces = state.courses.map(c => coursePace(state, c, todayIso)).filter(p => p.status === 'ok' || p.status === 'late');
  const perDay = paces.reduce((s, p) => s + p.perDay, 0);
  return { perDay, overBudget: perDay > state.settings.dailyMinutes, count: paces.length };
}

// Ordine di priorità: materie con l'esame più vicino, poi le lezioni più vecchie.
export function byPriority(state, todayIso) {
  const examDays = new Map(state.courses.map(c => {
    const d = daysToExam(c, todayIso);
    return [c.id, d === null || d < 0 ? Infinity : d];
  }));
  return (a, b) => (examDays.get(a.courseId) - examDays.get(b.courseId)) || a.date.localeCompare(b.date);
}

export function nextUp(state, todayIso) {
  const open = openLessons(state);
  if (!open.length) return null;
  const scheduled = open.filter(l => l.scheduled).sort((a, b) => a.scheduled.localeCompare(b.scheduled));
  if (scheduled.length) return { lesson: scheduled[0], reason: `In calendario ${formatScheduled(scheduled[0].scheduled)}` };
  const started = open.filter(l => l.stage === 1).sort((a, b) => b.progress / b.duration - a.progress / a.duration);
  if (started.length) return { lesson: started[0], reason: `Già iniziata · sei al minuto ${started[0].progress}` };
  const sorted = [...open].sort(byPriority(state, todayIso));
  const l = sorted[0];
  const course = state.courses.find(c => c.id === l.courseId);
  const days = course ? daysToExam(course, todayIso) : null;
  if (days !== null && days >= 0) return { lesson: l, reason: `Esame ${relativeDay(course.examDate, todayIso)}` };
  return { lesson: l, reason: `La più vecchia · ${relativeDay(l.date, todayIso)}` };
}

// "Ho X minuti": lezioni che finisci in quel tempo; altrimenti quanto puoi andare avanti.
export function smartPick(state, minutes, todayIso) {
  const { speed } = state.settings;
  const open = openLessons(state).sort(byPriority(state, todayIso));
  const fits = open.filter(l => remainingTime(l, speed) <= minutes).slice(0, 5);
  let partial = null;
  if (!fits.length && open.length) {
    const l = open.find(x => x.stage === 1) || open[0];
    partial = { lesson: l, untilMinute: Math.min(l.duration, (l.stage === 1 ? l.progress : 0) + Math.floor(minutes * speed)) };
  }
  return { fits, partial };
}
