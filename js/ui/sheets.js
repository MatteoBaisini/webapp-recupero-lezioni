// Fogli modali: dettaglio lezione, aggiunta lezione, materia, pianificazione sul calendario.
import { STAGES, DONE, LESSON_TYPES, COURSE_COLORS } from '../core/model.js';
import { remainingTime } from '../core/plan.js';
import { effectiveMinutes, slotMinutes, lessonIdForSlot, checkInKey } from '../core/schedule.js';
import { buildEvent, buildIcs, googleCalendarUrl } from '../core/calendar.js';
import { escapeHtml, formatHours, formatDate, uid, normalizeUrl, addDays, ISO_DATE_RE, toIsoDate, DAY_NAMES, dayOfWeek, timeToMin, nowMinutes } from '../core/util.js';
import { state, commit, replaceState } from '../store.js';
import { icon, openSheet, closeSheet, registerActions, toast, armOrRun, download, ui, $, $$ } from './dom.js';
import { slotEditorHtml, readSlots, hasInvalidSlots } from './slots.js';
import { courseOf, todayIso } from './views.js';

const speedLabel = () => `${String(state.settings.speed).replace('.', ',')}x`;
const snapshot = () => JSON.parse(JSON.stringify(state));

function courseOptions(selected) {
  return state.courses.map(c => `<option value="${c.id}" ${c.id === selected ? 'selected' : ''}>${escapeHtml(c.name)}</option>`).join('');
}
function typeOptions(selected) {
  return LESSON_TYPES.map(t => `<option ${t === selected ? 'selected' : ''}>${t}</option>`).join('');
}

// =========================================================================
// Dettaglio lezione
// =========================================================================
export function openLesson(id) {
  const l = state.lessons.find(x => x.id === id);
  if (!l) return;
  const c = courseOf(l.courseId);
  const url = normalizeUrl(l.url);
  const dlg = openSheet({
    title: `${escapeHtml(c.name)} · ${formatDate(l.date)}`,
    body: `
      <form class="form" id="lessonForm" data-id="${l.id}">
        <input type="hidden" name="stage" value="${l.stage}">
        <div class="seg" role="group" aria-label="Stato">
          ${STAGES.map(s => `<button type="button" data-act="pickStage" data-stage="${s.id}" aria-pressed="${l.stage === s.id}">${s.label}</button>`).join('')}
        </div>
        <div class="field" data-progress ${l.stage === 1 ? '' : 'hidden'}>
          <span>Sei arrivato al minuto</span>
          <div class="row">
            <input type="range" name="progressRange" min="0" max="${l.duration}" value="${l.progress}" aria-label="Minuto raggiunto">
            <input class="input num" type="number" name="progress" min="0" max="${l.duration}" value="${l.progress}" style="width:84px" inputmode="numeric">
          </div>
          <small data-remaining></small>
        </div>
        ${url ? `<a class="btn" href="${escapeHtml(url)}" target="_blank" rel="noopener">${icon('play')} Apri la registrazione</a>` : ''}
        <div class="grid-2">
          <label class="field"><span>Materia</span><select class="input" name="courseId">${courseOptions(l.courseId)}</select></label>
          <label class="field"><span>Data</span><input class="input" type="date" name="date" value="${l.date}" required></label>
        </div>
        <div class="grid-2">
          <label class="field"><span>Tipo</span><select class="input" name="type">${typeOptions(l.type)}</select></label>
          <label class="field"><span>Durata video (min)</span><input class="input num" type="number" name="duration" min="5" max="600" value="${l.duration}" inputmode="numeric"></label>
        </div>
        <label class="field"><span>Argomento</span><textarea class="input" name="topic" rows="3" placeholder="Di cosa parlava?">${escapeHtml(l.topic)}</textarea></label>
        <label class="field"><span>Link alla registrazione</span><input class="input" type="url" name="url" value="${escapeHtml(l.url)}" placeholder="https://…" inputmode="url"><small>WeBeep, Moodle, Teams, YouTube… quello che usa il tuo ateneo.</small></label>
        <label class="field"><span>Note</span><textarea class="input" name="notes" rows="3" placeholder="Appunti, slide, esercizi da fare…">${escapeHtml(l.notes)}</textarea></label>
        <div class="btn-row">
          <button type="button" class="btn" data-act="planLesson" data-id="${l.id}">${icon('calendar')} ${l.scheduled ? 'Cambia pianificazione' : 'Pianifica'}</button>
          <button type="button" class="btn danger" data-act="deleteLesson" data-id="${l.id}">${icon('trash')}<span>Elimina</span></button>
        </div>
      </form>`,
    foot: `<button type="button" class="btn" data-act="closeSheet">Annulla</button><button type="button" class="btn primary" data-act="saveLesson">Salva</button>`
  });

  const form = $('#lessonForm', dlg);
  const range = form.progressRange;
  const num = form.progress;
  const updateRemaining = () => {
    const dur = Number(form.duration.value) || l.duration;
    const left = Math.max(0, dur - (Number(num.value) || 0));
    $('[data-remaining]', form).textContent = `Ti mancano ${formatHours(left / state.settings.speed)} a ${speedLabel()}`;
  };
  range.addEventListener('input', () => { num.value = range.value; updateRemaining(); });
  num.addEventListener('input', () => { range.value = num.value; updateRemaining(); });
  form.duration.addEventListener('input', () => { range.max = num.max = form.duration.value; updateRemaining(); });
  updateRemaining();
}

