// Fogli modali: dettaglio lezione, aggiunta lezione, materia, pianificazione sul calendario.
import { STAGES, DONE, LESSON_TYPES, COURSE_COLORS } from '../core/model.js';
import { remainingTime } from '../core/plan.js';
import { addableSlots, lessonFromSlot } from '../core/schedule.js';
import { buildEvent, buildIcs, googleCalendarUrl } from '../core/calendar.js';
import { escapeHtml, formatHours, formatDate, uid, normalizeUrl, addDays, ISO_DATE_RE, toIsoDate } from '../core/util.js';
import { state, commit, replaceState } from '../store.js';
import { icon, openSheet, closeSheet, registerActions, toast, armOrRun, download, $, $$ } from './dom.js';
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
// Aggiungi lezione persa (dall'orario o a mano)
// =========================================================================
let addMode = 'slots';
let addCourse = '';

export function openAddLesson(courseId = '') {
  if (!state.courses.length) { toast('Prima aggiungi una materia'); return; }
  addCourse = courseId;
  const hasSchedule = state.courses.some(c => c.schedule.length && (!courseId || c.id === courseId));
  addMode = hasSchedule ? 'slots' : 'manual';
  renderAddSheet();
}

function renderAddSheet() {
  const hasSchedule = state.courses.some(c => c.schedule.length);
  const body = addMode === 'slots' ? slotsPickerHtml() : manualFormHtml();
  openSheet({
    title: 'Aggiungi lezione persa',
    body: `
      ${hasSchedule ? `
        <div class="seg" style="margin-bottom:14px">
          <button type="button" data-act="addMode" data-mode="slots" aria-pressed="${addMode === 'slots'}">Dall'orario</button>
          <button type="button" data-act="addMode" data-mode="manual" aria-pressed="${addMode === 'manual'}">A mano</button>
        </div>` : ''}
      ${body}`,
    foot: addMode === 'manual'
      ? '<button type="button" class="btn" data-act="closeSheet">Annulla</button><button type="button" class="btn primary" data-act="saveNewLesson">Aggiungi</button>'
      : '<button type="button" class="btn" data-act="closeSheet">Fatto</button>'
  });
}

function slotsPickerHtml() {
  const slots = addableSlots(state, new Date(), 28).filter(p => !addCourse || p.course.id === addCourse);
  if (!slots.length) {
    return `<div class="empty small"><p>Nessuna lezione dell'orario nelle ultime 4 settimane da aggiungere.</p>
      <button type="button" class="btn sm" data-act="addMode" data-mode="manual">Aggiungila a mano</button></div>`;
  }
  return `
    <p class="small muted" style="margin:0 0 10px">Lezioni in orario nelle ultime 4 settimane. Tocca quelle che hai perso.</p>
    <div class="list">
      ${slots.map(p => `
        <div class="item">
          <span class="dot" style="background:${p.course.color}"></span>
          <div class="item-main">
            <div class="item-title"><span class="truncate">${escapeHtml(p.course.name)}</span></div>
            <div class="item-sub num">${formatDate(p.date)} · ${p.slot.start}–${p.slot.end} · ${p.slot.type}</div>
          </div>
          <button type="button" class="btn sm" data-act="addFromSlot" data-key="${p.key}">${icon('plus')} Persa</button>
        </div>`).join('')}
    </div>`;
}

function manualFormHtml() {
  const course = addCourse || state.courses[0].id;
  return `
    <form class="form" id="newLessonForm">
      <div class="grid-2">
        <label class="field"><span>Materia</span><select class="input" name="courseId">${courseOptions(course)}</select></label>
        <label class="field"><span>Data</span><input class="input" type="date" name="date" value="${todayIso()}" required></label>
      </div>
      <div class="grid-2">
        <label class="field"><span>Tipo</span><select class="input" name="type">${typeOptions('Lezione')}</select></label>
        <label class="field"><span>Durata video (min)</span><input class="input num" type="number" name="duration" min="5" max="600" value="90" inputmode="numeric"></label>
      </div>
      <label class="field"><span>Argomento <span class="faint">(facoltativo)</span></span><textarea class="input" name="topic" rows="2"></textarea></label>
      <label class="field"><span>Link alla registrazione <span class="faint">(facoltativo)</span></span><input class="input" type="url" name="url" placeholder="https://…" inputmode="url"></label>
    </form>`;
}

function addFromSlot(el) {
  const p = addableSlots(state, new Date(), 28).find(x => x.key === el.dataset.key);
  if (!p) return false;
  commit((s, nowIso) => {
    const lesson = lessonFromSlot(p.course, p.slot, p.date, s.settings.durationRule, nowIso);
    s.lessons.push(lesson);
    delete s.deleted[lesson.id];
    s.checkIns[p.key] = { s: 'missed', t: nowIso };
    return [lesson];
  });
  const row = el.closest('.item');
  el.outerHTML = `<span class="badge ok">${icon('check')} Aggiunta</span>`;
  row.classList.add('done');
  return false;
}

function saveNewLesson() {
  const form = $('#newLessonForm');
  if (!ISO_DATE_RE.test(form.date.value)) { toast('Inserisci una data valida'); return; }
  commit((s, nowIso) => {
    const lesson = {
      id: uid('l'), courseId: form.courseId.value, date: form.date.value, type: form.type.value,
      duration: Math.min(600, Math.max(5, Math.round(Number(form.duration.value) || 90))),
      stage: 0, progress: 0, topic: form.topic.value.trim(), url: normalizeUrl(form.url.value), notes: '', scheduled: ''
    };
    s.lessons.push(lesson);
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
  addLesson(el) { openAddLesson(el.dataset.course || ''); return false; },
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
  addMode(el) { addMode = el.dataset.mode; renderAddSheet(); return false; },
  addFromSlot,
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

