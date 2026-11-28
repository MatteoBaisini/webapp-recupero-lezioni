// Procedura guidata al primo avvio: benvenuto → materie → orario → come studi.
import { COURSE_COLORS, DURATION_RULES, SPEED_OPTIONS, defaultSettings } from '../core/model.js';
import { escapeHtml, formatHours, uid, toIsoDate } from '../core/util.js';
import { state, commit } from '../store.js';
import { icon, registerActions, toast, $, $$ } from './dom.js';
import { slotEditorHtml, readSlots, hasInvalidSlots } from './slots.js';
import { syncAvailable } from '../sync/manager.js';
import { RULE_TEXT } from './views.js';

const STEPS = 4;
let step = 0;
let draft = null;
let onDone = null;

export function startOnboarding(done) {
  onDone = done;
  step = 0;
  draft = { courses: [], settings: { ...defaultSettings(), ...state.settings } };
  render();
}

const root = () => $('#onboarding');

function render() {
  const el = root();
  el.hidden = false;
  el.innerHTML = `
    <div class="ob">
      ${step > 0 ? `<div class="ob-steps" aria-label="Passo ${step} di ${STEPS - 1}">${Array.from({ length: STEPS - 1 }, (_, i) => `<i class="${i < step ? 'on' : ''}"></i>`).join('')}</div>` : ''}
      <div class="ob-body">${[welcome, courses, schedule, method][step]()}</div>
      <div class="ob-foot">${footer()}</div>
    </div>`;
  window.scrollTo(0, 0);
  if (step === 1) $('#obName')?.focus();
}

function welcome() {
  return `
    <img src="icons/icon-192.png" alt="" width="56" height="56" style="border-radius:14px;margin:24px 0 18px">
    <h1>Recupero lezioni</h1>
    <p class="lead">Segna le lezioni che perdi, vedi quanto ti manca e quando sarai in pari.</p>
    <ul class="ob-points">
      <li>Inserisci materie e orario una volta sola</li>
      <li>Segni le lezioni perse con un tocco</li>
      <li>Tempi calcolati alla tua velocità di riproduzione</li>
    </ul>
    ${syncAvailable() ? `<button type="button" class="btn ghost block" data-act="pairJoin" style="margin-top:12px">${icon('devices')} La uso già su un altro dispositivo</button>` : ''}`;
}

function courses() {
  return `
    <h1>Materie</h1>
    <p class="lead">Le materie di questo semestre. La data d'esame è facoltativa.</p>
    <form class="row" data-ob-add style="margin-bottom:14px">
      <input class="input" id="obName" maxlength="60" placeholder="es. Analisi 2" autocomplete="off" enterkeyhint="done">
      <button type="submit" class="btn primary">${icon('plus')} Aggiungi</button>
    </form>
    <div>
      ${draft.courses.map(c => `
        <div class="course-pill" data-course="${c.id}">
          <button type="button" class="swatch" style="background:${c.color};width:22px;height:22px;border-width:2px" data-act="obColor" data-id="${c.id}" aria-label="Cambia colore"></button>
          <span class="name truncate">${escapeHtml(c.name)}</span>
          <button type="button" class="btn ghost icon sm" data-act="obRemove" data-id="${c.id}" aria-label="Rimuovi ${escapeHtml(c.name)}">${icon('x')}</button>
          <label class="exam small muted">Esame il
            <input class="input" type="date" name="examDate" value="${c.examDate}" style="min-height:34px;padding:4px 8px;font-size:14px;width:auto">
          </label>
        </div>`).join('') || '<p class="small faint">Nessuna materia ancora.</p>'}
    </div>`;
}

function schedule() {
  return `
    <h1>Orario</h1>
    <p class="lead">Facoltativo. Ti permette di segnare le lezioni perse dall'orario.</p>
    ${draft.courses.map(c => `
      <section class="card">
        <div class="card-head"><span class="dot" style="background:${c.color}"></span><h3 class="truncate">${escapeHtml(c.name)}</h3></div>
        ${slotEditorHtml(c.schedule, c.id)}
      </section>`).join('')}`;
}