function saveLesson() {
  const form = $('#lessonForm');
  if (!form) return;
  if (!ISO_DATE_RE.test(form.date.value)) { toast('Inserisci una data valida'); return; }
  const id = form.dataset.id;
  const stage = Number(form.stage.value);
  const duration = Math.min(600, Math.max(5, Math.round(Number(form.duration.value) || 90)));
  commit(s => {
    const l = s.lessons.find(x => x.id === id);
    if (!l) return [];
    Object.assign(l, {
      stage,
      progress: stage === 1 ? Math.min(duration, Math.max(0, Math.round(Number(form.progress.value) || 0))) : 0,
      courseId: form.courseId.value,
      date: form.date.value,
      type: form.type.value,
      duration,
      topic: form.topic.value.trim(),
      url: normalizeUrl(form.url.value),
      notes: form.notes.value.trim()
    });
    if (stage === DONE) l.scheduled = '';
    return [l];
  });
  closeSheet();
  toast('Salvata');
}

function deleteLesson(el) {
  armOrRun(el, () => {
    const before = snapshot();
    commit((s, nowIso) => {
      s.lessons = s.lessons.filter(l => l.id !== el.dataset.id);
      s.deleted[el.dataset.id] = nowIso;
    });
    closeSheet();
    toast('Lezione eliminata', () => replaceState(before));
  });
}

// =========================================================================
// Orario settimanale ("+ Segna persa") e nuova lezione
// =========================================================================
const WEEK = [1, 2, 3, 4, 5, 6, 0];

// Ultima data (oggi compreso, se la lezione è già finita) in cui cade quello slot.
function lastOccurrence(slot, now = new Date()) {
  const today = toIsoDate(now);
  let back = (now.getDay() - slot.dow + 7) % 7;
  if (back === 0 && nowMinutes(now) < timeToMin(slot.end)) back = 7;
  return addDays(today, -back);
}

export function openTimetable() {
  if (!state.courses.length) { toast('Prima aggiungi una materia'); return; }
  const rule = state.settings.durationRule;
  const days = WEEK.map(dow => ({
    dow,
    slots: state.courses.flatMap(c => c.schedule.filter(s => s.dow === dow).map(s => ({ c, s })))
      .sort((a, b) => timeToMin(a.s.start) - timeToMin(b.s.start))
  })).filter(d => d.slots.length || d.dow >= 1 && d.dow <= 5);
  const any = days.some(d => d.slots.length);
  openSheet({
    title: 'Orario',
    wide: true,
    body: any ? `
      <div class="tt">
        ${days.map(d => `
          <div class="tt-day${d.slots.length ? '' : ' is-empty'}">
            <div class="tt-head">${DAY_NAMES[d.dow]}</div>
            ${d.slots.map(({ c, s }) => `
              <div class="tt-slot">
                <div class="tt-course"><span class="dot" style="background:${c.color}"></span><span class="truncate">${escapeHtml(c.name)}</span></div>
                <div class="tiny muted num">${s.start}–${s.end} · eff. ${formatHours(effectiveMinutes(slotMinutes(s), rule))}${s.type !== 'Lezione' ? ` · ${s.type}` : ''}</div>
                <button type="button" class="btn sm block" data-act="markMissed" data-course="${c.id}" data-slot="${s.id}">+ Segna persa</button>
              </div>`).join('') || '<div class="tiny faint tt-empty">Nessuna lezione</div>'}
          </div>`).join('')}
      </div>` : `
      <div class="empty small">
        <p>Non hai ancora inserito l'orario delle materie.</p>
        <button type="button" class="btn sm" data-act="goCourses">Imposta l'orario</button>
      </div>`,
    foot: `<button type="button" class="btn" data-act="newLesson">${icon('plus')} Lezione fuori orario</button>`
  });
}

