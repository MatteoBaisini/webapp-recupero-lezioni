// Le quattro schermate: Oggi, Lezioni, Materie, Impostazioni.
import { DONE, STAGES, SPEED_OPTIONS, DURATION_RULES } from '../core/model.js';
import { summary, nextUp, smartPick, remainingTime, coursePace, totalExamPace, openLessons } from '../core/plan.js';
import { pendingCheckIns, lessonFromSlot } from '../core/schedule.js';
import { escapeHtml, formatHours, formatDate, formatDayMonth, formatScheduled, relativeDay, mondayOf, toIsoDate, normalizeUrl, daysBetween } from '../core/util.js';
import { state, commit } from '../store.js';
import { ui, icon, stageIcon, registerActions, toast } from './dom.js';
import { scheduleSummary } from './slots.js';

export const todayIso = () => toIsoDate(new Date());
export const courseOf = id => state.courses.find(c => c.id === id);
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const speedLabel = () => `${String(state.settings.speed).replace('.', ',')}x`;

// ---------- Pezzi riutilizzabili ----------
export function lessonRow(l) {
  const c = courseOf(l.courseId);
  if (!c) return '';
  const done = l.stage === DONE;
  const rem = remainingTime(l, state.settings.speed);
  return `
    <div class="item clickable ${done ? 'done' : ''}" data-act="openLesson" data-id="${l.id}" tabindex="0" role="button">
      <button type="button" class="ring" data-act="cycleStage" data-id="${l.id}" aria-label="Stato: ${STAGES[l.stage].label}. Tocca per cambiarlo">${stageIcon(l.stage)}</button>
      <div class="item-main">
        <div class="item-title"><span class="dot" style="background:${c.color}"></span><span class="truncate">${escapeHtml(c.name)}</span></div>
        <div class="item-sub num">${l.type} · ${formatDate(l.date)}${l.stage === 1 ? ` · al minuto ${l.progress}` : ''}</div>
        ${l.topic ? `<div class="item-topic truncate">${escapeHtml(l.topic)}</div>` : ''}
      </div>
      <div class="item-end num">
        ${done ? '<span class="faint">Fatta</span>' : `<b>${formatHours(rem)}</b>`}
        ${l.scheduled && !done ? `<div style="margin-top:4px"><span class="badge accent">${formatScheduled(l.scheduled)}</span></div>` : ''}
      </div>
    </div>`;
}

function paceBadge(p) {
  if (p.status === 'late') return `<span class="badge late">${formatHours(p.perDay)}/giorno · esame ${p.days === 0 ? 'oggi' : `tra ${p.days} gg`}</span>`;
  if (p.status === 'ok') return `<span class="badge ok">${formatHours(p.perDay)}/giorno · esame tra ${p.days} gg</span>`;
  if (p.status === 'clear') return '<span class="badge ok">In pari</span>';
  if (p.status === 'past') return '<span class="badge">Esame passato</span>';
  return '';
}

function catchUpText(sum) {
  if (!sum.daysNeeded) return 'Sei in pari';
  if (sum.daysNeeded === 1) return `In pari entro stasera con ${formatHours(state.settings.dailyMinutes)} di studio`;
  return `In pari entro ${formatDate(sum.catchUpDate)} · ${sum.daysNeeded} giorni a ${formatHours(state.settings.dailyMinutes)} al giorno`;
}

// ---------- OGGI ----------
function checkInCard() {
  const pending = pendingCheckIns(state);
  if (!pending.length) return '';
  const shown = pending.slice(0, 6);
  return `
    <section class="card accent">
      <div class="card-head">
        ${icon('bell')}<h3>Hai seguito queste lezioni?</h3><span class="spacer"></span>
        ${pending.length > 1 ? '<button type="button" class="btn sm" data-act="checkInAll">Tutte seguite</button>' : ''}
      </div>
      <div class="list">
        ${shown.map(p => `
          <div class="item" style="flex-wrap:wrap">
            <div class="item-main" style="min-width:180px">
              <div class="item-title"><span class="dot" style="background:${p.course.color}"></span><span class="truncate">${escapeHtml(p.course.name)}</span></div>
              <div class="item-sub num">${cap(formatDate(p.date))}${daysBetween(p.date, todayIso()) <= 1 ? ` (${relativeDay(p.date, todayIso())})` : ''} · ${p.slot.start}–${p.slot.end} · ${p.slot.type}</div>
            </div>
            <div class="checkin-actions">
              <button type="button" class="btn sm" data-act="checkIn" data-key="${p.key}" data-answer="attended">${icon('check')} Sì</button>
              <button type="button" class="btn sm dark" data-act="checkIn" data-key="${p.key}" data-answer="missed">L'ho persa</button>
              <button type="button" class="btn sm ghost" data-act="checkIn" data-key="${p.key}" data-answer="none" title="Lezione annullata o giorno di vacanza">Non c'era</button>
            </div>
          </div>`).join('')}
      </div>
      ${pending.length > shown.length ? `<div class="tiny muted" style="margin-top:8px">E altre ${pending.length - shown.length}…</div>` : ''}
    </section>`;
}