function method() {
  const s = draft.settings;
  const speed = v => `${String(v).replace('.', ',')}x`;
  return `
    <h1>Preferenze</h1>
    <p class="lead">Puoi cambiarle in qualsiasi momento dalle Impostazioni.</p>
    <div class="list">
      <div class="setting col">
        <span class="label">Velocità riproduzione</span>
        <div class="seg">${SPEED_OPTIONS.map(v => `<button type="button" data-act="obSpeed" data-value="${v}" aria-pressed="${s.speed === v}">${speed(v)}</button>`).join('')}</div>
      </div>
      <div class="setting">
        <span class="label">Obiettivo al giorno</span>
        <div class="stepper">
          <button type="button" class="btn icon sm" data-act="obDaily" data-delta="-15" aria-label="Meno 15 minuti">−</button>
          <output class="num">${formatHours(s.dailyMinutes)}</output>
          <button type="button" class="btn icon sm" data-act="obDaily" data-delta="15" aria-label="Più 15 minuti">+</button>
        </div>
      </div>
      <div class="setting col">
        <span class="label">Durata effettiva delle lezioni</span>
        <select class="input" name="obRule" aria-label="Durata effettiva delle lezioni">
          ${Object.keys(DURATION_RULES).map(id => `<option value="${id}" ${s.durationRule === id ? 'selected' : ''}>${RULE_TEXT[id]}</option>`).join('')}
        </select>
      </div>
    </div>`;
}

function footer() {
  if (step === 0) {
    return `
      <label class="btn">${icon('upload')} Ho un backup<input type="file" accept="application/json,.json" data-change="importBackup" hidden></label>
      <button type="button" class="btn primary" data-act="obNext">Inizia</button>`;
  }
  const next = step === STEPS - 1 ? 'Fine' : 'Avanti';
  return `
    <button type="button" class="btn" data-act="obBack">Indietro</button>
    <button type="button" class="btn primary" data-act="obNext">${next}</button>`;
}

// Legge dal DOM quello che l'utente ha scritto nel passo corrente.
function collect() {
  const el = root();
  if (step === 1) {
    $$('[data-course]', el).forEach(row => {
      const c = draft.courses.find(x => x.id === row.dataset.course);
      if (c) c.examDate = row.querySelector('[name=examDate]').value;
    });
  }
  if (step === 2) draft.courses.forEach(c => { c.schedule = readSlots(c.id, el); });
  if (step === 3) draft.settings.durationRule = el.querySelector('[name=obRule]')?.value || draft.settings.durationRule;
}

// Aggiunge la materia scritta nel campo (se c'è). Restituisce true se l'ha aggiunta.
function takeTypedCourse() {
  const name = $('#obName')?.value.trim();
  if (!name) return false;
  if (draft.courses.some(c => c.name.toLowerCase() === name.toLowerCase())) { toast('Materia già aggiunta'); return false; }
  draft.courses.push({ id: uid('c'), name: name.slice(0, 60), color: COURSE_COLORS[draft.courses.length % COURSE_COLORS.length], examDate: '', schedule: [] });
  return true;
}

function addCourse() {
  collect();
  if (takeTypedCourse()) render();
}

function finish() {
  const today = toIsoDate(new Date());
  const { courses: newCourses, settings } = draft;
  const withSchedule = newCourses.some(c => c.schedule.length);
  stopOnboarding(); // prima del commit: il ridisegno che segue deve mostrare l'app
  commit(s => {
    const created = newCourses.map(c => ({ ...c, createdAt: today }));
    s.courses.push(...created);
    s.settings = { ...s.settings, ...settings };
    s.onboarded = true;
    return created;
  }, { settings: true });
  onDone?.({ withSchedule });
}

// Form "aggiungi materia": invio da tastiera o pulsante
document.addEventListener('submit', e => {
  if (!e.target.matches('[data-ob-add]')) return;
  e.preventDefault();
  addCourse();
});

registerActions({
  obNext() {
    collect();
    if (step === 1) {
      takeTypedCourse(); // ha scritto il nome ma non ha premuto "Aggiungi"
      if (!draft.courses.length) { toast('Aggiungi almeno una materia'); $('#obName')?.focus(); return false; }
    }
    if (step === 2 && draft.courses.some(c => hasInvalidSlots(c.id, root()))) {
      toast("Controlla gli orari: la fine deve essere dopo l'inizio");
      return false;
    }
    if (step === STEPS - 1) finish();
    else { step++; render(); }
    return false;
  },
  obBack() { collect(); step = Math.max(0, step - 1); render(); return false; },
  obRemove(el) { collect(); draft.courses = draft.courses.filter(c => c.id !== el.dataset.id); render(); return false; },
  obColor(el) {
    collect();
    const c = draft.courses.find(x => x.id === el.dataset.id);
    c.color = COURSE_COLORS[(COURSE_COLORS.indexOf(c.color) + 1) % COURSE_COLORS.length];
    render();
    return false;
  },
  obSpeed(el) { collect(); draft.settings.speed = Number(el.dataset.value); render(); return false; },
  obDaily(el) {
    collect();
    draft.settings.dailyMinutes = Math.min(600, Math.max(15, draft.settings.dailyMinutes + Number(el.dataset.delta)));
    render();
    return false;
  }
});

export function isOnboarding() {
  return draft !== null;
}

// Interrompe la procedura (es. è stato caricato un backup).
export function stopOnboarding() {
  draft = null;
  root().hidden = true;
  root().innerHTML = '';
}
