// Editor dell'orario settimanale di una materia (usato nella procedura guidata e nella scheda materia).
import { LESSON_TYPES } from '../core/model.js';
import { DAY_NAMES, DAY_SHORT, TIME_RE, formatHours, timeToMin, uid } from '../core/util.js';
import { icon, registerActions, $$ } from './dom.js';

const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0];

function slotHtml(s) {
  const mins = TIME_RE.test(s.start) && TIME_RE.test(s.end) ? timeToMin(s.end) - timeToMin(s.start) : 0;
  return `
    <div class="slot-block" data-slot-id="${s.id}">
      <div class="slot-row">
        <select class="input" name="dow" aria-label="Giorno">
          ${DAY_ORDER.map(d => `<option value="${d}" ${d === s.dow ? 'selected' : ''}>${DAY_NAMES[d]}</option>`).join('')}
        </select>
        <select class="input" name="type" aria-label="Tipo">
          ${LESSON_TYPES.map(t => `<option ${t === s.type ? 'selected' : ''}>${t}</option>`).join('')}
        </select>
        <button type="button" class="btn ghost icon sm" data-act="removeSlot" aria-label="Rimuovi orario">${icon('x')}</button>
      </div>
      <div class="slot-row">
        <input class="input num" type="time" name="start" value="${s.start}" aria-label="Inizio">
        <input class="input num" type="time" name="end" value="${s.end}" aria-label="Fine">
        <span class="tiny muted num slot-len" data-len>${mins > 0 ? formatHours(mins) : ''}</span>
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
  const en = block.querySelector('[name=end]').value;
  const mins = TIME_RE.test(s) && TIME_RE.test(en) ? timeToMin(en) - timeToMin(s) : 0;
  block.querySelector('[data-len]').textContent = mins >= 15 ? formatHours(mins) : 'orario non valido';
});

export function scheduleSummary(schedule) {
  const order = s => DAY_ORDER.indexOf(s.dow) * 1440 + timeToMin(s.start);
  return [...schedule].sort((a, b) => order(a) - order(b)).map(s => `${DAY_SHORT[s.dow]} ${s.start}–${s.end}`);
}
