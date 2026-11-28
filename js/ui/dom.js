// Helper di interfaccia: icone, toast, foglio modale (dialog) e registro delle azioni.
import { escapeHtml } from '../core/util.js';

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

// Azioni richiamate dai pulsanti con data-act="nome" (delegazione degli eventi in app.js).
export const actions = {};
export function registerActions(map) {
  Object.assign(actions, map);
}

// Stato dell'interfaccia (non salvato).
export const ui = {
  view: 'home',
  filter: 'open',
  courseFilter: '',
  search: '',
  pickMinutes: null
};

const P = {
  home: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01"/>',
  book: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5z"/><path d="M4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  play: '<path d="M7 4.5v15l12-7.5z"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7"/>',
  calendar: '<rect x="3" y="4.5" width="18" height="16.5" rx="2"/><path d="M3 9.5h18M8 2.5v4M16 2.5v4"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  download: '<path d="M12 3v12M7 10l5 5 5-5M4 20h16"/>',
  upload: '<path d="M12 15V3M7 8l5-5 5 5M4 20h16"/>',
  bell: '<path d="M6 8a6 6 0 1 1 12 0c0 7 3 8 3 8H3s3-1 3-8M10 21h4"/>',
  devices: '<rect x="2" y="4" width="14" height="11" rx="2"/><rect x="17" y="8" width="5" height="12" rx="1.5"/><path d="M6 19h6"/>',
  shield: '<path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
  zap: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>'
};

export function icon(name, cls = 'ic') {
  const filled = name === 'play' ? 'fill="currentColor" stroke="none"' : 'fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"';
  return `<svg class="${cls}" viewBox="0 0 24 24" ${filled} aria-hidden="true">${P[name] || ''}</svg>`;
}

export function stageIcon(stage) {
  if (stage === 0) return '<svg viewBox="0 0 24 24" fill="none" stroke="var(--stage-0)" stroke-width="1.8"><circle cx="12" cy="12" r="8.5" stroke-dasharray="3.2 2.5"/></svg>';
  if (stage === 1) return '<svg viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="8.5" stroke="var(--stage-1)" stroke-width="1.8"/><path d="M12 3.5A8.5 8.5 0 0 1 12 20.5Z" fill="var(--stage-1)"/></svg>';
  return '<svg viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="9" fill="var(--stage-2)"/><path d="M8.3 12.2l2.5 2.5 4.9-5" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
}

// ---------- Toast (con eventuale "Annulla") ----------
let toastTimer = null;
let toastUndo = null;
export function toast(msg, undo = null) {
  const el = $('#toast');
  toastUndo = undo;
  el.innerHTML = `<span>${escapeHtml(msg)}</span>${undo ? '<button type="button" data-act="toastUndo">Annulla</button>' : ''}`;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.classList.remove('show'); toastUndo = null; }, undo ? 5000 : 2600);
}
registerActions({
  toastUndo() {
    const fn = toastUndo;
    toastUndo = null;
    $('#toast').classList.remove('show');
    if (fn) fn();
  }
});

// ---------- Foglio modale ----------
let onSheetClose = null;
export function openSheet({ title, body, foot = '', onClose = null, wide = false }) {
  const dlg = $('#sheet');
  dlg.innerHTML = `
    <div class="sheet-head">
      <h2>${title}</h2>
      <button type="button" class="btn ghost icon sm" data-act="closeSheet" aria-label="Chiudi">${icon('x')}</button>
    </div>
    <div class="sheet-body">${body}</div>
    ${foot ? `<div class="sheet-foot">${foot}</div>` : ''}`;
  onSheetClose = onClose;
  dlg.classList.toggle('wide', wide);
  if (!dlg.open) dlg.showModal();
  dlg.querySelector('.sheet-body').scrollTop = 0;
  return dlg;
}

export function closeSheet() {
  const dlg = $('#sheet');
  if (dlg.open) dlg.close();
}

export function initSheet() {
  const dlg = $('#sheet');
  dlg.addEventListener('close', () => {
    const fn = onSheetClose;
    onSheetClose = null;
    if (fn) fn();
  });
  // Tocco sullo sfondo = chiudi
  dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });
}
registerActions({ closeSheet });

// Pulsante "Elimina" a due tocchi, senza finestre di conferma del browser.
export function armOrRun(el, run) {
  if (el.classList.contains('armed')) { run(); return; }
  el.classList.add('armed');
  const label = el.querySelector('span') || el;
  const prev = label.textContent;
  label.textContent = 'Tocca di nuovo per confermare';
  setTimeout(() => {
    if (!el.isConnected) return;
    el.classList.remove('armed');
    label.textContent = prev;
  }, 3500);
}

export function download(filename, content, type) {
  const blob = new Blob([content], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
