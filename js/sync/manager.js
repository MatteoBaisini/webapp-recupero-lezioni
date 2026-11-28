// Sincronizzazione nel browser: quando sincronizzare, stato visibile, collegamento e scollegamento.
// Il segreto resta nel localStorage di questo dispositivo e non finisce mai nei backup né nello stato.
import { state, replaceState, onChange } from '../store.js';
import { mergeStates, contentSignature, sameContent } from '../core/merge.js';
import { syncApiUrl } from '../config.js';
import { createApi, SyncNetworkError, SyncHttpError } from './api.js';
import { deriveVault, generateSecret, normalizeCode } from './crypto.js';
import { syncOnce, createPairing, redeemCode } from './engine.js';

const KEY = 'rl_pub_sync_v1';
const DEBOUNCE_MS = 1500;
const POLL_MS = 2 * 60 * 1000;
const MAX_BACKOFF_MS = 5 * 60 * 1000;

let cfg = loadCfg(); // { secret, linkedAt, lastSyncAt, version } | null
let vault = null;
let syncedSig = null; // firma di ciò che c'è sul server dopo l'ultima sincronizzazione
let running = false;
let again = false;
let timer = null;
let backoff = 0;
let status = { state: cfg ? 'idle' : 'off', message: '', lastSyncAt: cfg?.lastSyncAt || null };
const listeners = new Set();

function loadCfg() {
  try {
    const c = JSON.parse(localStorage.getItem(KEY) || 'null');
    return c && typeof c.secret === 'string' && c.secret.length === 32 ? c : null;
  } catch {
    return null;
  }
}
function saveCfg() {
  try {
    if (cfg) localStorage.setItem(KEY, JSON.stringify(cfg));
    else localStorage.removeItem(KEY);
  } catch { /* storage non disponibile: resta in memoria */ }
}

function setStatus(patch) {
  status = { ...status, ...patch };
  listeners.forEach(fn => fn(status));
}

const api = () => createApi(syncApiUrl());

export const syncAvailable = () => !!syncApiUrl();
export const isLinked = () => !!cfg;
export const syncStatus = () => status;
export const recoveryCode = () => cfg?.secret || '';
export function onSyncStatus(fn) {
  listeners.add(fn);
}

function schedule(ms) {
  clearTimeout(timer);
  timer = setTimeout(syncNow, ms);
}

export async function syncNow() {
  if (!cfg || !syncAvailable()) return;
  if (running) { again = true; return; }
  running = true;
  clearTimeout(timer);
  timer = null;
  setStatus({ state: 'syncing' });
  try {
    if (!vault || vault.secret !== cfg.secret) vault = { ...(await deriveVault(cfg.secret)), secret: cfg.secret };
    const before = state;
    const res = await syncOnce({ api: api(), vault, local: before });
    if (!cfg) return; // scollegato durante la sincronizzazione
    if (res.status === 'gone') {
      unlink();
      setStatus({ state: 'off', message: 'Il collegamento è stato rimosso da un altro dispositivo. I dati restano su questo.' });
      return;
    }
    syncedSig = contentSignature(res.state);
    // Se nel frattempo hai modificato qualcosa, non va perso: si unisce e si risincronizza.
    const next = state === before ? res.state : mergeStates(state, res.state);
    if (!sameContent(next, state)) replaceState(next);
    if (contentSignature(state) !== syncedSig) again = true;
    cfg.lastSyncAt = Date.now();
    cfg.version = res.version;
    saveCfg();
    backoff = 0;
    setStatus({ state: 'idle', message: '', lastSyncAt: cfg.lastSyncAt });
  } catch (err) {
    if (err instanceof SyncNetworkError) {
      backoff = Math.min(backoff ? backoff * 2 : 5000, MAX_BACKOFF_MS);
      setStatus({ state: 'offline', message: err.message });
      schedule(backoff);
    } else if (err instanceof SyncHttpError && err.status === 403) {
      setStatus({ state: 'error', message: 'Accesso negato dal server: ricollega questo dispositivo.' });
    } else {
      console.error('Sincronizzazione', err);
      setStatus({ state: 'error', message: err.message || 'Errore di sincronizzazione' });
      schedule(60_000);
    }
  } finally {
    running = false;
    if (again && cfg) { again = false; schedule(300); }
  }
}

// Collega questo dispositivo a un segreto e sincronizza subito (i dati locali vengono uniti).
async function link(secret) {
  cfg = { secret: normalizeCode(secret), linkedAt: Date.now(), lastSyncAt: null, version: 0 };
  vault = null;
  syncedSig = null;
  saveCfg();
  setStatus({ state: 'syncing', message: '' });
  await syncNow();
  return status;
}

// Dispositivo che invita. → { code, expiresAt }
export async function startPairing() {
  const secret = cfg?.secret || generateSecret();
  const res = await createPairing({ api: api(), secret });
  if (!cfg) await link(secret);
  return res;
}

// Dispositivo che entra con un codice di collegamento o di recupero.
export async function joinWithCode(input) {
  const secret = await redeemCode({ api: api(), input });
  if (cfg?.secret === secret) return { already: true };
  await link(secret);
  return { already: false };
}

// Scollega solo questo dispositivo (i dati restano qui e sugli altri).
export function unlink() {
  cfg = null;
  vault = null;
  syncedSig = null;
  clearTimeout(timer);
  saveCfg();
  setStatus({ state: 'off', message: '', lastSyncAt: null });
}

// Elimina i dati dal server: gli altri dispositivi se ne accorgono e si scollegano.
export async function deleteCloudData() {
  if (!cfg) return;
  const v = vault?.secret === cfg.secret ? vault : await deriveVault(cfg.secret);
  await api().deleteVault(v.id, v.token);
  unlink();
}

export function startSync() {
  onChange(() => {
    if (!cfg || !syncAvailable()) return;
    if (syncedSig && contentSignature(state) === syncedSig) return;
    schedule(DEBOUNCE_MS);
  });
  document.addEventListener('visibilitychange', () => {
    if (!cfg) return;
    // Uscendo dall'app con modifiche in attesa, salvale subito
    if (document.hidden) { if (timer) syncNow(); }
    else syncNow();
  });
  window.addEventListener('online', () => { if (cfg) syncNow(); });
  setInterval(() => { if (cfg && !document.hidden && !running) syncNow(); }, POLL_MS);
  if (cfg) syncNow();
}