function summaryCard() {
  const sum = summary(state, todayIso());
  if (!sum.total) {
    return `
      <section class="card empty">
        <div class="big">📚</div>
        <h3>Nessuna lezione da recuperare</h3>
        <p>Quando ne perdi una, segnala qui o rispondi “L'ho persa” quando l'app te lo chiede.</p>
        <button type="button" class="btn primary" data-act="addLesson">${icon('plus')} Aggiungi una lezione persa</button>
      </section>`;
  }
  const counts = STAGES.map(s => state.lessons.filter(l => l.stage === s.id).length);
  const seg = id => (counts[id] ? `<div style="width:${(counts[id] / sum.total) * 100}%;background:var(--stage-${id})" title="${STAGES[id].label}: ${counts[id]}"></div>` : '');
  return `
    <section class="card">
      <div class="muted small" style="font-weight:600">${sum.open ? 'Ti manca da recuperare' : 'Tutto recuperato'}</div>
      <div class="hero-time num" style="margin-top:4px">${sum.open ? formatHours(sum.remaining) : 'In pari ✓'}</div>
      <div class="muted small num" style="margin-top:4px">${sum.open ? `${sum.open} ${sum.open === 1 ? 'lezione' : 'lezioni'} a ${speedLabel()} · ${catchUpText(sum)}` : `${sum.done} lezioni completate. Ottimo lavoro.`}</div>
      <div class="progress" aria-label="Avanzamento ${sum.pct}%">${seg(2)}${seg(1)}</div>
      <div class="legend">
        ${STAGES.map(s => `<span><i class="dot" style="width:8px;height:8px;background:var(--stage-${s.id})"></i>${s.label} <b class="num">${counts[s.id]}</b></span>`).join('')}
        <span class="spacer"></span><span class="num">${sum.pct}%</span>
      </div>
    </section>`;
}

function examWarning() {
  const t = totalExamPace(state, todayIso());
  if (!t.overBudget) return '';
  return `
    <section class="card warn">
      <div class="card-head">${icon('clock')}<h3>Così non arrivi pronto agli esami</h3></div>
      <p class="small" style="margin:0 0 10px">Per recuperare tutto prima ${t.count === 1 ? "dell'esame" : 'degli esami'} servono <b>${formatHours(t.perDay)} al giorno</b>, ma ne hai impostati ${formatHours(state.settings.dailyMinutes)}. Aumenta il tempo o guarda a velocità più alta.</p>
      <button type="button" class="btn sm" data-act="go" data-view="settings">Cambia le impostazioni</button>
    </section>`;
}

