// Algoritmo di sincronizzazione (senza DOM: testato in Node contro il vero Worker).
//
// 1. scarica la cassaforte; se non c'è la crea con i dati locali
// 2. unisce locale + remoto (mergeStates: l'ultima modifica vince, con lapidi)
// 3. se il risultato è diverso da quello remoto, lo carica con If-Match sulla versione letta
// 4. se un altro dispositivo ha scritto nel frattempo (conflitto), ricomincia dal punto 1
import { mergeStates, sameContent } from '../core/merge.js';
import { sealJson, openJson, deriveVault, generateSecret, generatePairCode, derivePairing, sealSecret, openSecret, normalizeCode, isValidCode, PAIR_CODE_LEN } from './crypto.js';

const MAX_ATTEMPTS = 5;

// → { status: 'ok', state, version, changedLocal } | { status: 'gone' }
export async function syncOnce({ api, vault, local, now = Date.now() }) {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const remote = await api.getVault(vault.id, vault.token);
    if (remote.status === 'gone') return { status: 'gone' };

    if (remote.status === 'missing') {
      const put = await api.putVault(vault.id, vault.token, 0, await sealJson(vault, local));
      if (put.status === 'gone') return { status: 'gone' };
      if (put.status === 'conflict') continue; // un altro dispositivo l'ha appena creata
      return { status: 'ok', state: local, version: put.version, changedLocal: false };
    }

    const remoteState = await openJson(vault, remote.data);
    const merged = mergeStates(local, remoteState, now);
    const changedLocal = !sameContent(merged, local, now);
    if (sameContent(merged, remoteState, now)) {
      return { status: 'ok', state: merged, version: remote.version, changedLocal };
    }
    const put = await api.putVault(vault.id, vault.token, remote.version, await sealJson(vault, merged));
    if (put.status === 'gone') return { status: 'gone' };
    if (put.status === 'conflict') continue;
    return { status: 'ok', state: merged, version: put.version, changedLocal };
  }
  throw new Error('Troppi salvataggi contemporanei, riprovo tra poco');
}

// Dispositivo che invita: crea (se serve) il segreto e deposita un codice di collegamento.
// → { secret, code, expiresAt }
export async function createPairing({ api, secret = generateSecret(), iterations }) {
  for (let i = 0; i < 3; i++) {
    const code = generatePairCode();
    const pairing = await derivePairing(code, iterations);
    const res = await api.putPairing(pairing.id, await sealSecret(pairing, secret));
    if (res.status === 'ok') return { secret, code, expiresAt: res.expiresAt };
  }
  throw new Error('Impossibile creare un codice, riprova');
}

// Dispositivo che entra: da un codice di collegamento (10 caratteri) o di recupero (32) al segreto.
export async function redeemCode({ api, input, iterations }) {
  const code = normalizeCode(input);
  if (isValidCode(code, 32)) {
    await deriveVault(code); // verifica che sia decodificabile
    return code;
  }
  if (!isValidCode(code, PAIR_CODE_LEN)) throw new Error('Il codice deve avere 10 caratteri (o 32 se è un codice di recupero)');
  const pairing = await derivePairing(code, iterations);
  const blob = await api.claimPairing(pairing.id);
  if (!blob) throw new Error('Codice non valido, scaduto o già usato. Generane uno nuovo sull\'altro dispositivo.');
  return openSecret(pairing, blob);
}
