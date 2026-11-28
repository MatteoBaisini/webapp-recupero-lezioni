// Collegamento tra dispositivi: sezione nelle impostazioni, indicatore in alto, fogli modali.
import { escapeHtml } from '../core/util.js';
import { groupCode, normalizeCode, PAIR_CODE_LEN } from '../sync/crypto.js';
import {
  syncAvailable, isLinked, syncStatus, syncNow, startPairing, joinWithCode,
  unlink, deleteCloudData, recoveryCode
} from '../sync/manager.js';
import { $, icon, openSheet, closeSheet, registerActions, toast, armOrRun, download } from './dom.js';
import { qrSvg } from './qr.js';

const HASH_KEY = 'collega';

export function timeAgo(ms) {
  if (!ms) return 'mai';
  const s = Math.round((Date.now() - ms) / 1000);
  if (s < 45) return 'adesso';
  if (s < 3600) return `${Math.round(s / 60)} min fa`;
  if (s < 86400) return `${Math.round(s / 3600)} h fa`;
  return `${Math.round(s / 86400)} giorni fa`;
}

function statusLine() {
  const st = syncStatus();
  if (st.state === 'syncing') return { cls: 'accent', text: 'Sincronizzazione in corso…' };
  if (st.state === 'offline') return { cls: '', text: `Non in linea: riprovo da solo${st.lastSyncAt ? ` · ultimo ${timeAgo(st.lastSyncAt)}` : ''}` };
  if (st.state === 'error') return { cls: 'late', text: st.message };
  return { cls: 'ok', text: `Sincronizzato ${timeAgo(st.lastSyncAt)}` };
}

// ---------------------------------------------------------------- Impostazioni
export function devicesSectionHtml() {
  if (!syncAvailable()) {
    return `
      <div class="setting">
        ${icon('devices')}
        <div class="text"><b>Collega un altro dispositivo</b><span>In arrivo: telefono, tablet e PC allineati, con i dati cifrati.</span></div>
        <span class="badge">Presto</span>
      </div>`;
  }
  const notice = syncStatus().state === 'off' && syncStatus().message
    ? `<div class="setting"><div class="text"><span>${escapeHtml(syncStatus().message)}</span></div></div>` : '';
  if (!isLinked()) {
    return `${notice}
      <div class="setting col">
        <div class="row" style="align-items:flex-start">${icon('devices')}
          <div class="text"><b>Usa l'app su più dispositivi</b><span>Telefono, tablet e PC restano allineati. I dati vengono cifrati qui prima di partire: nemmeno il server può leggerli. Niente account.</span></div>
        </div>
        <div class="btn-row">
          <button type="button" class="btn primary" data-act="pairStart">${icon('plus')} Collega un dispositivo</button>
          <button type="button" class="btn" data-act="pairJoin">Ho un codice</button>
        </div>
      </div>`;
  }
  const s = statusLine();
  return `
    <div class="setting">
      ${icon('devices')}
      <div class="text"><b>Dispositivi collegati</b><span class="sync-line ${s.cls}">${escapeHtml(s.text)}</span></div>
      <button type="button" class="btn sm" data-act="syncNow" aria-label="Sincronizza ora">Sincronizza</button>
    </div>
    <div class="setting col">
      <div class="btn-row">
        <button type="button" class="btn" data-act="pairStart">${icon('plus')} Aggiungi un dispositivo</button>
        <button type="button" class="btn" data-act="showRecovery">${icon('shield')} Codice di recupero</button>
      </div>
      <div class="btn-row">
        <button type="button" class="btn sm ghost" data-act="unlinkDevice"><span>Scollega questo dispositivo</span></button>
        <button type="button" class="btn sm ghost danger" data-act="deleteCloud"><span>Elimina i dati dal cloud</span></button>
      </div>
    </div>`;
}