function nextUpCard() {
  const next = nextUp(state, todayIso());
  if (!next) return '';
  const l = next.lesson;
  const c = courseOf(l.courseId);
  const url = normalizeUrl(l.url);
  const [, m, d] = l.date.split('-');
  const actionLabel = l.stage === 0 ? 'Segna iniziata' : 'Segna completata';
  return `
    <div class="section-title">Prossima da guardare</div>
    <section class="card">
      <div class="row clickable" data-act="openLesson" data-id="${l.id}" style="cursor:pointer" tabindex="0" role="button">
        <div class="date-tile num" style="background:color-mix(in srgb, ${c.color} 14%, transparent);color:${c.color}"><b>${Number(d)}</b><span>${formatDayMonth(l.date).split(' ')[1] || m}</span></div>
        <div class="item-main">
          <div style="font-weight:650;font-size:16px" class="truncate">${escapeHtml(c.name)}</div>
          <div class="small muted num">${l.type} · ${formatHours(remainingTime(l, state.settings.speed))} a ${speedLabel()} · ${escapeHtml(next.reason)}</div>
          ${l.topic ? `<div class="tiny faint truncate" style="margin-top:2px">${escapeHtml(l.topic)}</div>` : ''}
        </div>
      </div>
      <div class="btn-row" style="margin-top:14px">
        ${url ? `<a class="btn" href="${escapeHtml(url)}" target="_blank" rel="noopener">${icon('play')} Guarda</a>` : `<button type="button" class="btn" data-act="openLesson" data-id="${l.id}">${icon('link')} Aggiungi il link</button>`}
        <button type="button" class="btn" data-act="planLesson" data-id="${l.id}">${icon('calendar')} Pianifica</button>
        <button type="button" class="btn dark" data-act="cycleStage" data-id="${l.id}">${icon('check')} ${actionLabel}</button>
      </div>
    </section>`;
}

function quickPickCard() {
  if (!openLessons(state).length) return '';
  const opts = [15, 30, 45, 60, 90, 120];
  let results = '';
  if (ui.pickMinutes) {
    const { fits, partial } = smartPick(state, ui.pickMinutes, todayIso());
    if (fits.length) {
      results = `<div class="list" style="margin-top:12px">${fits.map(lessonRow).join('')}</div>`;
    } else if (partial) {
      const c = courseOf(partial.lesson.courseId);
      results = `
        <div class="small" style="margin-top:12px">Nessuna lezione intera ci sta in ${formatHours(ui.pickMinutes)}.
        Puoi portare avanti <b>${escapeHtml(c.name)}</b> del ${formatDate(partial.lesson.date)} fino al <b>minuto ${partial.untilMinute}</b>.</div>
        <div class="list" style="margin-top:10px">${lessonRow(partial.lesson)}</div>`;
    }
  }
  return `
    <div class="section-title">Quanto tempo hai adesso?</div>
    <section class="card">
      <div class="chips">${opts.map(m => `<button type="button" class="chip" data-act="pick" data-min="${m}" aria-pressed="${ui.pickMinutes === m}">${formatHours(m)}</button>`).join('')}</div>
      ${results || '<div class="tiny muted" style="margin-top:10px">Ti suggerisco cosa riesci a finire, dando priorità agli esami più vicini.</div>'}
    </section>`;
}

function coursesMini() {
  if (!state.courses.length) return '';
  const today = todayIso();
  return `
    <div class="section-title">Materie</div>
    <div class="list">
      ${state.courses.map(c => {
        const p = coursePace(state, c, today);
        const open = openLessons(state, c.id).length;
        return `
          <div class="item clickable" data-act="showCourse" data-id="${c.id}" tabindex="0" role="button">
            <span class="dot" style="background:${c.color}"></span>
            <div class="item-main">
              <div class="item-title"><span class="truncate">${escapeHtml(c.name)}</span></div>
              <div class="item-sub num">${open ? `${open} da recuperare · ${formatHours(p.remaining)}` : 'Niente da recuperare'}</div>
            </div>
            <div class="item-end">${paceBadge(p)}</div>
          </div>`;
      }).join('')}
    </div>`;
}

export function renderHome() {
  const hour = new Date().getHours();
  const hello = hour < 12 ? 'Buongiorno' : hour < 18 ? 'Buon pomeriggio' : 'Buonasera';
  return `
    <h1 class="page-title">${hello}</h1>
    <p class="page-sub">${cap(formatDate(todayIso()))}</p>
    <div class="stack">${checkInCard()}${summaryCard()}${examWarning()}</div>
    ${nextUpCard()}
    ${quickPickCard()}
    ${coursesMini()}`;
}

// ---------- LEZIONI ----------
const FILTERS = [
  { id: 'open', label: 'Da fare', test: l => l.stage !== DONE },
  { id: 'started', label: 'Iniziate', test: l => l.stage === 1 },
  { id: 'scheduled', label: 'Pianificate', test: l => l.stage !== DONE && !!l.scheduled },
  { id: 'done', label: 'Completate', test: l => l.stage === DONE },
  { id: 'all', label: 'Tutte', test: () => true }
];

