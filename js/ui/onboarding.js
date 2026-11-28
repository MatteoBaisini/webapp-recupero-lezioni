// Procedura guidata al primo avvio: benvenuto → materie → orario → come studi.
import { COURSE_COLORS, DURATION_RULES, SPEED_OPTIONS, defaultSettings } from '../core/model.js';
import { escapeHtml, formatHours, uid, toIsoDate } from '../core/util.js';
import { state, commit } from '../store.js';
import { icon, registerActions, toast, $, $$ } from './dom.js';
import { slotEditorHtml, readSlots, hasInvalidSlots } from './slots.js';
import { syncAvailable } from '../sync/manager.js';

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
  const f = (ic, t, d) => `<div class="feature"><div class="ic-wrap">${icon(ic)}</div><div><b>${t}</b><p>${d}</p></div></div>`;
  return `
    <img src="icons/icon-192.png" alt="" width="64" height="64" style="border-radius:16px;margin:12px 0 18px">
    <h1>Recupera le lezioni perse, senza ansia.</h1>
    <p class="lead">Ti dice cosa ti manca, quanto tempo ci vuole e cosa guardare adesso.</p>
    ${f('bell', 'Non devi ricordarti cosa hai saltato', "Dopo ogni lezione in orario ti chiede se l'hai seguita. Un tocco e finisce in lista.")}
    ${f('clock', 'Sai quando sarai in pari', 'Calcola il tempo reale alla tua velocità di riproduzione e il ritmo che serve per ogni esame.')}
    ${f('zap', 'Hai 30 minuti? Ti dice cosa guardare', 'E ricorda il minuto a cui ti eri fermato.')}
    ${f('shield', 'I tuoi dati restano tuoi', 'Niente account e niente tracciamento. Se usi più dispositivi, i dati viaggiano cifrati.')}
    ${syncAvailable() ? `<button type="button" class="btn ghost block" data-act="pairJoin" style="margin-top:8px">${icon('devices')} La uso già su un altro dispositivo</button>` : ''}`;
}

function courses() {
  return `
    <h1>Che materie segui?</h1>
    <p class="lead">Basta il nome. La data d'esame è facoltativa, ma serve per dirti quanto studiare ogni giorno.</p>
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
    <h1>Quando hai lezione?</h1>
    <p class="lead">Con l'orario non devi segnare niente a mano: dopo ogni lezione l'app ti chiede “l'hai seguita?”. Puoi anche saltare questo passo.</p>
    ${draft.courses.map(c => `
      <section class="card">
        <div class="card-head"><span class="dot" style="background:${c.color}"></span><h3 class="truncate">${escapeHtml(c.name)}</h3></div>
        ${slotEditorHtml(c.schedule, c.id)}
      </section>`).join('')}`;
}

function method() {
  const s = draft.settings;
  return `
    <h1>Come studi?</h1>
    <p class="lead">Serve per stimare bene i tempi. Puoi cambiarlo quando vuoi.</p>
    <div class="field"><span class="label">Quanto dura davvero una lezione?</span>
      <div>${Object.entries(DURATION_RULES).map(([id, r]) => `
        <label class="option"><input type="radio" name="obRule" value="${id}" ${s.durationRule === id ? 'checked' : ''}><div><b>${r.label}</b><span>${r.hint}</span></div></label>`).join('')}
      </div>
    </div>
    <div class="field" style="margin-top:20px"><span class="label">A che velocità guardi le registrazioni?</span>
      <div class="seg">${SPEED_OPTIONS.map(v => `<button type="button" data-act="obSpeed" data-value="${v}" aria-pressed="${s.speed === v}">${String(v).replace('.', ',')}x</button>`).join('')}</div>
    </div>
    <div class="field" style="margin-top:20px"><span class="label">Quanto tempo al giorno puoi dedicare al recupero?</span>
      <div class="stepper">
        <button type="button" class="btn icon" data-act="obDaily" data-delta="-15" aria-label="Meno 15 minuti">−</button>
        <output class="num" style="font-size:18px;min-width:90px">${formatHours(s.dailyMinutes)}</output>
        <button type="button" class="btn icon" data-act="obDaily" data-delta="15" aria-label="Più 15 minuti">+</button>
      </div>
    </div>`;
}

function footer() {
  if (step === 0) {
    return `
      <label class="btn">${icon('upload')} Ho un backup<input type="file" accept="application/json,.json" data-change="importBackup" hidden></label>
      <button type="button" class="btn primary" data-act="obNext">Iniziamo</button>`;
  }
  const next = step === STEPS - 1 ? 'Fatto, si parte' : 'Avanti';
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
  if (step === 3) draft.settings.durationRule = el.querySelector('[name=obRule]:checked')?.value || draft.settings.durationRule;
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