// Form "Nuova lezione". `prefill` arriva da "+ Segna persa".
export function openNewLesson(prefill = {}) {
  if (!state.courses.length) { toast('Prima aggiungi una materia'); return; }
  const courseId = prefill.courseId || (ui.view === 'lessons' && ui.courseFilter) || state.courses[0].id;
  openSheet({
    title: 'Nuova lezione da recuperare',
    body: `
      <form class="form" id="newLessonForm" data-slot="${prefill.slotId || ''}">
        <div class="grid-2">
          <label class="field"><span>Materia</span><select class="input" name="courseId">${courseOptions(courseId)}</select></label>
          <label class="field"><span>Tipo</span><select class="input" name="type">${typeOptions(prefill.type || 'Lezione')}</select></label>
        </div>
        <div class="grid-2">
          <label class="field"><span>Data originale</span><input class="input" type="date" name="date" value="${prefill.date || todayIso()}" required></label>
          <label class="field"><span>Durata effettiva (min)</span><input class="input num" type="number" name="duration" min="5" max="600" step="5" value="${prefill.duration || defaultDuration(courseId)}" inputmode="numeric"></label>
        </div>
        <div class="chips" data-dur-chips>${durationChips(courseId)}</div>
        <label class="field"><span>Argomento <span class="faint">(opzionale)</span></span><input class="input" name="topic" maxlength="300" placeholder="es. Serie di Fourier"></label>
        <label class="field"><span>Link registrazione <span class="faint">(opzionale)</span></span><input class="input" type="url" name="url" placeholder="https://…" inputmode="url"></label>
      </form>`,
    foot: '<button type="button" class="btn" data-act="closeSheet">Annulla</button><button type="button" class="btn primary" data-act="saveNewLesson">Aggiungi</button>'
  });
  const form = $('#newLessonForm');
  form.courseId.addEventListener('change', () => {
    form.dataset.slot = '';
    form.duration.value = defaultDuration(form.courseId.value);
    $('[data-dur-chips]', form).innerHTML = durationChips(form.courseId.value);
  });
}

// Durate effettive degli slot della materia (es. 2h → 1h 30m), per i pulsanti rapidi.
function courseDurations(courseId) {
  const c = courseOf(courseId);
  const mins = (c?.schedule || []).map(s => effectiveMinutes(slotMinutes(s), state.settings.durationRule));
  return [...new Set(mins)].sort((a, b) => a - b);
}
function defaultDuration(courseId) {
  return courseDurations(courseId)[0] || effectiveMinutes(120, state.settings.durationRule);
}
function durationChips(courseId) {
  const list = courseDurations(courseId);
  const opts = list.length ? list : [90, 135].map(m => m);
  return opts.map(m => `<button type="button" class="chip" data-act="setDuration" data-min="${m}">${formatHours(m)}</button>`).join('');
}

function markMissed(el) {
  const c = courseOf(el.dataset.course);
  const s = c?.schedule.find(x => x.id === el.dataset.slot);
  if (!s) return false;
  openNewLesson({
    courseId: c.id, slotId: s.id, type: s.type, date: lastOccurrence(s),
    duration: effectiveMinutes(slotMinutes(s), state.settings.durationRule)
  });
  return false;
}

function saveNewLesson() {
  const form = $('#newLessonForm');
  if (!ISO_DATE_RE.test(form.date.value)) { toast('Inserisci una data valida'); return; }
  const courseId = form.courseId.value;
  const date = form.date.value;
  // Da "Segna persa": stesso id della lezione dell'orario, così non si duplica col "hai seguito?".
  const slot = courseOf(courseId)?.schedule.find(x => x.id === form.dataset.slot && x.dow === dayOfWeek(date));
  const id = slot ? lessonIdForSlot(courseId, date, slot.id) : uid('l');
  if (state.lessons.some(l => l.id === id)) { toast('Questa lezione è già in lista'); return; }
  commit((s, nowIso) => {
    const lesson = {
      id, courseId, date, type: form.type.value,
      duration: Math.min(600, Math.max(5, Math.round(Number(form.duration.value) || 90))),
      stage: 0, progress: 0, topic: form.topic.value.trim(), url: normalizeUrl(form.url.value), notes: '', scheduled: ''
    };
    s.lessons.push(lesson);
    delete s.deleted[id];
    if (slot) s.checkIns[checkInKey(date, courseId, slot.id)] = { s: 'missed', t: nowIso };
    return [lesson];
  });
  closeSheet();
  toast('Lezione aggiunta');
}