export function filteredLessons() {
  const f = FILTERS.find(x => x.id === ui.filter) || FILTERS[0];
  const q = ui.search.trim().toLowerCase();
  const list = state.lessons.filter(l =>
    f.test(l) &&
    (!ui.courseFilter || l.courseId === ui.courseFilter) &&
    (!q || `${courseOf(l.courseId)?.name} ${l.topic} ${l.notes} ${l.type}`.toLowerCase().includes(q))
  );
  if (ui.filter === 'scheduled') return list.sort((a, b) => a.scheduled.localeCompare(b.scheduled));
  const asc = ui.filter === 'open' || ui.filter === 'started';
  return list.sort((a, b) => (asc ? a.date.localeCompare(b.date) : b.date.localeCompare(a.date)));
}

export function lessonListHtml() {
  const list = filteredLessons();
  if (!list.length) {
    const msg = ui.search ? 'Nessun risultato per questa ricerca.' : ui.filter === 'open' ? 'Niente da recuperare qui. 🎉' : 'Nessuna lezione in questa vista.';
    return `<div class="card empty"><p style="margin:0">${msg}</p></div>`;
  }
  if (ui.filter === 'scheduled') return `<div class="list">${list.map(lessonRow).join('')}</div>`;
  const groups = new Map();
  for (const l of list) {
    const wk = mondayOf(l.date);
    if (!groups.has(wk)) groups.set(wk, []);
    groups.get(wk).push(l);
  }
  return [...groups].map(([wk, items]) => {
    const mins = items.reduce((s, l) => s + remainingTime(l, state.settings.speed), 0);
    return `
      <div class="week-label"><span>Settimana del ${formatDayMonth(wk)}</span><span class="num">${mins ? formatHours(mins) : ''}</span></div>
      <div class="list">${items.map(lessonRow).join('')}</div>`;
  }).join('');
}

export function renderLessons() {
  const sum = summary(state, todayIso(), ui.courseFilter || null);
  return `
    <div class="row" style="align-items:flex-start">
      <div class="item-main">
        <h1 class="page-title">Lezioni</h1>
        <p class="page-sub num">${sum.open} da recuperare · ${formatHours(sum.remaining)} a ${speedLabel()}</p>
      </div>
      <button type="button" class="btn primary" data-act="addLesson" style="margin-top:6px">${icon('plus')} Aggiungi</button>
    </div>
    <div class="stack">
      <div class="chips">${FILTERS.map(f => `<button type="button" class="chip" data-act="setFilter" data-filter="${f.id}" aria-pressed="${ui.filter === f.id}">${f.label}</button>`).join('')}</div>
      ${state.courses.length > 1 ? `
        <div class="chips">
          <button type="button" class="chip" data-act="setCourseFilter" data-id="" aria-pressed="${!ui.courseFilter}">Tutte le materie</button>
          ${state.courses.map(c => `<button type="button" class="chip" data-act="setCourseFilter" data-id="${c.id}" aria-pressed="${ui.courseFilter === c.id}"><i class="dot" style="background:${c.color}"></i>${escapeHtml(c.name)}</button>`).join('')}
        </div>` : ''}
      <label class="row input" style="padding:0 12px;gap:8px">
        ${icon('search')}<span class="sr-only">Cerca</span>
        <input data-input="search" type="search" placeholder="Cerca per argomento, nota, materia…" value="${escapeHtml(ui.search)}" style="border:0;outline:0;background:none;flex:1;min-height:40px;font-size:16px">
      </label>
    </div>
    <div id="lessonList">${lessonListHtml()}</div>`;
}

