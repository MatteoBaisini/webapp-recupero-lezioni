// Editor dell'orario settimanale di una materia (usato nella procedura guidata e nella scheda materia).
import { LESSON_TYPES } from '../core/model.js';
import { DAY_NAMES, DAY_SHORT, TIME_RE, formatHours, timeToMin, uid } from '../core/util.js';
import { icon, registerActions, $$ } from './dom.js';

const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0];

// Orari a passi di 5 minuti (7:00–22:00): più veloce dei selettori d'ora nativi, sul telefono è una rotella.
const pad = n => String(n).padStart(2, '0');
const TIMES = Array.from({ length: (22 - 7) * 12 + 1 }, (_, i) => { const m = 7 * 60 + i * 5; return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`; });

function timeSelect(name, value, label) {
  const list = TIMES.includes(value) || !TIME_RE.test(value) ? TIMES : [...TIMES, value].sort();
  return `<select class="input num" name="${name}" aria-label="${label}">${list.map(t => `<option ${t === value ? 'selected' : ''}>${t}</option>`).join('')}</select>`;
}

function slotHtml(s) {
  const mins = TIME_RE.test(s.start) && TIME_RE.test(s.end) ? timeToMin(s.end) - timeToMin(s.start) : 0;
  return `
    <div class="slot-block" data-slot-id="${s.id}">
      <div class="slot-row">
        <select class="input" name="dow" aria-label="Giorno">
          ${DAY_ORDER.map(d => `<option value="${d}" ${d === s.dow ? 'selected' : ''}>${DAY_NAMES[d]}</option>`).join('')}
        </select>
        ${timeSelect('start', s.start, 'Inizio')}
        ${timeSelect('end', s.end, 'Fine')}
        <button type="button" class="btn ghost icon sm" data-act="removeSlot" aria-label="Rimuovi orario">${icon('x')}</button>
      </div>
      <div class="slot-meta">
        <select class="input sm" name="type" aria-label="Tipo">
          ${LESSON_TYPES.map(t => `<option ${t === s.type ? 'selected' : ''}>${t}</option>`).join('')}
        </select>
        <span class="tiny muted num" data-len>${mins > 0 ? formatHours(mins) : ''}</span>
      </div>
    </div>`;
}

export function slotEditorHtml(slots, scope) {
  return `
    <div data-slots="${scope}">${slots.map(slotHtml).join('')}</div>
    <button type="button" class="btn sm" style="margin-top:8px" data-act="addSlot" data-scope="${scope}">${icon('plus')} Aggiungi un orario</button>`;
}

// Legge gli slot validi dal DOM (quelli incompleti o con fine prima dell'inizio vengono ignorati).
export function readSlots(scope, root = document) {
  const box = root.querySelector(`[data-slots="${scope}"]`);
  if (!box) return [];
  return $$('.slot-block', box).map(b => ({
    id: b.dataset.slotId,
    dow: Number(b.querySelector('[name=dow]').value),
    start: b.querySelector('[name=start]').value,
    end: b.querySelector('[name=end]').value,
    type: b.querySelector('[name=type]').value
  })).filter(s => TIME_RE.test(s.start) && TIME_RE.test(s.end) && timeToMin(s.end) - timeToMin(s.start) >= 15);
}

// Ci sono righe compilate male? (per avvisare invece di scartarle in silenzio)
export function hasInvalidSlots(scope, root = document) {
  const box = root.querySelector(`[data-slots="${scope}"]`);
  return box ? $$('.slot-block', box).length !== readSlots(scope, root).length : false;
}

registerActions({
  addSlot(el) {
    const box = document.querySelector(`[data-slots="${el.dataset.scope}"]`);
    const last = readSlots(el.dataset.scope).at(-1);
    const next = last
      ? { id: uid('s'), dow: DAY_ORDER[(DAY_ORDER.indexOf(last.dow) + 1) % 7], start: last.start, end: last.end, type: last.type }
      : { id: uid('s'), dow: 1, start: '09:00', end: '11:00', type: 'Lezione' };
    box.insertAdjacentHTML('beforeend', slotHtml(next));
  },
  removeSlot(el) {
    el.closest('.slot-block').remove();
  }
});

// Aggiorna la durata mostrata mentre si cambiano gli orari.
document.addEventListener('change', e => {
  const block = e.target.closest?.('.slot-block');
  if (!block || !['start', 'end'].includes(e.target.name)) return;
  const s = block.querySelector('[name=start]').value;
  const endSel = block.querySelector('[name=end]');
  // Inizio spostato oltre la fine: la fine segue (stessa durata, di solito 2h).
  if (e.target.name === 'start' && timeToMin(endSel.value) <= timeToMin(s)) {
    const want = Math.min(22 * 60, timeToMin(s) + 120);
    const v = `${pad(Math.floor(want / 60))}:${pad(want % 60)}`;
    if ([...endSel.options].some(o => o.value === v)) endSel.value = v;
  }
  const en = endSel.value;
  const mins = TIME_RE.test(s) && TIME_RE.test(en) ? timeToMin(en) - timeToMin(s) : 0;
  block.querySelector('[data-len]').textContent = mins >= 15 ? formatHours(mins) : 'orario non valido';
});

export function scheduleSummary(schedule) {
  const order = s => DAY_ORDER.indexOf(s.dow) * 1440 + timeToMin(s.start);
  return [...schedule].sort((a, b) => order(a) - order(b)).map(s => `${DAY_SHORT[s.dow]} ${s.start}–${s.end}`);
}