// =========================================================================
// Materia (nuova o modifica)
// =========================================================================
export function openCourse(id = null) {
  const c = id ? courseOf(id) : null;
  const color = c?.color || COURSE_COLORS[state.courses.length % COURSE_COLORS.length];
  openSheet({
    title: c ? 'Modifica materia' : 'Nuova materia',
    body: `
      <form class="form" id="courseForm" data-id="${c?.id || ''}">
        <label class="field"><span>Nome</span><input class="input" name="name" maxlength="60" value="${escapeHtml(c?.name || '')}" placeholder="es. Analisi 2" required></label>
        <div class="field"><span>Colore</span>
          <input type="hidden" name="color" value="${color}">
          <div class="swatches">${COURSE_COLORS.map(col => `<button type="button" class="swatch" style="background:${col}" data-act="pickColor" data-color="${col}" aria-pressed="${col === color}" aria-label="Colore ${col}"></button>`).join('')}</div>
        </div>
        <label class="field"><span>Data dell'esame <span class="faint">(facoltativa)</span></span>
          <input class="input" type="date" name="examDate" value="${c?.examDate || ''}">
          <small>Ti dico quanti minuti al giorno servono per arrivarci con tutto recuperato.</small>
        </label>
        <div class="field"><span>Orario settimanale <span class="faint">(facoltativo)</span></span>
          <small>Con l'orario, dopo ogni lezione l'app ti chiede se l'hai seguita.</small>
          <div style="margin-top:4px">${slotEditorHtml(c?.schedule || [], 'course')}</div>
        </div>
        ${c ? `<button type="button" class="btn danger" data-act="deleteCourse" data-id="${c.id}">${icon('trash')}<span>Elimina materia e le sue lezioni</span></button>` : ''}
      </form>`,
    foot: `<button type="button" class="btn" data-act="closeSheet">Annulla</button><button type="button" class="btn primary" data-act="saveCourse">${c ? 'Salva' : 'Crea materia'}</button>`
  });
  if (!c) setTimeout(() => $('#courseForm [name=name]')?.focus(), 50);
}

function saveCourse() {
  const form = $('#courseForm');
  const name = form.name.value.trim();
  if (!name) { toast('Dai un nome alla materia'); form.name.focus(); return; }
  if (hasInvalidSlots('course', form)) { toast("Controlla l'orario: la fine deve essere dopo l'inizio"); return; }
  const id = form.dataset.id;
  const data = { name, color: form.color.value, examDate: form.examDate.value, schedule: readSlots('course', form) };
  commit(s => {
    if (id) {
      const c = s.courses.find(x => x.id === id);
      if (!c) return [];
      Object.assign(c, data);
      return [c];
    }
    const c = { id: uid('c'), createdAt: todayIso(), ...data };
    s.courses.push(c);
    return [c];
  });
  closeSheet();
  toast(id ? 'Materia salvata' : 'Materia creata');
}

function deleteCourse(el) {
  armOrRun(el, () => {
    const before = snapshot();
    const id = el.dataset.id;
    commit((s, nowIso) => {
      s.lessons.filter(l => l.courseId === id).forEach(l => { s.deleted[l.id] = nowIso; });
      s.lessons = s.lessons.filter(l => l.courseId !== id);
      s.courses = s.courses.filter(c => c.id !== id);
      s.deleted[id] = nowIso;
    });
    closeSheet();
    toast('Materia eliminata', () => replaceState(before));
  });
}

// =========================================================================
// Pianifica sul calendario
// =========================================================================
let planId = null;

export function openPlan(id) {
  const l = state.lessons.find(x => x.id === id);
  if (!l) return;
  planId = id;
  const c = courseOf(l.courseId);
  const today = todayIso();
  const tomorrow = addDays(today, 1);
  const [date, time] = l.scheduled ? l.scheduled.split('T') : [today, '15:00'];
  // Scorciatoie: solo gli orari di oggi non ancora passati
  const nowMin = new Date().getHours() * 60 + new Date().getMinutes();
  const chips = [['Oggi 15:00', today, '15:00'], ['Oggi 18:00', today, '18:00'], ['Oggi 21:00', today, '21:00'], ['Domani 9:00', tomorrow, '09:00'], ['Domani 15:00', tomorrow, '15:00']]
    .filter(([, d, t]) => d !== today || Number(t.slice(0, 2)) * 60 > nowMin);
  openSheet({
    title: 'Pianifica il recupero',
    body: `
      <form class="form" id="planForm">
        <div class="small muted">${escapeHtml(c.name)} · ${l.type} del ${formatDate(l.date)}</div>
        <div class="chips wrap">${chips.map(([lab, d, t]) => `<button type="button" class="chip" data-act="planChip" data-date="${d}" data-time="${t}">${lab}</button>`).join('')}</div>
        <div class="grid-2">
          <label class="field"><span>Giorno</span><input class="input" type="date" name="date" value="${date}"></label>
          <label class="field"><span>Ora</span><input class="input" type="time" name="time" value="${time}"></label>
        </div>
        <label class="check"><input type="checkbox" name="buffer" checked> Aggiungi 15 minuti per sistemare gli appunti</label>
        <div class="small muted num" data-plan-info></div>
      </form>`,
    foot: `
      ${l.scheduled ? '<button type="button" class="btn ghost" data-act="clearPlan">Rimuovi</button>' : ''}
      <button type="button" class="btn" data-act="planIcs">${icon('download')} File .ics</button>
      <button type="button" class="btn primary" data-act="planGoogle">${icon('calendar')} Google Calendar</button>`
  });
  const form = $('#planForm');
  form.addEventListener('input', updatePlanInfo);
  updatePlanInfo();
}