// ---------- MATERIE ----------
export function renderCourses() {
  const today = todayIso();
  const cards = state.courses.map(c => {
    const p = coursePace(state, c, today);
    const all = state.lessons.filter(l => l.courseId === c.id);
    const open = all.filter(l => l.stage !== DONE).length;
    const slots = scheduleSummary(c.schedule);
    return `
      <section class="card">
        <div class="card-head">
          <span class="dot" style="background:${c.color};width:12px;height:12px"></span>
          <h3 class="truncate">${escapeHtml(c.name)}</h3><span class="spacer"></span>
          <button type="button" class="btn sm" data-act="editCourse" data-id="${c.id}">${icon('edit')} Modifica</button>
        </div>
        <div class="small muted num">${all.length ? `${open} da recuperare su ${all.length}${open ? ` · ${formatHours(p.remaining)} a ${speedLabel()}` : ''}` : 'Nessuna lezione persa finora'}</div>
        <div class="row wrap" style="margin-top:10px;gap:6px">
          ${c.examDate ? `<span class="badge ${p.status === 'late' ? 'late' : 'accent'}">${icon('calendar')} Esame ${formatDate(c.examDate)}</span>` : '<span class="badge">Nessuna data d\'esame</span>'}
          ${paceBadge(p)}
        </div>
        <div class="tiny muted num" style="margin-top:10px">${slots.length ? `Orario: ${slots.join(' · ')}` : 'Orario non impostato: niente promemoria “hai seguito?”'}</div>
        <div class="btn-row" style="margin-top:12px">
          <button type="button" class="btn sm" data-act="showCourse" data-id="${c.id}">Vedi lezioni</button>
          <button type="button" class="btn sm" data-act="addLesson" data-course="${c.id}">${icon('plus')} Lezione persa</button>
        </div>
      </section>`;
  }).join('');
  return `
    <div class="row" style="align-items:flex-start">
      <div class="item-main">
        <h1 class="page-title">Materie</h1>
        <p class="page-sub">Orario, data d'esame e ritmo per arrivarci pronto.</p>
      </div>
      <button type="button" class="btn primary" data-act="editCourse" style="margin-top:6px">${icon('plus')} Nuova</button>
    </div>
    ${cards || '<div class="card empty"><p>Nessuna materia. Aggiungine una per iniziare.</p></div>'}`;
}

// ---------- IMPOSTAZIONI ----------
export function renderSettings() {
  const s = state.settings;
  return `
    <h1 class="page-title">Impostazioni</h1>
    <p class="page-sub">I dati restano su questo dispositivo.</p>

    <div class="section-title">Come studi</div>
    <div class="list">
      <div class="setting col">
        <div class="text"><b>Velocità di riproduzione</b><span>Le stime del tempo usano questa velocità.</span></div>
        <div class="seg">${SPEED_OPTIONS.map(v => `<button type="button" data-act="setSpeed" data-value="${v}" aria-pressed="${s.speed === v}">${String(v).replace('.', ',')}x</button>`).join('')}</div>
      </div>
      <div class="setting">
        <div class="text"><b>Tempo al giorno per recuperare</b><span>Serve per calcolare quando sarai in pari.</span></div>
        <div class="stepper">
          <button type="button" class="btn icon sm" data-act="stepDaily" data-delta="-15" aria-label="Meno 15 minuti">−</button>
          <output class="num">${formatHours(s.dailyMinutes)}</output>
          <button type="button" class="btn icon sm" data-act="stepDaily" data-delta="15" aria-label="Più 15 minuti">+</button>
        </div>
      </div>
      <div class="setting col">
        <div class="text"><b>Durata reale delle lezioni</b><span>Si applica alle lezioni nuove create dall'orario.</span></div>
        <div>${Object.entries(DURATION_RULES).map(([id, r]) => `
          <label class="option"><input type="radio" name="rule" value="${id}" data-act="setRule" ${s.durationRule === id ? 'checked' : ''}><div><b>${r.label}</b><span>${r.hint}</span></div></label>`).join('')}
        </div>
      </div>
      <div class="setting">
        <div class="text"><b>Chiedimi se ho seguito</b><span>Dopo ogni lezione in orario ti chiede se l'hai persa.</span></div>
        <label class="switch"><input type="checkbox" data-change="toggleCheckIn" ${s.checkIn ? 'checked' : ''} aria-label="Chiedimi se ho seguito"><span></span></label>
      </div>
    </div>

    <div class="section-title">Aspetto</div>
    <div class="list">
      <div class="setting col">
        <div class="text"><b>Tema</b></div>
        <div class="seg">${[['auto', 'Automatico'], ['light', 'Chiaro'], ['dark', 'Scuro']].map(([v, l]) => `<button type="button" data-act="setTheme" data-value="${v}" aria-pressed="${s.theme === v}">${l}</button>`).join('')}</div>
      </div>
    </div>

    <div class="section-title">Dispositivi e backup</div>
    <div class="list">
      <div class="setting">
        ${icon('devices')}
        <div class="text"><b>Collega un altro dispositivo</b><span>In arrivo: inquadri un QR code e telefono, tablet e PC restano allineati, con i dati cifrati.</span></div>
        <span class="badge">Presto</span>
      </div>
      <div class="setting">
        ${icon('download')}
        <div class="text"><b>Salva un backup</b><span>Un file con tutti i tuoi dati. Per ora è anche il modo per spostarli su un altro dispositivo.</span></div>
        <button type="button" class="btn sm" data-act="exportBackup">Scarica</button>
      </div>
      <div class="setting">
        ${icon('upload')}
        <div class="text"><b>Carica un backup</b><span>Viene unito ai dati che hai già: non perdi niente.</span></div>
        <label class="btn sm">Scegli file<input type="file" accept="application/json,.json" data-change="importBackup" hidden></label>
      </div>
    </div>

    <div class="section-title">Privacy</div>
    <div class="card small muted">
      <div class="row" style="align-items:flex-start">${icon('shield')}
        <div>Niente account, niente pubblicità, niente tracciamento. Tutto è salvato solo nel browser di questo dispositivo. Se cancelli i dati del browser li perdi, quindi ogni tanto scarica un backup.</div>
      </div>
    </div>

    <div class="section-title">Zona pericolosa</div>
    <div class="list">
      <div class="setting">
        <div class="text"><b>Elimina tutti i dati</b><span>Materie, lezioni e impostazioni di questo dispositivo.</span></div>
        <button type="button" class="btn sm danger" data-act="wipeAll"><span>Elimina</span></button>
      </div>
    </div>
    <p class="tiny faint" style="text-align:center;margin-top:24px">Webapp recupero lezioni · v<span data-version></span></p>`;
}