// Indicatore nella barra in alto (solo se collegato)
export function renderSyncBadge() {
  const el = $('#syncBadge');
  if (!el) return;
  el.hidden = !isLinked() || !syncAvailable();
  if (el.hidden) return;
  const st = syncStatus().state;
  el.dataset.state = st;
  const label = { syncing: 'Sincronizzazione in corso', offline: 'Non in linea', error: 'Errore di sincronizzazione' }[st] || 'Sincronizzato';
  el.title = label;
  el.setAttribute('aria-label', `${label}: apri le impostazioni`);
}

// ---------------------------------------------------------------- Fogli
let countdown = null;
const stopCountdown = () => { clearInterval(countdown); countdown = null; };

async function openPairSheet() {
  openSheet({
    title: 'Collega un dispositivo',
    body: '<div class="empty"><div class="spinner"></div><p>Preparo il codice…</p></div>',
    onClose: stopCountdown
  });
  let res;
  try {
    res = await startPairing();
  } catch (err) {
    openSheet({ title: 'Collega un dispositivo', body: `<div class="empty"><p>${escapeHtml(err.message)}</p><button type="button" class="btn" data-act="pairStart">Riprova</button></div>` });
    return;
  }
  const link = `${location.origin}${location.pathname}#${HASH_KEY}=${res.code}`;
  openSheet({
    title: 'Collega un dispositivo',
    body: `
      <div class="pair">
        <p class="small muted" style="margin:0 0 12px">Sull'altro dispositivo <b>inquadra il QR</b> con la fotocamera, oppure apri l'app e vai su <b>Impostazioni → Ho un codice</b>.</p>
        <div class="qr">${qrSvg(link, { label: 'QR code per collegare un dispositivo' })}</div>
        <div class="pair-code num" aria-label="Codice">${groupCode(res.code, 5)}</div>
        <p class="tiny muted" data-expiry style="text-align:center;margin:6px 0 0"></p>
        <p class="tiny faint" style="margin:14px 0 0">Su iPhone e iPad, se hai aggiunto l'app alla schermata Home, usa il codice: il QR la aprirebbe in Safari, che ha dati separati.</p>
        <p class="tiny faint" style="margin:6px 0 0">I dati dei due dispositivi vengono uniti: non si perde niente.</p>
      </div>`,
    foot: '<button type="button" class="btn primary" data-act="closeSheet">Fatto</button>',
    onClose: stopCountdown
  });
  const tick = () => {
    const el = $('[data-expiry]');
    if (!el) return stopCountdown();
    const left = Math.max(0, Math.round((res.expiresAt - Date.now()) / 1000));
    if (!left) {
      el.innerHTML = 'Codice scaduto. <button type="button" class="btn sm" data-act="pairStart">Generane un altro</button>';
      $('.qr')?.classList.add('expired');
      return stopCountdown();
    }
    el.textContent = `Valido ancora ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')} · si usa una volta sola`;
  };
  stopCountdown();
  tick();
  countdown = setInterval(tick, 1000);
}

export function openJoinSheet(prefill = '') {
  openSheet({
    title: 'Collega questo dispositivo',
    body: `
      <form class="form" id="joinForm">
        <p class="small muted" style="margin:0">Sull'altro dispositivo apri <b>Impostazioni → Collega un dispositivo</b> e scrivi qui il codice di 10 caratteri. Funziona anche il codice di recupero.</p>
        <label class="field"><span>Codice</span>
          <input class="input num pair-input" name="code" value="${escapeHtml(prefill)}" autocomplete="one-time-code" autocapitalize="characters" spellcheck="false" placeholder="XXXXX-XXXXX" required>
        </label>
        <p class="tiny faint" style="margin:0">Le materie e le lezioni di questo dispositivo verranno unite a quelle dell'altro.</p>
        <div class="small" data-join-msg role="status"></div>
      </form>`,
    foot: '<button type="button" class="btn" data-act="closeSheet">Annulla</button><button type="button" class="btn primary" data-act="joinSubmit">Collega</button>'
  });
  const input = $('#joinForm [name=code]');
  input.addEventListener('input', () => {
    const n = normalizeCode(input.value);
    if (n.length <= PAIR_CODE_LEN && /^[0-9A-Z]*$/.test(n)) input.value = n.length > 5 ? `${n.slice(0, 5)}-${n.slice(5)}` : n;
  });
  $('#joinForm').addEventListener('submit', e => { e.preventDefault(); submitJoin(); });
  if (!prefill) setTimeout(() => input.focus(), 50);
}