function planMinutes() {
  const l = state.lessons.find(x => x.id === planId);
  const form = $('#planForm');
  return remainingTime(l, state.settings.speed) + (form.buffer.checked ? 15 : 0);
}

function updatePlanInfo() {
  const form = $('#planForm');
  if (!form) return;
  form.querySelector('[data-plan-info]').textContent = `Blocco di ${formatHours(planMinutes())} (video a ${speedLabel()}${form.buffer.checked ? ' + 15m di appunti' : ''}). Funziona con Google, Apple e Outlook.`;
}

function savePlan() {
  const form = $('#planForm');
  if (!ISO_DATE_RE.test(form.date.value) || !form.time.value) { toast('Scegli giorno e ora'); return null; }
  const start = `${form.date.value}T${form.time.value}`;
  const minutes = planMinutes();
  let ev = null;
  commit(s => {
    const l = s.lessons.find(x => x.id === planId);
    if (!l) return [];
    l.scheduled = start;
    ev = buildEvent(l, s.courses.find(c => c.id === l.courseId), start, minutes);
    return [l];
  });
  return ev;
}

registerActions({
  openLesson(el) { openLesson(el.dataset.id); return false; },
  addLesson(el) { openNewLesson(el.dataset.course ? { courseId: el.dataset.course } : {}); return false; },
  openTimetable() { openTimetable(); return false; },
  newLesson() { openNewLesson(); return false; },
  markMissed,
  setDuration(el) { $('#newLessonForm').duration.value = el.dataset.min; return false; },
  goCourses() { closeSheet(); ui.view = 'courses'; },
  editCourse(el) { openCourse(el.dataset.id || null); return false; },
  planLesson(el) { openPlan(el.dataset.id); return false; },
  pickStage(el) {
    const form = el.closest('form');
    form.stage.value = el.dataset.stage;
    $$('[data-act=pickStage]', form).forEach(b => b.setAttribute('aria-pressed', b === el));
    form.querySelector('[data-progress]').hidden = el.dataset.stage !== '1';
    return false;
  },
  saveLesson() { saveLesson(); return false; },
  deleteLesson(el) { deleteLesson(el); return false; },
  saveNewLesson() { saveNewLesson(); return false; },
  pickColor(el) {
    const form = el.closest('form');
    form.color.value = el.dataset.color;
    $$('.swatch', form).forEach(b => b.setAttribute('aria-pressed', b === el));
    return false;
  },
  saveCourse() { saveCourse(); return false; },
  deleteCourse(el) { deleteCourse(el); return false; },
  planChip(el) {
    const form = $('#planForm');
    form.date.value = el.dataset.date;
    form.time.value = el.dataset.time;
    updatePlanInfo();
    return false;
  },
  planGoogle() {
    const ev = savePlan();
    if (!ev) return false;
    window.open(googleCalendarUrl(ev, Intl.DateTimeFormat().resolvedOptions().timeZone), '_blank', 'noopener');
    closeSheet();
    toast('Pianificata: completa il salvataggio su Google Calendar');
    return false;
  },
  planIcs() {
    const ev = savePlan();
    if (!ev) return false;
    download(`recupero-${toIsoDate(new Date())}.ics`, buildIcs(ev), 'text/calendar;charset=utf-8');
    closeSheet();
    toast('File .ics scaricato: aprilo per aggiungerlo al calendario');
    return false;
  },
  clearPlan() {
    commit(s => {
      const l = s.lessons.find(x => x.id === planId);
      if (!l) return [];
      l.scheduled = '';
      return [l];
    });
    closeSheet();
    toast('Pianificazione rimossa');
    return false;
  }
});