// ---------- Azioni comuni alle schermate ----------
registerActions({
  setFilter(el) { ui.filter = el.dataset.filter; },
  setCourseFilter(el) { ui.courseFilter = el.dataset.id; },
  showCourse(el) {
    ui.view = 'lessons';
    ui.courseFilter = el.dataset.id;
    ui.filter = 'open';
    window.scrollTo(0, 0);
  },
  pick(el) {
    const m = Number(el.dataset.min);
    ui.pickMinutes = ui.pickMinutes === m ? null : m;
  },
  cycleStage(el) {
    const l = state.lessons.find(x => x.id === el.dataset.id);
    if (!l) return;
    const before = { stage: l.stage, progress: l.progress };
    const next = (l.stage + 1) % STAGES.length;
    commit(s => {
      const x = s.lessons.find(y => y.id === l.id);
      x.stage = next;
      if (next === 0) x.progress = 0;
      return [x];
    });
    toast(`${STAGES[next].label}`, () => commit(s => {
      const x = s.lessons.find(y => y.id === l.id);
      if (!x) return [];
      Object.assign(x, before);
      return [x];
    }));
  },
  checkIn(el) { answerCheckIns([el.dataset.key], el.dataset.answer); },
  checkInAll() { answerCheckIns(pendingCheckIns(state).map(p => p.key), 'attended'); },
  setSpeed(el) { commit(s => { s.settings.speed = Number(el.dataset.value); }, { settings: true }); },
  stepDaily(el) { commit(s => { s.settings.dailyMinutes = Math.min(600, Math.max(15, s.settings.dailyMinutes + Number(el.dataset.delta))); }, { settings: true }); },
  setRule(el) { commit(s => { s.settings.durationRule = el.value; }, { settings: true }); },
  setTheme(el) { commit(s => { s.settings.theme = el.dataset.value; }, { settings: true }); }
});

function answerCheckIns(keys, answer) {
  const pending = new Map(pendingCheckIns(state).map(p => [p.key, p]));
  let added = 0;
  commit((s, nowIso) => {
    const touched = [];
    for (const key of keys) {
      const p = pending.get(key);
      if (!p) continue;
      s.checkIns[key] = { s: answer, t: nowIso };
      if (answer === 'missed') {
        const lesson = lessonFromSlot(p.course, p.slot, p.date, s.settings.durationRule, nowIso);
        s.lessons.push(lesson);
        touched.push(lesson);
        added++;
      }
    }
    return touched;
  });
  if (answer === 'missed') toast(added ? 'Aggiunta alle lezioni da recuperare' : 'Già in lista');
  else if (keys.length > 1) toast('Segnate tutte come seguite');
}
