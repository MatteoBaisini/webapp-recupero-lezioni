// Avvio dell'app: caricamento dati, navigazione, delegazione degli eventi.
import { VERSION } from './version.js';
import { freshState } from './core/model.js';
import { mergeStates } from './core/merge.js';
import { exportBackup, parseBackup } from './core/backup.js';
import { pendingCheckIns } from './core/schedule.js';
import { toIsoDate } from './core/util.js';
import { state, loadState, onChange, watchOtherTabs, replaceState, commit, isStorageOk } from './store.js';
import { $, $$, actions, registerActions, ui, initSheet, toast, download, armOrRun } from './ui/dom.js';
import { renderHome, renderLessons, renderCourses, renderSettings, lessonListHtml } from './ui/views.js';
import { openAddLesson } from './ui/sheets.js';
import { startOnboarding, isOnboarding, stopOnboarding } from './ui/onboarding.js';
import { renderSyncBadge, handlePairLink } from './ui/devices.js';
import { startSync, onSyncStatus } from './sync/manager.js';

const VIEWS = { home: renderHome, lessons: renderLessons, courses: renderCourses, settings: renderSettings };

function applyTheme() {
  const t = state.settings.theme;
  if (t === 'auto') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = t;
  const bg = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
  $('meta[name=theme-color]').setAttribute('content', bg || '#F5F5F2');
}

function render() {
  applyTheme();
  if (!state.onboarded) {
    if (!isOnboarding()) showOnboarding();
    return;
  }
  // Configurato da un altro dispositivo (collegamento) mentre si era nella procedura guidata
  if (isOnboarding()) stopOnboarding();
  $('#app').hidden = false;
  $('#view').innerHTML = (VIEWS[ui.view] || renderHome)();
  $$('.tab').forEach(t => t.setAttribute('aria-current', t.dataset.view === ui.view ? 'page' : 'false'));
  const pending = pendingCheckIns(state).length;
  $('#homeBadge').hidden = !pending;
  $$('[data-version]').forEach(el => { el.textContent = VERSION; });
  renderSyncBadge();
}

function showOnboarding() {
  $('#app').hidden = true;
  startOnboarding(({ withSchedule }) => {
    ui.view = 'home';
    render();
    if (withSchedule) {
      openAddLesson();
      toast('Hai già perso qualche lezione? Segnala qui');
    }
  });
}

// ---------- Backup ----------
async function importBackupFile(input) {
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  try {
    const imported = parseBackup(await file.text(), toIsoDate(new Date()));
    const merged = mergeStates(state, imported);
    merged.onboarded = true;
    if (isOnboarding()) stopOnboarding();
    replaceState(merged);
    toast(`Backup caricato: ${imported.courses.length} materie, ${imported.lessons.length} lezioni`);
  } catch (err) {
    toast(err.message || 'Impossibile leggere il file');
  }
}

registerActions({
  go(el) {
    ui.view = el.dataset.view;
    if (ui.view !== 'lessons') ui.courseFilter = '';
    window.scrollTo(0, 0);
  },
  exportBackup() {
    download(`recupero-lezioni-backup-${toIsoDate(new Date())}.json`, exportBackup(state), 'application/json');
    toast('Backup scaricato');
    return false;
  },
  wipeAll(el) {
    armOrRun(el, () => {
      replaceState(freshState());
      toast('Dati eliminati');
    });
    return false;
  }
});

// ---------- Delegazione degli eventi ----------
document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const fn = actions[el.dataset.act];
  if (!fn) return;
  const result = fn(el, e);
  if (result !== false && state.onboarded && !isOnboarding()) render();
});

// Righe cliccabili (div con data-act) usabili anche da tastiera
document.addEventListener('keydown', e => {
  if (e.key !== 'Enter' && e.key !== ' ') return;
  const el = e.target;
  if (el.matches?.('div[data-act][tabindex]')) {
    e.preventDefault();
    el.click();
  }
});

document.addEventListener('change', e => {
  const el = e.target;
  if (el.dataset.change === 'importBackup') importBackupFile(el);
  if (el.dataset.change === 'toggleCheckIn') commit(s => { s.settings.checkIn = el.checked; }, { settings: true });
});

document.addEventListener('input', e => {
  if (e.target.dataset.input !== 'search') return;
  ui.search = e.target.value;
  $('#lessonList').innerHTML = lessonListHtml();
});

// ---------- Avvio ----------
loadState();
initSheet();
onChange(render);
watchOtherTabs();
render();
if (!isStorageOk()) toast('Attenzione: questo browser non salva i dati (navigazione privata?)');

// Sincronizzazione tra dispositivi
onSyncStatus(st => {
  renderSyncBadge();
  // Aggiorna la sezione Dispositivi se è aperta (non durante la procedura guidata)
  if (ui.view === 'settings' && state.onboarded && !isOnboarding()) render();
  if (st.state === 'off' && st.message) toast(st.message);
});
startSync();
// Aperto da un QR code "collega dispositivo" (anche se l'app era già aperta in quella scheda)
handlePairLink();
window.addEventListener('hashchange', handlePairLink);

// Le domande "hai seguito?" dipendono dall'ora: aggiorna quando torni sull'app e ogni 5 minuti.
const refreshIfIdle = () => {
  const typing = document.activeElement?.matches?.('input, textarea, select');
  if (!document.hidden && !$('#sheet').open && !typing && state.onboarded && !isOnboarding()) render();
};
document.addEventListener('visibilitychange', refreshIfIdle);
setInterval(refreshIfIdle, 5 * 60 * 1000);

window.matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', applyTheme);

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