async function submitJoin() {
  const form = $('#joinForm');
  if (!form || form.dataset.busy) return;
  const msg = form.querySelector('[data-join-msg]');
  const btn = $('[data-act=joinSubmit]');
  form.dataset.busy = '1';
  btn.disabled = true;
  msg.className = 'small muted';
  msg.textContent = 'Collego… (qualche secondo)';
  try {
    const { already } = await joinWithCode(form.code.value);
    closeSheet();
    toast(already ? 'Questo dispositivo era già collegato' : 'Dispositivo collegato: i dati sono allineati');
  } catch (err) {
    msg.className = 'small late-text';
    msg.textContent = err.message;
    btn.disabled = false;
    delete form.dataset.busy;
  }
}

function openRecoverySheet() {
  const code = groupCode(recoveryCode());
  openSheet({
    title: 'Codice di recupero',
    body: `
      <p class="small" style="margin:0 0 12px">Se perdi tutti i dispositivi, con questo codice recuperi i dati su uno nuovo (Impostazioni → Ho un codice).</p>
      <div class="recovery num">${code}</div>
      <p class="tiny muted" style="margin:12px 0 0"><b>Tienilo al sicuro</b>, per esempio nel gestore delle password. Chi lo ha può leggere e modificare i tuoi dati, e nessuno può recuperarlo al posto tuo.</p>`,
    foot: `<button type="button" class="btn" data-act="downloadRecovery">${icon('download')} Salva file</button><button type="button" class="btn primary" data-act="copyRecovery">Copia</button>`
  });
}

// Link aperto da un QR: #collega=CODICE
export function handlePairLink() {
  const m = new RegExp(`^#${HASH_KEY}=([0-9A-Za-z-]{10,12})$`).exec(location.hash);
  if (!m) return false;
  history.replaceState(null, '', location.pathname + location.search);
  if (!syncAvailable()) return false;
  openJoinSheet(groupCode(m[1], 5));
  return true;
}

registerActions({
  pairStart() { openPairSheet(); return false; },
  pairJoin() { openJoinSheet(); return false; },
  joinSubmit() { submitJoin(); return false; },
  syncNow() { syncNow(); return false; },
  showRecovery() { openRecoverySheet(); return false; },
  async copyRecovery() {
    try {
      await navigator.clipboard.writeText(groupCode(recoveryCode()));
      toast('Codice copiato');
    } catch {
      toast('Copia non riuscita: selezionalo e copialo a mano');
    }
    return false;
  },
  downloadRecovery() {
    download('codice-recupero-lezioni.txt', `Codice di recupero — Webapp recupero lezioni\n\n${groupCode(recoveryCode())}\n\nTienilo al sicuro: chi lo ha può leggere i tuoi dati.\n`, 'text/plain;charset=utf-8');
    return false;
  },
  unlinkDevice(el) {
    armOrRun(el, () => {
      unlink();
      toast('Dispositivo scollegato: i dati restano qui');
    });
    return false;
  },
  deleteCloud(el) {
    armOrRun(el, async () => {
      try {
        await deleteCloudData();
        toast('Dati eliminati dal cloud. Restano su questo dispositivo.');
      } catch (err) {
        toast(err.message || 'Eliminazione non riuscita');
      }
    });
    return false;
  }
});
